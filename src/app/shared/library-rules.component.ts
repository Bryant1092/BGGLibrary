import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CONVENTIONS, LibraryDay, LIBRARY_RULES } from '../config/conventions';
import { currentOrNextConvention, dallasDateKey } from '../util/library-time';

/**
 * "How the library works": checkout rules plus this con's hours, in a sheet opened by tapping the
 * Open/Closed status in the Library header (new-user walkthrough, 2026-12-29). Before, the rules
 * were 4 taps away in Events › Info › Con guide › Library Information, so first-timers found the
 * one-game-per-badge rule and due times by surprise at the desk. The status was chosen as the way
 * in because it already sits in the header (no new button) and already talks about the library.
 *
 * Kept short on purpose: five rules a person needs at the desk. The official page stays the full
 * source (the link at the bottom).
 */
@Component({
  selector: 'app-library-rules',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: flex; flex-direction: column; gap: 14px; }
    ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 12px; }
    li { display: flex; gap: 12px; align-items: flex-start; }
    .n { flex: none; width: 32px; height: 32px; border-radius: 10px; background: var(--bl-accent-soft); color: var(--bl-accent-text);
      font-weight: 800; font-size: 15px; display: flex; align-items: center; justify-content: center; }
    .t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .t strong { font-size: 16px; line-height: 22px; }
    .t span { font-size: 15px; line-height: 21px; color: var(--bl-muted); }
    .hours { border-radius: 12px; background: var(--bl-field); padding: 10px 14px; }
    .hours h3 { margin: 0 0 6px; font-size: 15px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th { text-align: left; font-weight: 600; padding: 3px 0; }
    td { text-align: right; padding: 3px 0; color: var(--bl-muted); white-space: nowrap; }
    tr.today th, tr.today td { color: var(--bl-text); font-weight: 800; }
  `,
  template: `
    <ol>
      <li><span class="n" aria-hidden="true">1</span><span class="t"><strong>Your badge is your library card</strong>
        <span>One base game (plus its expansions) per badge at a time. Everyone in your group checks out their own.</span></span></li>
      <li><span class="n" aria-hidden="true">2</span><span class="t"><strong>New games: back in {{ rules.newGameHours }} hours</strong>
        <span>Other games: {{ rules.otherGameHours }} hours. New games have a blue barcode; older ones white, card and small box games yellow. Each game's pop-up shows its due time.</span></span></li>
      <li><span class="n" aria-hidden="true">3</span><span class="t"><strong>Overnight doesn't count</strong>
        <span>Midnight to 8 AM is skipped, so a game checked out at 11 PM isn't due at 3 AM.</span></span></li>
      <li><span class="n" aria-hidden="true">4</span><span class="t"><strong>After closing, use the hotel front desk</strong>
        <span>Late returns are checked in when the library opens again.</span></span></li>
      @if (convention().hasHotGames) {
        <li><span class="n" aria-hidden="true">5</span><span class="t"><strong>Can't find it? Try Hot Games</strong>
          <span>Some popular games live on the Hot Games tables instead of the shelves. No checkout needed there.</span></span></li>
      }
    </ol>
    @if (convention(); as c) {
      <div class="hours">
        <h3>{{ c.name }} library hours</h3>
        <table>
          @for (day of c.days; track day.date) {
            <tr [class.today]="day.date === todayKey()"><th scope="row">{{ dayName(day) }}{{ day.date === todayKey() ? ' (today)' : '' }}</th><td>{{ hours(day) }}</td></tr>
          }
        </table>
      </div>
    }
  `,
})
export class LibraryRulesComponent {
  now = input(Date.now());
  readonly rules = LIBRARY_RULES;
  convention = computed(() => currentOrNextConvention(this.now()) ?? CONVENTIONS[CONVENTIONS.length - 1]);
  todayKey = computed(() => dallasDateKey(this.now()));

  /** "Saturday, Nov 21" (same as the Account tab's hours card). */
  dayName(day: LibraryDay): string {
    const [y, m, d] = day.date.split('-').map(Number);
    // Noon UTC keeps the calendar date the same in every US time zone.
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  /** "8 AM – midnight". */
  hours(day: LibraryDay): string {
    const label = (t: string) => {
      const [h, mi] = t.split(':').map(Number);
      if (h === 24 || h === 0) return 'midnight';
      return `${h % 12 || 12}${mi ? ':' + String(mi).padStart(2, '0') : ''} ${h >= 12 ? 'PM' : 'AM'}`;
    };
    return `${label(day.open)} – ${label(day.close)}`;
  }
}
