import { OfflineBarComponent } from '../shared/offline-bar.component';
import { scrollToTop } from '../util/scrolled';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FriendsCardComponent } from '../shared/friends-card.component';
import { InstallStepsComponent } from '../shared/install-steps.component';
import { PrizeCardComponent } from '../shared/prize-card.component';
import { PrizeService } from '../service/prize.service';
import { IconComponent } from '../shared/icon.component';
import { EMPTY, switchMap } from 'rxjs';
import { CONVENTIONS, LibraryDay } from '../config/conventions';
import { ThemeChoice, ThemeService } from '../service/theme.service';
import { InstallService } from '../service/install.service';
import { WatchService } from '../service/watch.service';
import { EventRemindersService, REMINDER_CHOICES } from '../service/event-reminders.service';
import { FirstRunService } from '../service/first-run.service';
import { UserService } from '../service/user.service';
import { OfflineReadyService } from '../service/offline-ready.service';
import { CoverCacheService } from '../service/cover-cache.service';
import { ChangedDirective } from '../shared/changed.directive';
import { ToastService } from '../service/toast.service';
import { AppUpdateService } from '../service/app-update.service';
import { FLEA_PREVIEW_ENDS, FLEA_PREVIEW_KEY, fleaPreviewOn } from '../util/flea-market';
import { currentOrNextConvention } from '../util/library-time';

/**
 * Account tab: who's signed in and Sign out (previously in the top navbar),
 * plus the library hours for the current or next convention so they're easy
 * to check at the con.
 */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [RouterLink, FriendsCardComponent, InstallStepsComponent, IconComponent, PrizeCardComponent, OfflineBarComponent, ChangedDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .card { margin: 16px; padding: 16px; border-radius: 16px; background: var(--bl-field); display: flex; flex-direction: column; gap: 12px; }
    .card p { margin: 0; }
    .name { font-size: 18px; font-weight: 700; }
    .muted { color: var(--bl-muted); font-size: 15px; overflow-wrap: anywhere; }
    table { width: 100%; border-collapse: collapse; font-size: 15px; }
    th { text-align: left; font-weight: 600; padding: 8px 0; }
    td { text-align: right; color: var(--bl-muted); padding: 8px 0; }
    tr + tr { border-top: 1px solid var(--bl-hair); }
    h2 { margin: 0; font-size: 17px; font-weight: 700; }
    .install { background: var(--bl-accent-soft); border: 1.5px solid var(--bl-accent-text); }
    .install img { border-radius: 10px; box-shadow: 0 1px 4px rgba(0, 0, 0, .15); flex: none; }
    .install-head { display: flex; gap: 12px; align-items: center; }
    .install ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; font-size: 15px; }
    .install li { display: flex; gap: 10px; align-items: center; }
    .step { width: 26px; height: 26px; border-radius: 13px; background: var(--bl-accent); color: var(--bl-on-accent); font-weight: 700; font-size: 14px; display: flex; align-items: center; justify-content: center; flex: none; }
    .why { font-size: 13px; line-height: 18px; }
    /* 2026-12-28: a leftover second line of the removed .install-row rule sat here and made the
       browser drop this .alerts rule, so the alerts switch showed as a plain grey button. */
    .alerts { display: flex; align-items: center; gap: 12px; width: 100%; border: 0; background: transparent; padding: 0; text-align: left; color: inherit; font: inherit; }
    .alerts > span:first-child { flex: 1; display: flex; flex-direction: column; gap: 3px; }
    .alerts strong { font-size: 16px; }
    .alerts small { color: var(--bl-muted); font-size: 13px; line-height: 18px; }
    /*
      One row of equal segments, however many options (Appearance has 3, event reminders 4).
      It was fixed at 3 columns, so a 4th option wrapped to a second row and looked broken.
      Apple HIG (segmented controls): equal widths, one line, up to about 5 segments on iPhone.
    */
    .segmented { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px; padding: 4px; border-radius: 14px; background: var(--bl-surface); border: 1.5px solid var(--bl-control-border); }
    .segmented button { min-height: 44px; border: 0; border-radius: 8.5px; /* 14 − 1.5 border − 4 padding (concentric, Dec 29) */ background: transparent; color: var(--bl-text); font-size: 15px; font-weight: 600; white-space: nowrap; padding: 0 4px; }
    .segmented button[aria-checked="true"] { background: var(--bl-accent); color: var(--bl-on-accent); }
    /* Motion 52 (Dec 28): the orange highlight slides to the picked option, like the other switches
       (#10). --n = how many options (2–5), --i = the picked one's place, both from :has. */
    .segmented { position: relative; --n: 2; --i: 0; }
    .segmented:has(> button:nth-of-type(3)) { --n: 3; }
    .segmented:has(> button:nth-of-type(4)) { --n: 4; }
    .segmented:has(> button:nth-of-type(5)) { --n: 5; }
    .segmented::before {
      content: ""; position: absolute; top: 4px; bottom: 4px; left: 4px; border-radius: 8.5px; pointer-events: none;
      width: calc((100% - 8px - (var(--n) - 1) * 4px) / var(--n));
      transform: translateX(calc(var(--i) * (100% + 4px)));
      background: var(--bl-accent); transition: transform .2s cubic-bezier(.2, .8, .2, 1);
    }
    .segmented:not(:has(> button[aria-checked="true"]))::before { opacity: 0; }
    .segmented:has(> button:nth-of-type(2)[aria-checked="true"]) { --i: 1; }
    .segmented:has(> button:nth-of-type(3)[aria-checked="true"]) { --i: 2; }
    .segmented:has(> button:nth-of-type(4)[aria-checked="true"]) { --i: 3; }
    .segmented:has(> button:nth-of-type(5)[aria-checked="true"]) { --i: 4; }
    .segmented > button { position: relative; z-index: 1; transition: color .2s; }
    .segmented > button[aria-checked="true"] { background: transparent; }
    @media (prefers-reduced-motion: reduce) { .segmented::before, .segmented > button { transition: none; } }
    /* Version line: small and centered at the very bottom, like Settings › About in most apps. */
    .version { margin: 8px 16px 24px; display: flex; flex-direction: column; align-items: center; gap: 2px; color: var(--bl-muted); font-size: 13px; }
    .version .bl-link-btn { font-size: 14px; }
    /* Offline status: one compact card, icon + two lines, like the alerts switch above. */
    .offline { gap: 10px; padding: 12px 16px; }
    .offline-head { display: flex; gap: 12px; align-items: center; }
    .offline-head > span { flex: 1; display: flex; flex-direction: column; gap: 2px; }
    .offline-head small { color: var(--bl-muted); font-size: 13px; line-height: 18px; }
    .offline .ok { color: var(--bl-accent-text); }
    .offline .spin { color: var(--bl-muted); animation: bl-spin 1s linear infinite; }
    .offline-bar { height: 4px; border-radius: 2px; background: var(--bl-hair); overflow: hidden; }
    .offline-bar span { display: block; height: 100%; background: var(--bl-accent); transition: width .4s ease; }
    /* flex: none: the "> span" rule above made the icon take half the row (since Motion 47 wrapped it in a span). */
    .covers .covers-icon { display: inline-flex; flex: none; }
    .covers .covers-icon.bl-changed { animation: bl-pop .22s cubic-bezier(.3, 1.6, .5, 1); }
    @media (prefers-reduced-motion: reduce) { .covers .covers-icon.bl-changed { animation: bl-fade-only .15s ease-out; } }
    .covers .covers-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .covers small, .covers .covers-note { color: var(--bl-muted); font-size: 13px; line-height: 18px; }
    .covers-keep { margin: 10px 0 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; color: var(--bl-muted); }
    .covers .covers-clear { align-self: flex-start; font-size: 14px; }
    @media (prefers-reduced-motion: reduce) { .offline .spin { animation: none; } .offline-bar span { transition: none; } }
  `,
  template: `
    <div class="bl-page">
      <header class="bl-header">
        <div class="bl-title-row">
          <img src="icons/icon-72x72.png" alt="" width="30" height="30">
          <h1><button type="button" class="bl-tap-top" (click)="toTop()" [attr.aria-label]="'Account, back to top'">Account</button></h1>
        </div>
        <!-- Same offline / struggling / desk bar as the other tabs (offline audit, 2026-12-16): Account had
             no sign of being offline, and sign-in, friends and settings need a connection. -->
        <app-offline-bar offlineNote="Signing in, friends and settings need a connection. Search, shelves and maps still work." />
      </header>

      <main>
        <!--
          During the con the prize card comes first: a win has a pickup deadline, and everything
          else here is set once (audit 2026-11-20). Before any drawing it stays in its usual place.
        -->
        @if (prizeFirst()) {
          <app-prize-card />
        }

        <!--
          Install help. Always shown until the app is installed: there's no "Not now",
          because without the Home Screen app people lose notifications (iPhone), offline
          use and saved bells. Nothing shows once it's installed or where it can't be installed.
        -->
        @if (install.help() !== 'installed' && install.help() !== 'none') {
          <div class="card install">
            <div class="install-head">
              <img src="icons/icon-72x72.png" alt="" width="44" height="44">
              <div><p class="name">Add BGG Library to your Home Screen</p><p class="muted">{{ install.help() === 'ios' || install.help() === 'ios-chrome' ? 'iPhone · takes 10 seconds' : 'Works offline, alerts when games return' }}</p></div>
            </div>
            <app-install-steps />
          </div>
        }
        <div class="card">
          @if (signedIn()) {
            <div>
              <p class="name">{{ displayName() || 'Signed in' }}</p>
              <p class="muted">{{ email() }}</p>
            </div>
            <button type="button" class="bl-btn secondary" (click)="signOut()">Sign out</button>
          } @else if (sharedCode) {
            <!-- Opened a friend's share link while signed out: sign in, then come back to "Add …?". -->
            <p>A friend shared their Meeple code ({{ sharedCode }}). Sign in or sign up to add them.</p>
            <a class="bl-btn" routerLink="/login" [queryParams]="{ redirectUrl: '/account?meeple=' + sharedCode }" style="text-decoration: none">Sign in or sign up</a>
          } @else {
            <p>Sign in to save games to lists and share them with friends.</p>
            <a class="bl-btn" routerLink="/login" [queryParams]="{ redirectUrl: '/library/user' }" style="text-decoration: none">Sign in or sign up</a>
          }
        </div>

        <!--
          Offline status (OfflineReadyService). Quiet on purpose: the download runs in the
          background and closing the app only pauses it, so this informs, it doesn't warn.
          Hidden when we can't tell (e.g. no service worker).
        -->
        @if (offline.state() === 'saving') {
          <div class="card offline" role="status">
            <div class="offline-head">
              <bl-icon name="refresh" [size]="20" class="spin" />
              <span><strong>Saving for offline use…</strong>
                <small>Search and maps, so they work without a signal. If you close the app, it finishes next time.</small></span>
            </div>
            <div class="offline-bar" aria-hidden="true"><span [style.width.%]="offline.total() ? offline.saved() / offline.total() * 100 : 0"></span></div>
          </div>
        } @else if (offline.state() === 'ready') {
          <div class="card offline" role="status">
            <div class="offline-head">
              <bl-icon name="check" [size]="20" class="ok" />
              <span><strong>Ready offline</strong>
                <!-- Lists what really works offline after one visit (offline test, 2026-12-16). -->
                <small>Search, shelves, maps and Popular (Top 100) work without a signal.</small></span>
            </div>
          </div>
        } @else if (offline.state() === 'missing') {
          <!-- Offline and the saved files are gone (iPhone can clear a Safari tab's files after 7 days
               unused): say so instead of a "Ready offline" that isn't true (offline audit, 2026-12-16). -->
          <div class="card offline" role="status">
            <div class="offline-head">
              <bl-icon name="close" [size]="20" />
              <span><strong>Not saved for offline</strong>
                <small>This phone no longer has the saved search and maps. Open the app once with a signal to save them again. Adding it to your Home Screen keeps them.</small></span>
            </div>
          </div>
        }

        <!-- Covers offline (CoverCacheService, Dec 27, 2026): A saves your games' covers by itself;
             B, "Save all covers", is for people who want every library cover on the phone. -->
        @if (covers.available()) {
          <div class="card offline covers">
            <div class="offline-head">
              <!-- Motion 47: when every cover is saved the box turns into a check with a pop (ChangedDirective). -->
              <span class="covers-icon" [blChanged]="covers.saved() === covers.info()!.count">
                <bl-icon [name]="covers.saved() === covers.info()!.count ? 'check' : 'box'" [size]="20" [class.ok]="covers.saved() === covers.info()!.count" />
              </span>
              <span><strong>Game covers offline</strong>
                <small>
                  @if (covers.saved() !== null) { {{ fmt(covers.saved()!) }} of {{ fmt(covers.info()!.count) }} saved on this {{ device }}. }
                  @if (covers.wantsAll()) { New games' covers save by themselves too. }
                  @else { Covers of games on your lists, Buy list and alerts, and ones you've looked at, save by themselves. }
                </small></span>
            </div>
            @if (covers.savingAll()) {
              <div class="offline-bar" aria-hidden="true"><span [style.width.%]="covers.progress().total ? covers.progress().done / covers.progress().total * 100 : 0"></span></div>
              <div class="covers-row" role="status">
                <small>Saving {{ fmt(covers.progress().done) }} of {{ fmt(covers.progress().total) }}…</small>
                <button type="button" class="bl-link-btn" (click)="covers.stop()">Stop</button>
              </div>
            } @else if ((covers.missing() ?? 0) > 0) {
              @if (covers.wantsAll()) {
                <!-- Chose "Save all" before: only the covers of games added since (or left when stopped). -->
                <button type="button" class="bl-btn secondary" (click)="saveAllCovers()">Save {{ fmt(covers.missing()!) }} new {{ covers.missing() === 1 ? 'cover' : 'covers' }} (about {{ missingMb() }} MB)</button>
              } @else {
                <button type="button" class="bl-btn secondary" (click)="saveAllCovers()">Save all covers (about {{ missingMb() }} MB)</button>
                <small class="covers-note">Every library game, so even ones you haven't looked at show offline. Best on Wi-Fi; you can stop anytime. Covers of games added later save by themselves.</small>
              }
            }
            @if (install.help() === 'ios' || install.help() === 'ios-chrome') {
              <!-- Stress test, Dec 29, 2026: Safari deletes a website's saved files after 7 days without a
                   visit; Home Screen apps are exempt. Said here because 74 MB of covers is the most to lose. -->
              <p class="covers-keep"><small>In {{ install.help() === 'ios' ? 'Safari' : 'Chrome' }}, {{ device === 'iPad' ? 'iPad' : 'iPhone' }} may delete saved covers if you don't open the app for 7 days. On your Home Screen they stay.</small>
                <button type="button" class="bl-link-btn" (click)="install.openSteps()">Show me how</button></p>
            }
            @if ((covers.saved() ?? 0) > 0 && !covers.savingAll()) {
              <button type="button" class="bl-link-btn covers-clear" (click)="covers.clear()">Remove saved covers</button>
            }
          </div>
        }

        @if (signedIn()) {
          <app-friends-card />
        }

        @if (signedIn()) {
          <!-- Automatic bells for list games (WatchService.autoWatch); on by default. -->
          <div class="card">
            <button type="button" class="alerts" role="switch" [attr.aria-checked]="watch.autoAlerts()" (click)="watch.setAutoAlerts(!watch.autoAlerts())">
              <span><strong>Alerts for games on my lists</strong>
                <small>When a game on your lists is checked out, we'll tell you when it's back. Tap a game's bell to skip just that one.</small></span>
              <span class="bl-switch" aria-hidden="true"></span>
            </button>
          </div>
          <!--
            Reminder time for starred events (EventRemindersService). Apple asks apps to let
            people manage their notifications in the app; Off turns these reminders off.
          -->
          <div class="card">
            <h2 id="event-reminders-label">Reminders for starred events</h2>
            <div class="segmented" role="radiogroup" aria-labelledby="event-reminders-label">
              @for (m of reminderChoices; track m) {
                <button type="button" role="radio" [attr.aria-checked]="reminders.leadMin() === m" (click)="reminders.setLead(m)">
                  {{ m ? m + ' min' : 'Off' }}
                </button>
              }
            </div>
            <p class="muted" style="font-size: 14px">A notification this long before each event you star, even when the app is closed.</p>
          </div>
        }

        <!-- Badge number for BGG's daily prize drawings (works signed out too, on this phone). -->
        @if (!prizeFirst()) {
          <app-prize-card />
        }

        <!-- Appearance lives here, not on the Library screen: it's set once and rarely changed. -->
        <div class="card">
          <h2 id="appearance-label">Appearance</h2>
          <div class="segmented" role="radiogroup" aria-labelledby="appearance-label">
            @for (option of themeOptions; track option.value) {
              <button type="button" role="radio" [attr.aria-checked]="theme.choice() === option.value" (click)="theme.set(option.value)">
                {{ option.label }}
              </button>
            }
          </div>
          <p class="muted" style="font-size: 14px">Auto follows your phone's light/dark setting.</p>
        </div>

        @if (convention(); as c) {
          <div class="card">
            <h2>{{ c.name }} library hours</h2>
            <table>
              @for (day of c.days; track day.date) {
                <tr><th scope="row">{{ dayName(day) }}</th><td>{{ hours(day) }}</td></tr>
              }
            </table>
            <p class="muted">New games (blue barcode) are due in 4 hours; others in 8. Midnight to 8 AM doesn't count.</p>
          </div>
        }

        <!-- Opens the 3-step guide new accounts see once (FirstRunGuideComponent, 2026-12-29). -->
        @if (fleaPreviewAvailable) {
          <!-- TEMPORARY (Dec 29, 2026, until Feb 1, 2027): see util/flea-market.ts fleaPreviewOn. -->
          <div class="card">
            <button type="button" class="alerts" role="switch" [attr.aria-checked]="fleaPreview" (click)="toggleFleaPreview()">
              <span><strong>Preview the last flea market</strong>
                <small>For testing: shows BGG.CON 2026's flea market as if it were on now, on this {{ device }} only. Reloads the app.</small></span>
              <span class="bl-switch" aria-hidden="true"></span>
            </button>
          </div>
        }
        <div class="card">
          <h2>How the app works</h2>
          <p class="muted">A 3-step tour: finding games, lists that watch for returns, and phone alerts.</p>
          <button type="button" class="bl-btn secondary" (click)="firstRun.guideOpen.set(true)">Show the tour</button>
        </div>

        <!--
          Which version this phone runs (the build's date: newer is obvious at a glance, no
          number to look up). When someone reports a problem, "what's at the bottom of
          Account?" says if they're on an old version. "Check for updates" asks right now.
        -->
        <div class="version">
          <span>{{ updates.versionText() }}</span>
          @if (updates.ready()) {
            <button type="button" class="bl-link-btn" (click)="updates.update()">Update now</button>
          } @else if (updates.enabled) {
            <button type="button" class="bl-link-btn" [disabled]="updates.checkState() === 'checking'" (click)="updates.check(true)">
              {{ updates.checkState() === 'checking' ? 'Checking…' : updates.checkState() === 'latest' ? 'Up to date ✓' : 'Check for updates' }}
            </button>
          }
        </div>
      </main>
    </div>
  `,
})
export class AccountComponent implements OnInit {
  /** Tapping the page title scrolls back to the top, like an iPhone title bar (2026-12-12). */
  toTop(): void { scrollToTop(); }

  private userService = inject(UserService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  /** Meeple code from a friend's share link (…/account?meeple=MEEP-7K4Q), for the signed-out message. */
  readonly sharedCode = inject(ActivatedRoute).snapshot.queryParamMap.get('meeple');
  theme = inject(ThemeService);
  install = inject(InstallService);
  watch = inject(WatchService);
  reminders = inject(EventRemindersService);
  offline = inject(OfflineReadyService);
  covers = inject(CoverCacheService);
  private toast = inject(ToastService);
  readonly device = /iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)) ? 'iPad' : 'phone';
  readonly fmt = (n: number) => n.toLocaleString('en-US');
  readonly fleaPreviewAvailable = Date.now() < FLEA_PREVIEW_ENDS;
  readonly fleaPreview = fleaPreviewOn();
  toggleFleaPreview(): void {
    try { localStorage.setItem(FLEA_PREVIEW_KEY, this.fleaPreview ? '0' : '1'); } catch { /* storage blocked */ }
    location.reload();
  }
  /** Size of the covers still to save (thumbs/info.json's average × how many), rounded up: to 5 MB when big, to 1 MB when small. */
  readonly missingMb = () => {
    const info = this.covers.info(), n = this.covers.missing() ?? 0;
    const mb = info?.count ? info.bytes / info.count * n / 1e6 : 0;
    return mb > 10 ? Math.ceil(mb / 5) * 5 : Math.max(1, Math.ceil(mb));
  };
  private countCovers = setTimeout(() => this.covers.refreshCount(), 800);
  saveAllCovers(): void {
    void this.covers.saveAll().then(() => {
      const c = this.covers;
      if (c.saved() === c.info()?.count) this.toast.show({ text: 'All game covers are saved on this ' + this.device });
      else if (!navigator.onLine) this.toast.show({ text: 'Stopped: no signal. Tap Save all covers again later to finish.' });
    });
  }
  updates = inject(AppUpdateService);
  readonly firstRun = inject(FirstRunService);
  private prize = inject(PrizeService);
  /** BGG has posted at least one drawing (the con is on): show the prize card first. */
  readonly prizeFirst = computed(() => this.prize.drawings().length > 0);
  readonly reminderChoices = REMINDER_CHOICES;

  readonly themeOptions: { value: ThemeChoice; label: string }[] = [
    // "Auto" rather than "Match phone", which wrapped onto two lines at phone width.
    { value: 'system', label: 'Auto' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ];

  signedIn = signal(false);
  displayName = signal('');
  email = signal('');
  convention = computed(() => currentOrNextConvention() ?? CONVENTIONS[CONVENTIONS.length - 1]);

  ngOnInit(): void {
    this.userService.checkAuth().pipe(
      switchMap((user) => {
        this.signedIn.set(!!user);
        this.email.set(user?.email || '');
        return user ? this.userService.fetchUser(user.uid) : EMPTY;
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(profile => {
      // Last name can be empty (e.g. one-word Google names); avoid showing "Cher undefined".
      this.displayName.set(`${profile?.firstName || ''} ${profile?.lastName || ''}`.trim().normalize());
    });
  }

  dayName(day: LibraryDay): string {
    const [y, m, d] = day.date.split('-').map(Number);
    // Noon UTC keeps the calendar date the same in every US time zone.
    return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  hours(day: LibraryDay): string {
    const label = (t: string) => {
      const [h, mi] = t.split(':').map(Number);
      if (h === 24 || h === 0) return 'midnight';
      const suffix = h >= 12 ? 'PM' : 'AM';
      return `${h % 12 || 12}${mi ? ':' + String(mi).padStart(2, '0') : ''} ${suffix}`;
    };
    return `${label(day.open)} – ${label(day.close)}`;
  }

  signOut(): void {
    this.userService.signUserOut().then(() => this.router.navigate(['/library/home']));
  }
}
