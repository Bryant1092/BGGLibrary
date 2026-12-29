/**
 * Shared cover transition (design research #8, built Dec 29, 2026; owner's mockup, straight path
 * as in Apple's zoom transition, WWDC24 "Enhance your UI animations and transitions").
 *
 * Tap a game row: the row's cover flies to the cover spot in the game pop-up while the pop-up
 * slides up as before, so the eye follows the game you picked. Close the pop-up (×, tap outside,
 * swipe down): the cover flies back into its row. Only for pop-ups that have a
 * `[data-cover-target]` (the game pop-up) and only right after a tap on a row with a picture.
 *
 * How: a fixed copy of the row's picture moves between the two measured boxes. The pop-up's box
 * is measured where it will END (its opening slide is briefly jumped to its end, measured, and put
 * back in the same frame), so the copy never aims at a spot that is still moving. Reduce Motion:
 * no flight (the pop-up opens as before). A swipe or a close during the flight ends it at once.
 */

const EASE = 'cubic-bezier(.65, 0, .35, 1)'; // ease-in-out: an on-screen move, not an entrance
const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const picId = (src: string | null | undefined) => /pic(\d+)/.exec(src || '')?.[1] || '';
/** The cover picture inside a cover spot (the spot can be the app-thumb itself). */
const coverImg = (spot: Element | null | undefined) =>
  (spot?.matches('app-thumb') ? spot.querySelector('img') : spot?.querySelector('app-thumb img')) as HTMLImageElement | null;

interface Source { host: HTMLElement; img: HTMLImageElement; at: number }
let lastSource: Source | null = null;

/** Capture-phase click listener: remember the cover of the row that was tapped. */
export function noteCoverSource(e: Event): void {
  const t = e.target as Element | null;
  if (!t?.closest || t.closest('.bl-add, .bl-notify, .bl-check, .bl-icon-btn, .fm-save-btn, input, [data-cover-target]')) return;
  const row = t.closest('.bl-row, .bl-row-main, .ex-row, .guide-row, button, a, [role="button"]');
  const scope = row?.closest('.bl-row') || row;
  const host = scope?.querySelector('app-thumb') as HTMLElement | null;
  const img = host?.querySelector('img') as HTMLImageElement | null;
  lastSource = host && img && img.complete && img.naturalWidth ? { host, img, at: Date.now() } : null;
}

export interface CoverFlight {
  /** Ends a flight that is still running (swipe or close started). */
  stop(): void;
  /** Flies back into the row while the pop-up's copy slides away. */
  back(panelCopy: HTMLElement, ms: number): void;
}

function inView(r: DOMRect): boolean {
  return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}

function ghostOf(src: string, r: DOMRect, radius: string): HTMLImageElement {
  const g = document.createElement('img');
  g.src = src; g.alt = ''; g.setAttribute('aria-hidden', 'true');
  g.style.cssText = `position: fixed; left: ${r.left}px; top: ${r.top}px; width: ${r.width}px; height: ${r.height}px; `
    + `object-fit: cover; border-radius: ${radius}; z-index: 55; pointer-events: none; margin: 0; will-change: left, top, width, height`;
  document.body.appendChild(g);
  return g;
}

function frames(a: DOMRect, b: DOMRect, ra: string, rb: string): Keyframe[] {
  return [
    { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, borderRadius: ra },
    { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px`, borderRadius: rb },
  ];
}

/**
 * Call right after the pop-up's opening animation has started. Returns null when there's nothing
 * to fly (no recent row tap, no cover spot, a different game, Reduce Motion…).
 */
export function flyCoverIn(panel: HTMLElement, ms: number): CoverFlight | null {
  const src = lastSource; lastSource = null;
  if (!src || Date.now() - src.at > 1500 || !src.host.isConnected || reduceMotion()) return null;
  const target = panel.querySelector('[data-cover-target]') as HTMLElement | null;
  const targetImg = coverImg(target);
  if (!target || !targetImg || picId(targetImg.getAttribute('src')) !== picId(src.img.getAttribute('src'))) return null;
  const from = src.img.getBoundingClientRect();
  if (!inView(from)) return null;

  // Where the cover spot will be when the pop-up has finished opening.
  const anims = panel.getAnimations();
  const saved = anims.map(a => a.currentTime);
  anims.forEach(a => { const end = a.effect?.getComputedTiming().endTime; if (typeof end === 'number') a.currentTime = end; });
  const to = target.getBoundingClientRect();
  anims.forEach((a, i) => { a.currentTime = saved[i]; });
  if (!to.width) return null;

  const rFrom = getComputedStyle(src.img).borderRadius || '10px';
  const rTo = getComputedStyle(targetImg).borderRadius || '14px';
  const ghost = ghostOf(src.img.currentSrc || src.img.src, from, rFrom);
  target.style.visibility = 'hidden';
  src.host.style.visibility = 'hidden';
  let done = false;
  const land = () => {
    if (done) return; done = true;
    ghost.remove(); target.style.visibility = ''; src.host.style.visibility = '';
  };
  const flight = ghost.animate(frames(from, to, rFrom, rTo), { duration: ms, easing: EASE });
  flight.onfinish = land; flight.oncancel = land;
  setTimeout(land, ms + 400); // never leave a copy behind

  return {
    stop: () => { flight.cancel(); land(); }, // land now: the cancel event comes a moment later
    back: (panelCopy, backMs) => {
      flight.cancel(); land();
      // Measured on the closing copy: by now Angular has taken the real pop-up off the page.
      const now = panelCopy.querySelector('[data-cover-target]') as HTMLElement | null;
      const nowImg = coverImg(now);
      // Back only to the same game (More like this may have changed it) and to a row still on screen.
      if (!now || !nowImg || reduceMotion() || !src.host.isConnected || picId(nowImg.getAttribute('src')) !== picId(src.img.getAttribute('src'))) return;
      const a = now.getBoundingClientRect(), b = src.img.getBoundingClientRect();
      if (!inView(a) || !inView(b)) return;
      const hd = now.querySelector('img.hd.ready') as HTMLImageElement | null; // the sharp one, if it loaded
      const g = ghostOf((hd || nowImg).currentSrc || (hd || nowImg).src, a, rTo);
      now.style.visibility = 'hidden';
      src.host.style.visibility = 'hidden';
      let over = false;
      const end = () => { if (over) return; over = true; g.remove(); src.host.style.visibility = ''; };
      const anim = g.animate(frames(a, b, rTo, rFrom), { duration: backMs, easing: EASE });
      anim.onfinish = end; anim.oncancel = end;
      setTimeout(end, backMs + 400);
    },
  };
}
