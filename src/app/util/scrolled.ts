import { DestroyRef, inject, signal, Signal } from '@angular/core';

/**
 * What scrolls the page. Normally the window; in the iPad list-and-details layout (styles.css
 * "List and details") the Library list scrolls by itself and the page doesn't, because iPadOS sent
 * swipes over the details pane to the page until the pane was tapped (owner, Dec 23, 2026).
 */
function listScroller(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>('.bl-page.bl-page-list');
  return el && getComputedStyle(el).overflowY === 'auto' ? el : null;
}
export function pageScrollTop(): number {
  return listScroller()?.scrollTop ?? (typeof window === 'undefined' ? 0 : window.scrollY);
}
export function pageScrollTo(top: number, behavior: ScrollBehavior = 'instant' as ScrollBehavior): void {
  const el = listScroller();
  if (el) el.scrollTo({ top, behavior }); else window.scrollTo({ top, behavior });
}

/**
 * True once the page has scrolled more than `px` down. Library and My Lists use it to show a
 * search / list button in the slim pinned title row after the controls scroll away
 * (audit 2026-11-20). Call from an injection context (a field initializer).
 */
export function scrolledPast(px: number): Signal<boolean> {
  const value = signal(typeof window !== 'undefined' && window.scrollY > px);
  if (typeof window === 'undefined') return value;
  // Kept light (owner, Dec 23: My Lists scrolling felt jittery on iPad): only the page or the iPad
  // Library/My Lists list counts (not the details pane or sideways chip rows), the position comes
  // straight from what scrolled, with no style lookups, and it's read at most once per frame.
  let frame = 0;
  const onScroll = (e: Event) => {
    const t = e.target;
    const isPage = t === document;
    if (!isPage && !(t instanceof HTMLElement && t.classList.contains('bl-page-list'))) return;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const next = (isPage ? window.scrollY : (t as HTMLElement).scrollTop) > px;
      if (next !== value()) value.set(next);
    });
  };
  // Capture: also hears the iPad list scrolling by itself (scroll events don't bubble).
  document.addEventListener('scroll', onScroll, { passive: true, capture: true });
  inject(DestroyRef).onDestroy(() => { cancelAnimationFrame(frame); document.removeEventListener('scroll', onScroll, { capture: true }); });
  return value.asReadonly();
}

/**
 * Brings the scrolled-away controls back: focus first (iPhone only opens the keyboard for a
 * focus inside the tap itself), then scroll to the top.
 */
export function revealControls(input?: HTMLInputElement): void {
  input?.focus({ preventScroll: true });
  const reduce = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  pageScrollTo(0, reduce ? 'auto' : 'smooth');
}

/**
 * Back to the top of the page (2026-12-12): tapping the tab you're already on, or a page's title,
 * like native iPhone and Android apps. Smooth unless the phone asks for reduced motion.
 * Returns false when the page was already at the top, so the caller can do something else
 * (the tab bar then puts the cursor in the page's search box).
 */
export function scrollToTop(): boolean {
  if (typeof window === 'undefined' || pageScrollTop() <= 4) return false;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  pageScrollTo(0, reduce ? 'auto' : 'smooth');
  return true;
}
