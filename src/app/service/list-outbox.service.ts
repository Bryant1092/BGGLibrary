import { Injectable, inject, signal } from '@angular/core';
import { Firestore, waitForPendingWrites } from '@angular/fire/firestore';
import { Subject } from 'rxjs';
import { Game } from '../model/game.model';
import { UserService } from './user.service';
import { ToastService } from './toast.service';

/** One change to a list's games that couldn't reach the server yet. */
export type ListOp =
  | { kind: 'add'; listId: string; games: Game[] }
  | { kind: 'remove'; listId: string; ids: string[] }
  | { kind: 'played'; listId: string; id: string; played: boolean };

interface Queued { op: ListOp; uid: string; at: number; }

const KEY = 'bgglibrary.listOutbox';
const RETRY_MS = 30_000;

/** Offline, Firebase unreachable, or no answer in time: worth trying again later. */
export function isNetworkError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === 'unavailable' || code === 'deadline-exceeded' || (typeof navigator !== 'undefined' && !navigator.onLine);
}

/**
 * "Send later" for My Lists (owner, Dec 30, 2026). A list's games are one document changed by
 * transaction, and Firestore won't run a transaction offline, so on con Wi-Fi adding a game or
 * ticking Played failed with "You're offline". Now a change that can't reach the server is kept
 * on the phone (localStorage, per account) and sent, in order, when the connection is back:
 * on `online`, when the app comes to the front, every 30 s while anything waits, and at start.
 *
 * Safe to send twice (each change is keyed by game id: add skips a game already there, remove and
 * Played set a state), so a change that timed out but did land isn't doubled. A change the server
 * refuses when it finally arrives (say the list stopped being shared) is dropped with a message,
 * and `rejected$` tells My Lists to show the server's copy again.
 * Not background sync: Safari has none, so waiting changes go out while the app is open.
 */
@Injectable({ providedIn: 'root' })
export class ListOutboxService {
  private userService = inject(UserService);
  private toast = inject(ToastService);
  private firestore = inject(Firestore);

  readonly queue = signal<Queued[]>(this.load());
  /** A list whose waiting change the server refused; My Lists shows the server's copy again. */
  readonly rejected$ = new Subject<string>();
  /** Set by GameService: sends one change for real (its transaction). */
  private runner?: (op: ListOp) => Promise<unknown>;
  private flushing = false;
  private toldOffline = false;

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('online', () => this.flush());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.flush(); });
    setInterval(() => { if (this.mine().length) this.flush(); }, RETRY_MS);
  }

  setRunner(runner: (op: ListOp) => Promise<unknown>): void {
    this.runner = runner;
    // Anything left from last time (the app was closed offline).
    setTimeout(() => this.flush(), 3000);
  }

  /**
   * Sends the change now, or keeps it for later when the network is the problem. Resolves either
   * way ('saved' / 'queued'); rejects only for real refusals (not signed in, no permission).
   * A list that already has changes waiting queues behind them, so they arrive in order.
   */
  async save(op: ListOp): Promise<'saved' | 'queued'> {
    if (!this.runner) throw new Error('List saving not ready');
    if (this.pendingFor(op.listId) > 0) {
      this.enqueue(op);
      return 'queued';
    }
    try {
      await this.runner(op);
      return 'saved';
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      this.enqueue(op);
      return 'queued';
    }
  }

  /** How many changes to this list are waiting on this phone. */
  pendingFor(listId: string): number {
    return this.mine().filter(q => q.op.listId === listId).length;
  }

  /** The list's games with this phone's waiting changes applied, so a reload offline still shows them. */
  applyTo(listId: string, games: Game[]): Game[] {
    let out = games;
    for (const { op } of this.mine()) {
      if (op.listId !== listId) continue;
      if (op.kind === 'add') {
        const have = new Set(out.map(g => g.id));
        out = [...out, ...op.games.filter(g => !have.has(g.id))];
      } else if (op.kind === 'remove') {
        const drop = new Set(op.ids);
        out = out.filter(g => !drop.has(g.id!));
      } else {
        out = out.map(g => g.id === op.id ? { ...g, played: op.played } : g);
      }
    }
    return out;
  }

  /** Sends waiting changes in order; stops at the first network failure and tries again later. */
  async flush(): Promise<void> {
    if (this.flushing || !this.runner || !this.mine().length) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    this.flushing = true;
    let sent = 0;
    try {
      // A list created offline is a plain write Firestore queues itself; let it land before
      // adding games to it (at most 10 s, then go ahead: the transaction just fails and retries).
      await Promise.race([Promise.resolve().then(() => waitForPendingWrites(this.firestore)).catch(() => undefined), new Promise(r => setTimeout(r, 10_000))]);
      for (const item of this.mine()) {
        try {
          await this.runner(item.op);
          sent++;
        } catch (err) {
          if (isNetworkError(err)) return;
          console.error('Dropped a waiting list change', item.op, err);
          this.toast.error("A change saved on this phone couldn't be sent to that list, so it was undone.");
          this.rejected$.next(item.op.listId);
        }
        this.remove(item);
      }
    } finally {
      this.flushing = false;
      if (sent) {
        this.toldOffline = false;
        this.toast.show({ text: `Synced ${sent} ${sent === 1 ? 'change' : 'changes'} saved on this phone.` });
      }
    }
  }

  private enqueue(op: ListOp): void {
    const uid = this.userService.getCurrentUid();
    if (!uid) throw new Error('Not signed in');
    this.queue.update(q => [...q, { op, uid, at: Date.now() }]);
    this.persist();
    if (!this.toldOffline) {
      this.toldOffline = true;
      this.toast.show({ text: "Saved on this phone. It'll sync when you're back online." });
    }
  }

  private remove(item: Queued): void {
    this.queue.update(q => q.filter(x => x !== item));
    this.persist();
  }

  /** Only the signed-in account's changes (a shared iPad can have more than one person). */
  private mine(): Queued[] {
    const uid = this.userService.getCurrentUid();
    return uid ? this.queue().filter(q => q.uid === uid) : [];
  }

  private load(): Queued[] {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
  }

  private persist(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.queue())); } catch { /* storage full or blocked */ }
  }
}
