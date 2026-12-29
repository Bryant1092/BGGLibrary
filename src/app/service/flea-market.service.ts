import { HttpClient } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { deleteField, doc, docData, Firestore, serverTimestamp, setDoc } from '@angular/fire/firestore';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, Observable, of, shareReplay, Subscription } from 'rxjs';
import { FLEA_MARKETS } from '../config/conventions';
import { dallasInstant } from '../util/library-time';
import { emptyMine, FleaDetails, FleaExchange, FleaIndexFile, FleaListFile, FleaListing, FleaMine, FleaPick, inSeason, isGone, listingsFrom } from '../util/flea-market';
import { UserService } from './user.service';
import { FriendsService } from './friends.service';
import { LocalSearchService } from './local-search.service';
import { ReactionsService } from './reactions.service';

/** Must match CHUNKS in scripts/lib/flea-parse.mjs. */
export const FLEA_CHUNKS = 32;
const SAVED_KEY = 'bgglibrary.flea.saved'; // first version: saved ids only (read once, then moved)
const MINE_KEY = 'bgglibrary.flea.mine';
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
/** This phone's picks for a list (signed out). The first version kept only saved ids (SAVED_KEY). */
function readLocal(listId: string): FleaMine {
  const mine = read<FleaMine>(`${MINE_KEY}.${listId}`, emptyMine());
  for (const id of read<number[]>(SAVED_KEY, [])) mine.items[id] = { ...mine.items[id], s: 1 };
  return { items: mine.items || {}, tables: mine.tables || {} };
}
function writeLocal(listId: string, mine: FleaMine): void {
  write(`${MINE_KEY}.${listId}`, mine);
  try { localStorage.removeItem(SAVED_KEY); } catch { /* fine */ }
}
function clearLocal(listId: string): void {
  try { localStorage.removeItem(`${MINE_KEY}.${listId}`); localStorage.removeItem(SAVED_KEY); } catch { /* fine */ }
}

/**
 * The BGG.CON Virtual Flea Market (built 2026-12-16): listings from BGG's GeekList, saved as files
 * by the BGG ratings workflow (public/flea/). The list (~0.4–0.6 MB compressed) loads only when the
 * Flea market view or, during flea season, a game pop-up needs it; a listing's description and
 * comments come from one of 32 small files when it's opened. The service worker keeps them for
 * offline use once seen (ngsw-config "flea").
 *
 * Saved listings and the envelope planner: on the account when signed in, else on this phone (see
 * "Saved listings and the envelope planner" below). "New since you last looked" stays on the phone.
 */
@Injectable({ providedIn: 'root' })
export class FleaMarketService {
  private http = inject(HttpClient);
  private friends = inject(FriendsService);
  private reactions = inject(ReactionsService);
  private localSearch = inject(LocalSearchService);
  private userService = inject(UserService);
  private firestore = inject(Firestore);

  readonly index = signal<FleaIndexFile | null>(null);
  readonly listings = signal<FleaListing[] | null>(null);
  readonly error = signal(false);
  readonly loading = signal(false);
  private chunks = new Map<number, Observable<Record<string, FleaDetails> | null>>();

  /** Listings posted after this count as "New" (updated when the person leaves the view). */
  readonly seenAt = signal<number>(read<number>(SEEN_KEY, 0));
  /** One game to show (from the game pop-up's "For sale at the flea market"); 0 = all. */
  readonly focusGame = signal(0);
  /** A listing to open once the list is here (the game pop-up's copy rows, Dec 29, 2026); 0 = none. */
  readonly openListingId = signal(0);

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

  // ---------- Saved listings and the envelope planner (2026-12-16) ----------
  // Signed in: one Firestore document per list, users/{uid}/fleaMarkets/{listId} (firestore.rules),
  // so saves follow the person to another phone; a few writes a day, well inside the free tier, and
  // Firestore's offline cache keeps changes made in the Reunion ballroom without signal. Signed out
  // (or before the rules are deployed): this phone's storage. Signing in moves the phone's saves
  // into the account.

  /** Where picks live right now: 'account' (Firestore) or 'phone'. */
  readonly storage = signal<'account' | 'phone'>('phone');
  readonly mine = signal<FleaMine>(emptyMine());
  readonly saved = computed(() => new Set(Object.entries(this.mine().items).filter(([, p]) => p.s || p.b).map(([id]) => Number(id))));
  private uid = toSignal(this.userService.checkAuth().pipe(map(u => u?.uid ?? null), catchError(() => of(null))), { initialValue: null });
  private mineSub: Subscription | null = null;
  private follow = effect(() => {
    const uid = this.uid(), listId = this.index()?.listId;
    untracked(() => this.connect(uid, listId));
  });

  private ref(uid: string, listId: string) {
    return doc(this.firestore, 'users', uid, 'fleaMarkets', listId);
  }

  private connect(uid: string | null, listId: string | undefined): void {
    this.mineSub?.unsubscribe();
    this.mineSub = null;
    if (!listId) { this.mine.set(emptyMine()); return; }
    const local = readLocal(listId);
    if (!uid) { this.storage.set('phone'); this.mine.set(local); return; }
    this.storage.set('account');
    this.mine.set(local);
    const ref = this.ref(uid, listId);
    if (Object.keys(local.items).length || Object.keys(local.tables).length) {
      // Saves made on this phone before signing in move to the account (merged, never replacing).
      setDoc(ref, { ...local, updatedAt: serverTimestamp() }, { merge: true }).then(() => clearLocal(listId)).catch(() => { /* kept on the phone */ });
    }
    this.mineSub = (docData(ref) as Observable<Partial<FleaMine> | undefined>).subscribe({
      next: d => this.mine.set({ items: d?.items || {}, tables: d?.tables || {} }),
      // Not allowed (rules not deployed yet) or unreachable: keep working from the phone.
      error: () => { this.storage.set('phone'); this.mine.set(readLocal(listId)); },
    });
  }

  /**
   * Changes picks: null removes. Shown at once (the list updates under your thumb), then saved to
   * the account or the phone. Account writes are queued by Firestore when offline.
   */
  private change(items: Record<string, FleaPick | null>, tables: Record<string, string | null> = {}): void {
    const listId = this.index()?.listId, uid = this.uid();
    if (!listId) return;
    const next: FleaMine = { items: { ...this.mine().items }, tables: { ...this.mine().tables } };
    for (const [id, p] of Object.entries(items)) { if (p) next.items[id] = p; else delete next.items[id]; }
    for (const [s, t] of Object.entries(tables)) { if (t) next.tables[s] = t; else delete next.tables[s]; }
    this.mine.set(next);
    if (this.storage() === 'account' && uid) {
      const patch = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ?? deleteField()]));
      setDoc(this.ref(uid, listId), { ...(Object.keys(items).length ? { items: patch(items) } : {}), ...(Object.keys(tables).length ? { tables: patch(tables) } : {}), updatedAt: serverTimestamp() }, { merge: true })
        .catch(() => writeLocal(listId, next));
    } else {
      writeLocal(listId, next);
    }
  }

  private pick(id: number): FleaPick { return this.mine().items[id] || {}; }

  /** Save / unsave (unsaving also drops "buying" for it). Returns whether it's now saved. */
  toggleSaved(id: number): boolean {
    const on = !this.saved().has(id);
    this.change({ [id]: on ? { ...this.pick(id), s: 1 } : null });
    return on;
  }
  /** "I'm buying this" (agreed with the seller on BGG). Buying a listing also saves it. */
  setBuying(id: number, on: boolean): void {
    // Not buying any more: back to just saved (the amount and "picked up" no longer apply).
    this.change({ [id]: on ? { ...this.pick(id), s: 1, b: true } : { s: 1 } });
  }
  /** The amount agreed, when it isn't the listing's price (an auction won, a deal). */
  setPay(id: number, amount: number | null): void {
    const p = { ...this.pick(id) };
    if (amount == null || !(amount >= 0)) delete p.pay; else p.pay = Math.round(amount * 100) / 100;
    this.change({ [id]: p });
  }
  /** Ticked off at the handover: every listing in a seller's envelope picked up (or not). */
  setGot(ids: number[], got: boolean): void {
    this.change(Object.fromEntries(ids.map(id => { const p = { ...this.pick(id) }; if (got) p.got = true; else delete p.got; return [id, p]; })));
  }
  /** The seller's table, as posted on the room plan ("C4"). */
  setTable(seller: string, table: string): void {
    this.change({}, { [seller]: table.trim().toUpperCase().slice(0, 4) || null });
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
