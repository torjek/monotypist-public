// ZMK key codes as numbers, the way ZMK Studio sends and receives the parameter of a Key Press ("&kp")
// binding: (modifiers << 24) | (usage page << 16) | usage id. The names and values follow ZMK's
// dt-bindings/zmk/keys.h and modifiers.h (MIT); only the names the MonoTypist layouts use, plus the
// usual aliases, are listed.

const KEYBOARD = 0x07;
const CONSUMER = 0x0c;
export const MOD = { LC: 0x01, LS: 0x02, LA: 0x04, LG: 0x08, RC: 0x10, RS: 0x20, RA: 0x40, RG: 0x80 } as const;

const usage = (page: number, id: number) => (page << 16) | id;
const kb = (id: number) => usage(KEYBOARD, id);
const shifted = (id: number) => (MOD.LS << 24) | kb(id);

const BASE: Record<string, number> = {};
'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((c, i) => (BASE[c] = kb(0x04 + i)));
'123456789'.split('').forEach((d, i) => (BASE[`N${d}`] = kb(0x1e + i)));
BASE.N0 = kb(0x27);
'123456789'.split('').forEach((d, i) => (BASE[`KP_N${d}`] = kb(0x59 + i)));
BASE.KP_N0 = kb(0x62);
Object.assign(BASE, {
  ENTER: kb(0x28), ESC: kb(0x29), BSPC: kb(0x2a), TAB: kb(0x2b), SPACE: kb(0x2c), MINUS: kb(0x2d), EQUAL: kb(0x2e),
  LBKT: kb(0x2f), RBKT: kb(0x30), BSLH: kb(0x31), NUHS: kb(0x32), SEMI: kb(0x33), SQT: kb(0x34), GRAVE: kb(0x35),
  COMMA: kb(0x36), DOT: kb(0x37), FSLH: kb(0x38), NUBS: kb(0x64),
  CAPS: kb(0x39), PSCRN: kb(0x46), INS: kb(0x49), HOME: kb(0x4a), PG_UP: kb(0x4b), DEL: kb(0x4c), END: kb(0x4d),
  PG_DN: kb(0x4e), RIGHT: kb(0x4f), LEFT: kb(0x50), DOWN: kb(0x51), UP: kb(0x52),
  LCTRL: kb(0xe0), LSHFT: kb(0xe1), LALT: kb(0xe2), LGUI: kb(0xe3), RCTRL: kb(0xe4), RSHFT: kb(0xe5), RALT: kb(0xe6), RGUI: kb(0xe7),
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, kb(0x3a + i)])),
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 13}`, kb(0x68 + i)])), // F13-F24: no keyboard has them, so programs on the computer can use them as triggers
  C_AL_CALC: usage(CONSUMER, 0x192), C_VOL_UP: usage(CONSUMER, 0xe9), C_VOL_DN: usage(CONSUMER, 0xea), C_MUTE: usage(CONSUMER, 0xe2),
  C_PP: usage(CONSUMER, 0xcd), C_NEXT: usage(CONSUMER, 0xb5), C_PREV: usage(CONSUMER, 0xb6),
  // Characters that are a shifted key on a US keyboard (keys.h defines them with LS()).
  EXCL: shifted(0x1e), AT: shifted(0x1f), HASH: shifted(0x20), DLLR: shifted(0x21), PRCNT: shifted(0x22),
  CARET: shifted(0x23), AMPS: shifted(0x24), STAR: shifted(0x25), LPAR: shifted(0x26), RPAR: shifted(0x27),
  UNDER: shifted(0x2d), PLUS: shifted(0x2e), LBRC: shifted(0x2f), RBRC: shifted(0x30), PIPE: shifted(0x31),
  COLON: shifted(0x33), DQT: shifted(0x34), TILDE: shifted(0x35), LT: shifted(0x36), GT: shifted(0x37), QMARK: shifted(0x38),
});
const ALIAS: Record<string, string> = {
  SLASH: 'FSLH', BACKSLASH: 'BSLH', LEFT_BRACKET: 'LBKT', RIGHT_BRACKET: 'RBKT', SEMICOLON: 'SEMI', SCLN: 'SEMI',
  APOSTROPHE: 'SQT', SINGLE_QUOTE: 'SQT', PERIOD: 'DOT', DOUBLE_QUOTES: 'DQT', PERCENT: 'PRCNT', NON_US_BACKSLASH: 'NUBS',
  NON_US_HASH: 'NUHS', ESCAPE: 'ESC', BACKSPACE: 'BSPC', EXCLAMATION: 'EXCL', ASTERISK: 'STAR', QUESTION: 'QMARK',
  CAPSLOCK: 'CAPS', DELETE: 'DEL', INSERT: 'INS', PAGE_UP: 'PG_UP', PAGE_DOWN: 'PG_DN', RET: 'ENTER', RETURN: 'ENTER',
  LCTL: 'LCTRL', LEFT_CONTROL: 'LCTRL', LEFT_SHIFT: 'LSHFT', LEFT_ALT: 'LALT', LEFT_GUI: 'LGUI', LCMD: 'LGUI', LWIN: 'LGUI',
  RCTL: 'RCTRL', RIGHT_SHIFT: 'RSHFT', RIGHT_ALT: 'RALT', RIGHT_GUI: 'RGUI', DOWN_ARROW: 'DOWN', UP_ARROW: 'UP',
  LEFT_ARROW: 'LEFT', RIGHT_ARROW: 'RIGHT', PRINTSCREEN: 'PSCRN',
};

/** Keys that type no character, with the words the editor shows for them. */
export const SPECIAL: [name: string, label: string][] = [
  ['ENTER', 'Enter'], ['ESC', 'Esc'], ['TAB', 'Tab'], ['BSPC', 'Backspace'], ['DEL', 'Delete'], ['SPACE', 'Space'], ['CAPS', 'Caps Lock'],
  ['UP', 'Up'], ['DOWN', 'Down'], ['LEFT', 'Left'], ['RIGHT', 'Right'], ['HOME', 'Home'], ['END', 'End'], ['PG_UP', 'Page Up'], ['PG_DN', 'Page Down'], ['INS', 'Insert'],
  ['LSHFT', 'Shift'], ['LCTRL', 'Ctrl'], ['LALT', 'Alt'], ['LGUI', 'Win / Cmd'], ['RALT', 'AltGr'], ['RSHFT', 'Right Shift'], ['RCTRL', 'Right Ctrl'], ['RGUI', 'Right Win / Cmd'],
  ...Array.from({ length: 24 }, (_, i) => [`F${i + 1}`, `F${i + 1}`] as [string, string]),
  ['PSCRN', 'Print Screen'], ['C_VOL_UP', 'Volume up'], ['C_VOL_DN', 'Volume down'], ['C_MUTE', 'Mute'], ['C_PP', 'Play / Pause'],
  ['C_NEXT', 'Next track'], ['C_PREV', 'Previous track'], ['C_AL_CALC', 'Calculator'],
];

/** "RA(LS(N7))" -> the number Studio uses; null when a name is not in the table. */
export function keyValue(expr: string): number | null {
  const m = expr.trim().match(/^(L[CSAG]|R[CSAG])\((.*)\)$/);
  if (m) {
    const inner = keyValue(m[2]);
    return inner === null ? null : (inner | (MOD[m[1] as keyof typeof MOD] << 24)) >>> 0;
  }
  const name = ALIAS[expr.trim()] ?? expr.trim();
  return name in BASE ? BASE[name] : null;
}

/** "&kp RA(SLASH)" -> its number; null for anything that is not a plain Key Press of a known key. */
export function kpValue(binding: string): number | null {
  const m = binding.match(/^&kp (.+)$/);
  return m ? keyValue(m[1]) : null;
}

const NAME = new Map<number, string>();
for (const [n, v] of Object.entries(BASE)) if (!NAME.has(v)) NAME.set(v, n);
/** A number back to a short name ("RA(SLASH)"), for keys no legend describes. */
export function keyName(value: number): string {
  let mods = value >>> 24;
  let name = NAME.get(value & 0xffffff) ?? `0x${(value & 0xffffff).toString(16)}`;
  for (const [m, bit] of Object.entries(MOD).reverse()) if (mods & bit) { name = `${m}(${name})`; mods &= ~bit; }
  return name;
}
