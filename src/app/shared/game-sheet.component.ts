import { inSeries } from '../util/series';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { BggDataService, BggDetails, bestText, countText, KIND_NAMES, MIN_RATINGS, MIN_WEIGHT_VOTES, WEIGHT_LABELS, weightBand } from '../service/bgg-data.service';
import { LocalSearchService, picOf, SearchGame } from '../service/local-search.service';
import { typeLabel } from '../library/bgg-types';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, map, Observable, of, switchMap } from 'rxjs';
import { BggService } from '../service/bgg.service';
import { parseTteDate } from '../util/time-ago';
import { ToastService } from '../service/toast.service';
import { BggItem } from '../model/bgg.model';
import { countedBetween, DueInfo, dueInfo, formatLibraryDate, formatLibraryTime, shortDuration } from '../util/library-time';
import { ChangedDirective } from './changed.directive';
import { CoverCacheService } from '../service/cover-cache.service';
import { bggUrl, checkedInText, howToPlayUrl, minutesText, playersText, shelfText, statusText } from '../util/game-format';
import { isHotGame } from '../util/hot-games';
import { gameNotice } from '../util/game-notice';
import { copiesSummary, copyNote, sortCopies } from '../util/game-copies';
import { MapService } from '../service/map.service';
import { DeskActivity } from '../service/desk-activity.service';
import { PlayHistoryService } from '../service/play-history.service';
import { TimeEstimate } from '../util/play-estimate';
import { FleaMarketService } from '../service/flea-market.service';
import { copiesCheapestFirst, FleaListing, listedShort, money, pricePill, saleSummary } from '../util/flea-market';
import { IconComponent } from './icon.component';
import { SheetComponent } from './sheet.component';
import { ThumbComponent } from './thumb.component';
import { InViewDirective } from './in-view.directive';
import { NetworkHealth } from '../service/network-health';
import { ShelfService } from '../service/shelf.service';
import { GameDetailsCache } from '../service/game-details-cache';
import { deskManual } from '../util/desk-state';
import { GameSheetHistory } from './game-sheet-history';

/** Game names longer than this get the full width under the cover (game pop-up head, 2026-12-16). */
const LONG_TITLE = 30;

/**
 * Game details, opened by tapping a game. Keeps people inside the app; the
 * game name used to link straight to BoardGameGeek in a new tab, which leaves
 * the installed app on a phone.
 */
@Component({
  selector: 'app-game-sheet',
  standalone: true,
  imports: [IconComponent, SheetComponent, ThumbComponent, InViewDirective, ChangedDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .checked-in { display: block; margin-top: 6px; font-size: 14px; color: var(--bl-muted); }
    .copies { display: flex; flex-direction: column; gap: 8px; }
    /* Section headers (owner, Dec 29, 2026; Apple HIG typography: show hierarchy with size and weight).
       Were 13 pt grey all caps, smaller than the text under them, so sections ran together while
       scrolling. Now Apple's Title 3 (20 pt bold) in sentence case, counts beside them in grey, and
       more space above each section (proximity). Labels inside a section (Categories, Mechanics) are
       one step down. */
    :host h3.sub { margin: 0; font-size: 20px; line-height: 25px; font-weight: 700; letter-spacing: -0.01em; text-transform: none; color: var(--bl-text); text-wrap: balance; }
    :host h3.sub .n { margin-left: 4px; font-size: 15px; font-weight: 500; letter-spacing: 0; color: var(--bl-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
    :host h3.sub > bl-icon { color: var(--bl-accent-text); vertical-align: -2px; margin-right: 6px; }
    :host .gs-sec { margin-top: 10px; }
    :host h4.sub2 { margin: 4px 0 0; font-size: 16px; line-height: 21px; font-weight: 700; color: var(--bl-text); }
    .like-sec { display: flex; flex-direction: column; gap: 8px; }
    .copies-note { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; font-size: 14px; line-height: 19px;
      background: var(--bl-late-bg); color: var(--bl-late-fg); border: 1px solid var(--bl-late-border); }
    .copies-note bl-icon { flex: none; margin-top: 1px; }
    .copy { display: flex; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 10px; background: var(--bl-field); }
    .copy.this { outline: 2px solid var(--bl-accent-text); outline-offset: -2px; }
    .copy-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .copy .code { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; font-size: 17px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: .02em; }
    .copy .code .tag { margin-left: 2px; }
    .copies-hint { margin: 0; font-size: 14px; line-height: 19px; color: var(--bl-muted); }
    .copy-note { display: flex; gap: 6px; align-items: flex-start; margin-top: 4px; padding: 6px 10px; border-radius: 10px; font-size: 14px; line-height: 19px; background: var(--bl-due-bg); color: var(--bl-due-fg); }
    .copy-note.warn { background: var(--bl-late-bg); color: var(--bl-late-fg); }
    .copy-note bl-icon { flex: none; margin-top: 1px; }
    .copies-more { align-self: flex-start; min-height: 44px; }
    .nw { white-space: nowrap; }
    /* Barcode under the status: 15 pt bold in the text colour, since people match it against the
       box label and read it out at the desk (13 pt grey was too small; round 3, 2026-12-29). */
    .code-line { display: flex; align-items: center; flex-wrap: wrap; column-gap: 6px; margin-top: 6px; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .code-line .lbl { color: var(--bl-muted); font-weight: 600; white-space: nowrap; }
    .code-line b { white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; } /* icon stays with its number */
    .code-line bl-icon { color: var(--bl-muted); }
    /* Smallest iPhones: the title column is ~110 pt beside the share button; the number alone fits. */
    @media (max-width: 359px) { .code-line bl-icon { display: none !important; } /* beats bl-icon's inline display */ }
    .copies-link { display: inline-block; min-height: 44px; margin: -4px 0; padding: 0; border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; line-height: 19px; text-align: left; color: var(--bl-accent-text); cursor: pointer; }
    .copies-link bl-icon { vertical-align: -3px; margin-left: 2px; }
    .copy .tag { margin-left: 8px; font-size: 12px; font-weight: 700; color: var(--bl-accent-text); text-transform: uppercase; letter-spacing: .04em; }
    .copy .line { font-size: 14px; }
    .copy .in { color: var(--bl-avail-text); font-weight: 600; }
    .copy .muted { color: var(--bl-muted); }
    .copy .maybe { flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: 999px; font-size: 13px; font-weight: 700;
      background: var(--bl-late-bg); color: var(--bl-late-fg); border: 1px solid var(--bl-late-border); }
    .desk-stale { display: block; padding: 6px 10px; border-radius: 10px; font-size: 14px; line-height: 19px;
      background: var(--bl-late-bg); color: var(--bl-late-fg); border: 1px solid var(--bl-late-border); }
    /*
     * Head (2026-12-16, owner's choice "fix 2" after a stress test): cover, title block, and the ×/share
     * column. A long title (LONG_TITLE) gets the full width under the cover instead of wrapping one
     * word per line beside it (12 lines for the longest name on a 320 pt iPhone), and the desk warning
     * always takes the full width below.
     */
    .head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 14px; row-gap: 12px; align-items: start; }
    .head.long .text { grid-column: 1 / -1; grid-row: 2; }
    .head.long .head-actions { grid-column: 3; grid-row: 1; }
    .head > .desk-stale { grid-column: 1 / -1; }
    /* Back (style A): "‹ Previous game" on one line, shortened with "…"; 44 pt tall to tap. */
    .back-row { flex: none; display: flex; margin: -10px 0 -12px -10px; }
    .back { display: inline-flex; align-items: center; gap: 2px; min-height: 44px; max-width: calc(100% - 20px); padding: 0 10px;
      border: 0; background: none; color: var(--bl-accent-text); font: inherit; font-size: 16px; font-weight: 600; cursor: pointer; }
    .back span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .head .text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
    .head h2 { overflow-wrap: anywhere; }
    .head .bl-pill { align-self: flex-start; }
    /* × above share, 12 pt apart (owner's pick A, Dec 23, 2026): both 44 pt; touch targets want about
       8 pt between them, and at 4 the filled share circle crowded the ×. */
    .head-actions { display: flex; flex-direction: column; gap: 12px; margin: -6px -10px 0 0; }
    .head-actions .share { color: var(--bl-on-tonal); background: var(--bl-tonal); }
    .note-box { display: flex; gap: 12px; align-items: center; border-radius: 12px; padding: 12px 14px; border: 1.5px solid var(--bl-control-border); }
    .note-box bl-icon { color: var(--bl-muted); }
    .note-box div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .note-box small { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--bl-muted); }
    .note-box span { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
    .tile-btn { border: 0; font: inherit; cursor: pointer; }
    .tile-link { display: inline-flex; align-items: center; gap: 3px; font-size: 13px; font-weight: 700; }
    .cond.quiet { border: 0; padding: 0 2px; }
    /* For sale at the flea market (Dec 29, 2026): two-line rows like the flea market list. */
    .flea-sec { display: flex; flex-direction: column; gap: 6px; }
    .flea-when { margin: -2px 0 2px; font-size: 14px; color: var(--bl-muted); }
    /* The copies sit in a warm box (common region), like the pop-up's other cards you can act on. */
    .flea-box { border-radius: 14px; background: var(--bl-tonal); padding: 0 14px; }
    .flea-box .flea-copy:first-child { border-top: 0; }
    .flea-all { display: flex; align-items: center; gap: 4px; width: 100%; min-height: 48px; padding: 0; border: 0;
      border-top: 1px solid color-mix(in srgb, var(--bl-accent-text) 18%, transparent); background: transparent;
      color: var(--bl-accent-text); font: inherit; font-size: 15px; font-weight: 700; text-align: left; }
    .flea-box .flea-copy { border-top-color: color-mix(in srgb, var(--bl-accent-text) 18%, transparent); }
    .flea-copy { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 0; border: 0; border-top: 1px solid var(--bl-hair);
      background: transparent; color: var(--bl-text); text-align: left; font: inherit; transition: background-color .2s ease-out; }
    .flea-copy:active { background: var(--bl-press); transition-duration: 0s; }
    .flea-copy > bl-icon { color: var(--bl-muted); flex: none; }
    .flea-price { flex: none; min-width: 58px; display: inline-flex; align-items: center; gap: 3px; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .flea-price.auction { color: var(--bl-accent-text); }
    .flea-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    .flea-l1 { font-size: 15px; line-height: 20px; overflow-wrap: anywhere; }
    .flea-l2 { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; font-size: 13px; line-height: 18px; color: var(--bl-muted); font-variant-numeric: tabular-nums; }
    .flea-l2 > span { display: inline-flex; align-items: center; gap: 3px; }
    .flea-bid, .flea-saved { color: var(--bl-accent-text); font-weight: 600; }
    /* Pinned to the sheet's bottom edge. The sheet's own bottom padding moves into the bar
       (styles.css, .bl-sheet:has(.action-bar)): iPhone Safari keeps sticky items clear of the
       scroller's padding, so with it the bar floated ~60pt up with rows showing below (2026-11-20). */
    .action-bar { position: sticky; bottom: 0; z-index: 2; display: flex; gap: 10px;
      margin: 0 -20px; padding: 12px 20px calc(12px + env(safe-area-inset-bottom));
      background: var(--bl-surface); border-top: 1px solid var(--bl-hair); box-shadow: 0 -6px 16px rgba(0, 0, 0, .06); }
    .action-bar .bl-btn { flex: 1; margin: 0; }
    /* The alert switch row (2026-12-29): whole row is the target; iOS-size switch (51×31). */
    .alert-row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 60px; padding: 8px 14px; box-sizing: border-box;
      border: 1px solid var(--bl-hair); border-radius: 14px; background: var(--bl-surface); color: var(--bl-text); font: inherit; text-align: left; cursor: pointer; }
    .alert-row > bl-icon { flex: none; color: var(--bl-accent-text); }
    .alert-row .alert-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .alert-row strong { font-size: 16px; }
    .alert-row small { font-size: 13px; color: var(--bl-muted); }
    .alert-row .switch { flex: none; position: relative; width: 51px; height: 31px; border-radius: 16px; background: var(--bl-control-border); transition: background .2s; }
    .alert-row .switch.on { background: var(--bl-avail-bg); }
    .alert-row .knob { position: absolute; top: 2px; left: 2px; width: 27px; height: 27px; border-radius: 50%; background: #fff; box-shadow: 0 2px 4px rgba(0, 0, 0, .25); transition: transform .2s; }
    .alert-row .switch.on .knob { transform: translateX(20px); }
    .alert-row:focus-visible { outline: 2px solid var(--bl-accent-text); outline-offset: 2px; }
    @media (prefers-reduced-motion: reduce) { .alert-row .switch, .alert-row .knob { transition: none; } }
    .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    /* Label and value both centered: three equal tiles read as a row of stats, and
       keeping label and value on one alignment keeps each tile easy to scan. */
    .tile { border-radius: 12px; padding: 12px 8px; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; background: var(--bl-field); min-width: 0; }
    .tile.accent { background: var(--bl-tonal); color: var(--bl-on-tonal); }
    .tile small { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--bl-muted); }
    .tile.accent small { color: var(--bl-on-tonal); }
    .tile strong { font-size: 20px; font-weight: 700; line-height: 24px; overflow-wrap: anywhere; }
    .due { border-radius: 14px; padding: 14px 16px; display: flex; gap: 12px; align-items: flex-start; background: var(--bl-due-bg); border: 1.5px solid var(--bl-due-border); --fg: var(--bl-due-fg); }
    .due.late { background: var(--bl-late-bg); border-color: var(--bl-late-border); --fg: var(--bl-late-fg); }
    .due > bl-icon { color: var(--fg); margin-top: 2px; }
    .due .text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .kicker { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--fg); }
    .headline { font-size: 22px; font-weight: 800; line-height: 27px; }
    .sooner { font-size: 15px; font-weight: 700; line-height: 20px; color: var(--fg); }
    .detail { font-size: 14px; line-height: 19px; color: var(--bl-muted); }
    .note { font-size: 13px; line-height: 18px; color: var(--bl-muted); }
    /* Condition note: amber like "Past due" (the --bl-late colors) when something's wrong, plain outline when it's just good to know. */
    .cond { display: flex; gap: 12px; align-items: flex-start; border-radius: 12px; padding: 12px 14px; border: 1.5px solid var(--bl-control-border); }
    .cond.warn { background: var(--bl-late-bg); border-color: var(--bl-late-border); }
    .cond > bl-icon { color: var(--bl-muted); flex: none; margin-top: 1px; }
    .cond.warn > bl-icon, .cond.warn small { color: var(--bl-late-fg); }
    .cond div { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .cond small { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--bl-muted); }
    .cond span { font-size: 15px; line-height: 20px; overflow-wrap: anywhere; }
    /* Fine print in the This con box (which average "Often back sooner" uses). */
    /* ---- BoardGameGeek (2026-12-15) ---- */
    .cover-btn { flex: none; padding: 0; border: 0; background: none; border-radius: 14px; cursor: zoom-in; position: relative; }
    /* Sharp cover (2026-12-15): BGG's original laid over the 100 px thumbnail and faded in once loaded. */
    .cover-btn .hd { position: absolute; inset: 0; width: 112px; height: 112px; border-radius: 14px; object-fit: cover;
      opacity: 0; transition: opacity .2s ease-out; }
    .cover-btn .hd.ready { opacity: 1; }
    @media (prefers-reduced-motion: reduce) { .cover-btn .hd { transition: none; } }
    .cover-btn .zoom { position: absolute; right: 6px; bottom: 6px; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 13px;
      background: rgba(0, 0, 0, .55); color: #fff; }
    .tile-sub { font-size: 13px; font-weight: 600; color: var(--bl-accent-text); }
    /* One card, three numbers: number big, what it means small (Baymard: show the average with its count). */
    .bgg { border-radius: 12px; background: var(--bl-field); padding: 12px 8px 10px; display: flex; flex-direction: column; gap: 8px; }
    .bgg-stats { display: flex; }
    .bgg-stat { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 2px; text-align: center; padding: 0 4px; }
    .bgg-stat + .bgg-stat { border-left: 1px solid var(--bl-hair); }
    .bgg-stat strong { display: inline-flex; align-items: center; gap: 4px; font-size: 20px; font-weight: 700; line-height: 24px; }
    .bgg-stat strong bl-icon { color: var(--bl-star, #b7791f); }
    .bgg-stat small { font-size: 12px; line-height: 16px; color: var(--bl-muted); }
    .bgg-stat-btn { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; min-height: 44px; border-radius: 10px; }
    .bgg-stat-btn .what { font-size: 12px; font-weight: 700; color: var(--bl-accent-text); }
    .bgg-stat-btn:focus-visible { outline: 2px solid var(--bl-accent-text); outline-offset: 2px; }
    .bgg-stat-btn[aria-expanded="true"] { background: var(--bl-field); }
    .bgg-explain { margin: 10px 0 0; padding: 10px 12px; border-radius: 10px; background: var(--bl-field); font-size: 14px; line-height: 20px; }
    .bgg-stat small.few { color: var(--bl-late-fg); font-weight: 600; }
    .bgg-credit { align-self: center; display: inline-flex; align-items: center; gap: 4px; min-height: 28px; font-size: 12px; font-weight: 700; color: var(--bl-muted); text-decoration: none; letter-spacing: .02em; }
    /* BGG's official logo (their SVG files, Dec 2026): the regular one on light, the "reversed" one
       (white lettering) on dark, following the app's theme setting, not just the phone's. */
    .bgg-credit { min-height: 36px; }
    .bgg-credit img { height: 22px; width: auto; display: block; }
    .bgg-credit .on-dark { display: none; }
    :host-context([data-theme="dark"]) .bgg-credit .on-light { display: none; }
    :host-context([data-theme="dark"]) .bgg-credit .on-dark { display: block; }
    .about { display: flex; flex-direction: column; gap: 8px; }
    .about h3.sub { margin: 0; }
    .facts { margin: 0; font-size: 14px; color: var(--bl-muted); }
    /* Four lines, then "More": the first lines say what the game is; the rest is for the curious. */
    .desc { margin: 0; font-size: 15px; line-height: 21px; white-space: pre-line; overflow-wrap: anywhere;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; }
    .desc.open { display: block; -webkit-line-clamp: unset; }
    .about .bl-link-btn { align-self: flex-start; margin: -10px 0 -6px -2px; }
    .tags { display: flex; flex-wrap: wrap; gap: 8px; }
    .tag-group { display: flex; flex-direction: column; gap: 6px; }
    .tag-group h3.sub { margin: 0; }
    .tag-chip { display: inline-flex; align-items: center; gap: 4px; min-height: 36px; padding: 0 12px; border-radius: 18px; font: inherit; font-size: 14px; font-weight: 600;
      border: 1.5px solid var(--bl-control-border); background: var(--bl-surface); color: var(--bl-text); cursor: pointer; }
    .tag-chip.more { border-style: dashed; color: var(--bl-muted); }
    .tag-chip { transition: transform .16s cubic-bezier(.22, 1, .36, 1); }
    .tag-chip:active { transform: scale(.97); transition-duration: .1s; } /* press, like the other chips (Dec 29) */
    @media (prefers-reduced-motion: reduce) { .tag-chip:active { transform: none; } }
    .mini { display: flex; gap: 10px; align-items: center; width: 100%; min-height: 56px; padding: 6px 8px; border-radius: 10px; border: 0; background: var(--bl-field);
      font: inherit; color: inherit; text-align: left; cursor: pointer; }
    .mini-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .mini-text strong { font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mini-text span { font-size: 13px; color: var(--bl-muted); display: inline-flex; align-items: center; gap: 3px; }
    /* The pin icon instead of the word "Shelf" (the app's design rule; fixed 2026-12-16). */
    /* Each card holds its own screen-reader labels: positioned against the pop-up, the hidden labels
       of cards scrolled off to the right made the whole pop-up 1,100+ pt wide, so it slid sideways
       (owner, 2026-12-16). */
    .like-card, .mini { position: relative; }
    .mini-list { display: flex; flex-direction: column; gap: 6px; }
    /* Sideways row of cards, the pattern app stores use for "You might also like". */
    .like { display: flex; gap: 10px; overflow-x: auto; margin: 0 -20px; padding: 2px 20px 6px; scroll-snap-type: x proximity; scroll-padding-inline: 20px; scrollbar-width: none; container-type: inline-size; }
    /*
     * Law of closure (Dec 29, owner's tips): the next card peeks about a third, so the row reads as
     * "there's more". With fixed 112 px cards three fit a 390 pt iPhone almost exactly and the fourth
     * showed 4 %, which looked like the whole set. Width from the row: 20 + 3 × (w + 10) + w / 3 = row
     * width, so w = (content width − 10) / 3.33; 96–128 px on small phones and the iPad dialog.
     */
    .like-card { width: clamp(96px, calc((100cqi - 10px) / 3.33), 128px) !important; }
    .like-card .like-pic, .like-card app-thumb { display: block; width: 100% !important; height: auto !important; aspect-ratio: 1; }
    /* The picture inside app-thumb is sized in styles.css (this component's styles can't reach it). */
    .like-card .like-hd { width: 100%; height: 100%; }
    .like::-webkit-scrollbar { display: none; }
    .like-card { flex: none; width: 112px; scroll-snap-align: start; display: flex; flex-direction: column; gap: 4px; padding: 0; border: 0; background: none;
      font: inherit; color: inherit; text-align: left; cursor: pointer; }
    .like-card strong { font-size: 14px; line-height: 18px; font-weight: 600; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
    /*
     * Rating and shelf as two pieces that wrap whole (2026-12-16): "★ 7.8 · 📍 CARD RACK" is wider
     * than the 112 pt card and broke mid-way with a dangling "·". Now they share a line when they
     * fit and the shelf moves under the rating when they don't; "CARD RACK NEW" wraps after its pin.
     */
    .like-pill { align-self: flex-start; }
    .mini-pill { flex: none; }
    .like-meta { display: flex; flex-wrap: wrap; gap: 2px 8px; font-size: 13px; line-height: 17px; color: var(--bl-muted); }
    .like-rating { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
    .like-rating bl-icon { color: var(--bl-star, #b7791f); }
    .like-shelf { display: inline-flex; align-items: flex-start; gap: 3px; min-width: 0; }
    .like-shelf bl-icon { flex: none; margin-top: 2px; }
    /* Sharp cover over the 150 px one, faded in once loaded (2026-12-16). */
    .like-card .like-pic { position: relative; display: block; width: 112px; height: 112px; }
    .like-hd { position: absolute; inset: 0; width: 112px; height: 112px; border-radius: 12px; object-fit: cover; opacity: 0; transition: opacity .2s ease-out; }
    .like-hd.ready { opacity: 1; }
    @media (prefers-reduced-motion: reduce) { .like-hd { transition: none; } }
    .cover-full { display: block; width: 100%; height: auto; max-height: 75vh; max-height: 75dvh; object-fit: contain; border-radius: 12px; background: var(--bl-field); min-height: 200px; }
    /* Full-size cover (Motion 42, Dec 27, owner's pick from the mockup): the small cover shows right
       away, enlarged and soft; the sharp one fades in over it once downloaded, and the frame eases to
       its shape. Offline or BGG's image server down: the small one stays, with a note. */
    .cover-wrap { position: relative; border-radius: 12px; overflow: hidden; background: var(--bl-field); }
    .cover-wrap .cover-full { border-radius: 0; position: relative; }
    .cover-wrap .behind { position: absolute; inset: 0; height: 100%; aspect-ratio: auto; }
    .cover-wrap .cover-full.waiting { position: absolute; inset: 0; opacity: 0; height: 100%; }
    .cover-soft { display: block; width: 100%; aspect-ratio: 1; max-height: 75vh; max-height: 75dvh; object-fit: cover; filter: blur(5px); transform: scale(1.04); }
    .cover-letter { display: grid; place-items: center; width: 100%; aspect-ratio: 1; max-height: 75vh; max-height: 75dvh; font-size: 64px; font-weight: 700; color: var(--bl-muted); }
    .hot { margin: 0; padding: 12px 14px; border-radius: 12px; background: var(--bl-accent-soft); font-size: 14px; line-height: 19px; display: flex; gap: 10px; align-items: flex-start; }
    .hot > bl-icon { color: var(--bl-accent-text); }
    .hot-text { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
    .hot-text .bl-link-btn { display: inline-flex; align-items: center; gap: 4px; margin: 0 0 -14px -2px; /* -14: same footprint with the 44px tap height */ }
  `,
  template: `
    <app-sheet [label]="game().name" [docked]="docked()" (closed)="close()">
      @if (history.previous(); as prev) {
        <div class="back-row">
          <button type="button" class="back" (click)="goBack()" [attr.aria-label]="'Back to ' + prev.name">
            <bl-icon name="chevronLeft" [size]="20" [stroke]="2.6" /><span>{{ prev.name }}</span>
          </button>
        </div>
      }
      <div class="head" [class.long]="longTitle()">
        <!-- Tap the box for the full-size cover (BGG's image), e.g. to spot it on the shelf. -->
        @if (coverUrl()) {
          <button type="button" class="cover-btn" (click)="coverOpen.set(true)" [attr.aria-label]="'Show the box cover of ' + game().name">
            <app-thumb [src]="game().bgg_icon_uri" [name]="game().name" [size]="112" [radius]="14" [lazy]="false" />
            <!-- The sharp version on top, shown only once it has fully loaded: on slow Wi-Fi the small one just stays. -->
            @if (hdUrl(); as hd) {
              <img class="hd" [class.ready]="hdReady()" [src]="hd" alt="" decoding="async" [style.object-position]="hdPosition()" (load)="hdLoaded($event)" />
            }
            <span class="zoom" aria-hidden="true"><bl-icon name="search" [size]="15" [stroke]="2.4" /></span>
          </button>
        } @else {
          <app-thumb [src]="game().bgg_icon_uri" [name]="game().name" [size]="112" [radius]="14" [lazy]="false" />
        }
        <div class="text">
          <h2>{{ game().name }}</h2>
          @let w = wholeStatus();
          @if (game().status_unknown) {
            <!-- Opened from offline data: don't guess (Tabletop.Events unreachable, 2026-11-21). -->
            <span class="bl-pill out">Status unknown</span>
          } @else if (w) {
            <!-- A game with several copies, opened from a list row: the status of the game, not of one
                 copy the app happened to pick ("1 of 2 available"; round 3 mockup, 2026-12-29). -->
            <span class="bl-pill" [class.out]="w.out">{{ w.text }}</span>
          } @else {
            <span class="bl-pill" [class.out]="game().is_checked_out" [blChanged]="game().is_checked_out" [blChangedKey]="game().id">{{ game().is_checked_out ? 'Checked out' : stale() ? 'Available' : 'Available now' }}</span>
          }
          <!-- When it came back, so you know it was just returned. -->
          <!-- One copy's return time; with several copies shown as the game it would read as the game's. -->
          @if (!wholeGame() && checkedIn()) { <span class="checked-in">{{ checkedIn() }}</span> }
          <!--
            The barcode printed on the box label (with a QR code), to check you have the right box and
            to read out at the desk (2026-12-29). One copy, or an alert about one copy: its number here.
            Several copies: what differs between them, which jumps to the Copies list with every number.
          -->
          @if (!wholeGame()) {
            @if (game().catalog_number) {
              <span class="code-line"><span class="visually-hidden">Barcode </span>@if (focusCopy()) { <span class="lbl">This copy</span> }<b><bl-icon name="barcode" [size]="18" />{{ game().catalog_number }}</b></span>
            }
          } @else {
            <button type="button" class="copies-link" (click)="jumpToCopies()">{{ copiesSummary() }}<bl-icon name="chevronDown" [size]="16" [stroke]="2.4" /></button>
          }
        </div>
        <div class="head-actions">
          <button type="button" class="bl-icon-btn" aria-label="Close" (click)="close()"><bl-icon name="close" /></button>
          <!-- Sends "<game> is available on shelf A" with a link, via the phone's share menu. -->
          <button type="button" class="bl-icon-btn share" aria-label="Share this game" (click)="share()"><bl-icon name="share" /></button>
        </div>
        <!-- Desk scanning is down (DeskActivity): the pill above is as of the last scan. Full width
             under the title (it was squeezed into the title's column, one or two words per line). -->
        @if (desk.staleSince(); as since) {
          <span class="desk-stale" role="status">Check-in/out hasn't updated since {{ deskSinceText(since) }}, so this may be wrong.</span>
        }
      </div>

      <div class="tiles">
        <!-- Tappable when the map has the library room: first-timers don't know where shelf K is (audit 2026-11-20). -->
        @if (libraryMap()) {
          <button type="button" class="tile accent tile-btn" (click)="showLibraryMap()" [attr.aria-label]="'Location ' + shelf() + '. Show the library on the map'">
            <small>Location</small><strong>{{ shelf() }}</strong><span class="tile-link"><bl-icon name="map" [size]="14" [stroke]="2.4" /> Map</span>
          </button>
        } @else {
          <div class="tile accent"><small>Location</small><strong>{{ shelf() }}</strong></div>
        }
        <!-- "Best 3–4" under the box range: BGG players' votes (research: show both, the box range alone oversells). -->
        <div class="tile"><small>Players</small><strong>{{ players() }}</strong>@if (best()) { <span class="tile-sub">Best {{ best() }}</span> }</div>
        <div class="tile"><small>Play time</small><strong>{{ tileMinutes() }}</strong></div>
      </div>

      <!--
        BoardGameGeek's numbers (2026-12-15): rating with how many people rated it (an average
        from 8 ratings isn't one from 80,000), weight in words plus the number, and the rank.
        The "Powered by BGG" credit is a condition of the BGG XML API license.
      -->
      @if (stats(); as s) {
        @if (s.rating || s.weight || s.rank) {
          <section class="bgg" aria-label="BoardGameGeek">
            <div class="bgg-stats">
              @if (s.rating) {
                <!-- Tap the rating or weight to learn what it means (walkthrough 2026-12-29: first-timers
                     didn't know the ★ number or the weight scale). A button, so it's reachable everywhere. -->
                <button type="button" class="bgg-stat bgg-stat-btn" [attr.aria-expanded]="explain() === 'rating'" (click)="toggleExplain('rating')">
                  <strong><bl-icon name="starFilled" [size]="18" /><span class="visually-hidden">Rating</span>{{ s.rating.toFixed(1) }}</strong>
                  <small [class.few]="s.ratings < minRatings">{{ s.ratings < minRatings ? 'Only ' + s.ratings + (s.ratings === 1 ? ' rating' : ' ratings') : count(s.ratings) + ' ratings' }}</small>
                  <span class="what">What's this?</span>
                </button>
              }
              @if (weightLabel(); as w) {
                <!-- A weight from a handful of votes is flagged, like ratings (2026-12-15). -->
                <button type="button" class="bgg-stat bgg-stat-btn" [attr.aria-expanded]="explain() === 'weight'" (click)="toggleExplain('weight')"><strong>{{ w }}</strong>
                  @if (s.weightVotes && s.weightVotes < minWeightVotes) {
                    <small class="few">{{ s.weight.toFixed(1) }} / 5 · only {{ s.weightVotes }} {{ s.weightVotes === 1 ? 'vote' : 'votes' }}</small>
                  } @else {
                    <small>Weight {{ s.weight.toFixed(1) }} / 5</small>
                  }
                  <span class="what">What's this?</span>
                </button>
              }
              <!-- Rank within its kind first ("#32 in Party Games"): closer to how people choose than an
                   overall #2,824 (2026-12-15). The overall rank stays underneath. -->
              @if (kindRank(); as k) {
                <div class="bgg-stat"><strong>#{{ k.rank.toLocaleString('en-US') }}</strong><small>in {{ k.kind }}@if (s.rank) {<br>#{{ s.rank.toLocaleString('en-US') }} overall}</small></div>
              } @else if (s.rank) {
                <div class="bgg-stat"><strong>#{{ s.rank.toLocaleString('en-US') }}</strong><small>BGG rank</small></div>
              }
            </div>
            @if (explain() === 'rating') {
              <p class="bgg-explain">The average score BoardGameGeek players give this game, out of 10. Most well-liked games land between 6.5 and 8. With only a few ratings the number can swing a lot.</p>
            } @else if (explain() === 'weight') {
              <p class="bgg-explain">How heavy the rules are, voted by BoardGameGeek players from 1 (learn in minutes) to 5 (an evening of rules). In lists its colour gives the quick read: green under 3, orange 3 to 3.9, red 4 and up.</p>
            }
            <a class="bgg-credit" [href]="bgg()" target="_blank" rel="noopener" aria-label="Powered by BoardGameGeek (opens BoardGameGeek)">
              <img class="on-light" src="bgg/powered-by-bgg.svg" alt="Powered by BGG" width="99" height="22" />
              <img class="on-dark" src="bgg/powered-by-bgg-dark.svg" alt="Powered by BGG" width="99" height="22" />
            </a>
          </section>
        }
      }

      <!--
        Know before you check it out: missing pieces, no rulebook, damage, or a helpful
        extra (util/game-notice.ts: names removed, staff bookkeeping dropped). Shown above
        everything else, since it can change whether you take this copy. The copy number
        tells copies apart: with two copies, the other one may be complete.
      -->
      @if (!wholeGame() && notice(); as n) {
        <div class="cond" [class.warn]="n.level === 'warn'" role="note">
          <bl-icon [name]="n.level === 'warn' ? 'warning' : 'info'" [size]="22" />
          <div>
            <small>{{ n.level === 'warn' ? n.tag : 'Good to know' }}{{ n.copy ? ' · copy ' + n.copy : '' }}</small>
            <span>{{ n.text }}</span>
          </div>
        </div>
      }

      <!--
        The library's own note on the box, e.g. "Includes Marine Worlds" (about 1
        in 5 games have one). Free text typed by library staff, so it's shown as-is.
      -->
      @if (!wholeGame() && note(); as text) {
        <div class="note-box">
          <bl-icon name="box" [size]="22" />
          <div>
            <small>{{ noteIsIncludes() ? 'In the box' : 'Library note' }}</small>
            <span>{{ text }}</span>
          </div>
        </div>
      }

      @if (hot()) {
        <div class="hot">
          <bl-icon name="flame" [size]="20" />
          <div class="hot-text">
            <!-- Checked out here doesn't mean unavailable: the Hot Games copy can be played without a checkout. -->
            <span>{{ game().is_checked_out ? 'The library copy is out, but this game is also on the ' : 'Also on the ' }}<strong>Hot Games tables</strong>: no checkout needed if a table is free.</span>
            @if (hotMap()) { <button type="button" class="bl-link-btn" (click)="showHotMap()"><bl-icon name="map" [size]="16" /> Show on map</button> }
          </div>
        </div>
      }

      @if (due(); as d) {
        <div class="due" [class.late]="d.isLate && !d.stale && !desk.staleSince()">
          <bl-icon name="clock" [size]="26" />
          <div class="text">
            @if (d.stale) {
              <span class="kicker">Checked out</span>
              <span class="headline">Since {{ date(d.checkedOutAt) }}</span>
              <span class="detail">That was a while ago, so it may never have been checked back in. Look on shelf {{ shelf() }} or ask at the library desk.</span>
            } @else if (d.isLate && desk.staleSince()) {
              <!-- Desk not scanning: "Past due" in red would accuse someone of a game that may be back. -->
              <span class="kicker">Due time passed</span>
              <span class="headline">Was due {{ time(d.dueAt) }}</span>
              <span class="detail">Check-ins haven't been recorded since {{ deskSinceText(desk.staleSince()!) }}, so it may already be back. Look on shelf {{ shelf() }} or ask at the library desk.</span>
            } @else if (d.isLate) {
              <span class="kicker">Past due</span>
              <span class="headline">Was due {{ time(d.dueAt) }}</span>
              <span class="detail">{{ checkedOutText() }} {{ d.rule }} Ask at the library desk if you're waiting on it.</span>
            } @else {
              <span class="kicker">{{ wholeGame() ? 'Next one back by' : 'Due back by' }}</span>
              <span class="headline">{{ time(d.dueAt) }}</span>
              @if (d.soonerAt) {
                <span class="sooner">{{ backText(d) }}</span>
              }
              <span class="detail">@if (wholeGame()) { All {{ copyCount() }} copies are out; {{ dueCopy()?.catalog_number }} is due first. }{{ checkedOutText() }} {{ d.rule }}</span>
              @if (d.cappedAtFinalClose) {
                <span class="note">The library closes for the convention at {{ d.finalCloseText }}, so everything is due by then.</span>
              } @else if (d.overnight) {
                <span class="note">The library closes at midnight. Late returns go to the hotel front desk and are checked in when it opens at 8 AM.</span>
              }
            }
          </div>
        </div>
      }

      <!--
        "Alert me when it's back" as its own switch row (walkthrough 2026-12-29, option B). It used to be a
        small "Notify" button next to + List in the bottom bar, where a stray tap turned the alert off
        with no way back. A switch shows its state at a glance; Apple keeps switches to list rows like
        this one. Turning it off shows Undo for 8 seconds (WatchService.toggle).
      -->
      <!-- Every copy out (or the one copy): the bell rings for whichever copy is checked in first. -->
      @if (dueCopy()?.is_checked_out) {
        <button type="button" class="alert-row" role="switch" [attr.aria-checked]="watched()" (click)="watchToggle.emit()">
          <bl-icon [name]="watched() ? 'bell' : 'bellOff'" [size]="22" />
          <span class="alert-text"><strong>Alert me when it's back</strong>
            <small>{{ watched() ? 'On: a phone alert within seconds of check-in' : 'Off' }}</small></span>
          <span class="switch" [class.on]="watched()" aria-hidden="true"><span class="knob"></span></span>
        </button>
      }

      <!--
        Every copy with its barcode (added 2026-11-19): which one to look for, and after a desk
        outage which ones haven't been scanned since (they may really be out, or back).
      -->
      @if (copies(); as list) {
        @if (list.length > 1 || unconfirmedCount()) {
          <div class="copies gs-sec" #copiesEl>
            <h3 class="sub">Copies <span class="n">{{ inCount() }} of {{ list.length }} in{{ unconfirmedCount() ? ' · ' + unconfirmedCount() + ' may be wrong' : '' }}</span></h3>
            <!-- Sorted for picking a box (owner, 2026-12-29): extras first so people know about them, then
                 complete copies, missing pieces last, checked-out copies after, soonest due first. -->
            @if (list.length > 1) { <p class="copies-hint">Match the number on the box label. Extras first, missing pieces last.</p> }
            <!-- One explanation for all tagged copies, not a sentence on each (NN/g: indicators add noise). -->
            @if (unconfirmedCount()) {
              <div class="copies-note" role="note">
                <bl-icon name="alert" [size]="18" />
                <span>{{ unconfirmedText() }}</span>
              </div>
            }
            @for (c of shownCopies(); track c.id) {
              @let n = copyNote(c);
              @let mine = focusCopy() && c.id === game().id;
              <!-- Outlined only when the pop-up is about this exact copy (an alert); a list row stands for the whole game. -->
              <div class="copy" [class.this]="mine">
                <div class="copy-text">
                  <span class="code"><bl-icon name="barcode" [size]="18" /><span class="visually-hidden">Barcode </span>{{ c.catalog_number || 'No barcode' }}@if (mine) { <span class="tag">{{ c.is_checked_out ? 'This alert' : 'Just back' }}</span> }</span>
                  <span class="line">
                    @if (c.is_checked_out) { <span class="muted"><span class="nw">{{ copyStatus(c) }}</span>@if (copyDue(c); as due) { · {{ due.late ? 'was due' : 'due back by' }} <span class="nw">{{ due.time }}</span> }</span> } @else { <span class="in">On the shelf</span> }
                    <!-- The last scan only matters when the desk was down (it tells you how stale the status is). -->
                    @if (unconfirmed(c) && lastScan(c); as t) { <span class="muted"> · last scan {{ t }}</span> }
                  </span>
                  @if (n) {
                    <span class="copy-note" [class.warn]="n.warn"><bl-icon [name]="n.warn ? 'warning' : 'box'" [size]="16" /><span><strong>{{ n.label }}:</strong> {{ n.text }}</span></span>
                  }
                </div>
                @if (unconfirmed(c)) {
                  <span class="maybe"><bl-icon name="info" [size]="14" [stroke]="2.4" />{{ c.is_checked_out ? 'May be back' : 'May be out' }}</span>
                }
              </div>
            }
            @if (sortedCopies().length > 4) {
              <!-- Long lists (up to 12 copies) show 4 first, like library catalogs' holdings tables. -->
              <button type="button" class="bl-link-btn copies-more" (click)="allCopies.set(!allCopies())">{{ allCopies() ? 'Show fewer' : 'Show all ' + sortedCopies().length + ' copies' }}</button>
            }
          </div>
        }
      }

      <!--
        Typical play times (PlayHistoryService, 2026-12-16): this game at past cons of this
        season plus this con as it happens, steadied by similar games while it has few plays.
        The line above says how many plays they come from, so it's clear how much to trust them.
        Only shown when the game has numbers of its own: "similar games take about 1 hr" alone
        reads as a fact about this game.
      -->
      @if (playEstimate(); as p) {
        @if (p.out?.plays || p.shelf) {
          <!-- Plain facts, so no box: the bordered and amber boxes stay for things that change your plans. -->
          <section class="gs-sec" aria-labelledby="play-sec-h">
          <h3 class="sub" id="play-sec-h">Usual play times</h3>
          <div class="cond quiet" role="note">
            <bl-icon name="clock" [size]="22" />
            <div>
              <small>{{ playSourceText() }}</small>
              @if (p.out?.plays) {
                <span>Usually out <strong>{{ spanText(p.out!) }}</strong> per checkout</span>
              }
              @if (p.shelf) {
                <span>Usually on the shelf <strong>{{ spanText(p.shelf) }}</strong> before someone takes it</span>
              }
            </div>
          </div>
          </section>
        }
      }

      <!--
        For sale at the BGG.CON Virtual Flea Market (2026-12-16): shown on any game someone is
        selling while the list is current, so people see it on games they already care about.
      -->
      @if (fleaSale(); as f) {
        <!-- Dec 29, 2026 (mockup "compact list, two-line rows", owner's pick): one row per copy, cheapest
             first, so prices can be compared at a glance (Apple HIG: text belongs in a list, not swipe
             cards). Up to 3 rows, then "See all". A row opens that listing in the flea market. -->
        <section class="flea-sec gs-sec" aria-labelledby="flea-sec-h">
          <h3 class="sub" id="flea-sec-h"><bl-icon name="tag" [size]="18" [stroke]="2.2" />For sale at the flea market <span class="n">{{ f.count }}</span></h3>
          @if (f.when) { <p class="flea-when">Pick up {{ f.when }}</p> }
          <div class="flea-box">
          @for (l of fleaCopies().slice(0, 3); track l.id) {
            <button type="button" class="flea-copy" (click)="openFleaListing(l)" [attr.aria-label]="fleaCopyLabel(l)">
              <span class="flea-price" [class.auction]="l.kind === 'a'">@if (l.kind === 'a') { <bl-icon name="gavel" [size]="15" /> }{{ fleaPill(l).text }}</span>
              <span class="flea-text">
                <span class="flea-l1">{{ l.cond || 'Condition not given' }} · {{ l.seller }}</span>
                <span class="flea-l2">
                  <span><bl-icon name="chat" [size]="14" />{{ l.comments }}</span>
                  @if (l.bid && l.kind !== 'a') { <span class="flea-bid">Bid {{ fleaMoney(l.bid) }}</span> }
                  <span>{{ fleaListed(l) }}</span>
                  @if (fleaSaved().has(l.id)) { <span class="flea-saved"><bl-icon name="bookmarkFilled" [size]="13" />Saved</span> }
                </span>
              </span>
              <bl-icon name="chevronRight" [size]="18" />
            </button>
          }
            <!-- "See all" as the box's last row, not in the header: there the 20 pt title broke onto two lines. -->
            @if (f.count > 3) {
              <button type="button" class="flea-all" (click)="openFlea()">See all {{ f.count }} in the flea market <bl-icon name="chevronRight" [size]="16" /></button>
            }
          </div>
        </section>
      }

      <!-- Expansion: say up front it can't be played alone, and where its base game is. -->
      @if (stats()?.isExpansion) {
        <div class="cond" role="note">
          <bl-icon name="box" [size]="22" />
          <div>
            <small>Expansion</small>
            <span>{{ baseNames() ? 'Needs ' + baseNames() + ' to play.' : 'Needs its base game to play.' }}</span>
          </div>
        </div>
        @if (baseRows().length) {
          <div class="mini-list">
            @for (g of baseRows(); track g.id) {
              <button type="button" class="mini" (click)="openGame(g)">
                <app-thumb [src]="g.thumb" [name]="g.name" [size]="44" />
                <span class="mini-text"><strong>{{ g.name }}</strong><span>Base game · <bl-icon name="pin" [size]="13" [stroke]="2.2" /><span class="visually-hidden">Shelf</span>{{ g.shelf || '?' }}</span></span>
                <bl-icon name="chevronRight" [size]="18" />
              </button>
            }
          </div>
        }
      }

      <!-- What the game is (BGG's description), progressively disclosed. -->
      @if (info(); as d) {
        <section class="about gs-sec">
          <h3 class="sub">About</h3>
          @if (facts()) { <p class="facts">{{ facts() }}</p> }
          @if (d.d) {
            <p class="desc" [class.open]="descOpen()">{{ d.d }}</p>
            @if (d.d.length > 240) {
              <button type="button" class="bl-link-btn" [attr.aria-expanded]="descOpen()" (click)="toggleDesc()">{{ descOpen() ? 'Less' : 'More' }}</button>
            }
          }
          @if (langNote(); as l) {
            <div class="cond quiet" role="note">
              <bl-icon name="book" [size]="22" />
              <div><small>Reading</small><span>{{ l }}</span></div>
            </div>
          }
        </section>
      }
      <!--
        BGG's two kinds of tags, labeled (owner, 2026-12-16: the chips had no label, so nothing said
        what they were): Categories = what kind of game (Card Game, Fantasy), Mechanics = how it
        plays (Hand Management, Ladder Climbing). BGG's own names, which BGG users know. Up to 4 of
        each until "+N more". Tap one to see the library's games of that type.
      -->
      @if (tagGroups().length) {
        <h3 class="sub gs-sec">{{ tagGroups().length > 1 ? 'Categories and mechanics' : tagGroups()[0].title }}</h3>
      }
      @for (group of tagGroups(); track group.title) {
        <div class="tag-group">
          @if (tagGroups().length > 1) { <h4 class="sub2">{{ group.title }}</h4> }
          <!-- role="group", not list/listitem (audit 2026-12-15): role="listitem" on a <button>
               replaced its button role, so VoiceOver didn't say the chips can be tapped. -->
          <div class="tags" role="group" [attr.aria-label]="group.title">
            @for (t of group.shown; track t.id) {
              <button type="button" class="tag-chip" (click)="openType(t.id)" [attr.aria-label]="'Show ' + t.label + ' games in the library'">{{ t.label }}</button>
            }
            @if (group.hidden) {
              <button type="button" class="tag-chip more" (click)="tagsOpen.set(true)">+{{ group.hidden }} more</button>
            }
          </div>
        </div>
      }

      <!-- The library's own copies of this game's expansions, with their shelves. -->
      @if (expansionRows().length) {
        <div class="mini-list gs-sec">
          <h3 class="sub">Expansions in the library <span class="n">{{ expansionRows().length }}</span></h3>
          @for (g of shownExpansions(); track g.id) {
            <button type="button" class="mini" (blInView)="shelves.want(g.id)" (click)="openGame(g)">
              <app-thumb [src]="g.thumb" [name]="g.name" [size]="44" />
              <span class="mini-text"><strong>{{ g.name }}</strong><span class="mini-shelf"><bl-icon name="pin" [size]="13" [stroke]="2.2" /><span class="visually-hidden">Shelf</span>{{ g.shelf || '?' }}</span></span>
              @if (availability(g.id); as item) { <span class="bl-pill mini-pill" [class.out]="item.is_checked_out" [blChanged]="item.is_checked_out" [blChangedKey]="g.id">{{ statusOf(item) }}</span> }
              <bl-icon name="chevronRight" [size]="18" />
            </button>
          }
          @if (!expOpen() && expansionRows().length > expLimit) {
            <button type="button" class="bl-link-btn" style="align-self: flex-start" (click)="expOpen.set(true)">Show all {{ expansionRows().length }}</button>
          }
        </div>
      }

      <!-- Other games of its series in the library (BGG's series), with their shelves. -->
      @if (seriesRows().rows.length) {
        <div class="mini-list gs-sec">
          <h3 class="sub">{{ seriesRows().name }} series in the library <span class="n">{{ seriesRows().rows.length }}</span></h3>
          @for (g of shownSeries(); track g.id) {
            <button type="button" class="mini" (blInView)="shelves.want(g.id)" (click)="openGame(g)">
              <app-thumb [src]="g.thumb" [name]="g.name" [size]="44" />
              <span class="mini-text"><strong>{{ g.name }}</strong><span class="mini-shelf"><bl-icon name="pin" [size]="13" [stroke]="2.2" /><span class="visually-hidden">Shelf</span>{{ g.shelf || '?' }}</span></span>
              @if (availability(g.id); as item) { <span class="bl-pill mini-pill" [class.out]="item.is_checked_out" [blChanged]="item.is_checked_out" [blChangedKey]="g.id">{{ statusOf(item) }}</span> }
              <bl-icon name="chevronRight" [size]="18" />
            </button>
          }
          @if (!seriesOpen() && seriesRows().rows.length > expLimit) {
            <button type="button" class="bl-link-btn" style="align-self: flex-start" (click)="seriesOpen.set(true)">Show all {{ seriesRows().rows.length }}</button>
          }
        </div>
      }

      <!-- Similar games in this library: most shared mechanics, close in weight, best rated first. -->
      @if (similar().length) {
        <div class="gs-sec like-sec">
          <h3 class="sub">More like this</h3>
          <div class="like">
            @for (g of similar(); track g.game.id) {
              <button type="button" class="like-card" (blInView)="shelves.want(g.game.id)" (click)="openGame(g.game)">
                <!-- The 150 px picture right away; BGG's original fades in over it once loaded, only for
                     cards on screen (blInView), like the pop-up's own cover (likeHd). -->
                <span class="like-pic" (blInView)="wantLikeHd(g.game)">
                  <app-thumb [src]="g.game.thumb" [name]="g.game.name" [size]="112" [radius]="12" />
                  @if (likeHd().get(g.game.bggId); as hd) {
                    <img class="like-hd" [class.ready]="likeReady().has(g.game.bggId)" [src]="hd" alt="" decoding="async" (load)="likeLoaded(g.game.bggId)" />
                  }
                </span>
                <strong>{{ g.game.name }}</strong>
                @if (availability(g.game.id); as item) { <span class="bl-pill like-pill" [class.out]="item.is_checked_out" [blChanged]="item.is_checked_out" [blChangedKey]="g.game.id">{{ statusOf(item) }}</span> }
                <span class="like-meta">
                  @if (g.rating) { <span class="like-rating"><bl-icon name="starFilled" [size]="13" /><span class="visually-hidden">Rating</span>{{ g.rating }}</span> }
                  <span class="like-shelf"><bl-icon name="pin" [size]="13" [stroke]="2.2" /><span class="visually-hidden">Shelf</span><span>{{ g.game.shelf || '?' }}</span></span>
                </span>
              </button>
            }
          </div>
        </div>
      }

      <!-- Extra controls from the page that opened the sheet (e.g. Liked / Want to buy). -->
      <ng-content />
      <!-- Learning the rules before checking a game out saves table time. -->
      <a class="bl-btn secondary" style="text-decoration: none" [href]="howToPlay()" target="_blank" rel="noopener"
         [attr.aria-label]="'Watch how to play ' + game().name + ' (opens a YouTube search)'">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="4" fill="var(--bl-accent)"/><path d="M10 9.5v5l4.5-2.5z" fill="#fff"/></svg>
        Watch how to play
      </a>
      <span class="note" style="text-align: center; margin-top: -8px">Opens a YouTube search</span>
      <!-- A real button like "Watch how to play" (asked 2026-11-20), text + "opens elsewhere" icon
           (the standard for leaving the app). No BGG logo: it's their trademark, not ours to redraw.
           With the BGG app installed, iPhone may open the game there instead. -->
      <a class="bl-btn secondary" style="text-decoration: none" [href]="bgg()" target="_blank" rel="noopener"
         [attr.aria-label]="'View ' + game().name + ' on BoardGameGeek (opens outside the app)'">
        View on BoardGameGeek <bl-icon name="external" [size]="18" />
      </a>
      <span class="note" style="text-align: center; margin-top: -8px">Reviews, rules and photos on BoardGameGeek</span>
      <!--
        The two things you came to do stay pinned to the bottom of the sheet while the details
        scroll (audit 2026-11-20): before, they came after up to six info boxes.
      -->
      <div class="action-bar">
        <button type="button" class="bl-btn" [class.secondary]="inList()" [disabled]="busy()" (click)="listToggle.emit()"><span class="bl-btn-label" [blChanged]="inList()" [blChangedKey]="game().id">{{ actionLabel() }}</span></button>
      </div>
    </app-sheet>
    <!-- Full-size cover, as a sheet over this one (swipe down to go back). -->
    @if (coverOpen() && coverUrl()) {
      <app-sheet [label]="'Box cover of ' + game().name" (closed)="coverOpen.set(false)">
        <div class="bl-sheet-head">
          <h2>{{ game().name }}</h2>
          <button type="button" class="bl-icon-btn" aria-label="Close" (click)="coverOpen.set(false)"><bl-icon name="close" /></button>
        </div>
        <div class="cover-wrap">
          @if (coverState() !== 'ready' || !softGone()) {
            @if (softSrc(); as soft) {
              <img class="cover-soft" [class.behind]="coverState() === 'ready'" [src]="soft" alt="" (error)="softStep.set(softStep() + 1)" />
            } @else {
              <span class="cover-letter" [class.behind]="coverState() === 'ready'" aria-hidden="true">{{ (game().name || '?').charAt(0).toUpperCase() }}</span>
            }
          }
          @if (coverState() !== 'failed') {
            <img class="cover-full" [class.waiting]="coverState() === 'loading'" [src]="coverUrl()" [alt]="'Box cover of ' + game().name"
                 (load)="coverLoaded($event)" (error)="coverState.set('failed')" />
          }
        </div>
        @if (coverState() === 'failed') {
          <span class="note" style="text-align: center" role="status">The sharp cover needs a connection. This is the small one.</span>
        } @else {
          <span class="note" style="text-align: center">Image from BoardGameGeek</span>
        }
      </app-sheet>
    }
  `,
})
export class GameSheetComponent {
  private toast = inject(ToastService);
  readonly desk = inject(DeskActivity);
  readonly deskSinceText = (ms: number) => formatLibraryTime(ms);
  game = input.required<BggItem>();
  /** Name of the list the button adds to; empty when signed out or there are no lists yet. */
  listName = input<string | undefined>();
  inList = input(false);
  /** iPad list-and-details layout: shown as the pane beside the Library list (SheetComponent.docked). */
  docked = input(false);
  busy = input(false);
  /** Current time, passed in so the page's one-minute clock keeps every time on screen in sync. */
  now = input(Date.now());
  checkedIn = computed(() => checkedInText(this.game(), this.now()));
  closed = output<void>();
  /** The page decides what this means: add, remove, sign in, or pick a list first. */
  // Not "toggle": that is a native DOM event (lint no-output-native), and a listener could fire on both.
  listToggle = output<void>();
  /** Whether the "notify me when it's back" bell is on for this game (see WatchService). */
  watched = input(false);
  /**
   * The pop-up is about this exact copy (an "it's back" alert names one): its barcode at the top and
   * its card outlined. Otherwise a game with several copies is shown as the game (2026-12-29: list
   * rows are one per game, and My Lists saves a game to play, not the copy someone checked out).
   */
  focusCopy = input(false);
  watchToggle = output<void>();

  shelf = computed(() => shelfText(this.game()));

  // ---------- BoardGameGeek (2026-12-15) ----------
  private bggData = inject(BggDataService);
  private localSearch = inject(LocalSearchService);
  /** Offline / Tabletop.Events not answering: no "now" on a saved status (the pill is grey then too). */
  readonly stale = inject(NetworkHealth).statusesStale;
  /**
   * Available / Out on the More like this cards and the expansion and series rows (owner's pick A,
   * Dec 23, 2026: the same pill as the Library list, under the name on a card, on the right of a row).
   * Status comes from ShelfService as cards come on screen (blInView → want; kept 2 min), like the
   * Library's A-Z rows; when Tabletop.Events is down, the last status this phone saw. Nothing shows
   * until it's known (no "Checking…" on small cards).
   */
  readonly shelves = inject(ShelfService);
  private detailsCache = inject(GameDetailsCache);
  availability(id: string): BggItem | null {
    return this.shelves.live().get(id) ?? ((deskManual() || this.stale()) ? this.detailsCache.items().get(id) ?? null : null);
  }
  statusOf(item: BggItem): string { return statusText(item, this.now()); }
  private router = inject(Router);
  private host = inject(ElementRef<HTMLElement>);

  /**
   * iPad list + details: the details fade in when another game is picked (styles.css "Motion" 4;
   * Dec 27, 2026). Not on the first one, which appears with the pane.
   */
  private lastPaneId: string | null = null;
  /**
   * Set by More like this (forward) and Back (Motion 18). Smoother since Dec 27, 2026 (owner: "a bit
   * quick or not as smooth"): the current game first slides out (120 ms), then the next one slides
   * in (280 ms) from that side, and Back puts you where you were scrolled BEFORE the slide starts,
   * instead of jumping there in the middle of it.
   */
  private navDir: 'fwd' | 'back' | null = null;
  private navLeaving = false;
  private restoreTop = 0;
  private injector = inject(Injector);
  private paneFade = effect(() => {
    const id = this.game().id, docked = this.docked();
    untracked(() => {
      const el = this.host.nativeElement as HTMLElement;
      if (this.lastPaneId && this.lastPaneId !== id) {
        const cls = this.navDir === 'fwd' ? 'bl-nav-fwd' : this.navDir === 'back' ? 'bl-nav-back' : docked ? 'bl-pane-fade' : null;
        // Wait until the new game is on the page (still hidden by the slide-out), then scroll and slide in.
        afterNextRender(() => {
          const top = this.restoreTop; this.restoreTop = 0;
          if (top) this.sheetEl()?.scrollTo({ top });
          el.classList.remove('bl-pane-fade', 'bl-nav-fwd', 'bl-nav-back', 'bl-nav-out-fwd', 'bl-nav-out-back');
          this.navLeaving = false;
          if (cls) { void el.offsetWidth; el.classList.add(cls); } // restart the animation
        }, { injector: this.injector });
      }
      this.navDir = null;
      this.lastPaneId = id;
    });
  });

  /** The current game slides out toward `dir` for 120 ms, then `then` opens the next one. */
  private leave(dir: 'fwd' | 'back', then: () => void): void {
    if (this.navLeaving) return; // a second tap during the slide
    const el = this.host.nativeElement as HTMLElement;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { then(); return; }
    this.navLeaving = true;
    el.classList.remove('bl-nav-fwd', 'bl-nav-back', 'bl-pane-fade');
    el.classList.add(dir === 'fwd' ? 'bl-nav-out-fwd' : 'bl-nav-out-back');
    setTimeout(then, 120);
    // Safety: never leave the sheet hidden (e.g. the next game failed to open).
    setTimeout(() => { if (this.navLeaving) { this.navLeaving = false; el.classList.remove('bl-nav-out-fwd', 'bl-nav-out-back'); } }, 1500);
  }
  /** Back to the game this pop-up came from (GameSheetHistory). */
  readonly history = inject(GameSheetHistory);
  /** Titles longer than this take the full width under the cover (about 3+ lines beside it at 375 pt). */
  readonly longTitle = computed(() => (this.game().name || '').length > LONG_TITLE);
  readonly minRatings = MIN_RATINGS;
  /** Which BGG number is explained under the stats (tap the rating or weight; 2026-12-29). */
  readonly explain = signal<'rating' | 'weight' | null>(null);
  toggleExplain(which: 'rating' | 'weight'): void { this.explain.set(this.explain() === which ? null : which); }
  count = countText;
  stats = computed(() => this.bggData.stats(this.game().bgg_id));
  best = computed(() => { const s = this.stats(); return s ? bestText(s) : ''; });
  weightLabel = computed(() => { const b = weightBand(this.stats()?.weight ?? 0); return b ? WEIGHT_LABELS[b] : ''; });
  /** Description, age, cover…: one small file per 1/32 of the games, fetched when opened. */
  info = toSignal(toObservable(computed(() => this.game().bgg_id)).pipe(
    switchMap(id => id ? this.bggData.details(id) : of(null))), { initialValue: null as BggDetails | null });
  coverUrl = computed(() => { const img = this.info()?.img; return img ? this.bggData.imageUrl(img) : ''; });
  coverOpen = signal(false);
  /** Full-size cover: 'loading' (small one showing), 'ready' (sharp one in), 'failed' (offline / server down). */
  coverState = signal<'loading' | 'ready' | 'failed'>('loading');
  /**
   * The small cover under it: the app's saved copy first (shows offline, CoverCacheService), then
   * BGG's 150 px one, then Tabletop.Events' link; each step after the one before fails.
   */
  softStep = signal(0);
  softSrc = computed(() => {
    const raw = this.game().bgg_icon_uri || '', sharp = this.localSearch.sharperThumb(raw) || raw;
    const steps = [this.covers.local(sharp), sharp, raw].filter((u, i, a): u is string => !!u && a.indexOf(u) === i);
    return steps[this.softStep()] ?? null;
  });
  private covers = inject(CoverCacheService);
  /** The small cover stays under the sharp one while it fades in, then goes. */
  softGone = signal(false);
  private coverOpenedAt = 0;
  private resetCover = effect(() => {
    if (!this.coverOpen()) return;
    void this.game();
    untracked(() => {
      // The pop-up already downloaded this same sharp picture (hdReady): show it at once, no small one first.
      const have = this.hdReady() && this.hdUrl() === this.coverUrl();
      this.coverState.set(have ? 'ready' : 'loading'); this.softStep.set(0); this.softGone.set(have);
      this.coverOpenedAt = performance.now();
    });
  });
  /**
   * The sharp cover arrived: it takes the small one's place. Already on the phone (shows within
   * 80 ms): just swap. Otherwise it fades in over 250 ms and the frame eases from the square to the
   * cover's shape, so nothing jumps.
   */
  coverLoaded(event: Event): void {
    const img = event.target as HTMLImageElement;
    const wrap = img.parentElement;
    const from = wrap?.getBoundingClientRect().height ?? 0;
    const quick = performance.now() - this.coverOpenedAt < 80;
    this.coverState.set('ready');
    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (quick || !wrap || !img.animate) { this.softGone.set(true); return; }
    setTimeout(() => this.softGone.set(true), 300);
    afterNextRender(() => {
      img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduce ? 150 : 250, easing: 'ease-out' });
      const to = wrap.getBoundingClientRect().height;
      if (!reduce && Math.abs(to - from) > 2) {
        wrap.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 250, easing: 'cubic-bezier(.22, .9, .3, 1)' });
      }
    }, { injector: this.injector });
  }

  /**
   * The pop-up's cover in full resolution. Tabletop.Events only has a 100×100 picture, soft on a
   * 112-point cover (an iPhone draws it with ~336 pixels). BGG's API has just two sizes, a ~150 px
   * thumbnail and the original (450–2,150 px, ~250 KB on average, Dec 2026), so the original is
   * used, for this one picture only, when the pop-up opens (owner's choice 2026-12-15; list rows
   * keep the small one: originals there would be ~10 MB a screen).
   *
   * Only when it's the same picture ("pic123.jpg" in both links) or one approved in its place
   * (2026-12-16, LocalSearchService.samePicture): ~300 games show a different picture on
   * Tabletop.Events; most now get their edition's own picture or BGG's, except a hand-checked few
   * whose BGG box you wouldn't find on the shelf (data/keep-library-pictures.json).
   */
  hdUrl = computed(() => {
    const big = this.coverUrl(), small = this.game().bgg_icon_uri || '';
    return big && this.localSearch.samePicture(small, big) ? big : '';
  });
  hdReady = signal(false);
  hdPosition = signal('50% 50%');
  /**
   * The small picture is a square cut from the original at a spot in its link
   * ("/0x226:1854x2080/" = left x top : right x bottom). Placing the original the same way keeps
   * the picture from shifting when the sharp one fades in.
   */
  hdLoaded(event: Event): void {
    const img = event.target as HTMLImageElement;
    const crop = (this.game().bgg_icon_uri || '').match(/\/(\d+)x(\d+):(\d+)x(\d+)\//);
    if (crop && img.naturalWidth && img.naturalHeight) {
      const [x1, y1, x2, y2] = crop.slice(1).map(Number);
      const free = (size: number, from: number, to: number) => size - (to - from);
      const at = (start: number, room: number) => room > 0 ? Math.min(100, Math.max(0, start / room * 100)) : 50;
      this.hdPosition.set(`${at(x1, free(img.naturalWidth, x1, x2))}% ${at(y1, free(img.naturalHeight, y1, y2))}%`);
    }
    this.hdReady.set(true);
  }
  descOpen = signal(false);
  /** "More" / "Less": the text opens and closes smoothly instead of jumping (Motion 17). */
  toggleDesc(): void {
    const el = this.host.nativeElement.querySelector('.desc') as HTMLElement | null;
    const from = el?.getBoundingClientRect().height ?? 0;
    const closing = this.descOpen();
    this.descOpen.set(!closing);
    const reduce = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Right after the new length is on the page and before it's painted (was a setTimeout, which
    // could show the full text for one frame before the animation started; Dec 27 motion check).
    afterNextRender(() => {
      if (!el) return;
      // "Less" far down a long description: keep its top in view instead of leaving you lower on the page.
      const sheet = this.sheetEl();
      if (closing && sheet && el.getBoundingClientRect().top < sheet.getBoundingClientRect().top) {
        sheet.scrollTo({ top: sheet.scrollTop + el.getBoundingClientRect().top - sheet.getBoundingClientRect().top - 12, behavior: reduce ? 'auto' : 'smooth' });
      }
      if (!el.animate || reduce) return;
      const to = el.getBoundingClientRect().height;
      if (Math.abs(to - from) < 2) return;
      el.animate([{ height: from + 'px', overflow: 'hidden' }, { height: to + 'px', overflow: 'hidden' }], { duration: 220, easing: 'cubic-bezier(.22, .9, .3, 1)' });
    }, { injector: this.injector });
  }
  tagsOpen = signal(false);
  expOpen = signal(false);
  readonly expLimit = 4;
  /** "Ages 14+ · 2017 · Isaac Childres" */
  facts = computed(() => {
    const d = this.info();
    if (!d) return '';
    // "Ages 14+ · players say 10+": BGG players' votes often differ from the box (2026-12-15).
    const age = d.age ? `Ages ${d.age}+` + (d.pa && d.pa !== d.age ? ` · players say ${d.pa}+` : '') : d.pa ? `Players say ages ${d.pa}+` : '';
    return [age, d.year > 0 ? String(d.year) : '', d.des.join(', ')].filter(Boolean).join(' · ');
  });
  /**
   * BGG's language dependence poll, only when it matters at the table: lots of text means
   * everyone needs to read English well (non-native speakers, younger kids).
   */
  langNote = computed(() => {
    switch (this.info()?.lang) {
      case 3: return 'Some text on cards or the board: players who don\'t read English well may need help.';
      case 4: return 'Lots of reading during play: everyone needs to read English well.';
      case 5: return 'Can\'t be played without reading English well (the game is mostly text).';
      default: return '';
    }
  });
  /** Categories first (what it is), then mechanics (how it plays), in plain words where we have them. */
  typeTags = computed(() => {
    const s = this.stats();
    if (!s) return [];
    // 1042 "Expansion for Base-game" is said by the Expansion box already.
    const tags = s.tags.filter(id => id !== 1042).map(id => ({ id, label: typeLabel(id, this.bggData.tagName(id)), cat: this.bggData.isCategory(id) })).filter(t => t.label);
    return [...tags.filter(t => t.cat), ...tags.filter(t => !t.cat)];
  });
  /** Categories, then Mechanics, each with what shows before "+N more". */
  tagGroups = computed(() => {
    const all = this.typeTags(), open = this.tagsOpen(), limit = 4;
    return [
      { title: 'Categories', tags: all.filter(t => t.cat) },
      { title: 'Mechanics', tags: all.filter(t => !t.cat) },
    ].filter(g => g.tags.length).map(g => ({
      title: g.tags.length === 1 ? g.title.replace(/ies$/, 'y').replace(/s$/, '') : g.title,
      shown: open ? g.tags : g.tags.slice(0, limit),
      hidden: open ? 0 : Math.max(0, g.tags.length - limit),
    }));
  });
  /** One row per expansion in the library (the first copy), A–Z. */
  expansionRows = computed(() => (this.stats()?.expansions ?? [])
    .map(id => this.localSearch.copiesOfBgg(id)[0]).filter((g): g is SearchGame => !!g)
    .sort((a, b) => a.name.localeCompare(b.name)));
  shownExpansions = computed(() => this.expOpen() ? this.expansionRows() : this.expansionRows().slice(0, this.expLimit));
  /**
   * "Ticket to Ride series in the library": other games of this game's BGG series (2026-12-15),
   * leaving out ones already listed as its expansions or base game. With several series (Catan
   * is also in a "World's Smallest" line), the one with the most library games is used.
   * Only real series of the same game, by name (util/series.ts inSeries, 2026-12-16): BGG also
   * calls publisher product lines "series", so Incan Gold listed the other "Bookshelf" games.
   */
  seriesRows = computed(() => {
    const me = this.stats();
    if (!me?.series.length || !this.localSearch.ready()) return { name: '', rows: [] as SearchGame[] };
    const shown = new Set([this.game().bgg_id, ...me.expansions, ...me.bases]);
    let best = { name: '', rows: [] as SearchGame[] };
    for (const sid of me.series) {
      const seriesName = this.bggData.seriesName(sid);
      if (!inSeries(this.game().name || '', seriesName)) continue;
      const rows: SearchGame[] = [];
      for (const [id, s] of this.bggData.all()) {
        if (shown.has(id) || !s.series.includes(sid)) continue;
        const g = this.localSearch.copiesOfBgg(id)[0];
        if (g && inSeries(g.name, seriesName)) rows.push(g);
      }
      if (rows.length > best.rows.length) best = { name: this.bggData.seriesName(sid), rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
    }
    return best;
  });
  seriesOpen = signal(false);
  shownSeries = computed(() => this.seriesOpen() ? this.seriesRows().rows : this.seriesRows().rows.slice(0, this.expLimit));
  /** Best rank within a kind ("#32 in Party Games"), the more telling number for most games. */
  kindRank = computed(() => {
    const ranks = Object.entries(this.stats()?.kindRanks ?? {}).filter(([k]) => KIND_NAMES[k]).sort((a, b) => a[1] - b[1]);
    return ranks.length ? { rank: ranks[0][1], kind: KIND_NAMES[ranks[0][0]] } : null;
  });
  readonly minWeightVotes = MIN_WEIGHT_VOTES;
  baseRows = computed(() => (this.stats()?.bases ?? []).map(id => this.localSearch.copiesOfBgg(id)[0]).filter((g): g is SearchGame => !!g));
  baseNames = computed(() => {
    const names = this.info()?.bn ?? [];
    return names.length > 2 ? names.slice(0, 2).join(', ') + ' or another base game' : names.join(' or ');
  });

  /**
   * "More like this": games in this library sharing the most mechanics (how it plays) and
   * categories, close in weight, rated by enough people; best match first, then rating.
   * Expansions and this game's own family (same first word, e.g. other "Catan" boxes) are left out.
   */
  similar = computed(() => {
    const me = this.stats();
    const myId = this.game().bgg_id;
    if (!me || me.isExpansion || me.tags.length < 2 || !this.localSearch.ready()) return [];
    const mine = new Set(me.tags);
    // "Catan: Family Edition" -> "catan" ("The Crew" -> "crew": a leading article isn't a family).
    const familyOf = (name: string) => name.toLowerCase().replace(/^(the|an|a)\s+/, '').split(/[\s:]+/)[0];
    const family = familyOf(this.game().name || '');
    // Real series only (inSeries): games that merely share a publisher line stay suggestible.
    const mySeries = new Set(me.series.filter(sid => inSeries(this.game().name || '', this.bggData.seriesName(sid))));
    const scored: { id: number; score: number; rating: number }[] = [];
    for (const [id, s] of this.bggData.all()) {
      if (id === myId || s.isExpansion || s.ratings < 100 || !s.tags.length) continue;
      // Same series (BGG's "Game: Catan" family): shown under "series in the library" instead.
      if (s.series.some(f => mySeries.has(f))) continue;
      let shared = 0;
      for (const t of s.tags) if (mine.has(t)) shared += this.bggData.isCategory(t) ? 1 : 2;
      if (shared < 4) continue;
      // Similar weight matters: a 1.5 party game isn't "like" a 4.0 strategy game.
      const score = shared - (me.weight && s.weight ? Math.abs(me.weight - s.weight) * 3 : 0);
      scored.push({ id, score, rating: s.rating });
    }
    scored.sort((a, b) => b.score - a.score || b.rating - a.rating);
    const out: { game: SearchGame; rating: string }[] = [];
    for (const c of scored) {
      const g = this.localSearch.copiesOfBgg(c.id)[0];
      if (!g || familyOf(g.name) === family) continue;
      out.push({ game: g, rating: c.rating ? c.rating.toFixed(1) : '' });
      if (out.length === 10) break;
    }
    return out;
  });

  /**
   * Opens another library game (expansion, base game, "More like this") through the ?game= link
   * the Library and Alerts pages already handle, so its live status and the page's buttons
   * (add to list, notify me) belong to that game. From other pages it opens in the Library.
   */
  openGame(g: SearchGame): void {
    if (g.id === this.game().id || this.navLeaving) return;
    // Remember where we were, for Back (GameSheetHistory).
    const from = { id: this.game().id, name: this.game().name, scrollTop: this.sheetEl()?.scrollTop ?? 0 };
    this.leave('fwd', () => { this.navDir = 'fwd'; this.history.forward(from); this.go(g.id); });
  }

  /** Back to the previous game, where it was scrolled. */
  goBack(): void {
    if (this.navLeaving || !this.history.previous()) return;
    this.leave('back', () => {
      const entry = this.history.back();
      if (entry) { this.navDir = 'back'; this.go(entry.id); }
    });
  }

  /** × or swiping down: closes the pop-up, and with it the Back history. */
  close(): void {
    this.history.clear();
    this.closed.emit();
  }

  private sheetEl(): HTMLElement | null { return this.host.nativeElement.querySelector('.bl-sheet'); }

  private go(id: string): void {
    this.coverOpen.set(false);
    const g = { id };
    const here = this.router.url.split('?')[0];
    // Pages that open ?game= in place: stay there (My Lists added Dec 27, 2026: More like this from
    // a list game used to switch the page behind the pop-up to the Library).
    if (here.startsWith('/library/home') || here.startsWith('/alerts') || here.startsWith('/library/user')) {
      this.router.navigate([], { queryParams: { game: g.id }, queryParamsHandling: 'merge' });
    } else {
      this.router.navigate(['/library/home'], { queryParams: { game: g.id } });
    }
  }

  /** A category / mechanic chip: the Library filtered to that type (?type=, handled by the Library page). */
  openType(id: number): void {
    this.close();
    this.router.navigate(['/library/home'], { queryParams: { type: id } });
  }

  /**
   * "More like this" in full resolution (owner's choice 2026-12-16): the cards are 112 pt (~336 px on
   * an iPhone), where BGG's 150 px thumbnail looks soft. When a card scrolls into view, its cover
   * link comes from the small cover-link files and the original fades in over the thumbnail once
   * loaded, so on slow Wi-Fi the card just stays as it was. Only for the same picture ("pic123" in
   * both links), so a different box never replaces what's on the shelf.
   */
  likeHd = signal(new Map<number, string>());
  likeReady = signal(new Set<number>());
  private likeAsked = new Set<number>();
  wantLikeHd(g: SearchGame): void {
    if (!g.bggId || this.likeAsked.has(g.bggId)) return;
    this.likeAsked.add(g.bggId);
    this.bggData.coverLink(g.bggId).subscribe(url => {
      if (url && picOf(url) && picOf(url) === picOf(g.thumb)) this.likeHd.update(m => new Map(m).set(g.bggId, url));
    });
  }
  likeLoaded(bggId: number): void {
    this.likeReady.update(s => new Set(s).add(bggId));
  }

  private resetOnNewGame = effect(() => {
    if (!this.game()) return; // reads the game, so this runs again for each new one
    // Another game opened in this same sheet: start at its top, everything folded again.
    this.descOpen.set(false); this.tagsOpen.set(false); this.expOpen.set(false); this.coverOpen.set(false);
    this.hdReady.set(false); this.hdPosition.set('50% 50%');
    this.seriesOpen.set(false);
    this.host.nativeElement.querySelector('.bl-sheet')?.scrollTo({ top: 0 });
    // Sideways rows too (Dec 29, owner): the same More like this row is reused for the next game, so
    // it kept its old position and opened already swiped to the end. Start every row at its start,
    // now and again once the new game's cards are drawn (resetRowsAfterRender).
    this.startRows();
    this.rowsPending = true;
  }, { allowSignalWrites: true });

  /**
   * Safari re-snaps a scroll-snap row to the card it was last snapped to when the cards change, if
   * that card is still there: a game in both More like this lists pulled the new row to its 3rd card
   * (owner's iPhone, Dec 29). So after the new cards are drawn, reset again with snapping paused,
   * which makes the first card the snapped one.
   */
  private rowsPending = false;
  private resetRowsAfterRender = effect(() => {
    this.similar(); // the new game's cards
    if (!this.rowsPending) return;
    afterNextRender(() => { this.rowsPending = false; this.startRows(); }, { injector: this.injector });
  });
  private startRows(): void {
    (this.host.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.like, .bl-chips, .chips').forEach(el => {
      el.style.scrollSnapType = 'none';
      el.scrollLeft = 0;
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.scrollSnapType = ''; }));
    });
  }

  /**
   * A different game is showing: a fresh open starts a new Back history; Back returns to where
   * that game was scrolled (twice: details like "About" and "More like this" load a moment later
   * and change the height).
   */
  private shownId = '';
  private onGameShown = effect(() => {
    const id = this.game()?.id;
    if (!id || id === this.shownId) return;
    this.shownId = id;
    const top = untracked(() => this.history.shown());
    if (!top) return;
    this.restoreTop = top; // set right away, before the slide in (paneFade)
    // Details like "About" and "More like this" can load a moment later and change the height: if
    // the first scroll fell short, glide the rest of the way rather than jump.
    setTimeout(() => {
      const el = this.sheetEl();
      if (el && Math.abs(el.scrollTop - top) > 4) el.scrollTo({ top, behavior: 'smooth' });
    }, 500);
  });
  players = computed(() => playersText(this.game()));
  minutes = computed(() => minutesText(this.game()));
  /** "90–120m" in the narrow tile; "3–6 hr" from 2 hours up (minutesText). */
  tileMinutes = computed(() => this.minutes().replace(' min', 'm'));
  private flea = inject(FleaMarketService);
  private fleaRouter = inject(Router);
  /** Starts loading the flea market list when a game opens, only during flea season. */
  private fleaLoad = effect(() => { if (this.game()?.bgg_id) untracked(() => this.flea.loadIfInSeason()); });
  /** "2 listings, from $18 · pick up Thu 7–8 PM" when someone is selling this game. */
  fleaSale = computed(() => {
    const id = Number(this.game()?.bgg_id);
    return saleSummary(id ? this.flea.byBgg().get(id) : undefined, this.flea.exchange(), this.now());
  });
  openFlea(): void {
    this.fleaRouter.navigate(['/events'], { queryParams: { flea: this.game()?.bgg_id } });
  }
  /** This game's copies, cheapest first (only shown while fleaSale is). */
  fleaCopies = computed(() => {
    const id = Number(this.game()?.bgg_id);
    return copiesCheapestFirst((id && this.flea.byBgg().get(id)) || []);
  });
  fleaSaved = computed(() => this.flea.saved());
  readonly fleaPill = pricePill;
  readonly fleaMoney = money;
  fleaListed(l: FleaListing): string { return listedShort(l.posted, this.now()); }
  fleaCopyLabel(l: FleaListing): string {
    return `${pricePill(l).text}, ${l.cond || 'condition not given'}, from ${l.seller}, ${l.comments} ${l.comments === 1 ? 'comment' : 'comments'}, ${listedShort(l.posted, this.now()).toLowerCase()}${this.fleaSaved().has(l.id) ? ', saved' : ''}. Open in the flea market`;
  }
  /** One copy: the flea market opens filtered to this game, with that listing open. */
  openFleaListing(l: FleaListing): void {
    this.fleaRouter.navigate(['/events'], { queryParams: { flea: this.game()?.bgg_id, listing: l.id } });
  }
  private playHistory = inject(PlayHistoryService);
  /** Typical time out / on the shelf (null until the history files load). */
  playEstimate = computed(() => this.playHistory.estimateFor(this.game()));
  /**
   * For a copy that's out: likely total time out, given how long it's been out already
   * (util/play-estimate.ts expectedOut), with a range once there are time bands, in ms.
   * undefined = no history loaded, so dueInfo falls back to the library's all-time average;
   * null = out longer than almost every play, no guess.
   */
  private expectedOut = computed(() => {
    const g = this.dueCopy(), est = this.playEstimate()?.out;
    const out = parseTteDate(g?.last_checkout_date)?.getTime();
    if (!g?.is_checked_out || !est || !out) return undefined;
    const e = this.playHistory.expectedOut(est, countedBetween(out, this.now()) / 60_000);
    const ms = (m?: number) => m == null ? undefined : m * 60_000;
    return e ? { mid: e.mid * 60_000, low: ms(e.low), high: ms(e.high) } : null;
  });
  due = computed(() => { const c = this.dueCopy(); return c ? dueInfo(c, this.now(), this.expectedOut()) : null; });

  /** How many copies the library has (the saved list knows before the live list loads). */
  copyCount = computed(() => Math.max(this.copies()?.length ?? 0, this.localSearch.copiesNamed(this.game().name), 1));
  /** Several copies and not opened for one exact copy: the pop-up is about the game. */
  wholeGame = computed(() => !this.focusCopy() && this.copyCount() > 1);
  /** "1 of 2 available" / "All 6 out" once the copies have loaded (until then the opened copy's pill). */
  wholeStatus = computed(() => {
    const list = this.copies();
    if (!this.wholeGame() || !list?.length) return null;
    const inN = list.filter(c => !c.is_checked_out).length;
    return inN ? { text: `${inN} of ${list.length} available`, out: false } : { text: `All ${list.length} out`, out: true };
  });
  /**
   * The copy the due-time block is about: the opened copy, or with several copies none while one is on
   * the shelf, and the one due back first when all are out ("Next one back by").
   */
  dueCopy = computed<BggItem | null>(() => {
    if (!this.wholeGame()) return this.game();
    const list = this.copies();
    if (!list?.length) return this.game().is_checked_out ? this.game() : null;
    if (list.some(c => !c.is_checked_out)) return null;
    const at = (c: BggItem) => dueInfo(c, this.now())?.dueAt ?? Infinity;
    return [...list].sort((a, b) => at(a) - at(b))[0];
  });
  /** "due back by 9:20 PM" for a checked-out copy's card. */
  /** One copy's note for its card (util/game-copies.ts). */
  copyNote = copyNote;
  copyDue(c: BggItem): { time: string; late: boolean } | null {
    const d = dueInfo(c, this.now());
    return d && !d.stale ? { time: this.time(d.dueAt), late: d.isLate } : null;
  }
  /** Extras first, then complete, missing pieces last; checked-out copies after (util/game-copies.ts). */
  sortedCopies = computed(() => sortCopies(this.copies() || [], this.now()));
  // "Show all 12 copies" starts closed again for the next game opened in the same pop-up.
  allCopies = linkedSignal({ source: () => this.game().name, computation: () => false });
  shownCopies = computed(() => this.allCopies() ? this.sortedCopies() : this.sortedCopies().slice(0, 4));
  /** The line under the status: what differs between copies, or how many there are. */
  copiesSummary = computed(() => copiesSummary(this.copyCount(), this.copies() || []));
  private copiesEl = viewChild<ElementRef<HTMLElement>>('copiesEl');
  jumpToCopies(): void {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.copiesEl()?.nativeElement.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  }
  /**
   * "Usually back between 2:30 and 3:45" (or "by 3:45" once the start has passed); without a
   * range, the single typical time as before.
   */
  backText(d: DueInfo): string {
    if (d.backFrom != null && d.backBy != null && d.backBy > d.soonerAt!) {
      return d.backFrom <= this.now() + 5 * 60_000 ? `Usually back by ${this.time(d.backBy)}` : `Usually back between ${this.time(d.backFrom)} and ${this.time(d.backBy)}`;
    }
    return `Often back sooner, around ${this.time(d.soonerAt!)}`;
  }
  /** "1h 30m–3h" when the estimate has a range, else "about 2h". */
  spanText(e: TimeEstimate): string {
    return e.low != null && e.high != null && e.high > e.low ? `${this.dur(e.low)}–${this.dur(e.high)}` : `about ${this.dur(e.minutes)}`;
  }
  /** "From 6 plays this con and 8 at past cons + similar games · updated 3:40 PM". */
  playSourceText = computed(() => {
    const p = this.playEstimate();
    if (!p?.out?.plays) return 'Play times';
    const plays = (n: number) => `${n} ${n === 1 ? 'play' : 'plays'}`;
    const parts = [p.playsNow ? `${plays(p.playsNow)} this con` : '', p.playsBefore ? `${plays(p.playsBefore)} at past cons` : ''].filter(Boolean);
    // Few plays of its own: say the number leans on similar games too.
    const similar = p.out.basis === 'mixed' ? ' + similar games' : '';
    return `From ${parts.join(' and ')}${similar}${p.updatedAt ? ' · updated ' + this.time(p.updatedAt) : ''}`;
  });
  /** "1h 20m" / "25 min" for the play times box. */
  dur(minutes: number): string {
    // Estimates from an hour up are rounded to 5 minutes: "3h 16m" suggests a precision they don't have.
    return minutes < 60 ? `${Math.max(1, minutes)} min` : shortDuration(Math.round(minutes / 5) * 5 * 60_000);
  }
  private bggService = inject(BggService);
  /** All copies of this game (BggService.copiesOf); null while loading or if it failed. */
  copies = toSignal(toObservable(computed(() => this.game().name)).pipe(
    switchMap(name => name ? this.bggService.copiesOf({ name }).pipe(
      // Tabletop.Events' search found none: look each saved copy up by id instead (copiesByName).
      switchMap(list => list.length ? of(list) : this.copiesById(name)),
      catchError(() => of(null))) : of(null))), { initialValue: null });
  /** The copies of `name` from the phone's saved list, each one's live record from Tabletop.Events (one request per copy, cached). */
  private copiesById(name: string): Observable<BggItem[]> {
    const ids = this.localSearch.copiesByName(name).map(g => g.id);
    if (!ids.length) return of([]);
    return forkJoin(ids.map(id => this.bggService.getBggGameInfo(id).pipe(map(r => r?.result ?? null), catchError(() => of(null))))).pipe(
      map(list => list.filter((g): g is BggItem => !!g && !!g.is_in_circulation)
        .sort((a, b) => (a.catalog_number || '').localeCompare(b.catalog_number || '', undefined, { numeric: true }))));
  }
  inCount = computed(() => (this.copies() || []).filter(c => !c.is_checked_out).length);
  private latestScan = (c: BggItem) => Math.max(parseTteDate(c.last_checkin_date)?.getTime() ?? 0, parseTteDate(c.last_checkout_date)?.getTime() ?? 0);
  /** Not scanned since the desk outage (DeskActivity.unconfirmedBefore). */
  unconfirmed(c: BggItem): boolean {
    const before = this.desk.unconfirmedBefore();
    return before != null && this.latestScan(c) < before;
  }
  unconfirmedCount = computed(() => (this.copies() || []).filter(c => this.unconfirmed(c)).length);
  /** The one explanation above the copies: why some are tagged, and what to do. */
  unconfirmedText = computed(() => {
    if (this.desk.downNow()) return "The library desk isn't scanning right now, so every copy's status may be wrong. Check the shelf.";
    const back = this.desk.unconfirmedBefore();
    return `Tagged copies haven't been scanned since the desk came back${back ? ' at ' + formatLibraryTime(back, this.now()) : ''}, so their status may be wrong. Check the shelf.`;
  });
  /** "8:51 PM" (with "yesterday" / a day when older): the copy's last checkout or check-in. */
  lastScan(c: BggItem): string {
    const t = this.latestScan(c);
    return t ? formatLibraryTime(t, this.now()) : '';
  }
  /** "On the shelf" or "Out 1h 20m" (a running time, or the date for one out a long time). */
  copyStatus(c: BggItem): string {
    if (!c.is_checked_out) return 'On the shelf';
    const out = parseTteDate(c.last_checkout_date)?.getTime();
    if (!out) return 'Checked out';
    const ms = this.now() - out;
    return ms > 2 * 86_400_000 ? `Out since ${formatLibraryDate(out)}` : `Out ${shortDuration(ms)}`;
  }

  bgg = computed(() => bggUrl(this.game()));
  howToPlay = computed(() => howToPlayUrl(this.game()));
  hot = computed(() => isHotGame(this.game().name, this.now()));
  /** Missing pieces / damage / helpful extras for this copy (null when there's nothing to say). */
  notice = computed(() => gameNotice(this.game()));
  private map = inject(MapService);
  /** Where the Hot Games room is on this convention's venue map (null if no map). */
  hotMap = computed(() => this.hot() ? this.map.hotGamesRequest() : null);
  libraryMap = computed(() => this.map.libraryRequest(this.shelf()));
  showLibraryMap(): void {
    const request = this.libraryMap();
    if (request) this.map.show(request);
  }

  /** Opens the venue map over this sheet; closing the map comes back here. */
  showHotMap(): void {
    const request = this.hotMap();
    if (request) this.map.show(request);
  }
  actionLabel = computed(() => {
    const list = this.listName();
    if (!list) return 'Add to a list';
    return this.inList() ? `Remove from ${list}` : `Add to ${list}`;
  });
  checkedOutText = computed(() => {
    const d = this.due();
    if (!d) return '';
    return `Checked out ${this.time(d.checkedOutAt)} (${shortDuration(this.now() - d.checkedOutAt)} ago).`;
  });

  note = computed(() => (this.game().description || '').trim());
  noteIsIncludes = computed(() => /^includes\b/i.test(this.note()));

  /**
   * Shares a short status message plus a link that opens this game in the app
   * (?game=<id>, handled by the Library page). Uses the phone's share menu;
   * where that's missing (most laptops) it copies the text instead. The time
   * is included because the status can change after it's sent.
   */
  async share(): Promise<void> {
    const game = this.game();
    const now = this.now();
    const due = this.due();
    const status = !game.is_checked_out
      ? `is available on shelf ${this.shelf()} (as of ${formatLibraryTime(now, now)})`
      : due && !due.stale && !due.isLate
        ? `is checked out, due back by ${formatLibraryTime(due.dueAt, now)} (shelf ${this.shelf()})`
        : `is checked out right now (shelf ${this.shelf()})`;
    const text = `${game.name} ${status}`;
    const url = new URL(`?game=${encodeURIComponent(game.id)}`, document.baseURI).href;
    try {
      if (navigator.share) {
        await navigator.share({ title: game.name, text, url });
      } else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        this.toast.show({ text: 'Copied. Paste it into your group chat.' });
      }
    } catch (err) {
      // AbortError = the user closed the share menu; nothing to report.
      if ((err as Error)?.name !== 'AbortError') {
        this.toast.error("Couldn't share. Try again.");
      }
    }
  }

  time(ms: number): string {
    return formatLibraryTime(ms, this.now());
  }

  date(ms: number): string {
    return formatLibraryDate(ms);
  }
}
