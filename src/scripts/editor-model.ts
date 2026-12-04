// The layout editor's logic, without the page or the USB connection, so it can be tried against a
// simulated keyboard. Everything comes from the layout files (src/data/layout, the firmware's source).
//
// Every physical key of the left-hand MonoTypist can change, on each of the four layers: the 24 block
// keys, CTRL, ALT, the four directions and the middle press of the 5-way switch, and the knob's press (the
// editor leaves the three thumb keys as they are). A key can become any
// character of the language's keycaps, any other key (Enter, the arrows, F1 ...), Transparent (the base
// layer's key comes through), Nothing, or what it was when delivered (which may be a thumb key's
// layer switch, the tap-dance Shift or a macro). Beyond the keycaps it offers every other character the
// language's computer layout types (src/data/charsets.ts). Combos are never touched: through "&lpos"
// they send whatever the layer holds.
import layoutKeyboard from '../data/layout/keyboard.json';
import layoutUs from '../data/layout/us.json';
import layoutDa from '../data/layout/da.json';
import layoutHu from '../data/layout/hu.json';
import layoutNo from '../data/layout/no.json';
import { kpValue, keyName, keyValue, SPECIAL } from '../data/hid';
import { charset, hasMacTable } from '../data/charsets';
import type { Layout as Lang, Slot } from '../data/keyboard';

export const LAYERS: Slot[] = ['base', 'blue', 'red', 'orange'];
const LAYER_NAME = layoutKeyboard.layers.map((l) => l.name); // BASE, BLUE, RED, ORANGE
const COLS = layoutKeyboard.cols;
type LayoutFile = { layers: Record<Slot, string[][]>; legends: Record<Slot, Record<string, string>> };
const files: Record<Lang, LayoutFile> = {
  us: layoutUs as LayoutFile, da: layoutDa as LayoutFile, no: layoutNo as LayoutFile, hu: layoutHu as LayoutFile,
};

/** Every physical key: the drawing's name for it (data-key), a name for people, and its matrix position. */
export interface PhysKey {
  id: string;
  name: string;
  position: number;
}
const OTHER_NAMES: Record<string, string> = {
  ctrl: 'CTRL', alt: 'ALT', 'five-way-up': '5-way up', 'five-way-down': '5-way down', 'five-way-left': '5-way left', 'five-way-right': '5-way right',
};
const THUMB_NAMES: Record<string, string> = { enter: 'Enter thumb key', space: 'Space thumb key', delete: 'Delete thumb key' };
export const keys: PhysKey[] = [
  ...layoutKeyboard.block.map((b) => {
    const k = Number(b.site.slice(1));
    return { id: b.site, name: `row ${Math.floor(k / 6) + 1}, column ${(k % 6) + 1}`, position: b.position };
  }),
  ...layoutKeyboard.other.map((o) => ({ id: o.id.replace('five-way-', 'five-'), name: OTHER_NAMES[o.id] ?? o.id, position: o.position })),
  // Pressing the middle of the 5-way switch and pressing the knob: matrix positions 62 and 59 of the
  // physical layout (zmk_2025, monotypist.dtsi), not in the layout files.
  { id: 'five-press', name: '5-way middle press', position: 62 },
  { id: 'knob', name: 'Knob press', position: 59 },
  // Turning the knob taps the base layer's key at positions 70 and 71, which have no switch (zmk_2025,
  // monotypist.keymap.dtsi, knob_turn): so the turns change like keys, the same on every layer.
  { id: 'knob-up', name: 'Knob turned up', position: 70 },
  { id: 'knob-down', name: 'Knob turned down', position: 71 },
  ...layoutKeyboard.thumbs.map((t) => ({ id: t.id, name: THUMB_NAMES[t.id] ?? t.id, position: t.position })),
];
export const keyById = (id: string) => keys.find((k) => k.id === id);
export const isThumb = (id: string) => id in THUMB_NAMES;
/** The knob's turns: the firmware reads them from the base layer only. */
export const isKnobTurn = (id: string) => id === 'knob-up' || id === 'knob-down';

// ---- the computer the keyboard is used with ----
// A Mac reads the same keys, but its shortcuts use Cmd (the key Windows calls Win) and its own key
// combinations, so "as delivered" differs on a few base-layer keys. Letters and the English symbols
// are the same on both. (Apple's Danish and Norwegian layouts put some AltGr symbols elsewhere; they
// are not mapped here yet.)
export type Computer = 'win' | 'mac';
let computer: Computer = 'win';
export const getComputer = () => computer;
/** The base layer's keys that differ on a Mac, by matrix position. */
const MAC_BASE: Record<number, string> = {
  1: '&kp LG(SPACE)', // M1: Spotlight (Windows: the Calculator key)
  2: '&kp LC(LG(SPACE))', // M2: emoji and symbols (Windows: Win+.)
  3: '&kp LS(LG(N4))', // M3: a screenshot of an area (Windows: Win+Shift+S)
  57: '&kp LGUI', // the CTRL key: Cmd, which Mac shortcuts use (Windows: Ctrl)
  59: '&kp LCTRL', // the knob's press: Control (Windows: Win)
};
/** Modifier names: Windows words, or the Mac's. */
export const modWords = () => (computer === 'mac'
  ? { LC: 'Ctrl', LS: 'Shift', LA: 'Option', RA: 'Right Option', LG: 'Cmd' }
  : { LC: 'Ctrl', LS: 'Shift', LA: 'Alt', RA: 'AltGr', LG: 'Win' });
const MAC_SPECIAL: Record<string, string> = { 'Win / Cmd': 'Cmd', Alt: 'Option', AltGr: 'Right Option', 'Right Win / Cmd': 'Right Cmd' };
export function setComputer(c: Computer) {
  computer = c;
  choiceCache.clear();
  for (const s of specials) s.label = (c === 'mac' && MAC_SPECIAL[s.winLabel]) || s.winLabel;
}

/** A Windows key code -> the one that types the same character on a Mac. A character whose place on the
 *  Mac is not known keeps its key code, unless that code is known to type something else there. */
const macCode = new Map<Lang, (binding: string) => string>();
function toMac(lang: Lang, binding: string): string {
  if (!hasMacTable(lang)) return binding;
  let f = macCode.get(lang);
  if (!f) {
    const winChar = new Map(charset(lang, 'win').map((c) => [kpValue(c.binding), c.char]));
    const macChars = charset(lang, 'mac');
    const macByChar = new Map(macChars.map((c) => [c.char, c.binding]));
    const macChar = new Map(macChars.map((c) => [kpValue(c.binding), c.char]));
    f = (b: string) => {
      const value = kpValue(b);
      const ch = value === null ? undefined : winChar.get(value);
      if (ch === undefined) return b; // not a character (a letter key's code, a keypad digit, a shortcut ...)
      const there = macByChar.get(ch);
      if (there) return there;
      const other = macChar.get(value!);
      return other !== undefined && other !== ch ? '&none' : b;
    };
    macCode.set(lang, f);
  }
  return f(binding);
}

export const stockBinding = (lang: Lang, layer: Slot, position: number) => {
  const b = files[lang].layers[layer][Math.floor(position / COLS)][position % COLS];
  if (computer !== 'mac') return b;
  return (layer === 'base' && MAC_BASE[position]) || toMac(lang, b);
};
export const stockLegend = (lang: Lang, layer: Slot, position: number) => files[lang].legends[layer][position] ?? '';

// ---- bindings in the firmware's words ----
// Behaviours that are not Key Press, by the name ZMK Studio lists them under (their display-name).
export const NAMED: Record<string, string> = { '&td_shift': 'Shift / Caps Lock', '&mac_git': 'Git status' };
export type Parsed =
  | { kind: 'kp'; value: number }
  | { kind: 'trans' }
  | { kind: 'none' }
  | { kind: 'lt'; layer: number; value: number }
  | { kind: 'named'; name: string }
  | { kind: 'macro'; slot: number } // "&tmacro N": a macro written in the editor (src/scripts/macros.ts)
  | { kind: 'other'; text: string };

export function parse(binding: string): Parsed {
  const b = binding.trim().replace(/\s+/g, ' ');
  if (b === '&trans') return { kind: 'trans' };
  if (b === '&none') return { kind: 'none' };
  const kp = kpValue(b);
  if (kp !== null) return { kind: 'kp', value: kp };
  const lt = b.match(/^&lt (\w+) (.+)$/);
  if (lt) {
    const layer = /^\d+$/.test(lt[1]) ? Number(lt[1]) : LAYER_NAME.indexOf(lt[1]);
    const value = keyValue(lt[2]);
    if (layer >= 0 && value !== null) return { kind: 'lt', layer, value };
  }
  if (NAMED[b]) return { kind: 'named', name: b };
  const macro = b.match(/^&tmacro (\d+)$/);
  if (macro) return { kind: 'macro', slot: Number(macro[1]) };
  return { kind: 'other', text: b };
}

/** A parsed binding back to the firmware's words, for export. */
export function format(p: Parsed, lang: Lang): string {
  if (p.kind === 'trans') return '&trans';
  if (p.kind === 'none') return '&none';
  if (p.kind === 'named') return p.name;
  if (p.kind === 'macro') return `&tmacro ${p.slot}`;
  if (p.kind === 'other') return p.text;
  const name = (v: number) => choices(lang).find((c) => c.value === v)?.binding.replace(/^&kp /, '') ?? keyName(v);
  if (p.kind === 'kp') return `&kp ${name(p.value)}`;
  return `&lt ${LAYER_NAME[p.layer] ?? p.layer} ${name(p.value)}`;
}

// ---- what a key can be set to ----
export interface Choice {
  /** What the button shows: the character, or the key's name. */
  label: string;
  value: number;
  /** The binding as the firmware writes it ("&kp RA(SLASH)"). */
  binding: string;
}

/** Every character the language's keycaps print, each once, in keycap order; then every other character
 *  a computer set to that language types (src/data/charsets.ts), such as ½ on Danish. */
export function choices(lang: Lang): Choice[] {
  const cached = choiceCache.get(lang);
  if (cached) return cached;
  const seen = new Map<number, Choice>();
  for (const layer of LAYERS) {
    for (const b of layoutKeyboard.block) {
      const label = stockLegend(lang, layer, b.position);
      const binding = stockBinding(lang, layer, b.position);
      const value = kpValue(binding);
      if (!label || value === null || seen.has(value)) continue;
      seen.set(value, { label, value, binding });
    }
  }
  const labels = new Set([...seen.values()].map((c) => c.label));
  for (const c of charset(lang, computer)) {
    const value = kpValue(c.binding);
    if (value === null || seen.has(value) || labels.has(c.char)) continue;
    seen.set(value, { label: c.char, value, binding: c.binding });
    labels.add(c.char);
  }
  const out = [...seen.values()];
  choiceCache.set(lang, out);
  return out;
}
const choiceCache = new Map<Lang, Choice[]>();

/** Keys that type no character (Enter, the arrows, the modifiers, F1 to F12, media keys). */
export const specials: (Choice & { winLabel: string })[] = SPECIAL.map(([name, label]) => ({ label, winLabel: label, value: keyValue(name)!, binding: `&kp ${name}` }));

/** How a key code reads: its legend in this language, its name, or the key and its modifiers in words. */
export function keyText(lang: Lang, value: number): string {
  const c = choices(lang).find((x) => x.value === value);
  if (c) return c.label === ' ' ? 'Space' : c.label;
  const s = specials.find((x) => x.value === value);
  if (s) return s.label;
  // "LS(LG(S))" -> "Shift+Win+S"; digits and letters as themselves, other keys by their US name.
  const name = keyName(value);
  const mods: string[] = [];
  let rest = name;
  for (let m = rest.match(/^(L[CSAG]|R[CSAG])\((.*)\)$/); m; m = rest.match(/^(L[CSAG]|R[CSAG])\((.*)\)$/)) {
    const w = modWords();
    mods.push({ LC: w.LC, RC: w.LC, LS: w.LS, RS: w.LS, LA: w.LA, RA: w.RA, LG: w.LG, RG: w.LG }[m[1]]!);
    rest = m[2];
  }
  const inner = keyValue(rest);
  const base = /^(KP_)?N\d$/.test(rest) ? rest.slice(-1)
    : /^[A-Z]$/.test(rest) ? rest
    : (US_CHAR[rest] ?? (inner !== null && mods.length ? keyText(lang, inner) : rest));
  return [...mods, base].join('+');
}
const US_CHAR: Record<string, string> = {
  DOT: '.', COMMA: ',', SEMI: ';', SQT: "'", FSLH: '/', BSLH: '\\', MINUS: '-', EQUAL: '=', LBKT: '[', RBKT: ']', GRAVE: '`',
};

/** What a binding does, in words. */
export function describe(lang: Lang, p: Parsed): string {
  if (p.kind === 'kp') return keyText(lang, p.value);
  if (p.kind === 'trans') return 'Transparent (the base layer’s key)';
  if (p.kind === 'none') return 'Nothing';
  if (p.kind === 'lt') return `${LAYERS[p.layer] ?? `layer ${p.layer}`} layer while held, ${keyText(lang, p.value)} when tapped`;
  if (p.kind === 'named') return NAMED[p.name];
  if (p.kind === 'macro') return `Macro ${p.slot + 1}`;
  return p.text;
}
/** The short text a key's legend shows on the drawing (a character), or null to leave the legend alone. */
export function legendText(lang: Lang, p: Parsed): string | null {
  if (p.kind === 'kp') { const c = choices(lang).find((x) => x.value === p.value); return c ? c.label : ''; }
  if (p.kind === 'trans' || p.kind === 'none') return '';
  return null;
}

export const same = (a: Parsed, b: Parsed) => JSON.stringify(a) === JSON.stringify(b);

// ---- whole layouts ----
/** Every key on every layer as delivered: [layer index, key, parsed binding]. */
export function stock(lang: Lang): [number, PhysKey, Parsed][] {
  const out: [number, PhysKey, Parsed][] = [];
  LAYERS.forEach((layer, li) => { for (const key of keys) out.push([li, key, parse(stockBinding(lang, layer, key.position))]); });
  return out;
}

/** An export file: the language's layout file with every physical key set to what the keyboard holds. */
export function exportLayout(lang: Lang, current: (layerIndex: number, position: number) => Parsed | null) {
  const file = structuredClone(files[lang]) as LayoutFile & Record<string, unknown>;
  LAYERS.forEach((layer, li) => {
    for (const key of keys) {
      const p = current(li, key.position);
      if (p) file.layers[layer][Math.floor(key.position / COLS)][key.position % COLS] = format(p, lang);
    }
  });
  return { ...file, exported: new Date().toISOString(), note: 'MonoTypist layout editor export: open it in the editor with Import.' };
}

/** An imported file -> what to write: [layer index, position, parsed binding]. */
export function importLayout(text: string): [number, number, Parsed][] {
  const data = JSON.parse(text) as Partial<LayoutFile>;
  if (!data.layers) throw new Error('This file has no layers.');
  const writes: [number, number, Parsed][] = [];
  LAYERS.forEach((layer, li) => {
    for (const key of keys) {
      const b = data.layers?.[layer]?.[Math.floor(key.position / COLS)]?.[key.position % COLS];
      if (typeof b === 'string') writes.push([li, key.position, parse(b)]);
    }
  });
  return writes;
}
