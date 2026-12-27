import { signal } from '@angular/core';

/**
 * Notices games whose status flips while a page is open (styles.css "Motion" 3 and 15; Dec 27, 2026):
 * - `justBack`: watched games that went from out to available (a 1.1 s glow on the row);
 * - `flipped`: any game that went out ↔ available (a quick crossfade on its status pill).
 * Games already back when the page loaded don't count: only changes seen here. Used by the
 * Library and My Lists.
 */
export class ReturnTracker {
  readonly justBack = signal<ReadonlySet<string>>(new Set());
  readonly flipped = signal<ReadonlySet<string>>(new Set());
  private last = new Map<string, boolean>();

  /** Call with every game's current status (id, checked out?) each time the data changes. */
  update(entries: Iterable<readonly [string, boolean]>, watched: (id: string) => boolean): void {
    const back: string[] = [], flips: string[] = [];
    for (const [id, out] of entries) {
      const before = this.last.get(id);
      if (before !== undefined && before !== out) {
        flips.push(id);
        if (before && !out && watched(id)) back.push(id);
      }
      this.last.set(id, out);
    }
    this.flash(this.justBack, back, 1200);
    this.flash(this.flipped, flips, 400);
  }

  private flash(target: ReturnType<typeof signal<ReadonlySet<string>>>, ids: string[], ms: number): void {
    if (!ids.length) return;
    target.update(s => new Set([...s, ...ids]));
    setTimeout(() => target.update(s => new Set([...s].filter(id => !ids.includes(id)))), ms);
  }
}
