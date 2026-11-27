// The script side of src/components/Tool.astro: the choices the course and the speed test share
// (language, keyboard, the drawing shown or hidden), the drawing, the box that takes the keys, the cursor
// and the line in the head that sums up the settings.
import { thumbLayer, keyFor, thumbFor, langs, type Lang } from '../data/keyboard';
import { board, type Picture } from './board';
import { loadPrefs, savePrefs, choose, onChoice, backToTyping, type Prefs } from './prefs';
import type { Mode } from './typer';

/**
 * `changed` is called when the language or the keyboard changes; `extra` gives the page's own words
 * for the summary in the head (such as "25 words").
 */
export function tool(changed: (what: 'lang' | 'kb') => void, extra: (p: Prefs) => string[] = () => []) {
  const frame = document.querySelector<HTMLElement>('[data-tool]')!;
  const area = frame.querySelector<HTMLElement>('[data-area]')!;
  const drawing = frame.querySelector<HTMLElement>('.tool-kb')!;
  const bar = frame.querySelector<HTMLElement>('[data-bar]')!;
  const settings = document.querySelector<HTMLElement>('[data-settings]')!;
  const summary = document.querySelector<HTMLElement>('[data-summary]')!;
  const langList = document.querySelector<HTMLElement>('[data-pick="lang"]')!;
  // Absent while the ordinary-keyboard choice is switched off (`offerStandin` in src/data/site.ts).
  const kbList = document.querySelector<HTMLElement>('[data-pick="kb"]');
  const boardButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-board-toggle]')];
  const prefs = loadPrefs();
  const keys = board(frame);

  const sum = () => {
    summary.textContent = [langs.find((l) => l.id === prefs.lang)?.name ?? prefs.lang, ...extra(prefs)].join(' · ');
  };
  const corner = drawing.querySelector<HTMLElement>('.tool-hide')!;
  const showBoard = () => {
    frame.dataset.board = prefs.board ? 'on' : 'off';
    // the button rides in the drawing's corner, or at the start of the bar while the drawing is hidden
    if (prefs.board) drawing.prepend(corner); else bar.prepend(corner);
    for (const b of boardButtons) {
      b.setAttribute('aria-pressed', String(prefs.board));
      // the one on the drawing says what a click does; the one in the settings is a switch
      if (b === corner) b.textContent = prefs.board ? 'Hide keyboard' : 'Show keyboard';
    }
  };

  choose(langList, prefs.lang);
  frame.dataset.kb = prefs.kb;
  keys.relabel(prefs.lang);
  onChoice(langList, (v) => { prefs.lang = v as Lang; savePrefs(prefs); keys.relabel(prefs.lang); sum(); changed('lang'); });
  if (kbList) {
    choose(kbList, prefs.kb);
    onChoice(kbList, (v) => { prefs.kb = v as Mode; savePrefs(prefs); frame.dataset.kb = prefs.kb; changed('kb'); });
  }
  showBoard();
  for (const b of boardButtons) b.addEventListener('click', () => { prefs.board = !prefs.board; savePrefs(prefs); showBoard(); });

  // The cursor stays still while keys come and blinks again after a pause, as in a text editor.
  let still = 0;
  area.addEventListener('keydown', () => {
    area.classList.add('is-typing');
    clearTimeout(still);
    still = window.setTimeout(() => area.classList.remove('is-typing'), 600);
  });

  // (not the settings below: the keys stay there, and the box says "Click here to type" when you are back)
  backToTyping(area, bar, drawing);
  area.focus({ preventScroll: true });
  // "Back to the test": up to the top, and the keys go to the box again
  document.querySelector('[data-back]')?.addEventListener('click', () => setTimeout(() => area.focus({ preventScroll: true }), 0));
  sum();

  return {
    frame, area, drawing, bar, settings, prefs, keys,
    save: () => { savePrefs(prefs); sum(); },
    /** Refreshes the summary in the head after a page's own setting changed. */
    sum,
    /**
     * Draws the keys now down and, when `next` is given, rings the key that types it (and the
     * thumb key to hold with it). `rest` is the layer shown while no thumb key is held.
     */
    paint(p: Picture, next: string | null, rest: string) {
      const at = next && next !== ' ' ? keyFor(prefs.lang, next) : null;
      keys.show({ ...p, next: next === ' ' ? { k: -1, thumb: 'space' } : at ? { k: at.k, thumb: thumbFor(at.slot) } : null });
      frame.dataset.layer = p.held ? thumbLayer[p.held] : rest;
    },
  };
}
