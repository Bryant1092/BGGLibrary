import { Signal, signal, WritableSignal } from '@angular/core';

/**
 * iPad list-and-details layout (owner's request, Dec 23, 2026): at this window size the Library
 * shows the game list on the left and the chosen game's details in a pane on the right, instead
 * of a pop-up. 1000 wide, not 840: beside the 232-pt sidebar, an 840-wide window would leave the
 * details only about 250 wide. 1000+ covers every iPad in landscape (iPad mini 1133 and up) and
 * iPad Air / Pro 13" in portrait (1024 / 1032). min-height keeps an iPhone on its side out.
 * Same numbers as the "List and details" rules in styles.css.
 */
export const TWO_PANE_QUERY = '(min-width: 1000px) and (min-height: 501px)';

let wide: WritableSignal<boolean> | null = null;

/** True while the window is wide enough for list and details side by side; follows resizing. */
export function twoPane(): Signal<boolean> {
  if (!wide) {
    const mq = typeof window !== 'undefined' ? window.matchMedia?.(TWO_PANE_QUERY) : undefined;
    const s = signal(!!mq?.matches);
    mq?.addEventListener?.('change', e => s.set(e.matches));
    wide = s;
  }
  return wide.asReadonly();
}
