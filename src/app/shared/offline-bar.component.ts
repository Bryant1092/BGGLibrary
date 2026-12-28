import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, input } from '@angular/core';
import { fadeFrames, ghostOnRemove } from '../util/view-transition';
import { NetworkHealth } from '../service/network-health';
import { DeskActivity } from '../service/desk-activity.service';
import { NoticeService } from '../service/notice.service';
import { formatLibraryTime } from '../util/library-time';

/**
 * Connection bar inside the page header. Two cases:
 *
 * - Offline: the phone itself says it has no connection (airplane mode, no signal).
 * - Struggling: the phone says it's online but Tabletop.Events requests keep
 *   failing even after retries (NetworkHealth). That's crowded convention Wi-Fi,
 *   or Wi-Fi that's "connected" with no internet. Before, nothing showed in that
 *   case and the app just seemed broken. It clears on the next answer that gets
 *   through.
 *
 * Neither claims how old the shown data is: saved results from the service
 * worker look exactly like fresh ones, so the app can't tell.
 *
 * The cellular tip is the one thing people can do about crowded Wi-Fi; phones
 * often hang on to a bad Wi-Fi network instead of switching on their own.
 */
@Component({
  selector: 'app-offline-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .bar {
      display: flex; align-items: center; gap: 10px; margin: 0 -16px -10px; padding: 9px 16px;
      background: var(--bl-late-bg); color: var(--bl-late-fg); border-top: 1px solid var(--bl-late-border);
      font-size: 14px; line-height: 19px;
    }
    svg { flex: none; }
    /* Slides in instead of popping (Motion 27, Dec 27): it can come and go often on con Wi-Fi. */
    .bar { animation: bar-in .22s cubic-bezier(.2, .8, .2, 1); }
    @keyframes bar-in { from { opacity: 0; transform: translateY(-8px); } }
    @media (prefers-reduced-motion: reduce) { .bar { animation: none; } }
    .notice { background: var(--bl-tonal); color: var(--bl-on-tonal); border-top-color: transparent; padding-right: 4px; }
    .notice span { flex: 1; white-space: pre-line; }
    .notice button { flex: none; width: 44px; height: 44px; margin: -12px 0; display: grid; place-items: center;
      background: none; border: 0; color: inherit; }
    .notice + .bar { margin-top: 10px; }
  `,
  template: `
    <!-- Owner's announcement (NoticeService, public/notice.json); can show with one of the others.
         Not while the desk-down switch's bar shows: then the message goes inside that bar, so the
         same news isn't said twice (README to-do from the Nov 21 outage, fixed 2026-12-16). -->
    @if (notice.message() && !manualDeskBar()) {
      @let text = notice.message();
      <div class="bar notice" role="status">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-5v12L3 14v-3zM11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
        <span>{{ text }}</span>
        <button type="button" aria-label="Hide this message" (click)="notice.dismiss()">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    }
    @if (!online()) {
      <div class="bar" role="status">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.8a15 15 0 0 1 4.2-2.6M9.5 5.3a15 15 0 0 1 12.5 3.5M5 12.6a10 10 0 0 1 3.2-2M12.6 10a10 10 0 0 1 6.4 2.6M8.6 16.4a5 5 0 0 1 6.8 0M12 20h.01M2 2l20 20"/></svg>
        <!-- Grey statuses: .bl-stale (NetworkHealth.statusesStale), so old ones can't pass for live ones. -->
        <span><strong>You're offline.</strong> {{ offlineNote() }}</span>
      </div>
    } @else if (health.busyUntil()) {
      <!-- "Too busy" pause (2026-12-28, NetworkHealth.busy): Tabletop.Events asked the app to slow
           down, so this phone sends it nothing until the time shown. Statuses are grey meanwhile. -->
      <div class="bar" role="status">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg>
        <span><strong>Tabletop.Events is busy.</strong> Paused checking until {{ resumeText() }} so it isn't overloaded. Grey statuses are the last ones this phone saw.</span>
      </div>
    } @else if ((health.struggling() || health.answeredFromSaved() || health.waitingLong()) && !desk.manual()) {
      <!-- answeredFromSaved: Tabletop.Events answered only from the saved copy (~8 s), so statuses are
           grey; say why (offline audit, 2026-12-16). -->
      <!-- Not while the desk-down switch is on: then requests fail because Tabletop.Events is
           down, not the phone's Wi-Fi (Nov 21 outage), and the desk bar below says so. -->
      <div class="bar" role="status">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.6a10 10 0 0 1 14 0M8.6 16.4a5 5 0 0 1 6.8 0M12 20h.01M2 8.8a15 15 0 0 1 20 0"/></svg>
        <!-- Hotel Wi-Fi often needs a sign-in page first; until then every request fails while
             the phone still shows full Wi-Fi bars (captive portal). -->
        <span><strong>Wi-Fi is struggling.</strong> Grey statuses are the last ones this phone saw. Just joined the hotel Wi-Fi? Open Safari to finish signing in. Turning off Wi-Fi to use cellular often helps too.</span>
      </div>
    } @else if (deskSince()) {
      <!-- The desk stopped scanning (DeskActivity): Tabletop.Events still answers, but its
           Available / Out is frozen at the last scan. -->
      <div class="bar" role="status">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
        @if (desk.manual() && notice.message()) {
          <!-- The owner's own words, plus when it started (the switch's time). Not dismissible: it's
               about whether statuses can be trusted. -->
          <span>{{ notice.message() }} <span class="since">(Since {{ sinceText(deskSince()!) }}.)</span></span>
        } @else if (desk.manual()) {
          <span><strong>The library is writing check-ins and check-outs by hand</strong> (since {{ sinceText(deskSince()!) }}), so Available / Out may be wrong. Check the shelf or ask at the desk.</span>
        } @else {
          <span><strong>Library check-in/out isn't updating.</strong> Nothing scanned since {{ sinceText(deskSince()!) }}, so Available / Out may be wrong. Check at the library desk.</span>
        }
      </div>
    }
  `,
})
export class OfflineBarComponent {
  readonly health = inject(NetworkHealth);
  /** Shared with the grey statuses (NetworkHealth.online), so the bar and the pills always agree. */
  readonly online = this.health.online;
  readonly desk = inject(DeskActivity);
  readonly notice = inject(NoticeService);
  /** Show the "check-in/out isn't updating" case (off on Events, which shows no availability). */
  readonly library = input(true);
  /** What being offline means on this page (sign-in and Account show no statuses). */
  readonly offlineNote = input('Grey statuses are the last ones this phone saw and may be out of date.');
  readonly deskSince = computed(() => this.library() ? this.desk.staleSince() : null);
  /**
   * The desk-down switch's bar is on screen (online, availability page, switch on). Then the
   * owner's message shows inside it instead of as a second banner.
   */
  readonly manualDeskBar = computed(() => this.online() && this.desk.manual() && this.deskSince() != null);
  readonly sinceText = (ms: number) => formatLibraryTime(ms);
  /** When the "too busy" pause ends, e.g. "2:41 PM". */
  readonly resumeText = computed(() => formatLibraryTime(this.health.busyUntil()));

  constructor() {
    // Slides away when it clears (Motion 31, Dec 27): it used to vanish, and the page jumped up by
    // its height. The height closes too, so nothing jumps at the end.
    const host = inject(ElementRef).nativeElement as HTMLElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const stop = ghostOnRemove(host, '.bar', h => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? fadeFrames() : [
        { opacity: 1, height: h + 'px', overflow: 'hidden' },
        { opacity: 0, height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px', overflow: 'hidden' },
      ], 220);
      destroy.onDestroy(stop);
    });
  }

}
