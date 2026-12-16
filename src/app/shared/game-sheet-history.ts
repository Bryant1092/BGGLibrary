import { computed, Injectable, signal } from '@angular/core';

/** Games kept for Back (owner's choice, 2026-12-16): plenty in practice, and the oldest drop off. */
const MAX_BACK = 10;
/** A pop-up switch started from inside the pop-up counts as such for this long (the game may load slowly). */
const SWITCH_WINDOW_MS = 15_000;

export interface SheetHistoryEntry { id: string; name: string; scrollTop: number; }

/**
 * Back in the game pop-up (owner's request and choice of style A, 2026-12-16): tapping a related
 * game (expansion, base game, series, More like this) used to replace the pop-up with no way back.
 *
 * Kept app-wide, not in the pop-up: opening a related game from My Lists or Alerts switches to the
 * Library, which shows the next game in its own pop-up, so the history must survive that.
 * Opening a game any other way (a list row, a search result, a notification) starts a new history,
 * and closing the pop-up (× or swipe down) clears it.
 */
@Injectable({ providedIn: 'root' })
export class GameSheetHistory {
  private stack = signal<SheetHistoryEntry[]>([]);
  /** The game Back returns to, or null when there's nowhere to go back to. */
  readonly previous = computed(() => this.stack().at(-1) ?? null);
  /** Where to scroll the next game shown (set by Back). */
  private scrollTo: number | null = null;
  /** When the pop-up last switched games itself (forward or Back). */
  private switchedAt = 0;

  /** Before opening a related game: remember the one being left, and where it was scrolled. */
  forward(entry: SheetHistoryEntry): void {
    this.stack.update(s => [...s, entry].slice(-MAX_BACK));
    this.switchedAt = Date.now();
  }

  /** Back: the game to return to (null if none); its scroll position is applied when it shows. */
  back(): SheetHistoryEntry | null {
    const entry = this.previous();
    if (!entry) return null;
    this.stack.update(s => s.slice(0, -1));
    this.scrollTo = entry.scrollTop;
    this.switchedAt = Date.now();
    return entry;
  }

  /**
   * A pop-up is showing a (different) game. Returns the scroll position to restore, if Back led
   * here. Anything not started from inside the pop-up is a fresh open: the history starts over.
   */
  shown(): number | null {
    if (Date.now() - this.switchedAt < SWITCH_WINDOW_MS) {
      this.switchedAt = 0;
      const top = this.scrollTo;
      this.scrollTo = null;
      return top;
    }
    this.clear();
    return null;
  }

  /** The pop-up was closed: nothing to go back to next time. */
  clear(): void {
    this.stack.set([]);
    this.scrollTo = null;
    this.switchedAt = 0;
  }
}
