// The shop's options, the order code built from them, and the two switches for launch.
//
// Launch: set `paymentLink` to the Stripe Payment Link and `price` to the price and currency. Until
// then the shop's button is "Join the waitlist" and carries the choice into the home page's form.
// Both stay null until the owner says so (see honlap/HANDOFF.md, T3).

/** The Stripe Payment Link (https://buy.stripe.com/...). Public by design; never a secret key. */
export const paymentLink: string | null = null;
/** Shown only when set. The currency is not decided yet, so nothing is printed. */
export const price: { amount: number; currency: string } | null = null;

export interface Value {
  /** The value the home page's waitlist form uses for this choice (its <select> option). */
  form: string;
  label: string;
  /** This choice's part of the order code. */
  code: string;
  /** Shown beside the label. */
  note?: string;
  /** Not for sale yet: choosing it leads to the waitlist even after launch. */
  soon?: boolean;
  /** Housing only: the drawing's colour. Language only: the drawing's legends. */
  housing?: 'black' | 'pink';
  lang?: 'us' | 'da' | 'hu';
}

export interface Option {
  /** The name of the waitlist form's <select>, and the query parameter that fills it. */
  id: 'hand' | 'housing' | 'keycaps' | 'legends' | 'switches';
  name: string;
  values: Value[];
}

// In the order the shop shows them.
export const options: Option[] = [
  {
    id: 'hand',
    name: 'Hand',
    values: [
      { form: 'left', label: 'Left', code: 'L' },
      { form: 'right', label: 'Right', code: 'R', note: 'Waitlist', soon: true },
    ],
  },
  {
    id: 'housing',
    name: 'Housing',
    values: [
      { form: 'black', label: 'Black', code: 'BLK', housing: 'black' },
      { form: 'pink', label: 'Light pink', code: 'PNK', housing: 'pink' },
    ],
  },
  {
    id: 'keycaps',
    name: 'Keycaps',
    values: [
      { form: 'detailed', label: 'Detailed', code: 'DET', note: 'Every character printed' },
      { form: 'minimal', label: 'Minimal', code: 'MIN', note: 'Letters only' },
    ],
  },
  {
    id: 'legends',
    name: 'Language',
    values: [
      { form: 'English', label: 'English', code: 'EN', lang: 'us' },
      { form: 'Danish', label: 'Danish', code: 'DA', lang: 'da' },
      { form: 'Hungarian', label: 'Hungarian', code: 'HU', lang: 'hu' },
    ],
  },
  {
    id: 'switches',
    name: 'Switches',
    values: [
      { form: 'NuPhy tactile', label: 'NuPhy tactile', code: 'TAC' },
      { form: 'NuPhy linear', label: 'NuPhy linear', code: 'LIN' },
    ],
  },
];

export type Choice = Record<Option['id'], string>; // option id -> the chosen value's `form`

export const firstChoice = (): Choice =>
  Object.fromEntries(options.map((o) => [o.id, o.values[0].form])) as Choice;

export const valueOf = (choice: Choice, id: Option['id']): Value =>
  options.find((o) => o.id === id)!.values.find((v) => v.form === choice[id]) ?? options.find((o) => o.id === id)!.values[0];

/**
 * MT1-<hand>-<language>-<switch>-<keycaps>-<colour>, for example MT1-L-HU-TAC-DET-BLK. Letters,
 * digits and dashes only, so it passes unchanged as Stripe's client_reference_id.
 */
export const orderCode = (choice: Choice) =>
  ['MT1', ...(['hand', 'legends', 'switches', 'keycaps', 'housing'] as const).map((id) => valueOf(choice, id).code)].join('-');

/** True when the choice can be bought now (after launch); otherwise it goes to the waitlist. */
export const canBuy = (choice: Choice) => !!paymentLink && !options.some((o) => valueOf(choice, o.id).soon);

/** The home page's waitlist form with this choice filled in. */
export const waitlistUrl = (choice: Choice) => `/?${new URLSearchParams(choice).toString()}#order`;

/** What the shop saves in the browser before the buyer leaves for Stripe; /thanks/ reads it. */
export const ORDER_KEY = 'monotypist.order';
export interface SavedOrder {
  code: string;
  choice: Choice;
  time: number;
}
