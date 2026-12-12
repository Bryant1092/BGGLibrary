import { DestroyRef, inject, signal, Signal } from '@angular/core';

/**
 * True once the page has scrolled more than `px` down. Library and My Lists use it to show a
 * search / list button in the slim pinned title row after the controls scroll away
 * (audit 2026-11-20). Call from an injection context (a field initializer).
 */
export function scrolledPast(px: number): Signal<boolean> {
  const value = signal(typeof window !== 'undefined' && window.scrollY > px);
  if (typeof window === 'undefined') return value;
  const onScroll = () => {
    const next = window.scrollY > px;
    if (next !== value()) value.set(next);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  inject(DestroyRef).onDestroy(() => window.removeEventListener('scroll', onScroll));
  return value.asReadonly();
}

/**
 * Brings the scrolled-away controls back: focus first (iPhone only opens the keyboard for a
 * focus inside the tap itself), then scroll to the top.
 */
export function revealControls(input?: HTMLInputElement): void {
  input?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/**
 * Back to the top of the page (2026-12-12): tapping the tab you're already on, or a page's title,
 * like native iPhone and Android apps. Smooth unless the phone asks for reduced motion.
 * Returns false when the page was already at the top, so the caller can do something else
 * (the tab bar then puts the cursor in the page's search box).
 */
export function scrollToTop(): boolean {
  if (typeof window === 'undefined' || window.scrollY <= 4) return false;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  return true;
}
