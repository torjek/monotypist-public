// The MonoTypist layout as data: where every key sits and what it types on each layer.
// One source for every drawing of the keyboard on the site: the home page tour, the shop preview,
// the course, the speed test and later the editor. The legends come from the firmware repository's
// layout files (zmk_2025/layout, the same files the keymaps are generated from), copied into
// ./layout by a sync script (kept outside this repository); the positions of the drawing are below.

import layoutKeyboard from './layout/keyboard.json';
import layoutUs from './layout/us.json';
import layoutDa from './layout/da.json';
import layoutHu from './layout/hu.json';

export type Lang = 'us' | 'da' | 'hu';
export type Slot = 'base' | 'blue' | 'red' | 'orange';

// Keycap sets the site does not offer for now. Their layout files, word lists and firmware stay; the
// shop, the home page, the tour, the course, the speed test and the layout editor leave them out.
// Hungarian was switched off on 2026-12-01; empty the list to offer it again.
export const HIDDEN_LANGS: Lang[] = ['hu'];

const allLangs: { id: Lang; name: string }[] = [
  { id: 'us', name: 'English' },
  { id: 'da', name: 'Danish/Norwegian' }, // one keycap set for both: the same letters (æ ø å)
  { id: 'hu', name: 'Hungarian' },
];
export const langs = allLangs.filter((l) => !HIDDEN_LANGS.includes(l.id));

/** "English or Danish/Norwegian", "English, Danish/Norwegian or Hungarian": the keycap sets on offer. */
export const langNames = () => {
  const n = langs.map((l) => l.name);
  return n.length < 3 ? n.join(' or ') : `${n.slice(0, -1).join(', ')} or ${n[n.length - 1]}`;
};
/** The number of keycap sets on offer, in words ("two"). */
export const langCount = () => ['no', 'one', 'two', 'three', 'four', 'five', 'six'][langs.length] ?? String(langs.length);

// The languages the keyboard can type, for the layout editor: the keycap sets above, with Danish and
// Norwegian apart. They share the keycaps, but a Norwegian computer reads a few keys differently (Æ and
// Ø swapped; \, | and ´ on other keys), so the keyboard sends other key codes for the same legends.
export type Layout = Lang | 'no';
export const layouts: { id: Layout; name: string; keycaps: Lang }[] = ([
  { id: 'us', name: 'English', keycaps: 'us' },
  { id: 'da', name: 'Danish', keycaps: 'da' },
  { id: 'no', name: 'Norwegian', keycaps: 'da' },
  { id: 'hu', name: 'Hungarian', keycaps: 'hu' },
] as { id: Layout; name: string; keycaps: Lang }[]).filter((l) => !HIDDEN_LANGS.includes(l.keycaps));
export const keycapsOf = (l: Layout): Lang => layouts.find((x) => x.id === l)?.keycaps ?? 'us';

// Which thumb key, held, turns on which layer. The layer is named after the colour of its legends.
export const thumbLayer = { space: 'blue', enter: 'red', delete: 'orange' } as const;

// Key positions in key units (1 = the pitch from one key to the next), from the circuit board.
// The first 24 are the block of 4 rows by 6 columns, row by row from the top left.
export const blockKeys = [
  { x: 0.0, y: 0.472 }, { x: 0.997, y: 0.394 }, { x: 1.995, y: 0.184 }, { x: 2.992, y: 0.0 }, { x: 3.99, y: 0.341 }, { x: 4.987, y: 0.525 },
  { x: 0.0, y: 1.47 }, { x: 0.997, y: 1.391 }, { x: 1.995, y: 1.181 }, { x: 2.992, y: 0.998 }, { x: 3.99, y: 1.339 }, { x: 4.987, y: 1.522 },
  { x: 0.0, y: 2.467 }, { x: 0.997, y: 2.388 }, { x: 1.995, y: 2.178 }, { x: 2.992, y: 1.995 }, { x: 3.99, y: 2.336 }, { x: 4.987, y: 2.52 },
  { x: 0.0, y: 3.465 }, { x: 0.997, y: 3.386 }, { x: 1.995, y: 3.176 }, { x: 2.992, y: 2.992 }, { x: 3.99, y: 3.349 }, { x: 4.987, y: 3.532 },
];

// The keys below the block. The three thumb keys are turned by 22 degrees round their own centres
// (rx, ry); Enter and Delete are one and a quarter keys tall.
export const lowerKeys = [
  { id: 'ctrl', label: 'CTRL', x: 0.289, y: 4.462 },
  { id: 'alt', label: 'ALT', x: 1.286, y: 4.462 },
  { id: 'enter', x: 4.166, y: 4.488, h: 1.25, r: 22, rx: 4.619, ry: 5.066 },
  { id: 'space', x: 5.131, y: 4.884, r: 22, rx: 5.584, ry: 5.338 },
  { id: 'delete', x: 6.008, y: 5.25, h: 1.25, r: 22, rx: 6.461, ry: 5.828 },
];

// Everything below is taken from the housing's CAD model
// (honlap/other_files/case_multicolor_touchpad_outline_simple_led.step), lined up with the key
// positions above through the switch cut-outs (19.05 mm = 1 key unit; the block's 24 cut-outs land
// within 0.013 units of the positions above).
//
// The top face of the housing, corner by corner. The housing below it stands 2 mm (0.105 units)
// further out on every side; the drawing gives the outline a border of that width.
export const housing = {
  points: [
    [8.242, 3.566], [8.242, -0.284], [3.045, -0.284], [-0.288, 0.231], [-0.288, 4.336],
    [0.092, 5.658], [3.647, 5.658], [6.87, 6.961],
  ],
  rim: 0.105,
};
// The knob beside ALT; the 5-way switch, a cross turned like the thumb keys; the touchpad right of
// the block, with cut corners; the status light's window above it. x and y of the knob and the
// switch are their centres.
export const knob = { x: 2.779, y: 4.854, r: 0.4 };
export const fiveWay = { x: 6.483, y: 4.528, arm: 0.3, r: 22 };
export const touchpad = { x: 6.023, y: 1.539, w: 2.152, h: 2.309, cut: 0.184 };
export const light = { x: 6.805, y: 1.394, w: 0.589, h: 0.105 };

// What is printed in the top left corner of a key that types no character there:
// a symbol on the four keys of the first column, M1 to M5 on the macro keys.
export const caps: Record<number, { icon?: 'esc' | 'tab' | 'backspace' | 'shift'; label?: string }> = {
  0: { icon: 'esc' }, 1: { label: 'M1' }, 2: { label: 'M2' }, 3: { label: 'M3' }, 4: { label: 'M4' }, 5: { label: 'M5' },
  6: { icon: 'tab' }, 12: { icon: 'backspace' }, 18: { icon: 'shift' },
};

// What each block key types on each layer, as printed on the Detailed keycaps of each language. The
// source is the firmware repository's layout files (zmk_2025/layout), copied into ./layout by
// a sync script; there a key is named by its matrix position (row * 14 + column), here by its
// place in the block (row * 6 + column).
const files: Record<Lang, { legends: Record<Slot, Record<string, string>> }> = { us: layoutUs, da: layoutDa, hu: layoutHu };
const blockPosition = layoutKeyboard.block.map((b) => b.position); // k0..k23 -> matrix position

// legends[language][layer][key 0..23]: the character a block key types, '' where it types none.
export const legends = Object.fromEntries(
  allLangs.map(({ id }) => [
    id,
    Object.fromEntries((['base', 'blue', 'red', 'orange'] as Slot[]).map((slot) => [slot, blockPosition.map((p) => files[id].legends[slot][p] ?? '')])),
  ]),
) as Record<Lang, Record<Slot, string[]>>;

// Where a character sits: the block key that types it and the layer it is on (the first layer
// that has it, in the order the keycaps are read). Letters match in either case.
const SLOTS: Slot[] = ['base', 'blue', 'red', 'orange'];
export function keyFor(lang: Lang, c: string): { k: number; slot: Slot } | null {
  if (!c || c === ' ') return null;
  const want = c.toUpperCase();
  for (const slot of SLOTS) {
    const k = legends[lang][slot].indexOf(want);
    if (k >= 0) return { k, slot };
  }
  return null;
}

// The thumb key that turns a layer on, or null for the base layer.
export const thumbFor = (slot: Slot) =>
  (Object.keys(thumbLayer) as (keyof typeof thumbLayer)[]).find((id) => thumbLayer[id] === slot) ?? null;
