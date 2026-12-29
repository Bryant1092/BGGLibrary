import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { catchError, map, Observable, of, shareReplay } from 'rxjs';
import { afterFirstScreen } from '../util/first-screen';
import { setBggBoxLookup } from '../util/game-corrections';

/**
 * One game's BoardGameGeek numbers (public/bgg/ratings.json, made by scripts/bgg-ratings.mjs with
 * the app's approved BGG XML API token). Phones never call BGG: the file ships with the app.
 */
export interface BggStats {
  /** Average rating 0–10 (0 = none). */
  rating: number;
  /** How many people rated it: an average from a handful of ratings means little. */
  ratings: number;
  /** Complexity 1–5 (0 = no votes). */
  weight: number;
  /** BGG board game rank (0 = not ranked, e.g. expansions). */
  rank: number;
  /** "Best with" from BGG's player-count poll (0 = no clear answer or under 10 votes). */
  bestMin: number;
  bestMax: number;
  isExpansion: boolean;
  /** Category and mechanic ids (names in BggDataService.tagName). */
  tags: number[];
  /** This game's expansions that are in the library (BGG ids). */
  expansions: number[];
  /** For an expansion: the base games it needs (BGG ids). */
  bases: number[];
  // ---- Added 2026-12-15 (0 / empty in files downloaded before) ----
  /** BGG's "Geek rating": the average pulled toward ~5.5 until many people rate it (what BGG ranks by). */
  geekRating: number;
  /** How many people voted on the weight. */
  weightVotes: number;
  /** BGG's box numbers: [minPlayers, maxPlayers, minMinutes, maxMinutes] (0 = unknown). */
  box: [number, number, number, number];
  /** Ranks within BGG's kinds, e.g. { partygames: 32 }. */
  kindRanks: Record<string, number>;
  /** Series ids ("Catan", "Ticket to Ride"); names in BggDataService.seriesName. */
  series: number[];
}

/** The longer text, downloaded only when a game is opened (public/bgg/details/<id % 32>.json). */
export interface BggDetails {
  /** Description (up to ~1,500 characters, line breaks kept). */
  d: string;
  /** Minimum age on the box (0 = unknown). */
  age: number;
  year: number;
  /** Full-size cover ("~" = https://cf.geekdo-images.com/). */
  img: string;
  /** Language dependence, BGG's poll: 1 no text … 5 unplayable without reading the language (0 = unknown). */
  lang: number;
  /** Designers (up to 3). */
  des: string[];
  /** For an expansion: its base games' names. */
  bn: string[];
  /** Minimum age by players' votes (median, from 10+ votes; 0 = unknown). Added 2026-12-15. */
  pa?: number;
}

export type WeightBand = 'light' | 'medium' | 'heavy';

/** Must match CHUNKS in scripts/bgg-ratings.mjs. */
const CHUNKS = 32;
/** Cover-link files (public/bgg/images/<id % 64>.json, ~16 KB each); must match scripts/bgg-ratings.mjs. */
const IMG_CHUNKS = 64;
const IMG_HOST = 'https://cf.geekdo-images.com/';
/**
 * Fewer weight votes than this: the weight is flagged in the pop-up and left out of the Weight
 * filter. 3, not more: in this library (Dec 2026) 613 weights come from 1 vote and 523 from 2,
 * while a line at 5 would have hidden a quarter of all weighted games (1,913).
 */
export const MIN_WEIGHT_VOTES = 3;

/** BGG's kinds of game, for "#32 in Party Games". */
export const KIND_NAMES: Record<string, string> = {
  abstracts: 'Abstract Games', cgs: 'Customizable Games', childrensgames: "Children's Games", familygames: 'Family Games',
  partygames: 'Party Games', strategygames: 'Strategy Games', thematic: 'Thematic Games', wargames: 'Wargames',
};

/** Fewer ratings than this: the average isn't shown as a score to sort by (Baymard: small samples aren't trusted). */
export const MIN_RATINGS = 30;

type Row = [number, number, number, number, number, number, number, number[], number[], number[],
  number?, number?, [number, number, number, number]?, Record<string, number>?, number[]?];

/**
 * BoardGameGeek data for the Library's filters and sorts and the game pop-up.
 * ratings.json (~0.6 MB) loads once in the background, right after the search list (the game list
 * needs that one first; stress test Dec 2026: on slow Wi-Fi the two downloading together made the
 * list ~10 s later). The service worker keeps it for offline use like the search list.
 */
@Injectable({ providedIn: 'root' })
export class BggDataService {
  private http = inject(HttpClient);
  private rows = signal<Record<string, Row> | null>(null);
  private tags = signal<Record<string, [string, 'c' | 'm']>>({});
  private seriesNames = signal<Record<string, string>>({});
  /** When the numbers were downloaded from BGG (ISO), for "BGG data from Dec 15". */
  readonly fetchedAt = signal('');
  readonly ready = computed(() => this.rows() !== null);
  private loading = false;
  private chunks = new Map<number, Observable<Record<string, BggDetails>>>();
  private imgChunks = new Map<number, Observable<Record<string, string>>>();

  constructor() {
    afterFirstScreen(() => this.load(), 15_000);
  }

  load(): void {
    if (this.ready() || this.loading) return;
    this.loading = true;
    // Relative URL: works under the app's base path (/BGGLibrary/ on GitHub Pages).
    this.http.get<{ fetchedAt: string; games: Record<string, Row>; tags?: Record<string, [string, 'c' | 'm']>; series?: Record<string, string> }>('bgg/ratings.json').subscribe({
      next: file => {
        this.tags.set(file.tags || {});
        this.seriesNames.set(file.series || {});
        // Live library records with blank player counts / times get BGG's box numbers (util/game-corrections.ts).
        setBggBoxLookup(id => file.games[id]?.[12] ?? null);
        this.fetchedAt.set(file.fetchedAt);
        this.rows.set(file.games);
        this.loading = false;
      },
      error: () => { this.loading = false; },
    });
  }

  stats(bggId: number | null | undefined): BggStats | null {
    const r = bggId ? this.rows()?.[bggId] : undefined;
    if (!r) return null;
    // Rows from before 2026-12-15 had only the first six fields.
    return {
      rating: r[0], weight: r[1], rank: r[2], bestMin: r[3], bestMax: r[4], ratings: r[5],
      isExpansion: !!r[6], tags: r[7] || [], expansions: r[8] || [], bases: r[9] || [],
      geekRating: r[10] || 0, weightVotes: r[11] || 0, box: r[12] || [0, 0, 0, 0], kindRanks: r[13] || {}, series: r[14] || [],
    };
  }

  /** Every game with BGG data: [bggId, stats] (for "More like this"). */
  readonly all = computed(() => Object.keys(this.rows() || {}).map(id => [Number(id), this.stats(Number(id))!] as const));

  /** "Ticket to Ride" (BGG's "(Official)"-style notes dropped). */
  seriesName(id: number): string { return (this.seriesNames()[id] || '').replace(/\s*\([^)]*\)$/, ''); }

  tagName(id: number): string { return this.tags()[id]?.[0] ?? ''; }
  isCategory(id: number): boolean { return this.tags()[id]?.[1] === 'c'; }

  /** Description, age, cover… for one game; null if it can't be loaded (offline before ever opening it). */
  details(bggId: number): Observable<BggDetails | null> {
    const n = bggId % CHUNKS;
    let chunk = this.chunks.get(n);
    if (!chunk) {
      chunk = this.http.get<Record<string, BggDetails>>(`bgg/details/${n}.json`).pipe(
        // A failed download isn't kept, so the next open tries again.
        catchError(() => { this.chunks.delete(n); return of({} as Record<string, BggDetails>); }),
        shareReplay(1));
      this.chunks.set(n, chunk);
    }
    return chunk.pipe(map(c => c[bggId] ?? null));
  }

  /**
   * Saves the "About" details files for these games on the phone, for the game pop-up offline
   * (offline audit, 2026-12-16). Each file holds 1/32 of all games (~117 KB compressed), so this
   * asks only for files not already saved (the service worker keeps them, ngsw-config
   * "bgg-details"), one at a time, without reading them into memory. Returns how many it fetched.
   */
  async saveDetailsForOffline(bggIds: number[]): Promise<number> {
    if (typeof caches === 'undefined') return 0;
    const files = [...new Set(bggIds.filter(id => id > 0).map(id => id % CHUNKS))]
      .map(n => new URL(`bgg/details/${n}.json`, document.baseURI).href);
    let fetched = 0;
    for (const url of files) {
      if (!navigator.onLine) break;
      if (await caches.match(url).catch(() => undefined)) continue;
      try { const r = await fetch(url); await r.arrayBuffer(); if (r.ok) fetched++; } catch { break; }
    }
    return fetched;
  }

  /**
   * A game's full-size cover link from the small cover-link files, for "More like this" (2026-12-16):
   * the details files would cost ~290 KB each for one link. Null if unknown or offline.
   */
  coverLink(bggId: number): Observable<string | null> {
    const n = bggId % IMG_CHUNKS;
    let chunk = this.imgChunks.get(n);
    if (!chunk) {
      chunk = this.http.get<Record<string, string>>(`bgg/images/${n}.json`).pipe(
        catchError(() => { this.imgChunks.delete(n); return of({} as Record<string, string>); }),
        shareReplay(1));
      this.imgChunks.set(n, chunk);
    }
    return chunk.pipe(map(c => c[bggId] ? this.imageUrl(c[bggId]) : null));
  }

  imageUrl(img: string): string {
    return img.startsWith('~') ? IMG_HOST + img.slice(1) : img;
  }
}

/** BGG weight bands as players say them: Light under 2, Medium 2 to 3, Heavy 3 and up. */
export function weightBand(weight: number): WeightBand | null {
  if (!weight) return null;
  return weight < 2 ? 'light' : weight < 3 ? 'medium' : 'heavy';
}

export const WEIGHT_LABELS: Record<WeightBand, string> = { light: 'Light', medium: 'Medium', heavy: 'Heavy' };

/** "12.3k" / "845". */
export function countText(n: number): string {
  return n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n);
}

/**
 * Row line 4 for the BGG sorts (row redesign 2026-12-16): the number the list is ordered by,
 * on its own line so the rating spot on line 3 never changes meaning. "" for other sorts.
 * The rating count shows only for "Highest rated" (owner's choice): on every row it would push
 * line 3 onto two lines on smaller phones.
 */
export function bggSortWhy(s: BggStats | null, sort: string): string {
  if (!s) return '';
  if (sort === 'rank') return s.rank ? `BGG #${s.rank.toLocaleString('en-US')}` : 'Not ranked on BGG';
  if (sort === 'rating') return s.ratings ? `${countText(s.ratings)} ${s.ratings === 1 ? 'rating' : 'ratings'}` : '';
  return '';
}

/** "3–4" / "2" (BGG's "best with" range). */
export function bestText(s: Pick<BggStats, 'bestMin' | 'bestMax'>): string {
  if (!s.bestMin) return '';
  return s.bestMin === s.bestMax ? String(s.bestMin) : `${s.bestMin}–${s.bestMax}`;
}
