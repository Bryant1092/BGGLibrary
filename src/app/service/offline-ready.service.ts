import { DestroyRef, Injectable, inject, isDevMode, signal } from '@angular/core';
import { ToastService } from './toast.service';

/**
 * 'saving'  = some of the files the app keeps for offline use are still downloading.
 * 'ready'   = all of them are on the phone (search, maps, the app itself).
 * 'unknown' = can't tell (no service worker, dev build, or nothing is moving): show nothing.
 */
/** missing: offline, and the saved files are gone (checkKeyFilesOffline). */
export type OfflineState = 'unknown' | 'saving' | 'ready' | 'missing';

const READY_KEY = 'bgglibrary.offlineReady';
/** Every second while saving: "Ready" appears as soon as it's true (~90 cache lookups, cheap). */
const POLL_MS = 1000;
/** Stop checking if nothing new was saved for this long (e.g. a browser that never caches). */
const STALL_MS = 2 * 60 * 1000;

/**
 * Tells people when the phone has everything it needs to work without a signal.
 *
 * Why: the service worker downloads the app, the search list and all venue maps in
 * the background (ngsw-config.json, the "prefetch" groups). That's invisible, so nobody
 * knew if their phone was ready before losing signal in the convention hall.
 * Research (Nielsen Norman Group response times; Apple HIG; offline-first guides) says
 * background work shouldn't block or nag, but people should be told when offline use is
 * ready. So: a quiet status line on the Account tab, plus one toast the first time.
 * No "don't close the app" warning: closing only pauses the download, and it carries
 * on the next time the app is opened.
 *
 * How it measures: the service worker's own file list (ngsw.json) names every
 * prefetch file; we count how many are already in the phone's Cache Storage (all but
 * the version-named code files, see check()).
 * ngsw has no progress events, so counting saved files is the only way to show progress.
 */
@Injectable({ providedIn: 'root' })
export class OfflineReadyService {
  private toast = inject(ToastService);
  readonly state = signal<OfflineState>('unknown');
  readonly saved = signal(0);
  readonly total = signal(0);

  private urls: string[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private lastProgressAt = 0;

  start(destroyRef: DestroyRef): void {
    if (isDevMode() || !('serviceWorker' in navigator) || !('caches' in window)) return;
    // Shown right away from last time, so the Account tab doesn't flash "Saving…" offline.
    if (this.readFlag()) this.state.set('ready');
    const onVisible = () => { if (document.visibilityState === 'visible') this.check(); };
    document.addEventListener('visibilitychange', onVisible);
    destroyRef.onDestroy(() => { document.removeEventListener('visibilitychange', onVisible); clearTimeout(this.timer); });
    this.check();
  }

  /** Reloads the file list (it changes with each app update), then counts saved files. */
  private async check(): Promise<void> {
    clearTimeout(this.timer);
    try {
      // ngsw-bypass: ask the server, not the service worker, so a new app version is seen.
      const res = await fetch(new URL(`ngsw.json?ngsw-cache-bust=${Date.now()}`, document.baseURI).href,
        { headers: { 'ngsw-bypass': 'true' }, cache: 'no-store' });
      const manifest = await res.json();
      this.urls = (manifest.assetGroups as { installMode: string; urls: string[] }[])
        .filter(g => g.installMode === 'prefetch')
        .flatMap(g => g.urls)
        // Leave out the app's code files (main-AB12CD34.js, styles-….css): their names change
        // with every version. During an update the phone still has the previous version's
        // code, maps and search list, so it already works offline, but counting the new
        // names showed "Saving for offline use…" for up to a minute after each update
        // (reported 2026-11-16). The start page, maps and search list keep their names.
        .filter(u => !/-[A-Z0-9]{8}\.(js|css)$/.test(u))
        .map(u => new URL(u, location.origin).href);
    } catch {
      // Offline (or the server is down): the file list can't be fetched. Before, the remembered
      // "ready" was kept as is, so if iPhone had cleared the saved files (a Safari tab unused for
      // 7 days) Account still said "Ready offline" (offline audit, 2026-12-16). Now the files that
      // matter most are looked up on the phone itself.
      if (!this.urls.length) { await this.checkKeyFilesOffline(); return; }
    }
    this.lastProgressAt = Date.now();
    this.count();
  }

  private async count(): Promise<void> {
    const found = await Promise.all(this.urls.map(u => caches.match(u).then(r => !!r).catch(() => false)));
    const saved = found.filter(Boolean).length;
    if (saved > this.saved()) this.lastProgressAt = Date.now();
    this.saved.set(saved);
    this.total.set(this.urls.length);
    if (saved >= this.urls.length) {
      if (!this.readFlag()) {
        // Once per phone; later app updates download quietly without another message.
        this.announceReady();
        this.writeFlag();
      }
      this.state.set('ready');
      return;
    }
    if (Date.now() - this.lastProgressAt > STALL_MS) {
      // Nothing is downloading (closed browser storage, private browsing…): don't show
      // a "Saving…" that never finishes. We look again when the app is next opened.
      if (this.state() === 'saving') this.state.set('unknown');
      return;
    }
    this.state.set('saving');
    this.timer = setTimeout(() => this.count(), POLL_MS);
  }

  /**
   * Without the server: are the start page, the search list and the BGG ratings still saved?
   * (Cache Storage is on the phone, so this works offline.) If not, forget "ready" so Account
   * doesn't claim it; the next visit with a signal saves them again.
   */
  private async checkKeyFilesOffline(): Promise<void> {
    const keys = ['index.html', 'shelves/search.json', 'bgg/ratings.json'].map(u => new URL(u, document.baseURI).href);
    const found = await Promise.all(keys.map(u => caches.match(u).then(r => !!r).catch(() => false)));
    if (found.every(Boolean)) {
      if (this.readFlag()) this.state.set('ready');
      return;
    }
    try { localStorage.removeItem(READY_KEY); } catch { /* fine */ }
    this.state.set('missing');
  }

  /**
   * The one-time "Saved for offline use" message, but never on top of another message:
   * it replaced "No account uses that email…" in testing (2026-11-16), and that one
   * matters more. It waits until the message bar is free (checks every 2 s, gives up
   * after a minute; the Account tab still says "Ready offline").
   */
  private announceReady(tries = 0): void {
    if (this.toast.current()) {
      if (tries < 30) setTimeout(() => this.announceReady(tries + 1), 2000);
      return;
    }
    this.toast.show({ text: 'Saved for offline use. Search, shelves and maps now work without a signal.' }, 6000);
  }

  // localStorage can throw (private mode, blocked storage); the status still works without it.
  private readFlag(): boolean {
    try { return localStorage.getItem(READY_KEY) === '1'; } catch { return false; }
  }
  private writeFlag(): void {
    try { localStorage.setItem(READY_KEY, '1'); } catch { /* fine without it */ }
  }
}
