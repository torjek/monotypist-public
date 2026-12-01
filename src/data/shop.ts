// The shop's options, the order code built from them, and the two switches for launch.
//
// Launch: set `paymentLink` to the Stripe Payment Link. Until
// then the shop's button is "Join the waitlist" and carries the choice into the home page's form.
// Both stay null until the owner says so (see honlap/HANDOFF.md, T3).

import { HIDDEN_LANGS } from './keyboard';

/** The Stripe Payment Link (https://buy.stripe.com/...). Public by design; never a secret key. */
// LOCAL TEST ONLY (2026-11-20): Stripe test-mode link, redirects to localhost. Do not commit.
export const paymentLink: string | null = 'https://buy.stripe.com/test_dRmeVfgIv8kS0yNdWt2oE00';
/** The price in each currency the shop shows (decided 2026-11-23). No VAT: the business is under the
 *  Danish 50,000 kr. VAT threshold and not registered, so the price is the whole price, before shipping. */
export const prices: { amount: number; currency: string }[] = [
  { amount: 269, currency: 'EUR' },
  { amount: 299, currency: 'USD' },
];

/** Keyboards that can be built from the parts on hand. The Stripe Payment Link's payment limit is set to
 *  this number; once it is reached, set `paymentLink` back to null and the shop is a waitlist again. */
export const firstBatch = 6;

/** What a buyer pays for shipping, per PostNord zone: PostNord's cash-customer price for a parcel up to
 *  1 kg (price sheet "Postpakker og værdiforsendelser til udland", 4 May 2026, honlap/other_files/),
 *  turned into EUR at 7.46 kr. and USD at 6.50 kr. and rounded up. Postage abroad carries no Danish VAT.
 *  The USA line adds PostNord's 60 kr. customs fee and the US import duty on the 299 USD (15%, 45 USD),
 *  which PostNord bills to the sender since it resumed US parcels "duties paid" (Oct 2025).
 *  Each line is one shipping option on the Stripe Payment Link; the site itself shows no shipping price
 *  ("calculated at checkout", the user's choice 2026-11-23). Denmark: PostNord's domestic sheet, home
 *  delivery up to 1 kg, 60 kr. Mexico is not shipped to yet. GLS is cheaper to most of the EU (125-205 kr.
 *  from a ParcelShop), see IMPLEMENTATION_PLAN.md. */
export const shipping: { zone: string; places: string; eur: number; usd: number; kr: number }[] = [
  { zone: 'Denmark', places: 'Denmark', eur: 9, usd: 10, kr: 60 },
  { zone: 'Europe 1', places: 'the EU and the UK', eur: 29, usd: 33, kr: 214 },
  { zone: 'Europe 2', places: 'Norway, Switzerland and Iceland', eur: 36, usd: 42, kr: 267 },
  { zone: 'Canada', places: 'Canada', eur: 42, usd: 48, kr: 311 },
  { zone: 'USA', places: 'the USA', eur: 89, usd: 103, kr: 371 },
];

/** Time from order to hand-over to PostNord. */
export const leadTime = 'two weeks';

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
export const options: Option[] = (<Option[]>[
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
      // One layout for Danish and Norwegian: the same three letters, æ ø å.
      { form: 'Danish/Norwegian', label: 'Danish/Norwegian', code: 'DA', lang: 'da' },
      { form: 'Hungarian', label: 'Hungarian', code: 'HU', lang: 'hu' }, // left out while HIDDEN_LANGS holds it (keyboard.ts)
      // Languages that need at most three letters beyond English (German four, with ß): no legends or
      // firmware yet, so they are waitlist only, and the drawing keeps the English legends.
      { form: 'Swedish', label: 'Swedish', code: 'SV', note: 'Waitlist', soon: true },
      { form: 'Finnish', label: 'Finnish', code: 'FI', note: 'Waitlist', soon: true },
      { form: 'German', label: 'German', code: 'DE', note: 'Waitlist', soon: true },
      { form: 'Spanish', label: 'Spanish', code: 'ES', note: 'Waitlist', soon: true },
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
]).map((o) => ({ ...o, values: o.values.filter((v) => !v.lang || !HIDDEN_LANGS.includes(v.lang)) }));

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
