// Every character a computer set to a language types from one key press, with Shift or with AltGr,
// and the key code that types it. The layout editor offers all of them, not only the ones the keycaps
// print. Keys are ZMK names (src/data/hid.ts), so the table reads by key position, not by what a US
// keyboard prints there.
//
// Sources: the Windows keyboard layouts (KLC files on kbdlayout.info: KBDUS, KBDDA, KBDNO, KBDHU),
// checked on 2026-12-01. A trailing "*" marks an accent key (a dead key): alone it types nothing until
// the next key, and with Space it types itself.
import type { Layout } from './keyboard';

/** [key, plain, Shift, AltGr]; '' where the key types nothing in that state. */
type Row = [key: string, plain: string, shift: string, altgr?: string];

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c): Row => [c, c.toLowerCase(), c]);

const US: Row[] = [
  ['N1', '1', '!'], ['N2', '2', '@'], ['N3', '3', '#'], ['N4', '4', '$'], ['N5', '5', '%'], ['N6', '6', '^'],
  ['N7', '7', '&'], ['N8', '8', '*'], ['N9', '9', '('], ['N0', '0', ')'], ['MINUS', '-', '_'], ['EQUAL', '=', '+'],
  ['LBKT', '[', '{'], ['RBKT', ']', '}'], ['BSLH', '\\', '|'], ['SEMI', ';', ':'], ['SQT', "'", '"'], ['GRAVE', '`', '~'],
  ['COMMA', ',', '<'], ['DOT', '.', '>'], ['FSLH', '/', '?'],
  ...LETTERS,
];

// Danish and Norwegian differ only in the five keys at the end.
const NORDIC: Row[] = [
  ['N1', '1', '!'], ['N2', '2', '"', '@'], ['N3', '3', '#', '£'], ['N4', '4', '¤', '$'], ['N5', '5', '%', '€'], ['N6', '6', '&'],
  ['N7', '7', '/', '{'], ['N8', '8', '(', '['], ['N9', '9', ')', ']'], ['N0', '0', '=', '}'], ['MINUS', '+', '?'],
  ['LBKT', 'å', 'Å'], ['RBKT', '¨*', '^*', '~*'], ['NUHS', "'", '*'], ['FSLH', '-', '_'], ['COMMA', ',', ';'], ['DOT', '.', ':'],
  ...LETTERS.map(([k, a, b]): Row => (k === 'E' ? [k, a, b, '€'] : k === 'M' ? [k, a, b, 'µ'] : [k, a, b])),
];
const DA: Row[] = [
  ...NORDIC,
  ['GRAVE', '½', '§'], ['EQUAL', '´*', '`*', '|'], ['SEMI', 'æ', 'Æ'], ['SQT', 'ø', 'Ø'], ['NUBS', '<', '>', '\\'],
];
const NO: Row[] = [
  ...NORDIC,
  ['GRAVE', '|', '§'], ['EQUAL', '\\', '`*', '´*'], ['SEMI', 'ø', 'Ø'], ['SQT', 'æ', 'Æ'], ['NUBS', '<', '>'],
];

// Hungarian is QWERTZ: the key a US keyboard calls Y types z, and Z types y. The AltGr letters of
// other languages (ä đ ł and their capitals) are left out.
const HU: Row[] = [
  ['GRAVE', '0', '§'], ['N1', '1', "'", '~'], ['N2', '2', '"', 'ˇ*'], ['N3', '3', '+', '^*'], ['N4', '4', '!', '˘*'],
  ['N5', '5', '%', '°*'], ['N6', '6', '/', '˛*'], ['N7', '7', '=', '`'], ['N8', '8', '(', '˙*'], ['N9', '9', ')', '´*'],
  ['N0', 'ö', 'Ö', '˝*'], ['MINUS', 'ü', 'Ü', '¨*'], ['EQUAL', 'ó', 'Ó', '¸*'],
  ['LBKT', 'ő', 'Ő', '÷'], ['RBKT', 'ú', 'Ú', '×'], ['SEMI', 'é', 'É', '$'], ['SQT', 'á', 'Á', 'ß'], ['NUHS', 'ű', 'Ű', '¤'],
  ['NUBS', 'í', 'Í', '<'], ['COMMA', ',', '?', ';'], ['DOT', '.', ':', '>'], ['FSLH', '-', '_', '*'],
  ...LETTERS.map(([k, a, b]): Row => {
    const altgr: Record<string, string> = { Q: '\\', W: '|', U: '€', F: '[', G: ']', Y: '>', X: '#', C: '&', V: '@', B: '{', N: '}', M: '<' };
    if (k === 'Y') return [k, 'z', 'Z'];
    if (k === 'Z') return [k, 'y', 'Y', altgr.Y];
    return [k, a, b, altgr[k] ?? ''];
  }),
];

const TABLES: Record<Layout, Row[]> = { us: US, da: DA, no: NO, hu: HU };

export interface Char {
  /** The character, as the editor shows it. */
  char: string;
  /** "&kp LS(N4)". */
  binding: string;
  /** An accent key: alone it waits for the next key. */
  dead: boolean;
}
/** Every character a computer set to the language types, each once (the plainest key code first). */
export function charset(lang: Layout): Char[] {
  const out = new Map<string, Char>();
  for (const state of [1, 2, 3] as const) {
    for (const row of TABLES[lang]) {
      const cell = row[state] ?? '';
      if (!cell) continue;
      const char = cell.replace(/\*$/, '');
      if (out.has(char)) continue;
      const key = row[0];
      const binding = `&kp ${state === 1 ? key : state === 2 ? `LS(${key})` : `RA(${key})`}`;
      out.set(char, { char, binding, dead: cell.endsWith('*') });
    }
  }
  return [...out.values()];
}
/** Accent keys of the language (they type nothing until the next key). */
export const deadKeys = (lang: Layout) => new Set(charset(lang).filter((c) => c.dead).map((c) => c.char));
