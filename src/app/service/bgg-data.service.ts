import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { catchError, map, Observable, of, shareReplay } from 'rxjs';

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
}

export type WeightBand = 'light' | 'medium' | 'heavy';

/** Must match CHUNKS in scripts/bgg-ratings.mjs. */
const CHUNKS = 32;
const IMG_HOST = 'https://cf.geekdo-images.com/';
/** Fewer ratings than this: the average isn't shown as a score to sort by (Baymard: small samples aren't trusted). */
export const MIN_RATINGS = 30;

type Row = [number, number, number, number, number, number, number, number[], number[], number[]];

/**
 * BoardGameGeek data for the Library's filters and sorts and the game pop-up.
 * ratings.json (~0.6 MB) loads once in the background at start; the service worker keeps it for
 * offline use like the search list.
 */
@Injectable({ providedIn: 'root' })
export class BggDataService {
  private http = inject(HttpClient);
  private rows = signal<Record<string, Row> | null>(null);
  private tags = signal<Record<string, [string, 'c' | 'm']>>({});
  /** When the numbers were downloaded from BGG (ISO), for "BGG data from Dec 15". */
  readonly fetchedAt = signal('');
  readonly ready = computed(() => this.rows() !== null);
  private loading = false;
  private chunks = new Map<number, Observable<Record<string, BggDetails>>>();

  constructor() {
    this.load();
  }

  load(): void {
    if (this.ready() || this.loading) return;
    this.loading = true;
    // Relative URL: works under the app's base path (/BGGLibrary/ on GitHub Pages).
    this.http.get<{ fetchedAt: string; games: Record<string, Row>; tags?: Record<string, [string, 'c' | 'm']> }>('bgg/ratings.json').subscribe({
      next: file => {
        this.tags.set(file.tags || {});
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
    };
  }

  /** Every game with BGG data: [bggId, stats] (for "More like this"). */
  readonly all = computed(() => Object.keys(this.rows() || {}).map(id => [Number(id), this.stats(Number(id))!] as const));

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

/** "3–4" / "2" (BGG's "best with" range). */
export function bestText(s: Pick<BggStats, 'bestMin' | 'bestMax'>): string {
  if (!s.bestMin) return '';
  return s.bestMin === s.bestMax ? String(s.bestMin) : `${s.bestMin}–${s.bestMax}`;
}
