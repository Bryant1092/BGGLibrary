import { NewGamesService } from '../service/new-games.service';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { ConInfoService } from '../service/con-info.service';
import { FriendsService } from '../service/friends.service';
import { AlertsService } from '../service/alerts.service';
import { IconComponent } from './icon.component';
import { scrollToTop } from '../util/scrolled';
import { FirstRunService } from '../service/first-run.service';
import { ToastService } from '../service/toast.service';

/**
 * Bottom navigation (Library / My Lists / Events / Alerts / Account), replacing the top navbar
 * and its hamburger menu. With only four places to go, tabs keep them one tap
 * away and within thumb reach on a phone, which is how both iOS and Android
 * apps place top-level navigation (both allow up to 5 tabs).
 *
 * Events shows the number of unread BGG news posts. A number rather than a dot,
 * because the count itself is the information ("2" = you missed a day), Apple
 * says tab badges should count unread items and clear once they're viewed, and
 * a number doesn't depend on color alone. It's the only badge on the bar, so
 * dots and numbers are never mixed. Capped at "9+" so it stays a small pill.
 */
@Component({
  selector: 'app-tab-bar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="bl-tabbar" aria-label="Main">
      <!-- Games added to the library since you last opened the New view (NewGamesService, 2026-11-23). -->
      <a routerLink="/library/home" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="retap($event)" [attr.aria-label]="libraryLabel()">
        <span class="bl-tab-icon">
          <bl-icon name="grid" [size]="24" />
          @if (newGames()) { @for (k of [bumps()['newGames'] || 0]; track k) { <span class="bl-count" [class.bl-bump]="k > 0" aria-hidden="true">{{ newGames() > 9 ? '9+' : newGames() }}</span> } }
        </span>
        <span class="bl-tab-label">Library</span>
      </a>
      <a routerLink="/library/user" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="retap($event)">
        <bl-icon name="list" [size]="24" /><span class="bl-tab-label">My Lists</span>
      </a>
      <!-- The visible number is hidden from screen readers; the link's label says it in words instead. -->
      <a routerLink="/events" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="retap($event)" [attr.aria-label]="eventsLabel()">
        <span class="bl-tab-icon">
          <bl-icon name="calendar" [size]="24" />
          @if (unread()) { @for (k of [bumps()['unread'] || 0]; track k) { <span class="bl-count" [class.bl-bump]="k > 0" aria-hidden="true">{{ unread() > 9 ? '9+' : unread() }}</span> } }
        </span>
        <span class="bl-tab-label">Events</span>
      </a>
      <!-- "Game is back" alerts not seen yet (AlertsService; added 2026-11-20). Opening the tab clears it. -->
      <a routerLink="/alerts" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="retap($event)" [attr.aria-label]="alertsLabel()">
        <span class="bl-tab-icon">
          <bl-icon name="bellOutline" [size]="24" />
          @if (alerts()) { @for (k of [bumps()['alerts'] || 0]; track k) { <span class="bl-count" [class.bl-bump]="k > 0" aria-hidden="true">{{ alerts() > 9 ? '9+' : alerts() }}</span> } }
        </span>
        <span class="bl-tab-label">Alerts</span>
      </a>
      <!-- Friend requests waiting for an answer: same number badge as Events. -->
      <a routerLink="/account" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="retap($event)" [attr.aria-label]="accountLabel()">
        <span class="bl-tab-icon">
          <bl-icon name="user" [size]="24" />
          @if (requests()) { @for (k of [bumps()['requests'] || 0]; track k) { <span class="bl-count" [class.bl-bump]="k > 0" aria-hidden="true">{{ requests() > 9 ? '9+' : requests() }}</span> } }
        </span>
        <span class="bl-tab-label">Account</span>
      </a>
    </nav>
  `,
})
export class TabBarComponent {
  private newGamesService = inject(NewGamesService);
  newGames = this.newGamesService.count;
  libraryLabel = computed(() => {
    const n = this.newGames();
    return n ? `Library, ${n} new ${n === 1 ? 'game' : 'games'}` : null;
  });
  constructor() { this.newGamesService.refresh(); }

  /**
   * Tapping the tab you're already on scrolls back to the top, where search and filters are
   * (asked 2026-12-12; the iPhone/Android habit, built into iOS 18 tab bars). Tapping it again
   * at the top puts the cursor in the page's search box. Other tabs just navigate as before.
   */
  retap(event: MouseEvent): void {
    const tab = event.currentTarget as HTMLElement;
    if (!tab.classList.contains('active')) return;
    if (!scrollToTop()) document.querySelector<HTMLInputElement>('main .bl-search input, .bl-search input')?.focus();
  }
  private info = inject(ConInfoService);
  unread = this.info.unreadCount;
  private friends = inject(FriendsService);
  alerts = inject(AlertsService).unseen;
  alertsLabel = computed(() => {
    const n = this.alerts();
    return n ? `Alerts, ${n} new` : null;
  });
  requests = computed(() => this.friends.incoming().length);

  /**
   * Badge bumps (styles.css Motion 13; Dec 27, 2026): each time a count goes up while the app is
   * open, its key changes, so the template redraws that badge and the bump plays once. Not on launch.
   */
  readonly bumps = signal<Record<string, number>>({});
  private lastCounts: Record<string, number> = {};
  private watchBumps = effect(() => {
    const now: Record<string, number> = { newGames: this.newGames(), unread: this.unread(), alerts: this.alerts(), requests: this.requests() };
    untracked(() => {
      const next = { ...this.bumps() };
      let changed = false;
      for (const [k, n] of Object.entries(now)) {
        const before = this.lastCounts[k];
        if (before !== undefined && n > before) { next[k] = (next[k] || 0) + 1; changed = true; }
        this.lastCounts[k] = n;
      }
      if (changed) this.bumps.set(next);
    });
  });
  /**
   * The first time a number shows on a tab, one message says what the numbers count (walkthrough
   * 2026-12-29: a new person saw "9+" on Library and "5" on Events with no idea what they meant).
   * Once per phone (FirstRunService), and never on top of the first-run guide.
   */
  private firstRun = inject(FirstRunService);
  private toast = inject(ToastService);
  private tabTip = effect(() => {
    const any = this.newGames() || this.unread() || this.alerts() || this.requests();
    // Waits until the Library's quick tip is dismissed, so a new phone gets one tip at a time.
    if (!any || this.firstRun.guideOpen() || !this.firstRun.seen('rowTip') || this.firstRun.seen('tabTip')) return;
    untracked(() => {
      this.firstRun.markSeen('tabTip');
      this.toast.show({ text: 'The numbers on the tabs count what\u2019s new: games added on Library, BGG news on Events, games back on Alerts, friend requests on Account.' }, 9000);
    });
  });
  accountLabel = computed(() => {
    const n = this.requests();
    return n ? `Account, ${n} friend ${n === 1 ? 'request' : 'requests'}` : null;
  });
  eventsLabel = computed(() => {
    const n = this.unread();
    return n ? `Events, ${n} unread news ${n === 1 ? 'post' : 'posts'}` : null;
  });
}
