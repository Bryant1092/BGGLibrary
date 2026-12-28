import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { catchError, filter, map, Observable, of, shareReplay, take, timeout } from 'rxjs';
import { BggItem } from '../model/bgg.model';
import { BggService } from './bgg.service';
import { correctRow } from '../util/game-corrections';
import { LocalSearchService, SearchGame } from './local-search.service';
import { NetworkHealth } from './network-health';

/** One game from a shelf list (built at deploy by scripts/build-shelf-index.mjs). */
export interface ShelfGame {
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  minMinutes: number;
  maxMinutes: number;
  thumb: string;
}

export interface ShelfInfo {
  shelf: string;
  slug: string;
  count: number;
}

export interface ShelfIndex {
  builtAt: string;
  total: number;
  thumbHost: string;
  shelves: ShelfInfo[];
}

/** A row's live status counts as current for this long; scrolling back to it after that re-checks. */
const FRESH_MS = 2 * 60_000;
/** Status checks in flight at once: fast enough while scrolling, gentle on Tabletop.Events. */
const PARALLEL = 4;
/**
 * Rows seen while scrolling that keep their place at the front of the line, at most. A fling past a
 * long shelf used to line up every row it passed, so the rows on screen waited behind dozens already
 * gone (2026-12-28). Past this, the longest-waiting move to the back (`passed`): still checked, in
 * case they're still on screen (a tall iPad shows ~30 rows), but after everything newer.
 */
const SEEN_WAITING_MAX = 24;

/**
 * "Browse a shelf" data.
 *
 * Which games are on which shelf comes from lists built at deploy
 * (public/shelves/, see scripts/build-shelf-index.mjs), because Tabletop.Events
 * can't filter by shelf. Those lists never say whether a game is checked out:
 * that's fetched live, one game at a time, only for rows that scroll into view
 * (want()), and kept for two minutes. A 700-game shelf therefore costs a
 * handful of requests, not 700.
 *
 * The shelf files are cached by the service worker after first use
 * (ngsw-config "shelves" group), so a shelf opened once also works offline.
 *
 * Offline before a shelf was ever opened (offline test, 2026-12-16): the shelf picker was empty
 * and no shelf opened. Now the shelves are rebuilt on the phone from the saved search list,
 * which is saved for offline on the first visit and carries every game's shelf. Checked to be
 * identical to the shelf files (same 32 shelves, counts, games and order: both are built by
 * scripts/build-shelf-index.mjs with the same sort), so it costs no extra download.
 */
@Injectable({ providedIn: 'root' })
export class ShelfService {
  private http = inject(HttpClient);
  private bgg = inject(BggService);

  /** Live game details by id (status, due time…), filled in as rows appear. */
  readonly live = signal<Map<string, BggItem>>(new Map());
  private fetchedAt = new Map<string, number>();
  private pending = new Set<string>();
  /** Rows that came into view, newest first: what's on screen now is checked before what scrolled past. */
  private seen: string[] = [];
  /** Asked for all at once (wantAll: "Available now" over search results), checked in order after seen rows. */
  private bulk: string[] = [];
  /** Seen rows pushed back by newer ones (SEEN_WAITING_MAX), checked last, most recent first. */
  private passed: string[] = [];
  /** Rows seen in the current moment, added to `seen` together so they keep top-to-bottom order. */
  private arriving: string[] = [];
  private running = 0;
  private health = inject(NetworkHealth);
  private resumeTimer?: ReturnType<typeof setTimeout>;
  private index$?: Observable<ShelfIndex | null>;
  private shelves = new Map<string, Observable<ShelfGame[] | null>>();
  private localSearch = inject(LocalSearchService);
  /** The saved search list once it has loaded; null if it can't (e.g. never saved, offline). */
  private saved$: Observable<SearchGame[] | null> = toObservable(this.localSearch.ready).pipe(
    filter(Boolean), take(1), map(() => this.localSearch.all()),
    timeout({ first: 10_000, with: () => of(null) }));

  /** Starts checks while there's room (PARALLEL at once): rows on screen first, then bulk ones. */
  private pump(): void {
    // "Too busy" pause (NetworkHealth.busy): the line waits and starts again when the pause ends,
    // so rows already on screen get their status without having to be scrolled past again.
    if (this.health.paused()) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = setTimeout(() => this.pump(), Math.max(0, this.health.busyUntil() - Date.now()) + 50);
      return;
    }
    while (this.running < PARALLEL) {
      const id = this.seen.shift() ?? this.bulk.shift() ?? this.passed.shift();
      if (!id) return;
      this.running++;
      this.bgg.getBggGameInfo(id).pipe(
        map(r => r?.result as BggItem | undefined),
        catchError(() => of(undefined)),
      ).subscribe(item => {
        this.running--;
        // Turned away because a pause started while it was out: back to the front of the line.
        if (!item?.id && this.health.paused()) { this.seen.unshift(id); this.pump(); return; }
        this.pending.delete(id);
        // Offline or failed: the row keeps "Checking…" and retries when seen again.
        if (item?.id) {
          this.fetchedAt.set(id, Date.now());
          this.live.update(m => new Map(m).set(id, item));
        }
        this.pump();
      });
    }
  }

  private needs(id: string): boolean {
    return !this.pending.has(id) && Date.now() - (this.fetchedAt.get(id) || 0) >= FRESH_MS;
  }

  /** Which shelves exist (letters, NEW, racks, bins) and how many games each has. */
  index(): Observable<ShelfIndex | null> {
    // Relative URL so it works under the app's base path (/BGGLibrary/ on GitHub Pages).
    return this.index$ ??= this.http.get<ShelfIndex>('shelves/index.json').pipe(
      // Offline and never saved: the same index, rebuilt from the saved search list. Not kept,
      // so the real file is asked for again next time.
      catchError(() => { this.index$ = undefined; return this.saved$.pipe(map(games => games && shelfIndexFrom(games))); }),
      shareReplay(1)
    );
  }

  /** The games on one shelf, A–Z. */
  games(info: ShelfInfo, thumbHost: string): Observable<ShelfGame[] | null> {
    let games$ = this.shelves.get(info.slug);
    if (!games$) {
      games$ = this.http.get<{ games: [string, string, number, number, number, number, string][] }>(`shelves/${info.slug}.json`).pipe(
        // correctRow: fills player counts / times the library left blank (util/game-corrections.ts).
        map(file => file.games.map(([id, name, minPlayers, maxPlayers, minMinutes, maxMinutes, thumb]) => correctRow({
          id, name, minPlayers, maxPlayers, minMinutes, maxMinutes,
          // "~" stands for BGG's image host (stored once to keep the files small).
          thumb: thumb.startsWith('~') ? thumbHost + thumb.slice(1) : thumb,
        }))),
        // Offline and never saved: this shelf's games from the saved search list (same order).
        catchError(() => {
          this.shelves.delete(info.slug);
          return this.saved$.pipe(map(games => games && shelfGamesFrom(games, info.shelf)));
        }),
        shareReplay(1)
      );
      this.shelves.set(info.slug, games$);
    }
    return games$;
  }

  /**
   * Asks for a game's live status (a row came into view). Skipped if fresh or already asked. Rows
   * arriving together (a screenful) join the front of the line as a group, top to bottom; a row
   * seen again while still waiting moves back to the front.
   */
  want(id: string): void {
    if (this.arriving.includes(id)) return;
    // Still waiting (seen earlier, or in a bulk request): move it up. Otherwise only if not
    // fresh and not already being checked.
    const waiting = [this.seen, this.bulk, this.passed].find(q => q.includes(id));
    if (waiting) waiting.splice(waiting.indexOf(id), 1);
    else if (!this.needs(id)) return;
    this.pending.add(id);
    if (!this.arriving.length) queueMicrotask(() => this.flushArriving());
    this.arriving.push(id);
  }

  private flushArriving(): void {
    this.seen.unshift(...this.arriving);
    this.arriving = [];
    // Older sightings beyond the limit wait behind everything else, newest of them first.
    this.passed.unshift(...this.seen.splice(SEEN_WAITING_MAX));
    this.pump();
  }

  /** Asks for several games' status in this order, after any rows on screen (e.g. every search match for "Available now"). */
  wantAll(ids: string[]): void {
    for (const id of ids) {
      if (!this.needs(id)) continue;
      this.pending.add(id);
      this.bulk.push(id);
    }
    this.pump();
  }
}

/** The shelf index (ShelfService.index) rebuilt from the saved search list. */
export function shelfIndexFrom(games: SearchGame[]): ShelfIndex {
  const counts = new Map<string, number>();
  for (const g of games) if (g.shelf) counts.set(g.shelf, (counts.get(g.shelf) || 0) + 1);
  // Same order as scripts/build-shelf-index.mjs; the slug only keys the phone's copy.
  const shelves = [...counts].map(([shelf, count]) => ({ shelf, slug: 'saved-' + shelf, count }))
    .sort((a, b) => a.shelf.localeCompare(b.shelf));
  // thumbHost '': the saved list's covers are already full links.
  return { builtAt: '', total: games.length, thumbHost: '', shelves };
}

/** One shelf's games, in shelf order, from the saved search list (already in that order). */
export function shelfGamesFrom(games: SearchGame[], shelf: string): ShelfGame[] {
  return games.filter(g => g.shelf === shelf).map(({ id, name, minPlayers, maxPlayers, minMinutes, maxMinutes, thumb }) =>
    ({ id, name, minPlayers, maxPlayers, minMinutes, maxMinutes, thumb }));
}
