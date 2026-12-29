import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { correctRow } from '../util/game-corrections';
import { markFirstScreenReady } from '../util/first-screen';
import { copyKey } from '../util/game-format';

/** One game in the saved search list (public/shelves/search.json). */
export interface SearchGame {
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  minMinutes: number;
  maxMinutes: number;
  thumb: string;
  shelf: string;
  /** When it was added to the library (ms), for "Newest". */
  added: number;
  /** All-time checkouts, for "Most played (all time)". */
  checkouts: number;
  /** BoardGameGeek id (0 = none), to join BggDataService's rating / weight / types. */
  bggId: number;
  /** Name for matching: no accents or punctuation, lowercase, padded with spaces. */
  key: string;
}

/** BGG's picture number in an image link ("…/pic8402537.jpg" -> "pic8402537"). */
export function picOf(url: string | null | undefined): string | undefined {
  // From the file name at the end: links can contain "pic1" inside their random code (Pug Time).
  return (url || '').match(/\/(pic\d+)\.\w+$/)?.[1];
}

/** "Ádiós, Calavera!" -> " adios calavera ": accents, case and punctuation don't matter. */
export function searchKey(text: string): string {
  return ' ' + text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
}

/**
 * Search results, best match first (new-user walkthrough, 2026-12-29): typing "heat" listed
 * "Beat the Heat" and "Feel the Heat" above Heat: Pedal to the Metal, because results were A–Z.
 *  1. the exact title ("azul" → Azul),
 *  2. titles that start with what was typed ("heat" → Heat: Pedal to the Metal, Heat: Heavy Rain),
 *     most-rated on BoardGameGeek first, so the game people mean beats its expansions,
 *  3. everything else that matched, still A–Z so the long tail stays easy to scan.
 * `popularity` is the BGG rating count (0 when unknown). Stable: ties keep the A–Z order.
 */
export function searchRank<T extends { key: string }>(games: T[], query: string, popularity: (g: T) => number): T[] {
  const q = searchKey(query);
  if (q === '  ') return games;
  const tier = (g: T) => g.key === q ? 0 : g.key.startsWith(q.slice(0, -1)) ? 1 : 2;
  return games.map((g, i) => ({ g, i, t: tier(g), p: popularity(g) }))
    .sort((a, b) => a.t - b.t || (a.t < 2 ? b.p - a.p : 0) || a.i - b.i)
    .map(x => x.g);
}

/**
 * The Library's search box, searched on the phone.
 *
 * Why (2026-11-16): Tabletop.Events' name search took 11-60 s per search while simple
 * requests stayed under 0.5 s, and con Wi-Fi is often overloaded. Offline-first apps
 * read from a local copy and use the network to add live details; results within
 * 0.1 s feel instant (Nielsen's response-time limits). Matching 9,000 names here takes
 * a few milliseconds, so no search library is needed.
 *
 * The list (search.json, built with the shelf lists by scripts/build-shelf-index.mjs)
 * is downloaded by the service worker in the background at install/update, so it's
 * on the phone before the first search and works with no signal. Live status
 * (Available / Out) still comes from Tabletop.Events per game on screen (ShelfService).
 */
@Injectable({ providedIn: 'root' })
export class LocalSearchService {
  private http = inject(HttpClient);
  private games: SearchGame[] = [];
  private byBgg = new Map<number, SearchGame[]>();
  private byPic = new Map<string, string>();
  private byId = new Map<string, number>();
  /** Tabletop.Events picture number -> BGG's picture shown instead ("pic8402537" -> "pic9902268"). */
  private picAlias: Record<string, string> = {};
  /** The list is loaded and searchable. */
  readonly ready = signal(false);
  private loading = false;

  constructor() {
    this.load();
  }

  /** Loads the list once (again later if it failed, e.g. offline before it was ever saved). */
  load(): void {
    if (this.ready() || this.loading) return;
    this.loading = true;
    // Relative URL so it works under the app's base path (/BGGLibrary/ on GitHub Pages).
    this.http.get<{ thumbHost: string; pics?: Record<string, string>; games: [string, string, number, number, number, number, string, string, number, number, number?][] }>('shelves/search.json')
      .subscribe({
        next: file => {
          // correctRow: fills player counts / times the library left blank (util/game-corrections.ts).
          this.games = file.games.map(([id, name, minPlayers, maxPlayers, minMinutes, maxMinutes, thumb, shelf, added, checkouts, bggId]) => correctRow({
            id, name, minPlayers, maxPlayers, minMinutes, maxMinutes, shelf,
            thumb: thumb.startsWith('~') ? file.thumbHost + thumb.slice(1) : thumb,
            added: (added || 0) * 1000, checkouts: checkouts || 0, bggId: bggId || 0, key: searchKey(name),
          }));
          // Sharper pictures by picture number, for the same game loaded live from Tabletop.Events (sharperThumb).
          this.byPic.clear();
          for (const g of this.games) if (g.thumb.includes('__small/')) { const pic = picOf(g.thumb); if (pic) this.byPic.set(pic, g.thumb); }
          this.picAlias = file.pics || {};
          this.byId = new Map(this.games.map(g => [g.id, g.bggId]));
          this.thumbById = undefined;
          this.byName = undefined; this.gameById = undefined; // rebuilt on first use from the new list
          this.byBgg.clear();
          for (const g of this.games) if (g.bggId) this.byBgg.set(g.bggId, [...(this.byBgg.get(g.bggId) || []), g]);
          this.loading = false;
          this.ready.set(true);
          markFirstScreenReady();
        },
        error: () => { this.loading = false; },
      });
  }

  /**
   * Games whose name contains every word typed, in any order ("dragon dice" finds
   * "Dice & Dragons"). A–Z, the same order as the saved list.
   */
  /** Every saved game, A–Z: the Library list while Tabletop.Events can't be reached. */
  all(): SearchGame[] {
    return this.ready() ? this.games : [];
  }

  /**
   * The library's copies of a BoardGameGeek game (expansions, base game and "More like this"
   * in the game pop-up). Empty until the list has loaded.
   */
  /** A library copy's BoardGameGeek id (0 when unknown), e.g. for shelf rows, whose files don't carry it. */
  bggIdOf(id: string): number {
    return this.ready() ? this.byId.get(id) ?? 0 : 0;
  }

  copiesOfBgg(bggId: number): SearchGame[] {
    return this.ready() ? this.byBgg.get(bggId) || [] : [];
  }

  /**
   * BGG's 150×150 thumbnail of the same picture, in place of Tabletop.Events' 100×100 one
   * (2026-12-16; the saved lists already carry it, see scripts/build-shelf-index.mjs). Live
   * records from Tabletop.Events still have the small link; this finds the sharper one by the
   * picture's number. The link unchanged when there's none.
   */
  sharperThumb(url: string | null | undefined): string | null | undefined {
    if (!url || url.includes('__small/') || !this.ready()) return url;
    const pic = picOf(url);
    // A picture Tabletop.Events shows that the list swapped for BGG's (picAlias, 2026-12-16).
    return (pic && this.byPic.get(this.picAlias[pic] || pic)) || url;
  }

  /**
   * Whether BGG's picture `bggUrl` may stand in for Tabletop.Events' `tteUrl`: the same picture, or
   * one the list approved in its place (search.json "pics": not on the keep-the-library's-picture
   * list, scripts/build-shelf-index.mjs). For the pop-up's full-size cover.
   */
  /**
   * A saved game by its Tabletop.Events id, or undefined. My Lists fills players, time, shelf and
   * cover from it while each game's live record loads (2026-12-28).
   */
  /** How many copies of a game (same name, util/game-format.ts copyKey) the saved list has; 0 before it loads. */
  copiesNamed(name: string): number {
    if (!this.ready()) return 0;
    return this.namedIndex().get(copyKey(name))?.length || 0;
  }
  /**
   * Copies by name, built once per list (Dec 29): copiesByName used to scan all ~8,000 games on
   * every call, and the Library calls it in a loop; the game pop-up's first frames are smoother too.
   */
  private byName?: Map<string, SearchGame[]>;
  private namedIndex(): Map<string, SearchGame[]> {
    if (!this.byName) {
      this.byName = new Map();
      for (const g of this.games) { const k = copyKey(g.name); const list = this.byName.get(k); if (list) list.push(g); else this.byName.set(k, [g]); }
    }
    return this.byName;
  }

  /**
   * Every saved copy of a game by name (copyKey). For the pop-up's Copies list when Tabletop.Events'
   * search can't find the title (2026-12-29): its search reads a leading "-" as "leave this out" and
   * trips on quotes and "°", so "-60° (English edition)" came back empty. Empty before the list loads.
   */
  copiesByName(name: string): SearchGame[] {
    if (!this.ready()) return [];
    return [...(this.namedIndex().get(copyKey(name)) || [])];
  }

  game(id: string): SearchGame | undefined {
    if (!this.ready()) return undefined;
    if (!this.gameById) this.gameById = new Map(this.games.map(g => [g.id, g]));
    return this.gameById.get(id);
  }
  private gameById?: Map<string, SearchGame>;

  /** The saved cover link of a library game by its Tabletop.Events id (for CoverCacheService). */
  thumbFor(id: string): string | undefined {
    if (!this.ready()) return undefined;
    if (!this.thumbById) this.thumbById = new Map(this.games.map(g => [g.id, g.thumb]));
    return this.thumbById.get(id);
  }
  private thumbById?: Map<string, string>;

  samePicture(tteUrl: string | null | undefined, bggUrl: string | null | undefined): boolean {
    const a = picOf(tteUrl), b = picOf(bggUrl);
    return !!a && !!b && (a === b || this.picAlias[a] === b);
  }

  search(query: string): SearchGame[] {
    const words = searchKey(query).trim().split(' ').filter(Boolean);
    if (!words.length || !this.ready()) return [];
    return this.games.filter(g => words.every(w => g.key.includes(w)));
  }
}
