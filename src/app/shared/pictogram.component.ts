import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type PictogramKind = 'wc' | 'elev' | 'esc' | 'stairs' | 'food';

/**
 * Badge colors for the map's place icons (2026-12-15). Each type differs in shape AND color, and
 * the colors also differ in lightness so they stay apart with color blindness (WCAG 1.4.1: color
 * is never the only cue). White on each passes WCAG 1.4.11's 3:1 for icons by a wide margin:
 * blue 7.0:1 (restroom signs in the US are usually blue), dark grey 12:1, purple 6.5:1,
 * teal 6.4:1, amber 5.0:1 (food is orange in Apple and Google Maps).
 */
export const PICTO_COLORS: Record<PictogramKind, string> = {
  wc: '#1f5a9e', elev: '#3a3632', esc: '#6b4f9e', stairs: '#0f6b5c', food: '#b45309',
};
export const PICTO_NAMES: Record<PictogramKind, string> = {
  wc: 'Restrooms', elev: 'Elevators', esc: 'Escalators', stairs: 'Stairs', food: 'Food and drink',
};

/**
 * Solid place pictograms for the venue map, in the style of the AIGA/DOT "Symbol Signs" (the
 * public-domain set used on US building signs), so the app matches the signs on the hotel's walls.
 * Drawn for this app (not the official artwork), filled rather than outlined: solid shapes read
 * better at small sizes. A white figure on a colored round badge.
 */
@Component({
  selector: 'bl-pictogram',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: inline-flex; align-items: center; justify-content: center; flex: none; border-radius: 50%; color: #fff; }
    svg { display: block; }
  `,
  host: { '[style.width.px]': 'size()', '[style.height.px]': 'size()', '[style.background]': 'color()', 'aria-hidden': 'true' },
  template: `
    <svg [attr.width]="glyph()" [attr.height]="glyph()" viewBox="0 0 24 24" fill="currentColor">
      @switch (kind()) {
        @case ('wc') {
          <circle cx="7.6" cy="4.7" r="1.9"/><path d="M5.5 7.5h4.2c.6 0 1 .4 1 1v5.1H9.4V20H7.9v-5.4h-.6V20H5.8v-6.4H4.5V8.5c0-.6.4-1 1-1z"/>
          <rect x="11.55" y="3" width="0.9" height="18"/>
          <circle cx="16.6" cy="4.7" r="1.9"/><path d="M15.1 7.5h3l2.4 7.3h-2.1V20h-1.3v-5.2h-.9V20h-1.3v-5.2h-2.1z"/>
        }
        @case ('elev') {
          <rect x="3.2" y="3" width="9.6" height="18" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/>
          <circle cx="8" cy="7.6" r="1.5"/><path d="M6.5 9.8h3a.9.9 0 0 1 .9.9v4.6H9v3.4H7v-3.4H5.6v-4.6a.9.9 0 0 1 .9-.9z"/>
          <path d="M17.8 4.2l3.4 4.6h-6.8z"/><path d="M14.4 15.2h6.8l-3.4 4.6z"/>
        }
        @case ('esc') {
          <path d="M2.5 18h4.2l9.2-9.6h5.6v3h-4.3l-9.2 9.6H2.5z"/><circle cx="12.3" cy="4.4" r="1.7"/><rect x="10.9" y="6.6" width="2.6" height="5.4" rx="1.2"/>
        }
        @case ('stairs') {
          <path d="M3 21v-4h4v-4h4V9h4V5h6v3.2h-3.4v4h-4v4h-4v4.8z"/>
        }
        @case ('food') {
          <!-- Fork and knife (AIGA "Restaurant"). -->
          <path d="M6.2 3h1.1v5.4h.9V3h1.1v5.4h.9V3h1.1v6.1c0 1.1-.8 2-1.8 2.2V21H7.9v-9.7C6.9 11.1 6.2 10.2 6.2 9.1z"/>
          <path d="M17.8 3c-2 1-3 3.6-3 6.4v3.4h1.6V21h1.4z"/>
        }
      }
    </svg>
  `,
})
export class PictogramComponent {
  kind = input.required<PictogramKind>();
  /** Badge diameter in px; the figure is about two thirds of it. */
  size = input(30);
  color = computed(() => PICTO_COLORS[this.kind()]);
  glyph = computed(() => Math.round(this.size() * 0.66));
}
