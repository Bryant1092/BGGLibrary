import { Injectable, signal } from '@angular/core';

export interface ToastGame { name: string; image?: string; shelf: string; detail?: string }

export interface Toast {
  text: string;
  /** Optional button, e.g. "Undo" or "Sign in". */
  actionLabel?: string;
  action?: () => void;
  error?: boolean;
  /**
   * A game this message is about (the "is back" alert): shown with its cover, its name on its
   * own line and the shelf with the location pin below (asked 2026-11-20). `text` is still the
   * full sentence, for screen readers.
   */
  game?: ToastGame;
  /** Several games came back close together: one message, "2 games are back" (Dec 24, 2026). */
  games?: ToastGame[];
  /**
   * Stays until tapped, closed or swiped away. For game alerts: Material's rule is that a message
   * with an action doesn't time out on its own (Dec 24, 2026 research).
   */
  persist?: boolean;
  /** What "View" does once several game alerts are combined (opens the Alerts tab). */
  groupAction?: () => void;
}

/** Pause between one message closing and the next showing, so it reads as a new message. */
const GAP_MS = 250;
/** The fade out before a message goes. */
const CLOSE_MS = 160;

/**
 * One app-wide message bar (shown by ToastComponent above the tab bar).
 *
 * One message at a time, the rest wait in line (Dec 24, 2026; before, a new message replaced the
 * one on screen, so "Added to list" could wipe out "Catan is back"):
 * - a game alert that arrives while another game alert is showing or waiting joins it
 *   ("2 games are back · View");
 * - a short message (e.g. "Added to list") arriving while a game alert is showing goes first,
 *   and the game alert comes back after it, so confirmations aren't stuck behind it;
 * - the countdown pauses while the message's buttons have keyboard focus (iPad keyboard).
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly current = signal<Toast | null>(null);
  /** Fading out (160 ms) before it goes (styles.css "Motion" 2). */
  readonly closing = signal(false);
  private queue: { toast: Toast; ms: number }[] = [];
  private currentMs = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private gapTimer?: ReturnType<typeof setTimeout>;
  private endsAt = 0;
  private pausedLeft: number | null = null;

  show(toast: Toast, durationMs = 4000): void {
    const isGameAlert = !!(toast.persist && (toast.game || toast.games));
    if (isGameAlert) {
      const cur = this.current();
      if (cur && this.isGameAlert(cur) && !this.closing()) { this.current.set(this.merge(cur, toast)); return; }
      const waiting = this.queue.find(q => this.isGameAlert(q.toast));
      if (waiting) { waiting.toast = this.merge(waiting.toast, toast); return; }
    }
    const cur = this.current();
    if (!cur && !this.gapTimer) { this.display(toast, durationMs); return; }
    if (cur && cur.persist && !toast.persist && !this.closing()) {
      // A quick confirmation goes in front of a waiting-for-you game alert; the alert comes back after.
      this.queue.unshift({ toast: cur, ms: this.currentMs });
      this.clear();
      this.display(toast, durationMs);
      return;
    }
    this.queue.push({ toast, ms: durationMs });
  }

  error(text: string): void {
    this.show({ text, error: true }, 5000);
  }

  dismiss(): void {
    if (!this.current() || this.closing()) return;
    // A short fade out first, then the next message (Dec 27, 2026). Instant with Reduce Motion.
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { this.clear(); this.next(); return; }
    clearTimeout(this.timer);
    this.timer = undefined;
    this.closing.set(true);
    setTimeout(() => { this.closing.set(false); this.clear(); this.next(); }, CLOSE_MS);
  }

  runAction(): void {
    const action = this.current()?.action;
    this.dismiss();
    action?.();
  }

  /** Keyboard focus moved into the message: stop the countdown. */
  pause(): void {
    if (!this.timer || this.pausedLeft !== null) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pausedLeft = Math.max(1500, this.endsAt - Date.now());
  }

  /** Focus left the message: finish the countdown (at least 1.5 s, so it doesn't vanish at once). */
  resume(): void {
    if (this.pausedLeft === null || !this.current()) return;
    const left = this.pausedLeft;
    this.pausedLeft = null;
    this.startTimer(left);
  }

  private display(toast: Toast, ms: number): void {
    this.current.set(toast);
    this.currentMs = ms;
    this.pausedLeft = null;
    if (!toast.persist) this.startTimer(ms);
  }

  private startTimer(ms: number): void {
    clearTimeout(this.timer);
    this.endsAt = Date.now() + ms;
    this.timer = setTimeout(() => this.dismiss(), ms);
  }

  private clear(): void {
    this.closing.set(false);
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pausedLeft = null;
    this.current.set(null);
  }

  private next(): void {
    if (!this.queue.length || this.gapTimer) return;
    this.gapTimer = setTimeout(() => {
      this.gapTimer = undefined;
      const item = this.queue.shift();
      if (item && !this.current()) this.display(item.toast, item.ms);
    }, GAP_MS);
  }

  private isGameAlert(t: Toast): boolean {
    return !!(t.persist && (t.game || t.games));
  }

  private merge(a: Toast, b: Toast): Toast {
    const list = [...(a.games ?? (a.game ? [a.game] : [])), ...(b.games ?? (b.game ? [b.game] : []))]
      .filter((g, i, all) => all.findIndex(x => x.name === g.name) === i);
    if (list.length === 1) return b;
    const names = list.map(g => g.name);
    const text = `${list.length} games are back: ${names.join(', ')}`;
    // View opens the Alerts tab (all of them), not one game.
    const groupAction = b.groupAction ?? a.groupAction;
    return { text, games: list, persist: true, actionLabel: 'View', action: groupAction, groupAction };
  }
}
