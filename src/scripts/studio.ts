// Talking to the keyboard: the same requests ZMK Studio makes, over the USB cable (Web Serial, so Chrome
// and Edge only), through ZMK's own client library (@zmkfirmware/zmk-studio-ts-client, MIT) for the
// messages. Opening and closing the USB port is done here, not by the library, so that a port this page
// left open is closed before connecting again, and a failed connection never leaves it open.
//
// The editor only sees the Device interface below. connectKeyboard() is the real keyboard; simulated()
// is a keyboard in memory (the dev server's /editor/?sim=hu; it is never in the built site).
import { create_rpc_connection, call_rpc, type RpcConnection } from '@zmkfirmware/zmk-studio-ts-client';

export interface Binding {
  behaviorId: number;
  param1: number;
  param2: number;
}
export interface DeviceLayer {
  id: number;
  name: string;
  bindings: Binding[];
}
export interface Device {
  name: string;
  /** The behaviours the keyboard offers: display name -> id ("Key Press", "Layer-Tap", ...). */
  behaviors: Map<string, number>;
  layers(): Promise<DeviceLayer[]>;
  /** Changes one key at once (the keyboard uses it straight away); kept only after save(). */
  set(layerId: number, position: number, binding: Binding): Promise<void>;
  save(): Promise<void>;
  discard(): Promise<void>;
  close(): Promise<void>;
  /** Called once if the keyboard goes away (unplugged). */
  onLost?: () => void;
}

export const webSerial = () => typeof navigator !== 'undefined' && 'serial' in navigator;
export class StudioError extends Error {}

// The one port this page holds open, so it can always be closed again.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Port = any;
let held: { port: Port; stop: AbortController } | null = null;
async function release() {
  if (!held) return;
  const { port, stop } = held;
  held = null;
  stop.abort(); // ends the message pipes, which lets go of the port's streams
  await new Promise((r) => setTimeout(r, 60));
  try { await port.close(); } catch { /* already closed or gone */ }
}

const BUSY = 'MonoTypist is open in another tab or program (for example zmk.studio). Close it there, then click Connect again.';

/** Asks the visitor to pick the keyboard in the browser's list of USB devices, then reads what the editor needs. */
export async function connectKeyboard(): Promise<Device> {
  await release();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const serial = (navigator as any).serial;
  let port: Port;
  try {
    port = await serial.requestPort({});
  } catch {
    throw new StudioError('No keyboard was chosen. Click Connect and select MonoTypist in the list.');
  }
  // A port this page opened earlier and lost track of: close it first.
  if (port.readable || port.writable) { try { await port.close(); } catch { /* streams still held */ } }
  try {
    await port.open({ baudRate: 12500 });
  } catch (e) {
    const name = (e as DOMException)?.name;
    if (name === 'InvalidStateError') {
      // "The port is already open": close and try once more.
      try { await port.close(); await port.open({ baudRate: 12500 }); } catch { throw new StudioError(BUSY); }
    } else {
      throw new StudioError(BUSY);
    }
  }
  const stop = new AbortController();
  held = { port, stop };
  const conn: RpcConnection = create_rpc_connection({ label: 'MonoTypist', abortController: stop, readable: port.readable, writable: port.writable }, { signal: stop.signal });
  const call = (req: Parameters<typeof call_rpc>[1]) => call_rpc(conn, req);

  try {
    const info = await call({ core: { getDeviceInfo: true } });
    const lock = await call({ core: { getLockState: true } });
    if (lock.core?.getLockState === 0) {
      throw new StudioError('The keyboard is locked. MonoTypist firmware ships unlocked: flash the current firmware from the Firmware page.');
    }
    const behaviors = new Map<string, number>();
    for (const id of (await call({ behaviors: { listAllBehaviors: true } })).behaviors?.listAllBehaviors?.behaviors ?? []) {
      const d = await call({ behaviors: { getBehaviorDetails: { behaviorId: id } } });
      const name = d.behaviors?.getBehaviorDetails?.displayName;
      if (name && !behaviors.has(name)) behaviors.set(name, id);
    }
    if (!behaviors.has('Key Press')) throw new StudioError('The keyboard did not list a Key Press behaviour.');

    const device: Device = {
      name: info.core?.getDeviceInfo?.name ?? 'MonoTypist',
      behaviors,
      async layers() {
        const km = (await call({ keymap: { getKeymap: true } })).keymap?.getKeymap;
        if (!km) throw new StudioError('The keyboard did not send its keymap.');
        return km.layers.map((l) => ({ id: l.id, name: l.name, bindings: l.bindings.map((b) => ({ behaviorId: b.behaviorId, param1: b.param1, param2: b.param2 })) }));
      },
      async set(layerId, position, binding) {
        const r = await call({ keymap: { setLayerBinding: { layerId, keyPosition: position, binding } } });
        if (r.keymap?.setLayerBinding !== 0) throw new StudioError(`The keyboard refused the change (code ${r.keymap?.setLayerBinding}).`);
      },
      async save() {
        const r = await call({ keymap: { saveChanges: true } });
        if (!r.keymap?.saveChanges?.ok) throw new StudioError(`The keyboard could not save (code ${r.keymap?.saveChanges?.err}).`);
      },
      async discard() {
        await call({ keymap: { discardChanges: true } });
      },
      close: release,
    };
    // Unplugged: tell the editor once, and let go of the port.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gone = (e: any) => {
      if (e.target !== port) return;
      serial.removeEventListener('disconnect', gone);
      release();
      device.onLost?.();
    };
    serial.addEventListener('disconnect', gone);
    return device;
  } catch (e) {
    await release();
    throw e;
  }
}

/** A keyboard in memory, for trying the editor without one. `stock` gives each layer's bindings. */
export function simulated(name: string, behaviors: Map<string, number>, stock: Binding[][]): Device {
  let live = stock.map((l) => l.map((b) => ({ ...b })));
  let kept = live.map((l) => l.map((b) => ({ ...b })));
  return {
    name,
    behaviors,
    async layers() {
      return live.map((bindings, id) => ({ id, name: ['Base', 'Blue', 'Red', 'Orange', 'Macro storage'][id] ?? `Layer ${id}`, bindings: bindings.map((b) => ({ ...b })) }));
    },
    async set(layerId, position, binding) {
      if (!live[layerId]?.[position]) throw new StudioError('No such key.');
      live[layerId][position] = { ...binding };
    },
    async save() { kept = live.map((l) => l.map((b) => ({ ...b }))); },
    async discard() { live = kept.map((l) => l.map((b) => ({ ...b }))); },
    async close() {},
  };
}
