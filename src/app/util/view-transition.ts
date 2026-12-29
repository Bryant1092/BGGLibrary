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
 * A pop-up is open or sliding closed. A page transition then would swap the whole page for
 * snapshots: the pop-up froze mid-slide and the header blended with the rows behind it (owner's
 * iPhone screenshot, Dec 29). Changes made then just apply; the dim background hides them anyway.
 */
export const sheetMoving = () => document.body.classList.contains('bl-sheet-open') || document.body.classList.contains('bl-sheet-closing');

/**
 * List changes (Motion 22–23; Dec 27, 2026): rows that have a `view-transition-name` glide to their
 * new place (a game moving from Available now to Checked out), and a removed row fades while the
 * rest close the gap. `update` may return a promise (a save); the new state is shown when it
 * settles or after `maxWait` ms, whichever is first, so a slow or offline save never freezes the
 * page. Just `update()` with Reduce Motion or without the API.
 */
export function animateListChange(appRef: ApplicationRef, update: () => unknown, maxWait = 300): Promise<void> {
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || reduceMotion() || sheetMoving()) { return Promise.resolve(update()).then(() => undefined); }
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

/**
 * A quick 120 ms fade of the rows after switching what a list shows (another list, another day):
 * frequent taps, so opacity only and short (Motion 35–36, Dec 27). Color-free and movement-free, so
 * it also plays with Reduce Motion, like the other fades.
 */
export function swapFade(host: Element | null | undefined): void {
  if (!host) return;
  host.classList.remove('bl-swap');
  void (host as HTMLElement).offsetWidth; // restart
  host.classList.add('bl-swap');
  setTimeout(() => host.classList.remove('bl-swap'), 160);
}

/**
 * Gives an element that Angular removes (an `@if` turning false) a short exit: a copy of it is put
 * back in its place, animated with `frames(height)`, then removed. Used where the element can't be
 * kept on the page (Angular 19 has no leave animations without @angular/animations). Only when
 * nothing replaces it: if another element matching `selector` is still there, no copy.
 * Returns a function that stops watching.
 */
export function ghostOnRemove(container: HTMLElement, selector: string, frames: (height: number) => Keyframe[], ms: number, easing = 'ease-in'): () => void {
  if (typeof MutationObserver === 'undefined' || !(Element.prototype as Partial<Element>).animate) return () => undefined;
  const mo = new MutationObserver(muts => {
    if (container.querySelector(`${selector}:not(.bl-ghost)`)) return; // replaced by another one
    for (const m of muts) for (const n of Array.from(m.removedNodes)) {
      if (!(n instanceof HTMLElement) || !n.matches(selector) || n.classList.contains('bl-ghost')) continue;
      const g = n.cloneNode(true) as HTMLElement;
      g.classList.add('bl-ghost');
      g.removeAttribute('role'); g.removeAttribute('id');
      g.setAttribute('aria-hidden', 'true'); g.setAttribute('inert', '');
      g.style.pointerEvents = 'none'; g.style.animation = 'none';
      const parent = m.target as Node;
      parent.insertBefore(g, m.nextSibling && m.nextSibling.parentNode === parent ? m.nextSibling : null);
      const anim = g.animate(frames(g.offsetHeight), { duration: reduceMotion() ? Math.min(ms, 120) : ms, easing, fill: 'forwards' });
      const done = () => g.remove();
      anim.onfinish = done; setTimeout(done, ms + 200); // safety
    }
  });
  mo.observe(container, { childList: true, subtree: true });
  return () => mo.disconnect();
}

/** Opacity-only frames for `ghostOnRemove` with Reduce Motion. */
export const fadeFrames = (): Keyframe[] => [{ opacity: 1 }, { opacity: 0 }];

/**
 * Research build 7 (Dec 29): the X in a search field fades the typed words out (150 ms) before
 * clearing, instead of wiping them in one frame. Color only, so it also plays with Reduce Motion.
 * A second tap while fading does nothing; an empty field clears at once.
 */
export function fadeClear(input: HTMLInputElement | null | undefined, then: () => void): void {
  if (!input || !input.value) { then(); return; }
  if (input.classList.contains('bl-clearing')) return;
  // Focus now, inside the tap: iPhone only keeps the keyboard up for focus() during the tap
  // itself, and the clear runs 150 ms later (Dec 29 fix: the keyboard went down).
  input.focus({ preventScroll: true });
  input.classList.add('bl-clearing');
  setTimeout(() => { then(); input.classList.remove('bl-clearing'); }, 150);
}
