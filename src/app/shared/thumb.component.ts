import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { CoverCacheService } from '../service/cover-cache.service';
import { LocalSearchService } from '../service/local-search.service';

/**
 * Game thumbnail with a fallback tile.
 *
 * Some games have no thumbnail in Tabletop.Events (bgg_icon_uri is null),
 * mostly recent additions: 14 of the newest 100 in Nov 2026. Others can fail
 * to load, e.g. offline before the image was ever seen. Either way the browser
 * showed a broken-image icon; this shows the game's first letter instead.
 */
@Component({
  selector: 'app-thumb',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: inline-flex; flex: none' },
  styles: `
    img, .fallback { background: var(--bl-field); flex: none; }
    img { object-fit: cover; }
    .fallback { display: flex; align-items: center; justify-content: center; color: var(--bl-muted); font-weight: 800; border: 1px solid var(--bl-hair); box-sizing: border-box; }
  `,
  template: `
    @if (shown() && !failed()) {
      <!-- A picture already shown in this visit: drawn at once (no lazy wait, no async decode). -->
      <img [src]="shown()" alt="" [width]="size()" [height]="size()" [style.border-radius.px]="radius()"
           [attr.loading]="lazy() && !warm() ? 'lazy' : null" [attr.decoding]="warm() ? 'sync' : 'async'"
           (load)="loaded($event); covers.markShown(shown())" (error)="onError()">
    } @else {
      <span class="fallback" aria-hidden="true" [style.width.px]="size()" [style.height.px]="size()"
            [style.border-radius.px]="radius()" [style.font-size.px]="size() * 0.42">{{ initial() }}</span>
    }
  `,
})
export class ThumbComponent {
  src = input<string | null | undefined>();
  name = input('');
  /** 52: game rows (2026-12-16 row redesign; was 56), giving the text a little more room on small phones. */
  size = input(52);
  radius = input(10);
  /** Off-screen rows load their image only when scrolled near. */
  lazy = input(true);
  failed = signal(false);
  private localSearch = inject(LocalSearchService);
  covers = inject(CoverCacheService);
  readonly warm = computed(() => this.covers.wasShown(this.shown()));
  /** The sharper BGG thumbnail failed: back to the link we were given. */
  private sharpFailed = signal(false);
  /** The app's own copy failed (not on the site, offline and not saved): BGG's server instead. */
  private localFailed = signal(false);
  /** BGG's 150 px version of the same picture when there is one (LocalSearchService.sharperThumb, 2026-12-16). */
  private sharp = computed(() => this.sharpFailed() ? this.src() : this.localSearch.sharperThumb(this.src()));
  /**
   * Shown: the app's copy of that cover first (CoverCacheService, Dec 27, 2026), which is saved
   * on the phone so it shows offline; then BGG's server; then the link we were given; then the letter.
   */
  shown = computed(() => (!this.localFailed() && this.covers.local(this.sharp())) || this.sharp());
  /**
   * Safety net (Dec 27, owner: covers stuck blank on iPhone): the saved copy still not drawn after
   * 2.5 s with a signal → BGG's server instead, so a slow phone cache never leaves a row blank.
   */
  private slowTimer = effect(onCleanup => {
    const url = this.shown();
    if (!url || this.localFailed() || !url.includes('/thumbs/')) return;
    const t = setTimeout(() => { if (!this.isLoaded && navigator.onLine) this.localFailed.set(true); }, 2500);
    onCleanup(() => clearTimeout(t));
  });
  private isLoaded = false;
  private readonly createdAt = performance.now();
  /**
   * Motion 45 (Dec 27, round 7): a picture that arrives late (not already on the phone: more than
   * 120 ms after its row appeared) fades in over 160 ms instead of popping in. Saved covers draw
   * in the same frame as the row, so lists you've seen don't flicker. Opacity only, so Reduce
   * Motion keeps it, shorter.
   */
  loaded(event?: Event): void {
    this.isLoaded = true;
    const img = event?.target as HTMLImageElement | undefined;
    if (!img?.animate || this.warm() || performance.now() - this.createdAt < 120) return;
    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduce ? 100 : 160, easing: 'ease-out' });
  }
  onError(): void {
    if (!this.localFailed() && this.shown() !== this.sharp()) this.localFailed.set(true);
    else if (!this.sharpFailed() && this.shown() !== this.src()) this.sharpFailed.set(true);
    else this.failed.set(true);
  }
  /** First letter or digit of the name (skipping quotes and symbols, e.g. "¡Adiós" -> "A"). */
  initial = computed(() => (this.name().match(/[\p{L}\p{N}]/u)?.[0] || '?').toUpperCase());
}
