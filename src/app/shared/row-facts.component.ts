import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { BggDataService, MIN_RATINGS, MIN_WEIGHT_VOTES } from '../service/bgg-data.service';
import { IconComponent } from './icon.component';

/**
 * Line 3 of every game row: players · play time · BoardGameGeek rating · weight, always in this order.
 *
 * Why one shared piece (row redesign, 2026-12-16): the same facts in the same spot in every list
 * (Library, search, shelves, My Lists, Friends' picks, Most played this con), so people know where
 * to look (Baymard: keep list item attributes consistent across items and lists; Material lists:
 * fixed slots). The rating's spot never shows anything else; a game with too few ratings shows
 * "★ –", so the line keeps its shape. Sort-specific numbers (rank, checkouts…) go on line 4.
 */
@Component({
  selector: 'app-row-facts',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'bl-meta' },
  template: `
    <span><bl-icon name="users" [size]="15" /><span class="visually-hidden">Players</span>{{ players() }}</span>
    <span><bl-icon name="clock" [size]="15" /><span class="visually-hidden">Play time</span>{{ minutes() }}</span>
    <!-- Hidden until the BGG file has loaded, so "–" doesn't flash before the number. -->
    @if (bggData.ready()) {
      <span class="bl-bgg-meta" [class.none]="!rating()">
        <bl-icon name="starFilled" [size]="14" /><span class="visually-hidden">BoardGameGeek rating</span>{{ rating() || '–' }}
        @if (!rating()) { <span class="visually-hidden">not enough ratings</span> }
      </span>
      <!-- BGG weight (2026-12-16): number and solid icon in BGG's colors (green under 3, orange
           3–3.9, red 4+); "–" when fewer than 3 people voted on it, like the rating. -->
      <span class="bl-weight" [class]="'bl-weight ' + (weight()?.band || 'none')">
        <bl-icon name="weight" [size]="15" /><span class="visually-hidden">Weight</span>{{ weight()?.text || '–' }}
        @if (!weight()) { <span class="visually-hidden">not enough votes</span> }
      </span>
    }
  `,
})
export class RowFactsComponent {
  readonly bggData = inject(BggDataService);
  /** "2–4" */
  players = input.required<string>();
  /** "30–45 min" / "3–6 hr" (util/game-format.ts minutesText). */
  minutes = input.required<string>();
  bggId = input<number | null | undefined>(null);
  /** BGG average, only from MIN_RATINGS ratings or more (fewer isn't a real average). */
  /** BGG weight 1–5 with BGG's color band; null when unknown or from fewer than MIN_WEIGHT_VOTES votes. */
  weight = computed(() => {
    const s = this.bggData.stats(this.bggId());
    if (!s?.weight || (s.weightVotes > 0 && s.weightVotes < MIN_WEIGHT_VOTES)) return null;
    return { text: s.weight.toFixed(1), band: s.weight < 3 ? 'light' : s.weight < 4 ? 'mid' : 'heavy' };
  });
  rating = computed(() => {
    const s = this.bggData.stats(this.bggId());
    return s?.rating && s.ratings >= MIN_RATINGS ? s.rating.toFixed(1) : '';
  });
}
