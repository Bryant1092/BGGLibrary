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
export function drill(dir: 'in' | 'back', appRef: ApplicationRef, update: () => void, after?: () => void): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce) { update(); if (after) { appRef.tick(); after(); } return; }
  const root = document.documentElement;
  root.dataset['vt'] = window.innerWidth >= 840 ? 'fade' : dir;
  try {
    // `after` runs once the new page is on screen but before the slide is filmed (e.g. Back puts
    // the list where you were scrolled, so it doesn't jump after sliding in; Dec 27).
    const t = doc.startViewTransition(() => { update(); appRef.tick(); after?.(); });
    t.finished.finally(() => { delete root.dataset['vt']; }).catch(() => undefined);
  } catch {
    delete root.dataset['vt'];
    update();
    after?.();
  }
}

const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * List changes (Motion 22–23; Dec 27, 2026): rows that have a `view-transition-name` glide to their
 * new place (a game moving from Available now to Checked out), and a removed row fades while the
 * rest close the gap. `update` may return a promise (a save); the new state is shown when it
 * settles or after `maxWait` ms, whichever is first, so a slow or offline save never freezes the
 * page. Just `update()` with Reduce Motion or without the API.
 */
export function animateListChange(appRef: ApplicationRef, update: () => unknown, maxWait = 300): Promise<void> {
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || reduceMotion()) { return Promise.resolve(update()).then(() => undefined); }
  const root = document.documentElement;
  let result: Promise<void> = Promise.resolve();
  try {
    root.dataset['vt'] = 'list';
    const t = doc.startViewTransition(async () => {
      const p = Promise.resolve(update());
      result = p.then(() => undefined);
      await Promise.race([p.catch(() => undefined), new Promise(r => setTimeout(r, maxWait))]);
      appRef.tick();
    });
    t.finished.finally(() => { if (root.dataset['vt'] === 'list') delete root.dataset['vt']; }).catch(() => undefined);
  } catch {
    delete root.dataset['vt'];
    return Promise.resolve(update()).then(() => undefined);
  }
  return new Promise<void>((resolve, reject) => setTimeout(() => result.then(resolve, reject), 0));
}

/** A row's view-transition-name: letters, digits and dashes only. */
export function vtName(id: string | number | undefined | null): string | null {
  return id === undefined || id === null || id === '' ? null : 'r-' + String(id).replace(/[^a-zA-Z0-9-]/g, '-');
}

/**
 * A row eases out (200 ms) before `then` runs, e.g. a friend request you accept (Motion 25). Use when
 * the row goes away because of the action itself. Instant with Reduce Motion.
 */
export function easeOut(el: Element | null | undefined, then: () => void): void {
  const row = el instanceof Element ? el : null;
  if (!row || reduceMotion()) { then(); return; }
  if (row.classList.contains('bl-row-out')) return; // already going: a double tap sends it once
  row.classList.add('bl-row-out');
  setTimeout(() => { then(); setTimeout(() => row.classList.remove('bl-row-out'), 50); }, 200);
}
