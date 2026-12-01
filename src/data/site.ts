// One place for the words and links the header and footer share.
// Links that start with "#" are sections of the home page; on other pages they get a "/" in front.
import { langCount } from './keyboard';

export interface NavLink {
  href: string;
  label: string;
}

export interface MenuCard extends NavLink {
  line: string;
  image: string;
  alt: string;
}

// The one main action. The same words in the nav, the hero, the close, the phone bar and the form button.
export const mainAction: NavLink = { href: '#order', label: 'Join the waitlist' };

// The course and the speed test take keys as a plugged-in MonoTypist sends them. Set this to true to
// bring back the "Your keyboard" choice, where an ordinary keyboard stands in (keys counted by their
// place: the five keys from Q, A and Z, with Space, Enter and Delete as thumb keys).
export const offerStandin = false;

// Picture cards in the panel that opens under "Keyboard".
export const keyboardMenu: MenuCard[] = [
  {
    href: '#layout',
    label: 'How it types',
    line: 'Hold Space for the other half of the alphabet',
    image: '/img/product/detail-legends-800.webp',
    alt: 'Detailed keycaps close up, each with a black and a blue letter',
  },
  {
    href: '#controls',
    label: 'Controls',
    line: 'Knob, five-way switch and touchpad',
    image: '/img/product/nav-controls.webp',
    alt: 'The five-way switch and the touchpad beside the keys',
  },
  {
    href: '#options',
    label: 'Options',
    line: `Two colours, two keycap sets, ${langCount()} languages`,
    image: '/img/product/nav-options.webp',
    alt: 'Light pink housing with Minimal keycaps',
  },
];

// Picture cards in the panel that opens under "For owners": what someone with a MonoTypist uses.
export const ownersMenu: MenuCard[] = [
  {
    href: '/learn/',
    label: 'Typing course',
    line: 'One new character per level',
    image: '/img/practice/learn-520.webp',
    alt: 'The typing course: the letters to type and the characters still to learn',
  },
  {
    href: '/test/',
    label: 'Speed test',
    line: 'Words per minute, with a chart of your tries',
    image: '/img/practice/test-520.webp',
    alt: 'The speed test: a run of common words to type',
  },
  {
    href: '/editor/',
    label: 'Layout editor',
    line: 'Change what any key does, over USB',
    image: '/img/practice/editor-520.webp',
    alt: 'The layout editor: the keyboard drawing beside the button that connects the keyboard',
  },
  {
    href: '/firmware/',
    label: 'Firmware',
    line: 'The files to copy onto the keyboard',
    image: '/img/product/reset-context.webp',
    alt: 'MonoTypist from the front left, with the reset button in its right side wall',
  },
];

// The nav, in order: the keyboard for those who do not know it yet, the tools for those who have one, the
// questions. An item with cards opens a panel of them.
export const mainNav: (NavLink & { menu?: MenuCard[] })[] = [
  { href: '#layout', label: 'Keyboard', menu: keyboardMenu },
  { href: '#practice', label: 'For owners', menu: ownersMenu },
  { href: '#questions', label: 'Questions' },
];

// Two footer columns of four links: on a phone they stand side by side and the footer stays one screen.
export const footerNav: { title: string; links: NavLink[] }[] = [
  {
    title: 'Keyboard',
    links: [
      { href: '#layout', label: 'How it types' },
      { href: '#controls', label: 'Controls' },
      { href: '#options', label: 'Options' },
      { href: '#questions', label: 'Questions' },
    ],
  },
  {
    title: 'For owners',
    links: [
      { href: '/learn/', label: 'Typing course' },
      { href: '/test/', label: 'Speed test' },
      { href: '/editor/', label: 'Layout editor' },
      { href: '/firmware/', label: 'Firmware' },
    ],
  },
];

// The small row at the foot of every page.
export const legalNav: NavLink[] = [
  { href: '/legal/privacy/', label: 'Privacy' },
  { href: '/legal/terms/', label: 'Terms' },
  { href: '/legal/returns/', label: 'Returns' },
  { href: '/legal/company/', label: 'Company' },
];

/** Turns a home-page section link into one that works from any page. */
export function link(href: string, home: boolean): string {
  return href.startsWith('#') && !home ? `/${href}` : href;
}
