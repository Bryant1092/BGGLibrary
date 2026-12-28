import { Directive, ElementRef, inject, input, OnDestroy, OnInit, output } from '@angular/core';

/**
 * Emits (blInView) when the element scrolls into view, and again each time it
 * comes back after leaving. Used by "Browse a shelf" so a game's live status is
 * only fetched for rows people actually see.
 *
 * One IntersectionObserver is shared by every row that uses the same margin and
 * scroller (creating one per row is much heavier with hundreds of rows). The
 * default 200px margin starts loading just before a row appears, so it's
 * usually ready by the time it's on screen. [blInViewMargin] sets a bigger one,
 * e.g. the Library's "Load more" spot, which starts the next page about a
 * screen and a half early (2026-12-28) so fast scrolling rarely reaches the end
 * first.
 *
 * In the iPad list-and-details layout the Library list scrolls by itself
 * (util/scrolled.ts), and a margin around the screen does nothing for rows
 * hidden inside a scrolling pane: the browser cuts them off at the pane's edge
 * first. So there the pane is the observer's root and the margin goes around
 * it (found 2026-12-28: on iPad the next page only started once the end of the
 * list was on screen).
 */
@Directive({ selector: '[blInView]', standalone: true })
export class InViewDirective implements OnInit, OnDestroy {
  /** Observers measured against the screen, by margin. */
  private static pageObservers = new Map<string, IntersectionObserver>();
  /** Observers measured against a scrolling list pane, by pane and then margin. */
  private static paneObservers = new WeakMap<Element, Map<string, IntersectionObserver>>();
  private static callbacks = new WeakMap<Element, () => void>();

  blInView = output<void>();
  /** How far outside the screen (or list pane) counts as "in view", as a CSS length (above and below). */
  blInViewMargin = input('200px');
  private el = inject<ElementRef<Element>>(ElementRef).nativeElement;
  private observer?: IntersectionObserver;

  private static shared(margin: string, pane: Element | null): IntersectionObserver {
    let byMargin = pane ? InViewDirective.paneObservers.get(pane) : InViewDirective.pageObservers;
    if (!byMargin) {
      byMargin = new Map();
      InViewDirective.paneObservers.set(pane!, byMargin);
    }
    let observer = byMargin.get(margin);
    if (!observer) {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) InViewDirective.callbacks.get(entry.target)?.();
        }
      }, { root: pane, rootMargin: `${margin} 0px` });
      byMargin.set(margin, observer);
    }
    return observer;
  }

  /** The list pane the element scrolls in (iPad list-and-details layout), or null when the page scrolls. */
  private scrollingPane(): Element | null {
    const pane = this.el.closest('.bl-page-list');
    if (!pane) return null;
    // A shelf can add hundreds of rows at once; asking the browser for the pane's style for each
    // would recalculate styles hundreds of times, so the answer is kept until the next frame.
    let scrolls = InViewDirective.paneScrolls.get(pane);
    if (scrolls === undefined) {
      scrolls = getComputedStyle(pane).overflowY === 'auto';
      InViewDirective.paneScrolls.set(pane, scrolls);
      requestAnimationFrame(() => InViewDirective.paneScrolls.delete(pane));
    }
    return scrolls ? pane : null;
  }
  private static paneScrolls = new Map<Element, boolean>();

  ngOnInit(): void {
    InViewDirective.callbacks.set(this.el, () => this.blInView.emit());
    this.observe();
  }

  private observe(): void {
    this.observer?.unobserve(this.el);
    this.observer = InViewDirective.shared(this.blInViewMargin(), this.scrollingPane());
    this.observer.observe(this.el);
  }

  /**
   * Asks again whether the element is in view, and emits if it is. The browser only reports
   * changes, so after the Library adds a page the "Load more" spot can still be near the screen
   * without a new report; observing again delivers its current state (and picks the right
   * scroller if the iPad turned between layouts).
   */
  recheck(): void {
    this.observe();
  }

  ngOnDestroy(): void {
    this.observer?.unobserve(this.el);
    InViewDirective.callbacks.delete(this.el);
  }
}
