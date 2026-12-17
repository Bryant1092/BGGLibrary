import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, Observable, of, shareReplay } from 'rxjs';
import { FLEA_MARKETS } from '../config/conventions';
import { dallasInstant } from '../util/library-time';
import { FleaDetails, FleaExchange, FleaIndexFile, FleaListFile, FleaListing, inSeason, isGone, listingsFrom } from '../util/flea-market';
import { FriendsService } from './friends.service';
import { LocalSearchService } from './local-search.service';
import { ReactionsService } from './reactions.service';

/** Must match CHUNKS in scripts/lib/flea-parse.mjs. */
export const FLEA_CHUNKS = 32;
const SAVED_KEY = 'bgglibrary.flea.saved';
const SEEN_KEY = 'bgglibrary.flea.seenAt';
/** First visit ever: listings from the last 3 days count as "New". */
const FIRST_NEW_MS = 3 * 24 * 3600 * 1000;

/** Browser storage can be missing or refuse (private mode, storage full): never throw. */
function read<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not saved; fine for a convenience */ }
}

/**
 * The BGG.CON Virtual Flea Market (built 2026-12-16): listings from BGG's GeekList, saved as files
 * by the BGG ratings workflow (public/flea/). The list (~0.4–0.6 MB compressed) loads only when the
 * Flea market view or, during flea season, a game pop-up needs it; a listing's description and
 * comments come from one of 32 small files when it's opened. The service worker keeps them for
 * offline use once seen (ngsw-config "flea").
 *
 * Saved listings and "new since you last looked" stay on this phone (localStorage): conveniences,
 * not records anyone else needs.
 */
@Injectable({ providedIn: 'root' })
export class FleaMarketService {
  private http = inject(HttpClient);
  private friends = inject(FriendsService);
  private reactions = inject(ReactionsService);
  private localSearch = inject(LocalSearchService);

  readonly index = signal<FleaIndexFile | null>(null);
  readonly listings = signal<FleaListing[] | null>(null);
  readonly error = signal(false);
  readonly loading = signal(false);
  private chunks = new Map<number, Observable<Record<string, FleaDetails> | null>>();

  readonly saved = signal<Set<number>>(new Set(read<number[]>(SAVED_KEY, [])));
  /** Listings posted after this count as "New" (updated when the person leaves the view). */
  readonly seenAt = signal<number>(read<number>(SEEN_KEY, 0));
  /** One game to show (from the game pop-up's "For sale at the flea market"); 0 = all. */
  readonly focusGame = signal(0);

  /**
   * This list's handover (Dallas time), from config/conventions.ts FLEA_MARKETS. Not from
   * CONVENTIONS: that list is rebuilt from Tabletop.Events at start-up and drops older cons.
   */
  readonly exchange = computed<FleaExchange | null>(() => {
    const f = FLEA_MARKETS[Number(this.index()?.listId)];
    return f ? { start: dallasInstant(f.date, f.start), end: dallasInstant(f.date, f.end), room: f.room } : null;
  });

  /** BGG ids of every game on my lists and my Buy list, for "On my lists". */
  private myGames = toSignal(this.friends.myGames$().pipe(catchError(() => of([]))), { initialValue: [] });
  readonly myBggIds = computed(() => {
    const ids = new Set<number>();
    for (const g of this.myGames()) if (g.bgg_id) ids.add(Number(g.bgg_id));
    for (const b of this.reactions.buyList()) { const id = this.localSearch.bggIdOf(b.id); if (id) ids.add(id); }
    return ids;
  });

  /** Listings still for sale, by BGG game (for the game pop-up). */
  readonly byBgg = computed(() => {
    const out = new Map<number, FleaListing[]>();
    for (const l of this.listings() || []) if (l.bggId && !isGone(l)) out.set(l.bggId, [...(out.get(l.bggId) || []), l]);
    return out;
  });

  /** Loads the list (once; again with force, e.g. the refresh button or after a failure). */
  load(force = false): void {
    if (this.loading() || (this.listings() && !force)) return;
    this.loading.set(true);
    this.error.set(false);
    const bust = force ? `?t=${Date.now()}` : '';
    this.http.get<FleaIndexFile>(`flea/index.json${bust}`).subscribe({
      next: index => {
        this.index.set(index);
        this.http.get<FleaListFile>(`flea/list.json${bust}`).subscribe({
          next: file => { this.listings.set(listingsFrom(file)); this.loading.set(false); },
          error: () => { this.error.set(true); this.loading.set(false); },
        });
      },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  /**
   * For the game pop-up: loads the list only while a flea market is current (its index is one
   * tiny file), so outside flea season opening games costs nothing extra.
   */
  loadIfInSeason(now = Date.now()): void {
    if (this.listings() || this.loading()) return;
    if (this.index()) { if (inSeason(this.exchange(), now)) this.load(); return; }
    this.http.get<FleaIndexFile>('flea/index.json').subscribe({
      next: index => { this.index.set(index); if (inSeason(this.exchange(), now)) this.load(); },
      error: () => { /* offline or none yet: no card */ },
    });
  }

  /** A listing's description and comments; null if its file can't be loaded. */
  details(id: number): Observable<FleaDetails | null> {
    const n = id % FLEA_CHUNKS;
    let chunk = this.chunks.get(n);
    if (!chunk) {
      chunk = this.http.get<Record<string, FleaDetails>>(`flea/d/${n}.json`).pipe(catchError(() => of(null)), shareReplay(1));
      this.chunks.set(n, chunk);
    }
    return chunk.pipe(map(c => c?.[id] ?? null));
  }

  toggleSaved(id: number): boolean {
    const next = new Set(this.saved());
    const on = !next.has(id);
    if (on) next.add(id); else next.delete(id);
    this.saved.set(next);
    write(SAVED_KEY, [...next]);
    return on;
  }

  /** "New since you last looked": everything listed up to now is seen once the person leaves. */
  markSeen(now = Date.now()): void {
    this.seenAt.set(now);
    write(SEEN_KEY, now);
  }

  /** The cut-off for "New" this visit: the last visit, or 3 days back on the first. */
  newSince(now = Date.now()): number {
    return this.seenAt() || now - FIRST_NEW_MS;
  }
}
