// The script of /editor/. The logic is in editor-model.ts, the USB connection in studio.ts; this file
// wires them to the page: the drawing, the layer and language choices, the picker and the actions.
import { board, legend } from './board';
import { deadKeys } from '../data/charsets';
import { loadPrefs, savePrefs, choose, onChoice, read as readStore, write as writeStore } from './prefs';
import { layouts, keycapsOf, type Layout as Lang } from '../data/keyboard';
import {
  LAYERS, keys, keyById, isThumb, isKnobTurn, NAMED, parse, legendText, same, choices, specials, stock, stockBinding, stockLegend,
  exportLayout, importLayout, setComputer, getComputer, modWords, type Parsed, type PhysKey, type Choice, type Computer,
} from './editor-model';
import { keyName } from '../data/hid';
import { connectKeyboard, simulated, webSerial, type Device, type Binding, type DeviceLayer } from './studio';
import { SLOTS, readMacros, writeMacros, room, parseLine, formatLine, previewPieces } from './macros';

// The firmware this editor is written for. The firmware names a do-nothing macro "MonoTypist firmware
// <version>" (zmk_2025, monotypist.keymap.dtsi, the same number as its release tag); firmware without
// that name is older. 1.0: one firmware for every language, and macros.
const FIRMWARE = '1.0';
/** "1.2" -> a number that orders versions (1.10 after 1.9); 0 for none. */
const versionRank = (v: string | null) => (v ? v.split('.').reduce((n, part, i) => n + Number(part) * 1000 ** (2 - i), 0) : 0);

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
  const keyNow = $('[data-ed-key]'); // the picked key, as text
  const warnEl = $('[data-ed-warn]');
  const groups = {
    letters: $('[data-ed-letters]'), numbers: $('[data-ed-numbers]'), symbols: $('[data-ed-symbols]'),
    other: $('[data-ed-other]'), macros: $('[data-ed-macro-keys]'),
  };
  const macrosHead = $('[data-ed-macros-h]');
  const groupsEl = $('.ed-groups');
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

  // The editor remembers its own language: Norwegian is not a choice of the course and the speed test,
  // which keep the keycap set (prefs.lang).
  const EDITOR_LANG = 'monotypist.editor-lang';
  const kept = readStore<string>(EDITOR_LANG, '');
  let lang: Lang = layouts.find((l) => l.id === kept && l.keycaps === prefs.lang)?.id ?? prefs.lang; // the language picked above the drawing
  let held: Lang | null = null; // the language whose layout the keyboard holds (most keys alike)
  let heldOn: Computer | null = null; // and the computer it is set up for
  // The computer, Windows or Mac, remembered by the editor.
  const EDITOR_OS = 'monotypist.editor-os';
  const computerList = $('[data-pick="computer"]');
  const macNote = $('[data-ed-mac-note]');
  const macLangNotes = root.querySelectorAll<HTMLElement>('[data-ed-mac-lang]');
  setComputer(readStore<string>(EDITOR_OS, 'win') === 'mac' ? 'mac' : 'win');
  const onMac = () => getComputer() === 'mac';
  const computerName = (c: Computer) => (c === 'mac' ? 'a Mac' : 'Windows');
  let layer = 0; // index into LAYERS
  let device: Device | null = null;
  let current: Binding[][] = []; // per layer index, every matrix position
  let layerIds: number[] = []; // the keyboard's own id of each layer
  let picked: PhysKey | null = null;
  let dirty = false;
  let busy = false;
  let version: string | null = null; // the firmware's version, from its name (FIRMWARE above)
  const fwCurrent = () => versionRank(version) >= versionRank(FIRMWARE); // firmware new enough for this editor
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
    drawing.relabel(keycapsOf(lang));
    // CTRL, ALT and the knob's press say which modifier they send on this computer (Cmd on a Mac).
    const capWords: Record<string, string> = onMac()
      ? { LCTRL: 'CTRL', LALT: 'OPT', LGUI: 'CMD', RALT: 'OPT', LSHFT: 'SHIFT' }
      : { LCTRL: 'CTRL', LALT: 'ALT', LGUI: 'WIN', RALT: 'ALTGR', LSHFT: 'SHIFT' };
    for (const [id, sel, plain] of [['ctrl', '[data-key="ctrl"] .kb-word', 'CTRL'], ['alt', '[data-key="alt"] .kb-word', 'ALT'], ['knob', '.kb-knob__word', 'WIN']]) {
      const el = frame.querySelector(sel);
      const key = keyById(id);
      if (!el || !key) continue;
      const p = now(0, key.position) ?? stockAt(0, key.position);
      el.textContent = (p.kind === 'kp' && capWords[keyName(p.value)]) || plain;
    }
    macNote.hidden = !onMac();
    macLangNotes.forEach((n) => (n.hidden = n.dataset.edMacLang !== lang));
    frame.dataset.layer = LAYERS[layer];
    for (const key of keys) {
      const el = frame.querySelector(`[data-key="${key.id}"]`);
      if (!el) continue;
      if (/^k\d+$/.test(key.id)) {
        LAYERS.forEach((slot, li) => {
          const text = frame.querySelector(`[data-slot="${slot}"][data-k="${key.id.slice(1)}"]`);
          const p = now(li, key.position);
          const t = p && legendText(lang, p);
          if (text && t !== null && t !== undefined) legend(text, t);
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
    fwEl.hidden = !device || fwCurrent();
    root.toggleAttribute('data-macros', !!device && fwCurrent() && !!storage);
    connectBtn.disabled = busy;
    paintMacros();
    const nameOfLang = (l: Lang) => layouts.find((x) => x.id === l)!.name;
    langNow.textContent = held
      ? `The keyboard types ${nameOfLang(held)}, set up for ${computerName(heldOn ?? 'win')}. ${version ? `(Firmware version ${version})` : '(Older firmware)'}${held !== lang ? ` The drawing shows ${nameOfLang(lang)}.` : ''}`
      : '';
    const otherOs = !!heldOn && heldOn !== getComputer();
    switchBtn.hidden = !held || (held === lang && !otherOs);
    switchBtn.textContent = held !== lang
      ? `Switch the keyboard to ${nameOfLang(lang)}${otherOs ? ` for ${computerName(getComputer())}` : ''}`
      : `Set the keyboard up for ${computerName(getComputer())}`;
    switchBtn.disabled = busy;
    paintPanel();
  }

  // ---- the picker ----
  const isLetter = (s: string) => s.length === 1 && s !== 'µ' && s.toLowerCase() !== s.toUpperCase(); // µ is a sign here
  // The block keys that type no letter, by what is printed on them.
  const CAP_NAMES: Record<number, string> = { 0: 'Esc', 1: 'M1', 2: 'M2', 3: 'M3', 4: 'M4', 5: 'M5', 6: 'Tab', 12: 'Backspace', 18: 'Shift' };
  function keyLabel(key: PhysKey) {
    if (/^k\d+$/.test(key.id)) {
      const k = Number(key.id.slice(1));
      const legend = stockLegend(lang, 'base', key.position);
      if (isLetter(legend)) return `${legend} (${key.name})`; // a letter key: also where it sits
      if (CAP_NAMES[k]) return CAP_NAMES[k];
    }
    return key.name[0].toUpperCase() + key.name.slice(1);
  }
  /** The drawing's keys as buttons: reachable with Tab once a keyboard is connected, named for screen readers. */
  function labelKeys() {
    for (const key of keys) {
      const el = frame.querySelector(`[data-key="${key.id}"]`);
      if (!el) continue;
      el.setAttribute('tabindex', device ? '0' : '-1');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', keyLabel(key));
      el.setAttribute('aria-pressed', String(picked?.id === key.id));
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
  // The order of the symbols in the picker: space, punctuation, quotes and accents, each bracket pair
  // opening then closing, arithmetic, then the rest. A symbol missing here goes last.
  const SYMBOL_ORDER = [
    ' ', '.', ',', ':', ';', '!', '?', "'", '"', '`', '´', '¨', '^', '~', 'ˇ', '˘', '˛', '˙', '˝', '¸', '°',
    '(', ')', '[', ']', '{', '}', '<', '>',
    '+', '-', '*', '/', '=', '%', '½', '×', '÷',
    '&', '|', '\\', '_', '#', '@', '$', '€', '£', '¤', 'µ', '§',
  ];
  function paintPanel() {
    keyNow.textContent = picked ? keyLabel(picked) : 'none yet';
    labelKeys();
    // Rebuilding the buttons empties the scrolling list for a moment: keep where it was scrolled to, and
    // the button that had the focus.
    const scroll = groupsEl.scrollTop;
    const had = document.activeElement instanceof HTMLButtonElement && groupsEl.contains(document.activeElement)
      ? { group: document.activeElement.parentElement, text: document.activeElement.textContent } : null;
    Object.values(groups).forEach((g) => g.replaceChildren());
    macrosHead.hidden = !(fwCurrent() && storage);
    warnEl.hidden = true;
    root.toggleAttribute('data-picked', !!picked);
    root.toggleAttribute('data-locked', !!picked && isThumb(picked.id));
    root.toggleAttribute('data-knob-turn', !!picked && isKnobTurn(picked.id));
    if (!device || !picked) return;
    const key = picked;
    if (isThumb(key.id)) {
      warnEl.hidden = false;
      warnEl.textContent = 'The thumb keys switch the layers, so they cannot be changed.';
      return;
    }
    const p = now(layer, key.position);
    const st = stockAt(layer, key.position);
    const isNow = (q: Parsed) => !!p && same(p, q);
    // Each character once: a character printed on two keycaps (two key codes, such as the two zeros) shows
    // the one this key has now or had when delivered, else the first. Letters in the language's
    // alphabetical order, digits 0 to 9.
    const byLabel = new Map<string, Choice>();
    for (const c of choices(lang)) {
      const q: Parsed = { kind: 'kp', value: c.value };
      if (!byLabel.has(c.label) || isNow(q) || same(q, st)) byLabel.set(c.label, c);
    }
    const order = new Intl.Collator(lang === 'us' ? 'en' : lang);
    const dead = deadKeys(lang, getComputer());
    const chars = [...byLabel.values()];
    const letters = chars.filter((c) => isLetter(c.label)).sort((a, b) => order.compare(a.label, b.label));
    const digits = chars.filter((c) => /^\d$/.test(c.label)).sort((a, b) => Number(a.label) - Number(b.label));
    const symbolRank = (s: string) => { const i = SYMBOL_ORDER.indexOf(s); return i < 0 ? SYMBOL_ORDER.length : i; };
    const symbols = chars.filter((c) => !isLetter(c.label) && !/^\d$/.test(c.label)).sort((a, b) => symbolRank(a.label) - symbolRank(b.label));
    for (const [where, list] of [[groups.letters, letters], [groups.numbers, digits], [groups.symbols, symbols]] as const) {
      for (const c of list) {
        const q: Parsed = { kind: 'kp', value: c.value };
        const aria = c.label === ' ' ? 'Space' : dead.has(c.label) ? `${c.label}, an accent key: it types with the next key` : undefined;
        const b = button(c.label === ' ' ? '␣' : c.label, isNow(q), same(q, st), () => write([[layer, key.position, q]]), aria);
        if (dead.has(c.label)) b.title = 'Accent key: it types nothing until the next key (Space types the accent itself)';
        where.append(b);
      }
    }
    for (const c of specials) {
      const q: Parsed = { kind: 'kp', value: c.value };
      groups.other.append(button(c.label, isNow(q), same(q, st), () => write([[layer, key.position, q]])));
    }
    const other: [string, Parsed][] = [['Nothing', { kind: 'none' }]];
    for (const [label, q] of other) groups.other.append(button(label, isNow(q), same(q, st), () => write([[layer, key.position, q]])));
    groups.other.append(button('As delivered', !!p && same(p, st), false, () => write([[layer, key.position, st]])));
    if (fwCurrent() && storage) {
      for (let slot = 0; slot < SLOTS; slot++) {
        const q: Parsed = { kind: 'macro', slot };
        groups.macros.append(button(`Macro ${slot + 1}`, isNow(q), false, () => write([[layer, key.position, q]])));
      }
    }
    groupsEl.scrollTop = scroll;
    const again = had && [...(had.group?.children ?? [])].find((b) => b.textContent === had.text);
    if (again instanceof HTMLElement) again.focus({ preventScroll: true });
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
      if (refused) say(`${refused} key${refused === 1 ? '' : 's'} could not be set: the keyboard's firmware does not offer what ${refused === 1 ? 'it needs' : 'they need'}. Contact MonoTypist for a firmware update.`, 'error');
      out = refused;
    });
    return out;
  }
  // Which language and computer the keyboard is set up for: the delivered layout that matches most keys.
  // The computer picked now is tried first, so it wins a tie.
  function guess(): { lang: Lang; on: Computer } {
    const was = getComputer();
    let best = { lang, on: was };
    let bestScore = -1;
    for (const on of [was, was === 'win' ? 'mac' : 'win'] as Computer[]) {
      setComputer(on);
      for (const { id } of layouts) {
        const score = stock(id).filter(([li, key, p]) => { const q = now(li, key.position); return !!q && same(q, p); }).length;
        if (score > bestScore) { best = { lang: id, on }; bestScore = score; }
      }
    }
    setComputer(was);
    return best;
  }
  function useComputer(c: Computer) {
    setComputer(c);
    writeStore(EDITOR_OS, c);
    choose(computerList, c);
    labelModButtons();
    fillShortcutKeys();
  }

  async function connect() {
    await run('Connecting', async () => {
      if (sim && layouts.some((l) => l.id === sim)) {
        // "?sim=da&os=mac": a simulated keyboard set up for a Mac
        const was = getComputer();
        setComputer(new URLSearchParams(location.search).get('os') === 'mac' ? 'mac' : 'win');
        device = simDevice(sim as Lang);
        setComputer(was);
      } else {
        say(''); // the steps above the button already say what to do in the browser's list
        device = await connectKeyboard();
      }
      device.onLost = () => { device = null; current = []; picked = null; dirty = false; held = null; storage = null; version = null; macrosDirty = false; say('The keyboard was unplugged. Plug it in and click Connect.', 'error'); paint(); };
      await reload();
      ({ lang: held, on: heldOn } = guess());
      lang = held;
      useComputer(heldOn);
      version = [...device.behaviors.keys()].map((n) => n.match(/^MonoTypist firmware (\d+(?:\.\d+)*)$/)?.[1]).find((v) => v) ?? null;
      readStorage();
      choose(langList, lang);
      say(''); // step 1 says what to do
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
    version = null;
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
  /** Picks a key of the drawing. The knob's turns live on the base layer only, so they show it. */
  function pick(key: PhysKey) {
    picked = key;
    if (isKnobTurn(key.id) && layer !== 0) {
      layer = 0;
      choose(layerList, LAYERS[0]);
    }
    paint();
  }
  frame.addEventListener('click', (e) => {
    if (!device) return;
    const id = (e.target as Element).closest<SVGElement>('[data-key]')?.dataset.key;
    const key = id && keyById(id);
    if (key) pick(key);
  });
  frame.addEventListener('keydown', (e) => {
    if (!device || (e.key !== 'Enter' && e.key !== ' ')) return;
    const id = (e.target as Element).closest<SVGElement>('[data-key]')?.dataset.key;
    const key = id && keyById(id);
    if (!key) return;
    e.preventDefault();
    pick(key);
  });
  choose(langList, lang);
  choose(layerList, LAYERS[layer]);
  choose(computerList, getComputer());
  onChoice(computerList, (v) => {
    useComputer(v === 'mac' ? 'mac' : 'win');
    if (storage && !macrosDirty) readStorage(); // the macros' key names follow the computer (Win or Cmd)
    paint();
  });
  onChoice(langList, (v) => { lang = v as Lang; prefs.lang = keycapsOf(lang); savePrefs(prefs); writeStore(EDITOR_LANG, lang); paint(); });
  onChoice(layerList, (v) => { layer = LAYERS.indexOf(v as (typeof LAYERS)[number]); paint(); });

  actions.forEach((b) => b.addEventListener('click', () => {
    const act = b.dataset.edAction;
    if (act === 'save') {
      if (!confirm('Save your changes on the keyboard?')) return;
      run('Saving', async () => {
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
    }
    if (act === 'discard') run('Discarding', async () => { await device!.discard(); await reload(); readStorage(); dirty = false; say('Back to what was last saved on the keyboard.'); });
    if (act === 'restore' || act === 'switch') (async () => {
      const name = layouts.find((l) => l.id === lang)!.name + (onMac() ? ' on a Mac' : '');
      const was = held;
      const wasOn = heldOn;
      const warn = 'This is going to overwrite your current settings. Make sure to export the configuration first, if you would like to use it again in the future.';
      if (!confirm(act === 'switch' ? `Switch the keyboard to ${name}? ${warn}` : `Put every key back as delivered for ${name}? ${warn}`)) return;
      // the whole layout of the picked language, saved straight away: it needs no second look
      const refused = await write(stock(lang).map(([li, key, p]) => [li, key.position, p]));
      if (refused === null) return;
      ({ lang: held, on: heldOn } = guess());
      let macroNote = '';
      if (fwCurrent() && storage && lines.some((l) => l)) {
        const numbers = macroNumbers();
        if (typeof numbers === 'string') macroNote = ` The macros stay as they were: ${numbers}`;
        else await run('Changing the macros', async () => { await writeStorage(numbers); dirty = true; macrosDirty = false; });
      }
      if (dirty) await run('Saving', async () => { await device!.save(); dirty = false; });
      paint();
      if (dirty || refused) return; // the error is shown
      say((was !== lang || wasOn !== heldOn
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
  const scKey = $<HTMLSelectElement>('[data-ed-sc-key]');
  const modButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-ed-sc-mod]')];
  /** The modifier buttons in the computer's words (Win or Cmd, Alt or Option). */
  function labelModButtons() {
    const w = modWords();
    const code: Record<string, keyof typeof w> = { Ctrl: 'LC', Shift: 'LS', Alt: 'LA', AltGr: 'RA', Win: 'LG' };
    modButtons.forEach((b) => (b.textContent = w[code[b.dataset.edScMod!]]));
  }
  /** The keys a shortcut can end in: letters, digits and the keys that type no character, but not the modifiers. */
  function fillShortcutKeys() {
    const had = scKey.value;
    const mods = ['&kp LSHFT', '&kp LCTRL', '&kp LALT', '&kp LGUI', '&kp RALT'];
    const names = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...'1234567890', ...specials.filter((s) => !mods.includes(s.binding)).map((s) => s.label.split(' / ')[0])];
    scKey.replaceChildren(...[...new Set(names)].map((n) => { const o = document.createElement('option'); o.value = o.textContent = n; return o; }));
    if (had && names.includes(had)) scKey.value = had;
  }
  buildMacroRows();
  root.querySelectorAll<HTMLButtonElement>('[data-ed-token]').forEach((b) => b.addEventListener('click', () => insertToken(b.dataset.edToken!)));
  modButtons.forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))));
  labelModButtons();
  fillShortcutKeys();
  $('[data-ed-sc-add]').addEventListener('click', () => {
    const mods = modButtons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent!.trim());
    const mode = $<HTMLSelectElement>('[data-ed-sc-mode]').value;
    const keyName = mode === 'tap' ? scKey.value : (mods[0] ?? scKey.value);
    insertToken(mode === 'tap' ? `{${[...mods, scKey.value].join('+')}}` : `{${mode} ${keyName}}`);
  });

  if (!webSerial() && !sim) root.setAttribute('data-no-usb', '');
  paint();
}
