import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, Injector, input, untracked } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { inject } from '@angular/core';

/**
 * Stroke icons drawn inline (24x24 grid, `currentColor`), so they follow the
 * text color in light and dark mode and need no icon font download. The SVG
 * markup is static and defined here, never built from user input.
 */
const ICONS: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m18 15-6-6-6 6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  sort: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  // Changes kept on the phone until the connection is back (My Lists, Dec 30, 2026).
  cloudOff: '<path d="M7.5 19H17a4 4 0 0 0 1.2-7.8M15.4 6.2A6 6 0 0 0 6.2 10 4.5 4.5 0 0 0 7.5 19"/><path d="m3 3 18 18"/>',
  // Two arrows on one circle centred on the grid (12,12), each the other turned 180° (Dec 30, 2026).
  // The old single arrow's circle sat 1 unit above centre with its arrowhead on one side, so it
  // looked off-centre and wobbled while spinning; this one is balanced, so the spin reads as even.
  refresh: '<path d="M4 12a8 8 0 0 1 13.66-5.66L20 8.5"/><path d="M20 3.5v5h-5"/><path d="M20 12a8 8 0 0 1-13.66 5.66L4 15.5"/><path d="M4 20.5v-5h5"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  // Warning triangle: a library copy with missing pieces or damage (util/game-notice.ts).
  warning: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  map: '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  starFilled: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 6h3a3 3 0 0 1-3 4M7 6H4a3 3 0 0 0 3 4"/>',
  flame: '<path d="M12 22c4 0 7-2.8 7-7 0-3.5-2.5-6-4-8-.5 2-1.5 3-3 3 1-3 0-6-3-8 0 4-4 6-4 11 0 4.2 3 9 7 9z"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M17 9a4 4 0 0 1 0 6"/>',
  // Two stacked shelves, for "Browse a shelf".
  shelves: '<path d="M4 4h16v6H4zM4 14h16v6H4z"/>',
  // Lab flask, for the HomeGrown playtest prototypes.
  flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>',
  // Back in the game pop-up (2026-12-16).
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  // Venue-map landmarks.
  elevator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 9 3-3 3 3M9 15l3 3 3-3"/>',
  escalator: '<path d="M3 19h4l10-12h4"/><path d="M14 7h4v4"/>',
  restroom: '<circle cx="7" cy="5" r="2"/><circle cx="17" cy="5" r="2"/><path d="M7 9v11M4 9h6M17 9l-3 7h6l-3-7M17 16v4"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  // Ratings after playing (My Lists): liked it / not for me / want to buy.
  thumbUp: '<path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/><path d="M7 10l4-7a2.5 2.5 0 0 1 2.5 3L13 10h5.6a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.4 21H7"/>',
  thumbDown: '<path d="M7 14V3H4a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1z"/><path d="M7 14l4 7a2.5 2.5 0 0 0 2.5-3L13 14h5.6a2 2 0 0 0 2-2.3l-1.2-7A2 2 0 0 0 17.4 3H7"/>',
  bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  // Filled bell = alert on; outlined bell with a slash = off. The shapes differ,
  // not just the color, so the state is clear to color-blind users too.
  // BGG weight (2026-12-16): Lucide's "weight" icon (lucide.dev, ISC license, © Lucide Contributors),
  // its body filled so the BGG weight color shows at 15 pt (the outline alone was hard to see on white).
  weight: '<circle cx="12" cy="5" r="3"/><path fill="currentColor" d="M6.5 8a2 2 0 0 0-1.905 1.46L2.1 18.5A2 2 0 0 0 4 21h16a2 2 0 0 0 1.925-2.54L19.4 9.5A2 2 0 0 0 17.48 8Z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" fill="currentColor"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  bellOutline: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  // Flea market (2026-12-16). The gavel is solid (owner's examples): an outline read as a hammer
  // at 15 pt. Tilted head, handle, and the block it strikes.
  gavel: '<g fill="currentColor" stroke="none"><g transform="rotate(35 9.5 8.5)"><rect x="6.6" y="3" width="5.8" height="11" rx="1"/><rect x="5.6" y="2" width="7.8" height="2.6" rx="1.3"/><rect x="5.6" y="12.4" width="7.8" height="2.6" rx="1.3"/></g><rect x="4.4" y="18" width="7.4" height="1.8" rx=".9"/><path d="M2.8 22v-1.2a1.6 1.6 0 0 1 1.6-1.6h7.4a1.6 1.6 0 0 1 1.6 1.6V22z"/></g><path d="M11.2 10.2 20.6 15.4" stroke-width="3.2"/>',
  // Storefront with an awning: an exhibitor's booth in the hall (Dec 25, 2026). Not "bag",
  // which means Want to buy.
  store: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 11.5V20h14v-8.5"/><path d="M10 20v-5h4v5"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  bookmarkFilled: '<path d="M6 3h12v18l-6-4-6 4z" fill="currentColor"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5.5A8 8 0 1 1 21 12z"/>',
  envelope: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  // A library label's barcode (2026-12-29: each copy's number is printed on its box label, with a QR code).
  barcode: '<g fill="currentColor" stroke="none"><rect x="2" y="5" width="2" height="14"/><rect x="5.5" y="5" width="1" height="14"/><rect x="8" y="5" width="2.5" height="14"/><rect x="12" y="5" width="1" height="14"/><rect x="14.5" y="5" width="2.5" height="14"/><rect x="18.5" y="5" width="1" height="14"/><rect x="21" y="5" width="1.5" height="14"/></g>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  bellOff: '<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>',
};

@Component({
  selector: 'bl-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // No position here: pages place some icons by their svg (the search field's magnifier), and a
  // positioned host moved those (Dec 29 fix). morph() makes the host the anchor only while it runs.
  host: { 'aria-hidden': 'true', style: 'display: inline-flex; flex: none' },
  template: `<svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    [attr.stroke-width]="stroke()" stroke-linecap="round" stroke-linejoin="round" [innerHTML]="svg()"></svg>`,
})
export class IconComponent {
  private sanitizer = inject(DomSanitizer);
  name = input.required<string>();
  size = input(20);
  stroke = input(2);
  // Trusted because the markup only ever comes from the constant ICONS map above.
  svg = computed<SafeHtml>(() => this.sanitizer.bypassSecurityTrustHtml(ICONS[this.name()] || ''));

  /**
   * Motion 56 (Dec 29, owner's tips: "crossfade icons with a blur; a hard swap looks like a glitch,
   * a blur looks like a morph"): when a tap changes the icon (+ → ✓, bell off → on, bookmark,
   * star), the old one blurs and shrinks away while the new one comes into focus, 200 ms. Only
   * right after a tap (the button is marked .bl-tapped by AppComponent), so icons that change
   * because data loaded don't move. Reduce Motion: a plain 120 ms crossfade.
   */
  private host = inject(ElementRef).nativeElement as HTMLElement;
  private injector = inject(Injector);
  private lastName?: string;
  private watchSwap = effect(() => {
    const name = this.name();
    untracked(() => {
      const prev = this.lastName;
      this.lastName = name;
      if (!prev || prev === name || !this.host.closest?.('.bl-tapped')) return;
      afterNextRender(() => this.morph(prev), { injector: this.injector });
    });
  });

  private ghost?: SVGSVGElement;
  private anchored = false;

  private morph(prev: string): void {
    const svg = this.host.querySelector(':scope > svg') as SVGSVGElement | null;
    if (!svg?.animate) return;
    // A second tap while the first swap runs (add, then undo): drop the old copy and restart,
    // instead of stacking copies or letting the first one's cleanup move the second.
    this.ghost?.remove();
    svg.getAnimations?.().forEach(a => a.cancel());
    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!this.anchored && getComputedStyle(this.host).position === 'static') { this.host.style.position = 'relative'; this.anchored = true; }
    // Put the copy exactly over the live icon. The icon can sit centered in a bigger host (the
    // List button's 40 pt circle), so left/top 0 put the old icon in the corner (Dec 29 fix).
    const h = this.host.getBoundingClientRect(), r = svg.getBoundingClientRect();
    const ghost = svg.cloneNode(false) as SVGSVGElement;
    ghost.innerHTML = ICONS[prev] || '';
    ghost.setAttribute('style', `position: absolute; left: ${r.left - h.left - this.host.clientLeft}px; top: ${r.top - h.top - this.host.clientTop}px; pointer-events: none; will-change: opacity, filter, transform`);
    this.host.appendChild(ghost);
    this.ghost = ghost;
    const done = () => {
      ghost.remove();
      if (this.ghost !== ghost) return; // a newer swap owns the host now
      this.ghost = undefined;
      if (this.anchored) { this.host.style.position = ''; this.anchored = false; }
    };
    const out: Keyframe[] = reduce ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ opacity: 1, filter: 'blur(0)', transform: 'scale(1)' }, { opacity: 0, filter: 'blur(3px)', transform: 'scale(.75)' }];
    const into: Keyframe[] = reduce ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, filter: 'blur(3px)', transform: 'scale(.75)' }, { opacity: 1, filter: 'blur(0)', transform: 'scale(1)' }];
    const a = ghost.animate(out, { duration: reduce ? 120 : 180, easing: 'ease-in', fill: 'forwards' });
    a.onfinish = a.oncancel = done;
    setTimeout(done, 400);
    svg.animate(into, { duration: reduce ? 120 : 220, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }
}
