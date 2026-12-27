import { ApplicationRef } from '@angular/core';

/**
 * Runs `update` inside a View Transition (Safari 18+, Chrome 111+), so going into a page slides it
 * in from the right and Back slides it out (Dec 27, 2026; README → Motion). Styles in styles.css
 * (html[data-vt]). `appRef.tick()` renders the new state inside the transition, since signals
 * otherwise update the page a moment later.
 *
 * Phones only for the slide: from 840 pt (iPad sidebar) the page fades instead. No transition at
 * all with Reduce Motion or without the API: then it's just `update()`.
 */
export function drill(dir: 'in' | 'back', appRef: ApplicationRef, update: () => void): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce) { update(); return; }
  const root = document.documentElement;
  root.dataset['vt'] = window.innerWidth >= 840 ? 'fade' : dir;
  try {
    const t = doc.startViewTransition(() => { update(); appRef.tick(); });
    t.finished.finally(() => { delete root.dataset['vt']; }).catch(() => undefined);
  } catch {
    delete root.dataset['vt'];
    update();
  }
}
