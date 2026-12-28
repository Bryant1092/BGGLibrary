import { Injectable, computed, effect, inject, isDevMode, signal, untracked } from '@angular/core';
import { LocalSearchService, picOf } from './local-search.service';

/**
 * The service worker's caches for covers (public/bl-sw.js): 64 small ones by picture number, not
 * one with 8,000+ entries (Dec 27: Safari reads a whole cache's list when it opens it, so covers
 * were slow to appear on a fresh open after "Save all"). Same split as bl-sw.js.
 */
export const COVER_SHARDS = 64;
export function coversCacheFor(url: string): string {
  return `bl-covers-${(Number(url.match(/pic(\d+)/)?.[1]) || 0) % COVER_SHARDS}`;
}
/** Before Dec 27 (late): one cache; its covers are moved into the 64 once (migrate). */
const OLD_CACHE = 'bl-covers';
const INFO_KEY = 'bgglibrary.covers.info';
/** Set by "Save all covers": new library games' covers are then saved by themselves too. */
const ALL_KEY = 'bgglibrary.covers.all';
/** Last count of saved covers, and the library (count:bytes) it was all saved for. */
const SAVED_KEY = 'bgglibrary.covers.saved';
const DONE_FOR_KEY = 'bgglibrary.covers.doneFor';
/** Background saving waits this long after the app opens, so it doesn't slow the first covers. */
const START_DELAY_MS = 6000;

/**
 * Covers that show offline (Dec 27, 2026; owner's choice "A with B as an extra button").
 *
 * The deploy copies BGG's small cover of every library game to the app's own site
 * (scripts/mirror-thumbs.mjs → thumbs/pic123.png). Rows use that copy (ThumbComponent → local()),
 * and the service worker saves each one shown (public/bl-sw.js, cache "bl-covers"), so:
 *
 * A (automatic): every cover you've seen, plus the covers of the games on your lists, your Buy
 *   list and your alerts (keep()), saved in the background while you have a signal.
 * B (Account › "Save all covers"): every library cover, ~9,000 (saveAll()).
 *
 * BGG's own server stays the fallback: a cover the site doesn't have, or an older app version.
 * Copies are used only once thumbs/info.json loads, so a build without them (dev, tests) never
 * asks for missing files.
 */
@Injectable({ providedIn: 'root' })
export class CoverCacheService {
  private localSearch = inject(LocalSearchService);

  /** thumbs/info.json: how many covers the site has and their size. Null until it loads (or if there are none). */
  readonly info = signal<{ count: number; bytes: number } | null>(null);
  /** Library covers saved on this phone (cache "bl-covers"); null until counted. */
  readonly saved = signal<number | null>(null);
  /** Library covers not saved yet (after new games were added, this is just the new ones). */
  readonly missing = signal<number | null>(null);
  /** The person chose "Save all covers" on this phone. */
  readonly wantsAll = signal(readFlag(ALL_KEY));
  /** "Save all covers": running, and how far. */
  readonly savingAll = signal(false);
  readonly progress = signal({ done: 0, total: 0 });
  readonly available = computed(() => !!this.info() && typeof caches !== 'undefined');

  private queue: string[] = [];
  private queued = new Set<string>();
  private running = 0;
  private stopAll = false;
  /** keep() calls from before the copies' info and the game list loaded: done once both are in. */
  private pending: (string | null | undefined)[] = [];
  private flushPending = effect(() => {
    if (!this.info() || !this.localSearch.ready()) return;
    untracked(() => {
      const p = this.pending; this.pending = []; if (p.length) this.keep(p);
      // Chose "Save all" before and the library changed since (new games): their covers are saved
      // quietly, after the app has settled. Counting 8,000+ saved covers is slow on iPhone, so it's
      // only done then, or when the Account card is open (refreshCount), not on every start.
      const info = this.info()!;
      if (this.wantsAll() && readText(DONE_FOR_KEY) !== stamp(info)) {
        setTimeout(() => { if (navigator.onLine) void this.saveAll(); }, START_DELAY_MS + 4000);
      }
    });
  });

  constructor() {
    if (typeof window === 'undefined' || isDevMode() && !(window as { blCoversTest?: boolean }).blCoversTest) return;
    // Remembered from last time, so a start without a signal still uses the saved copies.
    try {
      const saved = JSON.parse(localStorage.getItem(INFO_KEY) || 'null');
      if (saved?.count) this.info.set(saved);
      const n = Number(localStorage.getItem(SAVED_KEY));
      if (Number.isFinite(n) && localStorage.getItem(SAVED_KEY) !== null) this.saved.set(n);
    } catch { /* fine */ }
    setTimeout(() => { this.started = true; void this.migrate().then(() => this.pump()); }, START_DELAY_MS);
    fetch(new URL('thumbs/info.json', document.baseURI).href, { cache: 'no-cache', headers: { 'ngsw-bypass': 'true' } })
      .then(r => r.ok ? r.json() : null)
      .then(info => {
        if (!info?.count) return;
        const next = { count: info.count, bytes: info.bytes || 0 };
        this.info.set(next);
        try { localStorage.setItem(INFO_KEY, JSON.stringify(next)); } catch { /* fine */ }
      })
      .catch(() => { /* offline at start, or no copies: what was remembered, else BGG's server as before */ });
  }

  /**
   * The app's copy of a BGG small cover, or null if there isn't one. Called with the link a row
   * would show (LocalSearchService.sharperThumb's result).
   */
  local(url: string | null | undefined): string | null {
    if (!url || !this.info() || !url.includes('__small/')) return null;
    const pic = picOf(url), ext = url.match(/\.(\w+)$/)?.[1]?.toLowerCase();
    if (!pic || !ext) return null;
    return new URL(`thumbs/${pic}.${ext}?ngsw-bypass=1`, document.baseURI).href;
  }

  /**
   * Pictures already shown once in this visit (any source). When a list redraws (the Library's
   * quick list replaced by the live one), a row showing one of these draws it right away from
   * memory instead of blank-then-load (Dec 27, owner: "covers are blank and take a bit to load").
   */
  private shownUrls = new Set<string>();
  markShown(url: string | null | undefined): void { if (url) this.shownUrls.add(url); }
  wasShown(url: string | null | undefined): boolean { return !!url && this.shownUrls.has(url); }

  /** A: saves these games' covers in the background (links as Tabletop.Events or a list has them). */
  keep(urls: (string | null | undefined)[]): void {
    if (!this.info() || !this.localSearch.ready()) { this.pending.push(...urls); return; }
    for (const u of urls) {
      const local = this.local(this.localSearch.sharperThumb(u));
      if (local && !this.queued.has(local)) { this.queued.add(local); this.queue.push(local); }
    }
    this.pump();
  }

  /** B: every library cover. */
  async saveAll(): Promise<void> {
    if (this.savingAll() || !this.available()) return;
    const all = this.libraryCovers();
    const have = await this.savedKeys();
    const todo = all.filter(u => !have.has(keyOf(u)));
    this.stopAll = false;
    this.wantsAll.set(true);
    try { localStorage.setItem(ALL_KEY, '1'); } catch { /* fine */ }
    this.savingAll.set(true);
    this.progress.set({ done: all.length - todo.length, total: all.length });
    let i = 0;
    const worker = async () => {
      while (i < todo.length && !this.stopAll) {
        const url = todo[i++];
        if (!navigator.onLine) { this.stopAll = true; break; }
        await this.saveOne(url);
        this.progress.update(p => ({ ...p, done: p.done + 1 }));
        this.saved.set(this.progress().done);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    this.savingAll.set(false);
    await this.count();
    const info = this.info();
    if (info && this.missing() === 0) writeText(DONE_FOR_KEY, stamp(info));
  }

  /** Account card opened: an exact count (and clean-up of covers no longer in the library). */
  refreshCount(): void {
    if (!this.available() || this.savingAll() || this.counting) return;
    this.counting = true;
    void this.count().finally(() => { this.counting = false; });
  }
  private counting = false;
  private started = false;

  stop(): void { this.stopAll = true; }

  /** Account › "Remove saved covers". Covers you look at are saved again as you go. */
  async clear(): Promise<void> {
    this.stop();
    try { await Promise.all([OLD_CACHE, ...shardNames()].map(n => caches.delete(n))); } catch { /* fine */ }
    this.queued.clear();
    this.wantsAll.set(false);
    try { localStorage.removeItem(ALL_KEY); localStorage.removeItem(DONE_FOR_KEY); } catch { /* fine */ }
    this.saved.set(0);
    writeText(SAVED_KEY, '0');
    this.missing.set(this.libraryCovers().length || null);
  }

  /**
   * Counts saved and missing library covers, and deletes saved covers no longer in the library
   * (a game removed, or a new picture: the file name has the picture's number, so a changed cover
   * is a new file and the old one goes).
   */
  async count(): Promise<void> {
    try {
      // Still moving covers out of the old single cache: keep the last count until that's done.
      if (await caches.has(OLD_CACHE)) return;
      const all = this.libraryCovers();
      const wanted = new Set(all.map(keyOf));
      let saved = 0, total = 0;
      for (const name of shardNames()) {
        if (!(await caches.has(name))) continue;
        const cache = await caches.open(name);
        for (const r of await cache.keys()) {
          total++;
          if (!all.length || wanted.has(keyOf(r.url))) saved++;
          else await cache.delete(r);
        }
      }
      if (!all.length) { this.saved.set(total); return; }
      this.saved.set(saved);
      this.missing.set(Math.max(0, wanted.size - saved));
      writeText(SAVED_KEY, String(saved));
    } catch { this.saved.set(null); }
  }

  /** The app's copy of every library game's cover. */
  private libraryCovers(): string[] {
    return [...new Set(this.localSearch.all().map(g => this.local(g.thumb)).filter((u): u is string => !!u))];
  }

  /** Three at a time, only with a signal; the rest wait for the next keep(). */
  private pump(): void {
    if (typeof caches === 'undefined' || !this.started) return;
    while (this.running < 3 && this.queue.length && navigator.onLine) {
      const url = this.queue.shift()!;
      this.running++;
      caches.open(coversCacheFor(url))
        .then(async cache => { if (!(await cache.match(keyOf(url)))) await this.saveOne(url); })
        .catch(() => { /* fine: shown from BGG's server */ })
        .finally(() => { this.running--; this.pump(); });
    }
    if (this.queue.length && !navigator.onLine) {
      // Offline now: try again once there's a signal.
      const retry = () => { window.removeEventListener('online', retry); this.pump(); };
      window.addEventListener('online', retry);
    }
  }

  /** Saved under the address without "?ngsw-bypass", the way the service worker looks it up. */
  private async saveOne(url: string): Promise<void> {
    try {
      const res = await fetch(keyOf(url), { headers: { 'ngsw-bypass': 'true' } });
      if (res.ok) await (await caches.open(coversCacheFor(url))).put(keyOf(url), res);
    } catch { /* offline or not on the site: skipped */ }
  }

  /** Every saved cover's address, across the 64 caches. */
  private async savedKeys(): Promise<Set<string>> {
    const have = new Set<string>();
    for (const name of shardNames()) {
      if (!(await caches.has(name))) continue;
      for (const r of await (await caches.open(name)).keys()) have.add(keyOf(r.url));
    }
    return have;
  }

  /** One time: covers saved in the old single cache are moved into the 64 (no download). */
  private async migrate(): Promise<void> {
    try {
      if (typeof caches === 'undefined' || !(await caches.has(OLD_CACHE))) return;
      const old = await caches.open(OLD_CACHE);
      for (const req of await old.keys()) {
        const res = await old.match(req);
        if (res) await (await caches.open(coversCacheFor(req.url))).put(keyOf(req.url), res);
      }
      await caches.delete(OLD_CACHE);
      await this.count();
    } catch { /* tried again next start */ }
  }
}

function shardNames(): string[] {
  return Array.from({ length: COVER_SHARDS }, (_, i) => `bl-covers-${i}`);
}

function stamp(info: { count: number; bytes: number }): string { return `${info.count}:${info.bytes}`; }
function readText(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function writeText(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* fine */ } }

function readFlag(key: string): boolean {
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1'; } catch { return false; }
}

function keyOf(url: string): string {
  const u = new URL(url);
  return u.origin + u.pathname;
}
