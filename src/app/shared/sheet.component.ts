import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, HostListener, input, OnDestroy, OnInit, output, viewChild } from '@angular/core';

/** Sheets currently open, oldest first. Only the last one is "on top". */
const openSheets: SheetComponent[] = [];

/**
 * Page scroll lock while any sheet is open.
 *
 * Why not just overflow: hidden on <body> (what this did before): iPhone Safari ignores
 * it, so the page behind a sheet kept scrolling, and after the keyboard had been open
 * the sheet and the tab bar drifted with the page (reported 2026-11-16 on "Add Evan G.?").
 * Pinning <body> with position: fixed at the current scroll offset is the lock iOS
 * honours; on close the page is put back exactly where it was.
 */
let pageLock: { y: number } | null = null;

function lockPage(): void {
  if (pageLock) return;
  pageLock = { y: window.scrollY };
  Object.assign(document.body.style, { position: 'fixed', top: `-${pageLock.y}px`, left: '0', right: '0', overflow: 'hidden' });
}

function unlockPage(): void {
  if (!pageLock) return;
  const { y } = pageLock;
  pageLock = null;
  Object.assign(document.body.style, { position: '', top: '', left: '', right: '', overflow: '' });
  // 'instant': Bootstrap sets scroll-behavior: smooth on the page, which would animate this.
  window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
}

/** iOS's own sheet curve: starts fast and settles gently, so the panel doesn't snap into place. */
const SETTLE = 'cubic-bezier(0.32, 0.72, 0, 1)';
/*
 * Closing (Dec 29, owner's iPhone checks). It was an ease-in (0.4, 0, 1, 1) that started slowly, so
 * after a tap on × the pop-up seemed to wait a beat; then SETTLE, which moved almost all the way in
 * the first ~100 ms and felt "too fast and not smooth". Now a standard ease-in-out: leaves at once,
 * glides, eases off the bottom. 320 ms: a little shorter than the 380 ms opening (exits shorter).
 */
const CLOSE_MS = 320;
const CLOSE_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
/**
 * iPad and other wide windows show the sheet as a centered card (styles.css, "iPad and wider
 * windows"), so it fades in with a short rise instead of sliding up the whole screen. Same
 * test as the CSS, so the two always agree.
 */
const centered = () => !!window.matchMedia?.('(min-width: 600px) and (min-height: 501px)').matches;

/**
 * Bottom sheet used for game details, filters and list actions. It replaces
 * the Bootstrap modals, which opened mid-screen and depended on Bootstrap's
 * JavaScript; a sheet slides up within thumb reach and closes by swiping it
 * down, tapping the dimmed background, the Escape key, or a close button.
 *
 * Sheets can stack (e.g. the "turn on notifications?" sheet over game
 * details): each new one gets a higher z-index so its dimmed background
 * covers the sheet below, and only the top one reacts to Escape.
 *
 * Motion: the background fades while the panel slides the full height from
 * the bottom edge, and the reverse on close. It used to snap the background
 * on instantly, nudge the panel 24px and vanish with no closing motion, which
 * felt abrupt. Phones with Reduce Motion turned on skip it.
 */
@Component({
  selector: 'app-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button #scrim type="button" class="bl-scrim" aria-label="Close" tabindex="-1" [hidden]="docked()" [style.z-index]="zIndex" (click)="closed.emit()"></button>
    <div #panel class="bl-sheet" [class.docked]="docked()" [attr.role]="docked() ? 'region' : 'dialog'" [attr.aria-modal]="docked() ? null : 'true'"
         [attr.aria-label]="label()" tabindex="-1" [style.z-index]="docked() ? 30 : zIndex + 1">
      <div class="bl-grab" aria-hidden="true"></div>
      <ng-content />
    </div>
  `,
})
export class SheetComponent implements OnInit, AfterViewInit, OnDestroy {
  label = input('');
  /**
   * iPad list-and-details layout: shown as a fixed pane beside the list instead of a pop-up
   * (styles.css ".bl-sheet.docked"). No dimmed background, no page lock, no swipe or slide, and it
   * isn't stacked with pop-ups, so filter pop-ups still open over everything as usual.
   */
  docked = input(false);
  /**
   * Motion 58 (Dec 29, owner's tips: "reveal with masks; fades are fine but a wipe makes it a real
   * entrance"): 'wipe' opens the sheet with a circle growing from the bottom center instead of a
   * slide. Only for the "You won!" prize sheet: a once-a-con moment; everything else slides as before.
   */
  entrance = input<'slide' | 'wipe'>('slide');
  closed = output<void>();
  private scrim = viewChild.required<ElementRef<HTMLElement>>('scrim');
  private panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  /** Focus goes back here on close, so keyboard and screen-reader users don't lose their place. */
  private returnFocusTo = document.activeElement as HTMLElement | null;
  /** 50, 52, 54… so each stacked sheet and its background sit above the previous one. */
  readonly zIndex = 50 + openSheets.length * 2;
  private readonly animate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    && typeof Element.prototype.animate === 'function';

  ngOnInit(): void {
    if (!this.docked()) openSheets.push(this);
  }

  ngAfterViewInit(): void {
    if (this.docked()) return;
    this.listenForSwipe();
    // Stop the page behind from scrolling while a sheet is open, and move
    // toasts to the top of the screen (styles.css) so they don't cover the
    // sheet's buttons.
    lockPage();
    document.body.classList.add('bl-sheet-open');
    this.panel().nativeElement.focus({ preventScroll: true });
    if (this.animate) {
      this.scrim().nativeElement.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
      if (this.entrance() === 'wipe') {
        this.panel().nativeElement.animate(
          [{ clipPath: 'circle(0% at 50% 100%)' }, { clipPath: 'circle(150% at 50% 100%)' }],
          { duration: 450, easing: 'cubic-bezier(.65, 0, .35, 1)' });
      } else {
        const panel = this.panel().nativeElement;
        // Tell the browser before the first frame that this layer will move, so the slide starts
        // on the GPU without a stutter; cleared afterwards (it costs memory while set).
        panel.style.willChange = 'transform';
        const open = panel.animate(centered()
          ? [{ transform: 'translateY(24px) scale(.98)', opacity: 0 }, { transform: 'none', opacity: 1 }]
          : [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: centered() ? 280 : 380, easing: SETTLE });
        open.onfinish = open.oncancel = () => { panel.style.willChange = ''; };
      }
    }
  }

  /**
   * Swipe down to close, like iPhone's own sheets.
   *
   * Why: the grab bar at the top says "drag me" on iPhone (Apple HIG, sheets), and people
   * tried it; before, only × and tapping outside closed a sheet. The panel follows the
   * finger; letting go past a third of its height, or with a quick flick down, closes it
   * (the closing slide carries on from where it was let go); otherwise it springs back.
   *
   * It never fights scrolling: the drag only starts when the sheet's content is scrolled
   * to the top and the finger moves mostly downward, so scrolling a long sheet, sideways
   * chip rows and pulling back up all work as before. × and tap-outside still work.
   */
  private swipeCleanup?: () => void;

  private listenForSwipe(): void {
    const panel = this.panel().nativeElement;
    const scrim = this.scrim().nativeElement;
    let startX = 0, startY = 0, dragging = false, ignore = false, lastY = 0, lastT = 0, speed = 0;
    /**
     * Motion 55 (Dec 29, owner's tips: "rubber band past the edge"): pulling a short pop-up (one
     * that doesn't scroll) upward stretches it a little with growing resistance and springs back,
     * instead of not moving at all. Pop-ups that scroll keep Safari's own bounce.
     */
    let up = false;
    const reduce = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { ignore = true; return; }
      const t = e.touches[0];
      startX = t.clientX; startY = lastY = t.clientY; lastT = e.timeStamp;
      dragging = false; up = false; speed = 0;
      // Typing in a field, or the content isn't at its top: leave the touch to the page.
      ignore = panel.scrollTop > 0 || !!(e.target as HTMLElement).closest?.('input, textarea, select');
    };
    const onMove = (e: TouchEvent) => {
      if (ignore || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX, dy = t.clientY - startY;
      if (!dragging) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        // Sideways (chip rows): not a close gesture. Upward: scrolling the sheet, or (Motion 55)
        // a rubber-band stretch when it has nothing to scroll.
        if (Math.abs(dx) > Math.abs(dy)) { ignore = true; return; }
        if (dy <= 0) {
          if (panel.scrollHeight > panel.clientHeight + 1 || reduce() || !this.animate) { ignore = true; return; }
          up = true;
          // Fill the gap the lift leaves below the sheet with its own color (a shadow isn't clipped).
          panel.style.boxShadow = `0 70px 0 0 ${getComputedStyle(panel).backgroundColor}`;
        }
        dragging = true;
        panel.style.transition = scrim.style.transition = 'none';
      }
      e.preventDefault(); // stop the sheet's own scroll / bounce while dragging it
      const dt = e.timeStamp - lastT;
      if (dt > 0) speed = (t.clientY - lastY) / dt; // px per ms, for the flick
      lastY = t.clientY; lastT = e.timeStamp;
      if (up) {
        const pull = Math.max(0, -dy), d = 60;
        panel.style.transform = `translateY(${-(1 - 1 / (pull * 0.55 / d + 1)) * d}px)`;
        return;
      }
      const y = Math.max(0, dy);
      panel.style.transform = `translateY(${y}px)`;
      scrim.style.opacity = String(Math.max(0, 1 - y / panel.offsetHeight));
    };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      const y = Math.max(0, lastY - startY);
      if (up) {
        up = false;
        panel.style.transition = `transform 320ms ${SETTLE}`;
        panel.style.transform = '';
        setTimeout(() => { if (!dragging) panel.style.boxShadow = ''; }, 340);
        return;
      }
      if (y > panel.offsetHeight / 3 || (speed > 0.5 && y > 20)) {
        this.closed.emit(); // playCloseAnimation continues the slide from here
        return;
      }
      // Spring back.
      const ease = this.animate ? `transform 280ms ${SETTLE}, opacity 280ms ease-out` : 'none';
      panel.style.transition = ease; scrim.style.transition = ease;
      panel.style.transform = ''; scrim.style.opacity = '';
    };

    panel.addEventListener('touchstart', onStart, { passive: true });
    // Not passive: preventDefault is what stops the sheet from scrolling while it's dragged.
    panel.addEventListener('touchmove', onMove, { passive: false });
    panel.addEventListener('touchend', onEnd);
    panel.addEventListener('touchcancel', onEnd);
    this.swipeCleanup = () => {
      panel.removeEventListener('touchstart', onStart);
      panel.removeEventListener('touchmove', onMove);
      panel.removeEventListener('touchend', onEnd);
      panel.removeEventListener('touchcancel', onEnd);
    };
  }

  ngOnDestroy(): void {
    if (this.docked()) {
      // Give focus back only if it was inside the pane (a tap on another row keeps it there).
      if (this.panel().nativeElement.contains(document.activeElement)) this.returnFocusTo?.focus?.({ preventScroll: true });
      return;
    }
    this.swipeCleanup?.();
    if (this.animate) {
      this.playCloseAnimation();
    }
    openSheets.splice(openSheets.indexOf(this), 1);
    // Only unlock the page once the last open sheet closes.
    if (openSheets.length === 0) {
      unlockPage();
      document.body.classList.remove('bl-sheet-open');
    }
    this.returnFocusTo?.focus?.({ preventScroll: true });
  }

  /**
   * Sheets close by being removed from the page by whichever screen opened
   * them (after a pick, a save, the close button…), so there's no chance to
   * animate the real element. Instead a non-interactive copy is left in its
   * place and slid away, then removed. This covers every way a sheet closes.
   */
  private playCloseAnimation(): void {
    const scrim = this.scrim().nativeElement;
    const panel = this.panel().nativeElement;
    const ghost = document.createElement('div');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    const scrimCopy = scrim.cloneNode(true) as HTMLElement;
    const panelCopy = panel.cloneNode(true) as HTMLElement;
    for (const copy of [scrimCopy, panelCopy]) {
      copy.style.pointerEvents = 'none';
      copy.style.transition = 'none';
      copy.removeAttribute('id');
    }
    ghost.append(scrimCopy, panelCopy);
    document.body.append(ghost);
    panelCopy.scrollTop = panel.scrollTop;
    // After a swipe down the panel is part-way down and the background part-faded: carry on from there.
    const fromY = panel.style.transform || 'none';
    const fromOpacity = scrim.style.opacity || '1';
    panelCopy.style.willChange = 'transform, opacity';
    // After a swipe the panel is already part-way down: the rest of the way takes less time, so it
    // keeps the finger's speed instead of slowing down (never under 160 ms).
    const pulled = /translateY\((-?[\d.]+)px\)/.exec(fromY);
    const left = pulled ? Math.max(0, 1 - parseFloat(pulled[1]) / Math.max(1, panel.offsetHeight || panelCopy.offsetHeight)) : 1;
    const ms = Math.max(160, Math.round(CLOSE_MS * left));
    scrimCopy.animate([{ opacity: fromOpacity }, { opacity: 0 }], { duration: ms, easing: CLOSE_EASE, fill: 'forwards' });
    const slide = centered() && fromY === 'none'
      ? panelCopy.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(.98)', opacity: 0 }], { duration: 240, easing: CLOSE_EASE, fill: 'forwards' })
      : panelCopy.animate([{ transform: fromY }, { transform: 'translateY(100%)' }], { duration: ms, easing: CLOSE_EASE, fill: 'forwards' });
    // While this slides, no page transition may start (view-transition.ts sheetMoving): its
    // snapshots froze the slide and blended the header with the rows (owner's screenshot, Dec 29).
    document.body.classList.add('bl-sheet-closing');
    const settled = () => document.body.classList.remove('bl-sheet-closing');
    slide.addEventListener('finish', settled); slide.addEventListener('cancel', settled);
    setTimeout(settled, 700);
    slide.onfinish = () => ghost.remove();
    setTimeout(() => ghost.remove(), 600); // in case the animation is interrupted
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    // The full-screen map sits above sheets; Escape closes it first, not the sheet underneath.
    if (document.querySelector('app-map-viewer')) return;
    // A docked pane closes on Escape only when no pop-up is open over it.
    if (this.docked() ? openSheets.length === 0 : openSheets[openSheets.length - 1] === this) {
      this.closed.emit();
    }
  }
}
