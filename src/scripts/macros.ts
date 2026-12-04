// The layout editor's macros, without the page or the USB connection.
//
// The firmware (zmk_2025, src/behaviors/behavior_mt_macro.c) keeps the macros as keys: the layer
// "Macro storage" holds "&mdata A B" on each of its 84 positions, so 168 numbers, and the eight macros
// follow one another in them, each ended by a 0. A number is one step:
//   a ZMK key number (modifiers << 24 | page << 16 | id), tapped with its modifiers;
//   on the keyboard page, bits 8-15 = 1 presses the key and keeps it down, 2 lets it go;
//   page 0 with bits 12-15 = 1 is a pause of (bits 0-11) x 10 ms.
//
// On the page a macro is one line of text: characters type themselves, and braces hold the rest:
//   {Win+Shift+S}  a shortcut      {Enter}  a key      {pause 0.5}  a pause in seconds
//   {hold Alt}  {let go Alt}  a key kept down across others      {{ and }}  the braces themselves
// The characters are typed the way the keyboard's language makes them (the computer must use the same
// keyboard language), so only the characters of that language's keycaps can be used.
import { choices, specials, modWords } from './editor-model';
import { MOD } from '../data/hid';
import type { Layout as Lang } from '../data/keyboard';

export const SLOTS = 8;
const KEYBOARD = 0x07;
const PRESS = 1;
const RELEASE = 2;

export type Step =
  | { kind: 'tap'; value: number }
  | { kind: 'hold'; value: number }
  | { kind: 'release'; value: number }
  | { kind: 'pause'; ms: number };

const page = (v: number) => (v >>> 16) & 0xff;
const modsOf = (v: number) => v >>> 24;
const withMods = (v: number, mods: number) => ((v & 0xffffff) | ((modsOf(v) | mods) << 24)) >>> 0;

// ---- steps <-> the numbers the keyboard keeps ----
export function encodeStep(s: Step): number {
  if (s.kind === 'pause') return (0x1000 | Math.max(1, Math.min(0xfff, Math.round(s.ms / 10)))) >>> 0;
  if (s.kind === 'tap') return s.value >>> 0;
  return (s.value | ((s.kind === 'hold' ? PRESS : RELEASE) << 8)) >>> 0;
}
export function decodeStep(n: number): Step | null {
  if (n === 0) return null;
  if (page(n) === 0) return ((n >>> 12) & 0xf) === 1 ? { kind: 'pause', ms: (n & 0xfff) * 10 } : null;
  if (page(n) !== KEYBOARD) return { kind: 'tap', value: n >>> 0 };
  const flag = (n >>> 8) & 0xff;
  const value = (n & ~0xff00) >>> 0;
  return flag === PRESS ? { kind: 'hold', value } : flag === RELEASE ? { kind: 'release', value } : { kind: 'tap', value };
}

/** The keyboard's numbers (A0 B0 A1 B1 ...) -> the eight macros. */
export function readMacros(numbers: number[]): Step[][] {
  const out: Step[][] = Array.from({ length: SLOTS }, () => []);
  let slot = 0;
  for (const n of numbers) {
    if (slot >= SLOTS) break;
    if (n === 0) { slot++; continue; }
    const s = decodeStep(n);
    if (s) out[slot].push(s);
  }
  return out;
}
/** The eight macros -> the keyboard's numbers, `capacity` long; null when they do not fit. */
export function writeMacros(macros: Step[][], capacity: number): number[] | null {
  const flat: number[] = [];
  for (const m of macros) { for (const s of m) flat.push(encodeStep(s)); flat.push(0); }
  if (flat.length > capacity) return null;
  while (flat.length < capacity) flat.push(0);
  return flat;
}
/** Steps a macro may use in all: every macro needs one number for its end. */
export const room = (capacity: number) => capacity - SLOTS;

// ---- characters and key names in a language ----
const LETTER = (c: string) => c !== 'µ' && c.toLowerCase() !== c.toUpperCase(); // µ: a sign, no capital
const SHIFT = MOD.LS << 24;
function charMap(lang: Lang) {
  const map = new Map<string, number>();
  const put = (c: string, v: number) => { if (!map.has(c)) map.set(c, v >>> 0); };
  for (const c of choices(lang)) {
    if ([...c.label].length !== 1) continue;
    if (LETTER(c.label)) {
      const plain = (c.value & ~SHIFT) >>> 0;
      put(c.label.toLowerCase(), plain);
      put(c.label.toUpperCase(), (plain | SHIFT) >>> 0);
    } else put(c.label, c.value);
  }
  const space = specials.find((s) => s.label === 'Space');
  if (space) put(' ', space.value);
  return map;
}
const MOD_WORDS: Record<string, number> = {
  ctrl: MOD.LC, control: MOD.LC, shift: MOD.LS, alt: MOD.LA, option: MOD.LA, altgr: MOD.RA,
  win: MOD.LG, windows: MOD.LG, cmd: MOD.LG, command: MOD.LG, super: MOD.LG, meta: MOD.LG,
  opt: MOD.LA, 'right option': MOD.RA, 'right opt': MOD.RA,
};
/** The modifiers in the order a shortcut names them, with the chosen computer's words ("Win" or "Cmd"). */
const modNames = (): [number, string][] => {
  const w = modWords();
  return [[MOD.LC, w.LC], [MOD.LA, w.LA], [MOD.RA, w.RA], [MOD.LG, w.LG], [MOD.LS, w.LS]];
};
/** A modifier on its own as a key ("Alt" in {hold Alt}): its key, by modifier bit. */
const MOD_KEY: Record<number, string> = { [MOD.LC]: '&kp LCTRL', [MOD.LS]: '&kp LSHFT', [MOD.LA]: '&kp LALT', [MOD.RA]: '&kp RALT', [MOD.LG]: '&kp LGUI' };

function keyNamed(lang: Lang, name: string): number | null {
  const n = name.trim();
  const lower = n.toLowerCase();
  const sp = specials.find((s) => s.label.toLowerCase() === lower || s.label.split(' / ').some((x) => x.toLowerCase() === lower));
  if (sp) return sp.value;
  const word = Object.keys(MOD_WORDS).find((w) => w === lower);
  if (word) return specials.find((s) => s.binding === MOD_KEY[MOD_WORDS[word]])?.value ?? null;
  if ([...n].length === 1) return charMap(lang).get(LETTER(n) ? n.toLowerCase() : n) ?? null;
  return null;
}

// ---- the line of text <-> steps ----
export interface Parsed {
  steps: Step[];
  /** Pieces that could not be understood, as written. */
  bad: string[];
}
export function parseLine(lang: Lang, line: string): Parsed {
  const chars = charMap(lang);
  const steps: Step[] = [];
  const bad: string[] = [];
  for (let i = 0; i < line.length; ) {
    const two = line.slice(i, i + 2);
    if (two === '{{' || two === '}}') { addChar(two[0]); i += 2; continue; }
    if (line[i] === '{') {
      const end = line.indexOf('}', i);
      if (end < 0) { bad.push(line.slice(i)); break; }
      token(line.slice(i + 1, end));
      i = end + 1;
      continue;
    }
    const c = String.fromCodePoint(line.codePointAt(i)!);
    addChar(c);
    i += c.length;
  }
  return { steps, bad };

  function addChar(c: string) {
    const v = chars.get(c);
    if (v === undefined) bad.push(c);
    else steps.push({ kind: 'tap', value: v });
  }
  function token(t: string) {
    const text = t.trim();
    const pause = text.match(/^pause\s+(\d+(?:[.,]\d+)?)\s*(ms|s)?$/i);
    if (pause) {
      const n = Number(pause[1].replace(',', '.'));
      const ms = pause[2]?.toLowerCase() === 'ms' ? n : n * 1000;
      if (ms > 0 && ms <= 40950) { steps.push({ kind: 'pause', ms }); return; }
      bad.push(`{${t}}`); return;
    }
    const held = text.match(/^(hold|let go|release)\s+(.+)$/i);
    if (held) {
      const v = keyNamed(lang, held[2]);
      if (v === null || page(v) !== KEYBOARD) { bad.push(`{${t}}`); return; }
      steps.push({ kind: held[1].toLowerCase() === 'hold' ? 'hold' : 'release', value: v });
      return;
    }
    // "Win+Shift+S", "Ctrl+C", "Enter"; a lone "+" is the plus key
    const parts = text === '+' ? ['+'] : text.split(/\s*\+\s*/).map((p, k, all) => (p === '' && k === all.length - 1 ? '+' : p)).filter((p) => p !== '');
    let mods = 0;
    for (const p of parts.slice(0, -1)) {
      const m = MOD_WORDS[p.toLowerCase()];
      if (m === undefined) { bad.push(`{${t}}`); return; }
      mods |= m;
    }
    const v = parts.length ? keyNamed(lang, parts[parts.length - 1]) : null;
    if (v === null) { bad.push(`{${t}}`); return; }
    steps.push({ kind: 'tap', value: withMods(v, mods) });
  }
}

/** Steps back to a line of text (for a macro read from the keyboard). */
export function formatLine(lang: Lang, steps: Step[]): string {
  const back = new Map<number, string>();
  for (const [c, v] of charMap(lang)) if (!back.has(v)) back.set(v, c);
  return steps.map((s) => {
    if (s.kind === 'pause') return `{pause ${+(s.ms / 1000).toFixed(2)}}`;
    if (s.kind !== 'tap') return `{${s.kind === 'hold' ? 'hold' : 'let go'} ${keyWords(lang, s.value, back)}}`;
    const c = back.get(s.value);
    if (c !== undefined) return c === '{' || c === '}' ? c + c : c;
    return `{${keyWords(lang, s.value, back)}}`;
  }).join('');
}
function backMap(lang: Lang) {
  const back = new Map<number, string>();
  for (const [c, v] of charMap(lang)) if (!back.has(v)) back.set(v, c);
  return back;
}
function keyWords(lang: Lang, value: number, back = backMap(lang)): string {
  const plain = (value & 0xffffff) >>> 0;
  const mods = modsOf(value);
  const names = modNames();
  const words = names.filter(([bit]) => mods & bit).map(([, w]) => w);
  const sp = specials.find((s) => s.value === plain);
  const modBit = sp && Object.entries(MOD_KEY).find(([, binding]) => binding === sp.binding)?.[0];
  const modKey = modBit ? names.find(([bit]) => bit === Number(modBit))?.[1] : undefined;
  let key = modKey ?? sp?.label.split(' / ')[0];
  if (!key) {
    const c = back.get(plain) ?? back.get(withMods(plain, mods & MOD.LS));
    key = c ? (LETTER(c) ? c.toUpperCase() : c) : `key ${plain.toString(16)}`;
  }
  return [...words, key].join('+');
}

/** Chips for the preview: what each step does, in words. */
export function stepWords(lang: Lang, s: Step): string {
  if (s.kind === 'pause') return `pause ${+(s.ms / 1000).toFixed(2)} s`;
  const k = keyWords(lang, s.value);
  return s.kind === 'hold' ? `hold ${k}` : s.kind === 'release' ? `let go ${k}` : k;
}
/** The pieces of a macro for the preview: runs of typed characters, and every other step on its own. */
export function previewPieces(lang: Lang, steps: Step[]): { text: string; kind: 'chars' | 'key' | 'pause' | 'hold' }[] {
  const back = new Map<number, string>();
  for (const [c, v] of charMap(lang)) if (!back.has(v)) back.set(v, c);
  const out: { text: string; kind: 'chars' | 'key' | 'pause' | 'hold' }[] = [];
  for (const s of steps) {
    const c = s.kind === 'tap' ? back.get(s.value) : undefined;
    if (c !== undefined && c !== ' ' || (c === ' ' && out.at(-1)?.kind === 'chars')) {
      if (out.at(-1)?.kind === 'chars') out.at(-1)!.text += c; else out.push({ text: c!, kind: 'chars' });
      continue;
    }
    out.push({ text: stepWords(lang, s), kind: s.kind === 'pause' ? 'pause' : s.kind === 'tap' ? 'key' : 'hold' });
  }
  return out;
}
