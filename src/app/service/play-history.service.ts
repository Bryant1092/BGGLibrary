import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of } from 'rxjs';
import { venueKey } from '../config/venues';
import { addTally, DEFAULT_SETTINGS, EstimateSettings, emptyTally, estimateTime, ExpectedOut, expectedOut, Prior, priorFrom, similarGroup, Tally, tallyOf, TimeEstimate } from '../util/play-estimate';
import { conventionStarted, currentOrNextConvention } from '../util/library-time';
import { BggDataService } from './bgg-data.service';
import { ConPlayTimesService } from './con-play-times.service';

/** A season's history file (public/con-times/*.json, scripts/save-con-times.mjs). */
interface SeasonFile {
  season: string;
  cons: { conId: string; conName: string }[];
  /** key -> [total minutes out, plays, total minutes on shelf, times, out bands?, shelf bands?] */
  games: Record<string, [number, number, number, number, string?, string?]>;
}

interface SeasonTallies { out: Map<string, Tally>; shelf: Map<string, Tally>; }

export interface PlayEstimate {
  /** Typical time out per checkout. */
  out: TimeEstimate | null;
  /** Typical time on the shelf between a check-in and the next checkout. */
  shelf: TimeEstimate | null;
  /** Plays during the con happening now (0 between cons). */
  playsNow: number;
  /** Plays at past cons (both seasons). */
  playsBefore: number;
  /** When the live numbers were last updated (ms), only while a con is on. */
  updatedAt: number | null;
}

const SEASONS = ['BGG.CON Fall', 'BGG.CON Spring'] as const;
const FILES: Record<string, string> = { 'BGG.CON Fall': 'con-times/fall.json', 'BGG.CON Spring': 'con-times/spring.json' };
/** All-time averages past this (10 h) are a copy that sat checked out, not a play time. */
const MAX_LIBRARY_AVERAGE_MIN = 600;

/** Same key as the server: copies of a game count together. */
export function playKey(game: { bgg_id?: number | null; name?: string }): string {
  return game.bgg_id ? `bgg:${game.bgg_id}` : `name:${String(game.name || '').trim().toLowerCase()}`;
}

/**
 * Play times from every saved con plus the one happening now (owner, 2026-12-16): Fall and Spring
 * kept apart, each con adding to its own season, the live con's plays joining as they happen.
 * The math is in util/play-estimate.ts.
 *
 * Cost: two small files (~70 KB per season, saved for offline by the service worker), loaded the
 * first time a game pop-up opens; the live document is the one ConPlayTimesService already reads.
 */
@Injectable({ providedIn: 'root' })
export class PlayHistoryService {
  private http = inject(HttpClient);
  private live = inject(ConPlayTimesService);
  private bgg = inject(BggDataService);

  private files = toSignal(
    forkJoin(SEASONS.map(s => this.http.get<SeasonFile>(FILES[s]).pipe(catchError(() => of(null))))),
    { initialValue: null });

  /**
   * Settings tuned on real returns after a con (scripts/score-play-estimates.mjs writes
   * public/con-times/tuning.json); the defaults until the first tuning, or if the file can't load.
   */
  private tuning = toSignal(this.http.get<{ settings?: Partial<EstimateSettings> }>('con-times/tuning.json').pipe(catchError(() => of(null))), { initialValue: null });
  readonly settings = computed<EstimateSettings>(() => ({ ...DEFAULT_SETTINGS, ...(this.tuning()?.settings || {}) }));

  /** Likely total time out for a copy out `elapsed` open minutes, with the tuned settings. */
  expectedOut(est: TimeEstimate, elapsed: number): ExpectedOut | null {
    return expectedOut(est, elapsed, this.settings());
  }

  /** Whether the live document is the con happening now (otherwise it's the last con's). */
  private liveIsNow = computed(() => {
    const d = this.live.current(), con = currentOrNextConvention();
    return !!d && !!con && d.conId === con.tteConventionId && conventionStarted(con);
  });

  /** Per season, per game: saved cons plus the live con (unless it's already saved). */
  private seasons = computed(() => {
    const out = new Map<string, SeasonTallies>(SEASONS.map(s => [s, { out: new Map(), shelf: new Map() }]));
    const add = (season: string, key: string, o: Tally, sh: Tally) => {
      const t = out.get(season);
      if (!t) return;
      t.out.set(key, addTally(t.out.get(key) || emptyTally(), o));
      t.shelf.set(key, addTally(t.shelf.get(key) || emptyTally(), sh));
    };
    const files = this.files() || [];
    files.forEach((f, i) => {
      if (!f?.games) return;
      for (const [key, [o, on, s, sn, ob, sb]] of Object.entries(f.games)) add(SEASONS[i], key, tallyOf(o, on, ob), tallyOf(s, sn, sb));
    });
    const d = this.live.current();
    const season = venueKey(d?.conName);
    const saved = files.some(f => f?.cons.some(c => c.conId === d?.conId));
    if (d && season && !saved) {
      // Live rows are averages × counts, so they add up the same way as the saved totals.
      for (const [key, [o, on, s, sn, ob, sb]] of Object.entries(d.games)) add(season, key, tallyOf(o * on, on, ob), tallyOf(s * sn, sn, sb));
    }
    return out;
  });

  /** Similar-games groups (util/play-estimate.ts similarGroup) over every season. */
  private groups = computed(() => {
    const out = new Map<string, Tally>(), shelf = new Map<string, Tally>();
    if (!this.bgg.ready()) return { out, shelf };
    for (const t of this.seasons().values()) {
      for (const [key, tally] of t.out) {
        const g = key.startsWith('bgg:') ? this.groupOf(Number(key.slice(4))) : null;
        if (!g) continue;
        for (const name of new Set([g.fine, g.coarse])) {
          out.set(name, addTally(out.get(name) || emptyTally(), tally));
          shelf.set(name, addTally(shelf.get(name) || emptyTally(), t.shelf.get(key)!));
        }
      }
    }
    return { out, shelf };
  });

  private groupOf(bggId: number | null | undefined) {
    const s = this.bgg.stats(bggId);
    return s ? similarGroup(s.box[3] || s.box[2], s.weight) : null;
  }

  private priorFor(which: 'out' | 'shelf', bggId: number | null | undefined): Prior | null {
    const g = this.groupOf(bggId);
    const groups = this.groups()[which];
    return g ? priorFrom(groups.get(g.fine)) ?? priorFrom(groups.get(g.coarse)) : null;
  }

  /** Estimates for a game; null until the history files load (or if they can't). */
  estimateFor(game: { bgg_id?: number | null; name?: string; average_seconds_checked_out?: number }): PlayEstimate | null {
    if (!this.files()) return null;
    const key = playKey(game);
    const thisSeason = venueKey(currentOrNextConvention()?.name) ?? 'BGG.CON Fall';
    const pick = (which: 'out' | 'shelf') => {
      const here = emptyTally(), there = emptyTally();
      for (const [season, t] of this.seasons()) addTally(season === thisSeason ? here : there, t[which].get(key) || emptyTally());
      return { here, there };
    };
    const out = pick('out'), shelf = pick('shelf');
    // No similar games: the library's own all-time average (includes overnight time, so only a
    // last resort; never used for shelf time, which the library doesn't track).
    const avgMin = (game.average_seconds_checked_out || 0) / 60;
    const library: Prior | null = avgMin > 0 && avgMin < MAX_LIBRARY_AVERAGE_MIN ? { minutes: avgMin, kind: 'library' } : null;
    const liveRow = this.liveIsNow() ? this.live.current()?.games[key] : undefined;
    const playsNow = liveRow?.[1] ?? 0;
    return {
      out: estimateTime(out.here, out.there, this.priorFor('out', game.bgg_id) ?? library, this.settings()),
      // Shelf time from the game's own numbers only when it has some: a prior alone says
      // nothing about this game's popularity.
      shelf: shelf.here.n + shelf.there.n ? estimateTime(shelf.here, shelf.there, this.priorFor('shelf', game.bgg_id), this.settings()) : null,
      playsNow,
      playsBefore: out.here.n + out.there.n - playsNow,
      updatedAt: this.liveIsNow() ? this.live.current()?.updatedAt?.toMillis?.() ?? null : null,
    };
  }
}
