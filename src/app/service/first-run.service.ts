import { Injectable, signal } from '@angular/core';

/**
 * One-time help for new people (new-user walkthrough, 2026-12-29): the first-run guide after
 * sign-up, the tip that explains the icons in game rows, and the tip that explains the numbers
 * on the tabs. Each shows once per phone and is remembered in localStorage, like the other
 * "seen" flags in the app (no account writes, nothing sent anywhere).
 */
export type FirstRunKey = 'guide' | 'rowTip' | 'tabTip';

const KEY = (k: FirstRunKey) => `bgglibrary.firstRun.${k}`;

@Injectable({ providedIn: 'root' })
export class FirstRunService {
  /** The guide's open state, so Account › "How the app works" can open it again. */
  readonly guideOpen = signal(false);
  private readonly seenNow = signal<Record<string, boolean>>({});

  seen(k: FirstRunKey): boolean {
    if (this.seenNow()[k]) return true;
    try { return localStorage.getItem(KEY(k)) === '1'; } catch { return false; }
  }

  markSeen(k: FirstRunKey): void {
    this.seenNow.set({ ...this.seenNow(), [k]: true });
    try { localStorage.setItem(KEY(k), '1'); } catch { /* private mode: it may show again next visit */ }
  }

  /** Right after an account is created: the 3-step guide, once. */
  showGuideAfterSignUp(): void {
    if (!this.seen('guide')) this.guideOpen.set(true);
  }

  closeGuide(): void {
    this.guideOpen.set(false);
    this.markSeen('guide');
  }
}
