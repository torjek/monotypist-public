// The script of /editor/. The logic is in editor-model.ts, the USB connection in studio.ts; this file
// wires them to the page: the drawing, the layer and language choices, the picker and the actions.
import { board } from './board';
import { loadPrefs, savePrefs, choose, onChoice } from './prefs';
import { langs, type Lang } from '../data/keyboard';
import {
  LAYERS, keys, keyById, isThumb, NAMED, parse, describe, legendText, same, choices, specials, stock, stockBinding,
  exportLayout, importLayout, type Parsed, type PhysKey,
} from './editor-model';
import { connectKeyboard, simulated, webSerial, type Device, type Binding } from './studio';

const root = document.querySelector<HTMLElement>('[data-editor]');
if (root) {
  const $ = <T extends Element = HTMLElement>(q: string) => root.querySelector<T>(q)!;
  const frame = $('[data-ed-frame]');
  const langList = $('[data-pick="lang"]');
  const layerList = $('[data-pick="layer"]');
  const status = $('[data-ed-status]');
  const connectBtn = $<HTMLButtonElement>('[data-ed-connect]');
  const disconnectBtn = $<HTMLButtonElement>('[data-ed-disconnect]');
  const deviceName = $('[data-ed-device]');
  const keySelect = $<HTMLSelectElement>('[data-ed-key]');
  const nowEl = $('[data-ed-now]');
  const warnEl = $('[data-ed-warn]');
  const groups = { chars: $('[data-ed-chars]'), keys: $('[data-ed-keys]'), other: $('[data-ed-other]') };
  const actions = root.querySelectorAll<HTMLButtonElement>('[data-ed-action]');
  const fileInput = $<HTMLInputElement>('[data-ed-file]');
  const langNow = $('[data-ed-lang]');
  const switchBtn = $<HTMLButtonElement>('[data-ed-action="switch"]');
  const drawing = board(frame);
  const prefs = loadPrefs();
  const sim = import.meta.env.DEV ? new URLSearchParams(location.search).get('sim') : null;

  let lang: Lang = prefs.lang; // the language picked above the drawing
  let held: Lang | null = null; // the language whose layout the keyboard holds (most keys alike)
  let layer = 0; // index into LAYERS
  let device: Device | null = null;
  let current: Binding[][] = []; // per layer index, every matrix position
  let layerIds: number[] = []; // the keyboard's own id of each layer
  let picked: PhysKey | null = null;
  let dirty = false;
  let busy = false;

  const say = (text: string, kind: 'info' | 'error' = 'info') => { status.textContent = text; status.dataset.kind = kind; };

  // ---- the keyboard's bindings <-> the firmware's words ----
  const nameOf = (id: number) => [...(device?.behaviors ?? [])].find(([, v]) => v === id)?.[0];
  function decode(b: Binding | undefined): Parsed | null {
    if (!b || !device) return null;
    const n = nameOf(b.behaviorId);
    if (n === 'Key Press') return { kind: 'kp', value: b.param1 >>> 0 };
    if (n === 'Transparent') return { kind: 'trans' };
    if (n === 'None') return { kind: 'none' };
    if (n === 'Layer-Tap') return { kind: 'lt', layer: layerIds.indexOf(b.param1), value: b.param2 >>> 0 };
    const named = Object.entries(NAMED).find(([, v]) => v === n)?.[0];
    if (named) return { kind: 'named', name: named };
    return { kind: 'other', text: n ?? `behaviour ${b.behaviorId}` };
  }
  function encode(p: Parsed): Binding | null {
    const id = (n: string) => device?.behaviors.get(n);
    if (p.kind === 'kp' && id('Key Press') !== undefined) return { behaviorId: id('Key Press')!, param1: p.value, param2: 0 };
    if (p.kind === 'trans' && id('Transparent') !== undefined) return { behaviorId: id('Transparent')!, param1: 0, param2: 0 };
    if (p.kind === 'none' && id('None') !== undefined) return { behaviorId: id('None')!, param1: 0, param2: 0 };
    if (p.kind === 'lt' && id('Layer-Tap') !== undefined && layerIds[p.layer] !== undefined) return { behaviorId: id('Layer-Tap')!, param1: layerIds[p.layer], param2: p.value };
    if (p.kind === 'named' && id(NAMED[p.name]) !== undefined) return { behaviorId: id(NAMED[p.name])!, param1: 0, param2: 0 };
    return null;
  }
  const now = (li: number, position: number) => decode(current[li]?.[position]);
  const stockAt = (li: number, position: number) => parse(stockBinding(lang, LAYERS[li], position));

  // ---- the drawing ----
  function paint() {
    drawing.relabel(lang);
    frame.dataset.layer = LAYERS[layer];
    for (const key of keys) {
      const el = frame.querySelector(`[data-key="${key.id}"]`);
      if (!el) continue;
      if (/^k\d+$/.test(key.id)) {
        LAYERS.forEach((slot, li) => {
          const text = frame.querySelector(`[data-slot="${slot}"][data-k="${key.id.slice(1)}"]`);
          const p = now(li, key.position);
          const t = p && legendText(lang, p);
          if (text && t !== null && t !== undefined) text.textContent = t;
        });
      }
      const p = now(layer, key.position);
      el.classList.toggle('is-changed', !!p && !same(p, stockAt(layer, key.position)));
      el.classList.toggle('is-picked', picked?.id === key.id);
    }
    root.toggleAttribute('data-connected', !!device);
    root.toggleAttribute('data-busy', busy);
    deviceName.textContent = device?.name ?? '';
    actions.forEach((b) => (b.disabled = busy || ((b.dataset.edAction === 'save' || b.dataset.edAction === 'discard') && !dirty)));
    connectBtn.disabled = busy;
    const nameOfLang = (l: Lang) => langs.find((x) => x.id === l)!.name;
    langNow.textContent = held ? `The keyboard types ${nameOfLang(held)}.${held !== lang ? ` The drawing shows ${nameOfLang(lang)}.` : ''}` : '';
    switchBtn.hidden = !held || held === lang;
    switchBtn.textContent = `Switch the keyboard to ${nameOfLang(lang)}`;
    switchBtn.disabled = busy;
    paintPanel();
  }

  // ---- the picker ----
  const stockLegendFor = (key: PhysKey) => { const p = parse(stockBinding(lang, 'base', key.position)); return p.kind === 'kp' ? describe(lang, p) : ''; };
  function fillKeySelect() {
    keySelect.innerHTML = '<option value="">Pick a key</option>';
    for (const key of keys) {
      const o = document.createElement('option');
      o.value = key.id;
      const legend = /^k\d+$/.test(key.id) ? stockLegendFor(key) : '';
      o.textContent = legend ? `${legend} (${key.name})` : key.name[0].toUpperCase() + key.name.slice(1);
      keySelect.append(o);
    }
  }
  function button(label: string, pressed: boolean, isStock: boolean, act: () => void, aria?: string) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ed-choice';
    b.textContent = label;
    if (aria) b.setAttribute('aria-label', aria);
    b.setAttribute('aria-pressed', String(pressed));
    if (isStock) b.dataset.stock = '';
    b.addEventListener('click', act);
    return b;
  }
  function paintPanel() {
    keySelect.value = picked?.id ?? '';
    Object.values(groups).forEach((g) => g.replaceChildren());
    warnEl.hidden = true;
    root.toggleAttribute('data-picked', !!picked);
    if (!device || !picked) { nowEl.textContent = device ? 'Click a key on the drawing, or pick one in the list.' : ''; return; }
    const key = picked;
    const p = now(layer, key.position);
    const st = stockAt(layer, key.position);
    nowEl.textContent = `${key.name[0].toUpperCase() + key.name.slice(1)}, ${LAYERS[layer]} layer: ${p ? describe(lang, p) : '?'}${p && !same(p, st) ? `. As delivered: ${describe(lang, st)}` : ''}`;
    if (isThumb(key.id) && layer === 0) {
      warnEl.hidden = false;
      warnEl.textContent = 'This thumb key switches a layer while held. Give it a plain key and that layer, with its combos, cannot be reached until you put it back with "As delivered".';
    }
    const isNow = (q: Parsed) => !!p && same(p, q);
    for (const c of choices(lang)) {
      const q: Parsed = { kind: 'kp', value: c.value };
      groups.chars.append(button(c.label === ' ' ? '␣' : c.label, isNow(q), same(q, st), () => write([[layer, key.position, q]]), c.label === ' ' ? 'Space' : undefined));
    }
    for (const c of specials) {
      const q: Parsed = { kind: 'kp', value: c.value };
      groups.keys.append(button(c.label, isNow(q), same(q, st), () => write([[layer, key.position, q]])));
    }
    const other: [string, Parsed][] = [['Transparent', { kind: 'trans' }], ['Nothing', { kind: 'none' }]];
    for (const [label, q] of other) groups.other.append(button(label, isNow(q), same(q, st), () => write([[layer, key.position, q]])));
    groups.other.append(button('As delivered', !!p && same(p, st), false, () => write([[layer, key.position, st]])));
  }

  // ---- talking to the keyboard ----
  async function run(what: string, task: () => Promise<void>) {
    busy = true;
    paint();
    try {
      await task();
    } catch (e) {
      say(`${what}: ${(e as Error).message || e}`, 'error');
    } finally {
      busy = false;
      paint();
    }
  }
  async function reload() {
    const layers = (await device!.layers()).slice(0, LAYERS.length);
    current = layers.map((l) => l.bindings);
    layerIds = layers.map((l) => l.id);
  }
  // Returns how many keys the firmware could not take, or null when writing failed (its error is shown).
  async function write(list: [number, number, Parsed][]): Promise<number | null> {
    let out: number | null = null;
    await run('Changing a key', async () => {
      let n = 0;
      let refused = 0;
      for (const [li, position, p] of list) {
        const cur = now(li, position);
        if (cur && same(cur, p)) continue;
        const binding = encode(p);
        if (!binding) { refused++; continue; }
        await device!.set(layerIds[li], position, binding);
        current[li][position] = binding;
        n++;
      }
      if (n) { dirty = true; say(`${n === 1 ? 'The key works' : `${n} keys work`} the new way now. Save to keep ${n === 1 ? 'it' : 'them'} after unplugging.`); }
      else if (!refused) say('Nothing to change.');
      if (refused) say(`${refused} key${refused === 1 ? '' : 's'} could not be set: the keyboard's firmware does not offer what ${refused === 1 ? 'it needs' : 'they need'}. Flash the current firmware from the Firmware page.`, 'error');
      out = refused;
    });
    return out;
  }
  // Which language the keyboard holds: the one whose delivered layout matches most keys.
  function guessLang(): Lang {
    let best: Lang = lang;
    let bestScore = -1;
    for (const { id } of langs) {
      const score = stock(id).filter(([li, key, p]) => { const q = now(li, key.position); return !!q && same(q, p); }).length;
      if (score > bestScore) { best = id; bestScore = score; }
    }
    return best;
  }

  async function connect() {
    await run('Connecting', async () => {
      if (sim && langs.some((l) => l.id === sim)) {
        device = simDevice(sim as Lang);
      } else {
        say('Select MonoTypist in the list of USB devices your browser shows, then click Connect there.');
        device = await connectKeyboard();
      }
      device.onLost = () => { device = null; current = []; picked = null; dirty = false; held = null; say('The keyboard was unplugged. Plug it in and click Connect.', 'error'); paint(); };
      await reload();
      held = lang = guessLang();
      choose(langList, lang);
      fillKeySelect();
      say('Click a key on the drawing to change it.');
    });
  }
  async function disconnect() {
    if (dirty && !confirm('Disconnect without saving? The keys keep your changes until the keyboard is unplugged.')) return;
    await device?.close();
    device = null;
    current = [];
    picked = null;
    dirty = false;
    held = null;
    say('Disconnected.');
    paint();
  }

  // A simulated keyboard holding a language's delivered layout (dev server only).
  function simDevice(l: Lang): Device {
    const ids = new Map([['Key Press', 7], ['Transparent', 1], ['None', 2], ['Layer-Tap', 3], ['Shift / Caps Lock', 10], ['Git status', 11], ['Mod-Tap', 4]]);
    const byKind = (p: Parsed): Binding => {
      if (p.kind === 'kp') return { behaviorId: 7, param1: p.value, param2: 0 };
      if (p.kind === 'trans') return { behaviorId: 1, param1: 0, param2: 0 };
      if (p.kind === 'none') return { behaviorId: 2, param1: 0, param2: 0 };
      if (p.kind === 'lt') return { behaviorId: 3, param1: p.layer, param2: p.value };
      if (p.kind === 'named') return { behaviorId: p.name === '&td_shift' ? 10 : 11, param1: 0, param2: 0 };
      return { behaviorId: 4, param1: 0, param2: 0 };
    };
    return simulated('MonoTypist (simulated)', ids, LAYERS.map((slot) => Array.from({ length: 84 }, (_, pos) => byKind(parse(stockBinding(l, slot, pos))))));
  }

  // ---- the page's controls ----
  connectBtn.addEventListener('click', connect);
  disconnectBtn.addEventListener('click', disconnect);
  frame.addEventListener('click', (e) => {
    if (!device) return;
    const id = (e.target as Element).closest<SVGElement>('[data-key]')?.dataset.key;
    const key = id && keyById(id);
    if (!key) return;
    picked = key;
    paint();
  });
  keySelect.addEventListener('change', () => { picked = keyById(keySelect.value) ?? null; paint(); });
  choose(langList, lang);
  choose(layerList, LAYERS[layer]);
  onChoice(langList, (v) => { lang = v as Lang; prefs.lang = lang; savePrefs(prefs); fillKeySelect(); paint(); });
  onChoice(layerList, (v) => { layer = LAYERS.indexOf(v as (typeof LAYERS)[number]); paint(); });

  actions.forEach((b) => b.addEventListener('click', () => {
    const act = b.dataset.edAction;
    if (act === 'save') run('Saving', async () => { await device!.save(); dirty = false; say('Saved on the keyboard. The keys stay as they are after unplugging.'); });
    if (act === 'discard') run('Discarding', async () => { await device!.discard(); await reload(); dirty = false; say('Back to what was last saved on the keyboard.'); });
    if (act === 'restore' || act === 'switch') (async () => {
      const name = langs.find((l) => l.id === lang)!.name;
      const was = held;
      const warn = 'This is going to overwrite your current settings. Make sure to export the configuration first, if you would like to use it again in the future.';
      if (!confirm(act === 'switch' ? `Switch the keyboard to ${name}? ${warn}` : `Put every key back as delivered for ${name}? ${warn}`)) return;
      // the whole layout of the picked language, saved straight away: it needs no second look
      const refused = await write(stock(lang).map(([li, key, p]) => [li, key.position, p]));
      if (refused === null) return;
      if (dirty) await run('Saving', async () => { await device!.save(); dirty = false; });
      held = guessLang();
      paint();
      if (dirty || refused) return; // the error is shown
      say(was !== lang
        ? `The keyboard types ${name} now, saved on it. Set your computer's keyboard language to ${name} too: the keyboard sends keys, and the computer reads them with its own layout.`
        : `Every key is back as delivered for ${name}, saved on the keyboard.`);
    })();
    if (act === 'export') {
      const data = exportLayout(lang, now);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `monotypist-layout-${lang}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      say('Exported. Import the file here to put these keys back on any MonoTypist.');
    }
    if (act === 'import') fileInput.click();
  }));
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    try {
      await write(importLayout(await f.text()));
    } catch (e) {
      say(`Importing: ${(e as Error).message}`, 'error');
    }
  });
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  if (!webSerial() && !sim) root.setAttribute('data-no-usb', '');
  fillKeySelect();
  paint();
}
