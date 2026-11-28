// The script of /editor/. The logic is in editor-model.ts, the USB connection in studio.ts; this file
// wires them to the page: the drawing, the layer and language choices, the picker and the actions.
import { board } from './board';
import { loadPrefs, savePrefs, choose, onChoice } from './prefs';
import { langs, type Lang } from '../data/keyboard';
import {
  LAYERS, keys, keyById, isThumb, NAMED, parse, describe, legendText, same, choices, specials, stock, stockBinding,
  exportLayout, importLayout, type Parsed, type PhysKey,
} from './editor-model';
import { connectKeyboard, simulated, webSerial, type Device, type Binding, type DeviceLayer } from './studio';
import { SLOTS, readMacros, writeMacros, room, parseLine, formatLine, previewPieces } from './macros';

// The firmware this editor is written for. The firmware names a do-nothing macro "MonoTypist firmware N"
// (zmk_2025, monotypist.keymap.dtsi); older firmware has no such name (level 1 if it names the Shift
// key, else 0). 2: one firmware for every language, and macros.
const FIRMWARE = 2;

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
  const fwEl = $('[data-ed-fw]');
  const macroList = $('[data-ed-macro-list]');
  const macroRoom = $('[data-ed-macro-room]');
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
  let level = 0; // the firmware's level (FIRMWARE above)
  let storage: DeviceLayer | null = null; // the layer "Macro storage", as the keyboard holds it
  let lines: string[] = []; // each macro as the owner writes it (src/scripts/macros.ts)
  let macrosDirty = false; // lines changed since they were read or saved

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
    if (n === 'Macro') return { kind: 'macro', slot: b.param1 };
    return { kind: 'other', text: n ?? `behaviour ${b.behaviorId}` };
  }
  function encode(p: Parsed): Binding | null {
    const id = (n: string) => device?.behaviors.get(n);
    if (p.kind === 'kp' && id('Key Press') !== undefined) return { behaviorId: id('Key Press')!, param1: p.value, param2: 0 };
    if (p.kind === 'trans' && id('Transparent') !== undefined) return { behaviorId: id('Transparent')!, param1: 0, param2: 0 };
    if (p.kind === 'none' && id('None') !== undefined) return { behaviorId: id('None')!, param1: 0, param2: 0 };
    if (p.kind === 'lt' && id('Layer-Tap') !== undefined && layerIds[p.layer] !== undefined) return { behaviorId: id('Layer-Tap')!, param1: layerIds[p.layer], param2: p.value };
    if (p.kind === 'named' && id(NAMED[p.name]) !== undefined) return { behaviorId: id(NAMED[p.name])!, param1: 0, param2: 0 };
    if (p.kind === 'macro' && id('Macro') !== undefined) return { behaviorId: id('Macro')!, param1: p.slot, param2: 0 };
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
    actions.forEach((b) => (b.disabled = busy || ((b.dataset.edAction === 'save' || b.dataset.edAction === 'discard') && !dirty && !macrosDirty)));
    fwEl.hidden = !device || level >= FIRMWARE;
    root.toggleAttribute('data-macros', !!device && level >= FIRMWARE && !!storage);
    connectBtn.disabled = busy;
    paintMacros();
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
    if (level >= FIRMWARE && storage) {
      for (let slot = 0; slot < SLOTS; slot++) {
        const q: Parsed = { kind: 'macro', slot };
        groups.other.append(button(`Macro ${slot + 1}`, isNow(q), false, () => write([[layer, key.position, q]])));
      }
    }
  }

  // ---- the macros ----
  const typing = () => held ?? lang; // macros are typed in the keyboard's language
  function readStorage() {
    const numbers = (storage?.bindings ?? []).flatMap((b) => (nameOf(b.behaviorId) === 'Macro data' ? [b.param1 >>> 0, b.param2 >>> 0] : [0, 0]));
    lines = readMacros(numbers).map((steps) => formatLine(typing(), steps));
    macrosDirty = false;
    fillMacroInputs();
  }
  /** Every macro field from `lines`, also the one being typed in (after reading, discarding, importing). */
  function fillMacroInputs() {
    macroList.querySelectorAll<HTMLInputElement>('input').forEach((input, i) => (input.value = lines[i] ?? ''));
  }
  const capacity = () => (storage?.bindings.length ?? 0) * 2;
  function paintMacros() {
    if (!device || !storage) return;
    const parsed = lines.map((l) => parseLine(typing(), l));
    const used = parsed.reduce((n, p) => n + p.steps.length, 0);
    macroRoom.textContent = `${used} of ${room(capacity())} steps used`;
    macroRoom.dataset.kind = used > room(capacity()) ? 'error' : '';
    macroList.querySelectorAll<HTMLElement>('[data-slot]').forEach((row) => {
      const i = Number(row.dataset.slot);
      const input = row.querySelector<HTMLInputElement>('input')!;
      if (document.activeElement !== input && input.value !== lines[i]) input.value = lines[i] ?? '';
      const preview = row.querySelector<HTMLElement>('[data-preview]')!;
      preview.replaceChildren();
      for (const piece of previewPieces(typing(), parsed[i].steps)) {
        const chip = document.createElement('span');
        chip.className = `ed-chip ed-chip--${piece.kind}`;
        chip.textContent = piece.text;
        preview.append(chip);
      }
      const notes: string[] = [];
      if (parsed[i].bad.length) notes.push(`Cannot type: ${[...new Set(parsed[i].bad)].join(' ')}`);
      if (parsed[i].steps[0]?.kind === 'pause') notes.push('A pause at the start does nothing.');
      const note = row.querySelector<HTMLElement>('[data-note]')!;
      note.textContent = notes.join(' ');
      note.hidden = !notes.length;
    });
  }
  /** The macros as the keyboard's numbers, or an error to show. */
  function macroNumbers(): number[] | string {
    const parsed = lines.map((l) => parseLine(typing(), l));
    const bad = parsed.findIndex((p) => p.bad.length);
    if (bad >= 0) return `Macro ${bad + 1} has something the keyboard cannot type: ${parsed[bad].bad.join(' ')}`;
    const numbers = writeMacros(parsed.map((p) => p.steps), capacity());
    return numbers ?? `The macros are too long: ${room(capacity())} steps in all.`;
  }
  async function writeStorage(numbers: number[]) {
    const id = device!.behaviors.get('Macro data')!;
    for (let pos = 0; pos < storage!.bindings.length; pos++) {
      const b: Binding = { behaviorId: id, param1: numbers[pos * 2], param2: numbers[pos * 2 + 1] };
      const had = storage!.bindings[pos];
      if (had.behaviorId === b.behaviorId && had.param1 >>> 0 === b.param1 && had.param2 >>> 0 === b.param2) continue;
      await device!.set(storage!.id, pos, b);
      storage!.bindings[pos] = b;
    }
  }
  let lastMacro = 0;
  function buildMacroRows() {
    macroList.replaceChildren();
    for (let i = 0; i < SLOTS; i++) {
      const row = document.createElement('div');
      row.className = 'ed-macro';
      row.dataset.slot = String(i);
      row.innerHTML = `<label class="ed-macro__name" for="ed-macro-${i}">Macro ${i + 1}</label>
        <input class="ed-macro__line" id="ed-macro-${i}" type="text" spellcheck="false" autocomplete="off" placeholder="Type text, or add keys with the buttons above" />
        <div class="ed-macro__preview" data-preview aria-label="What the macro types"></div>
        <p class="t-small ed-macro__note" data-note hidden></p>`;
      const input = row.querySelector('input')!;
      input.addEventListener('input', () => { lines[i] = input.value; macrosDirty = true; paint(); });
      input.addEventListener('focus', () => (lastMacro = i));
      macroList.append(row);
    }
  }
  /** Puts "{token}" into the macro last typed in, where its cursor was. */
  function insertToken(token: string) {
    const input = macroList.querySelector<HTMLInputElement>(`#ed-macro-${lastMacro}`)!;
    const at = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? at;
    input.value = input.value.slice(0, at) + token + input.value.slice(end);
    lines[lastMacro] = input.value;
    macrosDirty = true;
    input.focus();
    input.setSelectionRange(at + token.length, at + token.length);
    paint();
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
    const all = await device!.layers();
    storage = all.find((l) => l.name === 'Macro storage') ?? null;
    const layers = all.filter((l) => l !== storage).slice(0, LAYERS.length);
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
      device.onLost = () => { device = null; current = []; picked = null; dirty = false; held = null; storage = null; macrosDirty = false; say('The keyboard was unplugged. Plug it in and click Connect.', 'error'); paint(); };
      await reload();
      held = lang = guessLang();
      level = Math.max(0, ...[...device.behaviors.keys()].map((n) => Number(n.match(/^MonoTypist firmware (\d+)$/)?.[1] ?? 0)));
      if (!level && device.behaviors.has(NAMED['&td_shift'])) level = 1;
      readStorage();
      choose(langList, lang);
      fillKeySelect();
      say('Click a key on the drawing to change it.');
    });
  }
  async function disconnect() {
    if ((dirty || macrosDirty) && !confirm('Disconnect without saving? The keys keep your changes until the keyboard is unplugged.')) return;
    await device?.close();
    device = null;
    current = [];
    picked = null;
    dirty = false;
    held = null;
    storage = null;
    macrosDirty = false;
    say('Disconnected.');
    paint();
  }

  // A simulated keyboard holding a language's delivered layout (dev server only).
  function simDevice(l: Lang): Device {
    const ids = new Map([['Key Press', 7], ['Transparent', 1], ['None', 2], ['Layer-Tap', 3], ['Shift / Caps Lock', 10], ['Git status', 11], ['Mod-Tap', 4]]);
    const old = new URLSearchParams(location.search).get('fw') === '1';
    if (!old) [['Macro', 20], ['Macro data', 21], [`MonoTypist firmware ${FIRMWARE}`, 22]].forEach(([n, v]) => ids.set(n as string, v as number));
    const byKind = (p: Parsed): Binding => {
      if (p.kind === 'kp') return { behaviorId: 7, param1: p.value, param2: 0 };
      if (p.kind === 'trans') return { behaviorId: 1, param1: 0, param2: 0 };
      if (p.kind === 'none') return { behaviorId: 2, param1: 0, param2: 0 };
      if (p.kind === 'lt') return { behaviorId: 3, param1: p.layer, param2: p.value };
      if (p.kind === 'named') return { behaviorId: p.name === '&td_shift' ? 10 : 11, param1: 0, param2: 0 };
      if (p.kind === 'macro') return { behaviorId: 20, param1: p.slot, param2: 0 };
      return { behaviorId: 4, param1: 0, param2: 0 };
    };
    const layers = LAYERS.map((slot) => Array.from({ length: 84 }, (_, pos) => byKind(parse(stockBinding(l, slot, pos)))));
    if (!old) layers.push(Array.from({ length: 84 }, () => ({ behaviorId: 21, param1: 0, param2: 0 })));
    return simulated('MonoTypist (simulated)', ids, layers);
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
    if (act === 'save') run('Saving', async () => {
      if (macrosDirty) {
        const numbers = macroNumbers();
        if (typeof numbers === 'string') throw new Error(numbers);
        await writeStorage(numbers);
      }
      await device!.save();
      dirty = false;
      macrosDirty = false;
      say('Saved on the keyboard. The keys and macros stay as they are after unplugging.');
    });
    if (act === 'discard') run('Discarding', async () => { await device!.discard(); await reload(); readStorage(); dirty = false; say('Back to what was last saved on the keyboard.'); });
    if (act === 'restore' || act === 'switch') (async () => {
      const name = langs.find((l) => l.id === lang)!.name;
      const was = held;
      const warn = 'This is going to overwrite your current settings. Make sure to export the configuration first, if you would like to use it again in the future.';
      if (!confirm(act === 'switch' ? `Switch the keyboard to ${name}? ${warn}` : `Put every key back as delivered for ${name}? ${warn}`)) return;
      // the whole layout of the picked language, saved straight away: it needs no second look
      const refused = await write(stock(lang).map(([li, key, p]) => [li, key.position, p]));
      if (refused === null) return;
      held = guessLang();
      let macroNote = '';
      if (level >= FIRMWARE && storage && lines.some((l) => l)) {
        const numbers = macroNumbers();
        if (typeof numbers === 'string') macroNote = ` The macros stay as they were: ${numbers}`;
        else await run('Changing the macros', async () => { await writeStorage(numbers); dirty = true; macrosDirty = false; });
      }
      if (dirty) await run('Saving', async () => { await device!.save(); dirty = false; });
      paint();
      if (dirty || refused) return; // the error is shown
      say((was !== lang
        ? `The keyboard types ${name} now, saved on it. Set your computer's keyboard language to ${name} too: the keyboard sends keys, and the computer reads them with its own layout.`
        : `Every key is back as delivered for ${name}, saved on the keyboard.`) + macroNote, macroNote ? 'error' : 'info');
    })();
    if (act === 'export') {
      const data = { ...exportLayout(lang, now), ...(storage ? { macros: lines } : {}) };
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
      const text = await f.text();
      await write(importLayout(text));
      const macros = (JSON.parse(text) as { macros?: unknown }).macros;
      if (storage && Array.isArray(macros)) {
        lines = Array.from({ length: SLOTS }, (_, i) => (typeof macros[i] === 'string' ? macros[i] : ''));
        macrosDirty = true;
        fillMacroInputs();
        paint();
      }
    } catch (e) {
      say(`Importing: ${(e as Error).message}`, 'error');
    }
  });
  addEventListener('beforeunload', (e) => { if (dirty || macrosDirty) e.preventDefault(); });

  // the macro tools: keys and pauses put into the macro last typed in, and the shortcut builder
  buildMacroRows();
  root.querySelectorAll<HTMLButtonElement>('[data-ed-token]').forEach((b) => b.addEventListener('click', () => insertToken(b.dataset.edToken!)));
  const scKey = $<HTMLSelectElement>('[data-ed-sc-key]');
  const keyNames = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...'1234567890', ...specials.map((s) => s.label.split(' / ')[0]).filter((n) => !['Shift', 'Ctrl', 'Alt', 'Win', 'AltGr'].includes(n))];
  for (const n of [...new Set(keyNames)]) { const o = document.createElement('option'); o.value = o.textContent = n; scKey.append(o); }
  $('[data-ed-sc-add]').addEventListener('click', () => {
    const mods = [...root.querySelectorAll<HTMLInputElement>('[data-ed-sc-mod]:checked')].map((m) => m.value);
    const mode = $<HTMLSelectElement>('[data-ed-sc-mode]').value;
    const keyName = mode === 'tap' ? scKey.value : (mods[0] ?? scKey.value);
    insertToken(mode === 'tap' ? `{${[...mods, scKey.value].join('+')}}` : `{${mode} ${keyName}}`);
  });

  if (!webSerial() && !sim) root.setAttribute('data-no-usb', '');
  fillKeySelect();
  paint();
}
