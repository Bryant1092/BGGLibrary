import { inject, Injectable } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { catchError, filter, map, Observable, of, switchMap, take, timeout } from 'rxjs';
import { BggItem } from '../model/bgg.model';
import { deskManual } from '../util/desk-state';
import { itemFromSaved } from '../util/saved-game';
import { BggService } from './bgg.service';
import { GameDetailsCache } from './game-details-cache';
import { LocalSearchService } from './local-search.service';
import { NetworkHealth } from './network-health';

/** How long a tap waits for the live record before using what the phone has. Normal answers: 0.3–3 s. */
const LIVE_WAIT_MS = 4_000;

/**
 * One game's record for opening its pop-up or adding it to a list, whatever state the network
 * is in (outage tests, 2026-12-16). Before, shelf rows, Top 100 / Most played rows and Friends'
 * picks needed Tabletop.Events to answer: while it was down they said "Couldn't open this game",
 * did nothing at all, or couldn't add the game.
 *
 * Order: the live record (if it comes within LIVE_WAIT_MS), then the last details this phone saw
 * (GameDetailsCache), then the saved search list ("Status unknown"). When statuses are already
 * known to be stale (offline, Tabletop.Events failing, desk-down switch) it doesn't wait at all.
 * null only for a game the phone has never heard of.
 */
@Injectable({ providedIn: 'root' })
export class GameLookup {
  private bgg = inject(BggService);
  private health = inject(NetworkHealth);
  private cache = inject(GameDetailsCache);
  private local = inject(LocalSearchService);
  private localReady$ = toObservable(this.local.ready);

  get(id: string): Observable<BggItem | null> {
    if (this.health.statusesStale() || deskManual()) return this.saved(id, false);
    return this.bgg.getBggGameInfo(id).pipe(
      timeout(LIVE_WAIT_MS),
      map(r => r?.result?.id ? r.result : null),
      catchError(() => of(null)),
      // Timed out while statuses still look live: the last seen record could pass for current,
      // so it's marked "Status unknown" (when they're stale its status shows grey instead).
      switchMap(item => item ? of(item) : this.saved(id, !this.health.statusesStale())));
  }

  /** What the phone has: the last seen details, else the saved search list. */
  private saved(id: string, hideStatus: boolean): Observable<BggItem | null> {
    const seen = this.cache.items().get(id);
    if (seen) return of(hideStatus ? { ...seen, status_unknown: true } : seen);
    return this.localReady$.pipe(
      filter(Boolean), take(1),
      timeout({ first: 10_000, with: () => of(false) }),
      map(ready => {
        const g = ready ? this.local.all().find(x => x.id === id) : undefined;
        return g ? itemFromSaved(g) : null;
      }));
  }
}
