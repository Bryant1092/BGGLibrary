import { afterNextRender, ApplicationRef, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, OnDestroy, OnInit, signal, untracked } from '@angular/core';
import { pageScrollTo, pageScrollTop, scrolledPast, scrollToTop } from '../util/scrolled';
import { twoPane } from '../util/two-pane';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ChangedDirective } from '../shared/changed.directive';
import { CoverCacheService } from '../service/cover-cache.service';
import { GameLookup } from '../service/game-lookup.service';
import { BehaviorSubject, catchError, EMPTY, finalize, from, ignoreElements, map, merge, mergeMap, of, Subject, switchMap } from 'rxjs';
import { BggItem } from '../model/bgg.model';
import { Game } from '../model/game.model';
import { PlayedGame } from '../model/gamelist.model';
import { UserGameListRef } from '../model/user-gamelist-ref.model';
import { BggService } from '../service/bgg.service';
import { GameService } from '../service/game.service';
import { ToastService } from '../service/toast.service';
import { UserService } from '../service/user.service';
import { FleaMarketService } from '../service/flea-market.service';
import { saleSummary } from '../util/flea-market';
import { ReturnTracker } from '../util/return-tracker';
import { animateListChange, swapFade, vtName } from '../util/view-transition';
import { WatchService, WatchedGame } from '../service/watch.service';
import { RecentService } from '../service/recent.service';
import { GameSheetComponent } from '../shared/game-sheet.component';
import { IconComponent } from '../shared/icon.component';
import { SheetComponent } from '../shared/sheet.component';
import { OfflineBarComponent } from '../shared/offline-bar.component';
import { ListPickerSheetComponent } from '../shared/list-picker-sheet.component';
import { FriendsPicksComponent } from '../shared/friends-picks.component';
import { RatingControlsComponent } from '../shared/rating-controls.component';
import { BuyListComponent } from '../shared/buy-list.component';
import { ReactionsService } from '../service/reactions.service';
import { InstallService } from '../service/install.service';
import { Friend, FriendsService } from '../service/friends.service';
import { ThumbComponent } from '../shared/thumb.component';
import { dueInfo, shortDuration } from '../util/library-time';
import { checkedInText, copiesText, copyKey, fitsPlayers, fitsPlayTime, minutesText, PLAY_TIME_CHOICES, PlayTimeChoice, playersFilterText, playersText, shelfKey, shelfLetterOf, shelfText, statusText } from '../util/game-format';
import { PlayFiltersComponent } from '../shared/play-filters.component';
import { GameDetailsCache } from '../service/game-details-cache';
import { LocalSearchService } from '../service/local-search.service';
import { ShelfService } from '../service/shelf.service';
import { itemFromSaved } from '../util/saved-game';
import { isHotGame } from '../util/hot-games';
import { NoticeTagComponent } from '../shared/notice-tag.component';
import { ListOutboxService } from '../service/list-outbox.service';
import { RowFactsComponent } from '../shared/row-facts.component';

/**
 * How many game-detail requests to send to Tabletop.Events at once.
 * Tabletop.Events can't return several games by id in one request (tested), so
 * each game is its own ~0.3 s request. 6 at a time loads a 30-game list in
 * about 1.5 s without flooding their server.
 */
const DETAIL_REQUEST_CONCURRENCY = 6;

type ListSheet = 'lists' | 'rate' | 'details' | 'actions' | 'create' | 'rename' | 'share' | 'delete' | null;

interface ListRow {
  game: Game;
  /**
   * The copy the row shows (2026-12-29, owner-approved mockup "My Lists with several copies"): the saved
   * copy, or when it's out another copy that's on the shelf, or when all are out the one due back first.
   */
  item?: BggItem;
  /** The saved copy's own live record (what was added to the list). */
  own?: BggItem;
  /** Other entries on this list for the same game (a second copy added): one row, removed and played together. */
  alsoIds?: string[];
  /** The game from the phone's saved list while `item` (live) loads: facts and shelf only, never Available / Out. */
  savedItem?: BggItem;
  failed: boolean;
  shelf: string;
  /** Badge text size by length: 'short' (1–2), 'mid' (NEW), 'long' (CARD RACK…). */
  shelfFit: 'short' | 'mid' | 'long' | 'two';
  /** Shelves filed A–Z inside (NEW and the card racks): the short shelf name over the game's letter. */
  badgeTop: string;
  badgeLetter: string;
  /** The shelf as the badge shows it (shelfBadgeText). */
  badgeShelf: string;
  status: string;
  hot: boolean;
  /** "2–4" and "30–60" (shown with the players / clock icons). */
  players: string;
  minutes: string;
  dueAt: number;
  /** Your own rating (ReactionsService): true liked, false not for me, null none. */
  liked: boolean | null;
  buy: boolean;
  /** "Checked in 2:14 PM · 12m ago" for games returned in the last 48 h. */
  checkedIn: string;
  /** In the list's played history but no longer on the list (Played section only). */
  historyOnly?: boolean;
}

/** My Lists filter chips. "To play" is the one used most during the con. */
type ListFilter = 'all' | 'toplay' | 'liked' | 'buy' | 'sale';

@Component({
  selector: 'app-lists',
  standalone: true,
  imports: [RowFactsComponent, NoticeTagComponent, FormsModule, RouterLink, IconComponent, SheetComponent, GameSheetComponent, OfflineBarComponent, ListPickerSheetComponent, ThumbComponent, FriendsPicksComponent, RatingControlsComponent, BuyListComponent, PlayFiltersComponent, ChangedDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lists.component.html',
  // Select mode (pick several games to remove). Custom names on purpose: never .row / .card,
  // which Bootstrap styles app-wide.
  styles: `
    .waiting { display: inline-flex; align-items: center; gap: 4px; color: var(--bl-accent-text); font-weight: 600; white-space: nowrap; }
    /* The count changes width as it goes; same-width digits keep it from jiggling. */
    .check-progress { font-variant-numeric: tabular-nums; }
    .rate-undo { margin: -8px 0 0; font-size: 15px; color: var(--bl-muted); }
    /* iPad split view: the Select bar spans the list column only, not the details pane. */
    .bl-page-list .select-bar { right: auto; width: var(--bl-list-w); }
    /* Filters on the left, Select / Done on the right, centered over the Played column (34px from the edge). */
    /* gap: on a 320 pt phone the scrolling chips ran right up against Select (stress test, Dec 25). */
    .list-progress { padding: 12px 16px 2px; }
    .list-progress .lp-text { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 14px; color: var(--bl-muted); }
    .list-progress strong { color: var(--bl-text); font-weight: 600; font-variant-numeric: tabular-nums; }
    .list-progress .lp-bar { height: 6px; margin-top: 6px; border-radius: 3px; background: var(--bl-field); overflow: hidden; }
    .list-progress .lp-bar span { display: block; height: 100%; border-radius: 3px; background: var(--bl-accent); transform-origin: left; transition: transform .4s cubic-bezier(.22, 1, .36, 1); }
    @media (prefers-reduced-motion: reduce) { .list-progress .lp-bar span { transition: none; } }
    .list-tools { display: flex; align-items: flex-end; gap: 8px; }
    .list-tools app-play-filters { flex: 1; min-width: 0; }
    .select-btn { flex: none; width: 60px; margin: 12px 4px 0 0; padding: 0; min-height: 44px; font-size: 16px; font-weight: 700; text-align: center; }
    .bl-row.picked { background: var(--bl-accent-soft); }
    /* 44px tap target around a 26px circle: empty when not picked, filled with a check when picked. */
    .pick { flex: none; width: 52px; height: 52px; /* same box as the Played column it replaces */ border: 0; background: transparent; display: flex; align-items: center; justify-content: center; }
    .pick .circle { width: 26px; height: 26px; border-radius: 13px; box-sizing: border-box; border: 2px solid var(--bl-control-border);
      display: flex; align-items: center; justify-content: center; color: var(--bl-on-accent); }
    .pick.on .circle { background: var(--bl-accent); border-color: var(--bl-accent); }
    /* Section headings ("Available now", "Checked out") pinned under the page header while
       their section is on screen; the next one pushes the previous one up (iPhone list style). */
    .sec-head { position: sticky; top: var(--lists-head-h, 0px); z-index: 5; display: flex; align-items: center; justify-content: space-between;
                padding-right: 6px; background: var(--bl-surface); border-bottom: 1px solid var(--bl-hair); }
    .sec-head .bl-section { padding-bottom: 8px; }
    /* The "Shelf" column label: a thin second line of the pinned header, centered over the badge
       column. The badges sit 68 pt from the row's right edge (8 padding + 52 Played + 8 gap); the
       header has 6 of its own padding, hence 62. */
    .sec-head { flex-wrap: wrap; }
    .sec-head:has(.col-labels) .bl-section { padding-bottom: 0; }
    .col-labels { flex-basis: 100%; display: flex; justify-content: flex-end; padding: 0 62px 4px 0; }
    .col-shelf { width: 56px; text-align: center; font-size: 11px; line-height: 14px; font-weight: 700; letter-spacing: .06em;
                 text-transform: uppercase; color: var(--bl-muted); }
    /* Played: the heading is the toggle; full-width, 44pt tall tap target. */
    .played-head { flex: 1; padding: 0 !important; }
    .played-toggle { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 44px; padding: 0 16px;
      font: inherit; color: inherit; text-transform: inherit; letter-spacing: inherit; text-align: left; }
    /* Grey band between sections, as on the Library tab (styles.css .bl-section-gap). */
    .bl-row:has(+ .bl-section-gap) { border-bottom: 0; }
    .select-bar { position: fixed; left: var(--bl-side-w, 0px); right: 0; bottom: calc(var(--bl-tabbar-h) + env(safe-area-inset-bottom)); z-index: 39;
      display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: var(--bl-surface); border-top: 1px solid var(--bl-hair); }
    .select-bar .count { flex: 1; text-align: center; font-size: 14px; color: var(--bl-muted); }
    .select-bar .bl-btn { width: auto; min-height: 44px; padding: 0 18px; }
    .select-spacer { height: 72px; }
  `,
})
export class ListsComponent implements OnInit, OnDestroy {
  /** Tapping the page title scrolls back to the top, like an iPhone title bar (2026-12-12). */
  toTop(): void { scrollToTop(); }

  private bggService = inject(BggService);
  private userService = inject(UserService);
  private gameService = inject(GameService);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);
  watch = inject(WatchService);
  private flea = inject(FleaMarketService);

  /**
   * For sale at the flea market (Dec 25, 2026, option A): "Flea · 2 from $35" on the row and a
   * "For sale" chip, only while a flea market is current. Same data as the Buy list and the game pop-up.
   */
  private fleaByBgg = computed(() => {
    const byBgg = this.flea.byBgg(), x = this.flea.exchange(), now = this.now();
    const out = new Map<number, { count: number; from: string }>();
    for (const [id, listings] of byBgg) { const f = saleSummary(listings, x, now); if (f) out.set(id, f); }
    return out;
  });
  fleaFor(r: { item?: BggItem }): { count: number; from: string } | null {
    const id = Number(r.item?.bgg_id);
    return (id && this.fleaByBgg().get(id)) || null;
  }
  fleaText(f: { count: number; from: string }): string {
    return f.count === 1 ? `Flea · ${f.from || '1 listing'}` : `Flea · ${f.count}${f.from ? ' from ' + f.from : ' listings'}`;
  }
  /** The chips under a list: "For sale" only while a flea market has some of this list's games. */
  filterChips = computed(() => {
    const chips: { v: ListFilter; l: string }[] = [{ v: 'all', l: 'All' }, { v: 'toplay', l: 'To play' }, { v: 'liked', l: 'Liked' }, { v: 'buy', l: 'Marked to buy' }];
    if (this.filterCounts().sale) chips.push({ v: 'sale', l: 'For sale' });
    return chips;
  });
  /** The flea market ended (or the list changed) while "For sale" was picked: back to All. */
  private resetSale = effect(() => { if (this.filter() === 'sale' && !this.filterCounts().sale) untracked(() => this.filter.set('all')); });
  /** Shared with Friends' picks (service/game-details-cache.ts). */
  private cache = inject(GameDetailsCache);
  private localSearch = inject(LocalSearchService);
  private recent = inject(RecentService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private lookup = inject(GameLookup);
  /** The game in the pop-up is on the open list (a More like this game may not be). */
  readonly selectedInList = computed(() => {
    const id = this.selectedGame()?.game.id;
    return !!id && (this.games() || []).some(g => g.id === id);
  });
  friends = inject(FriendsService);
  private reactions = inject(ReactionsService);
  install = inject(InstallService);
  filter = signal<ListFilter>('all');
  /** Players / play time filters (PlayFiltersComponent), shared with Friends' picks. */
  players = signal<number | null>(null);
  playTime = signal<PlayTimeChoice | null>(null);
  /** The game the "How was it?" prompt is about (after ticking Played). */
  rating = signal<Game | null>(null);

  /** "My lists" or "Friends' picks" (switch under the title). */
  view = signal<'lists' | 'picks' | 'buy'>('lists');
  /** The list picker has scrolled away: the title row shows the list's name. */
  readonly scrolled = scrolledPast(150);
  /**
   * Automatic bells: every checked-out game on the open list gets one (unless you
   * turned its bell off), so you're told when it's back. WatchService does the checking.
   */
  private autoWatch = effect(() => {
    // Not played games: ticking Played turns your bell off for good (WatchService.muteForPlayed).
    const out = this.rows().filter(r => r.item?.is_checked_out && !r.game.played);
    untracked(() => out.forEach(r => this.watch.autoWatch({ id: r.game.id!, name: r.game.name || '', shelf: r.shelf })));
  });
  /** One-time card asking to allow phone notifications, once there's a bell to alert about. */
  showNotifyCard = computed(() => this.watch.canNotify && this.watch.permission() === 'default'
    && !this.watch.askDismissed() && this.watch.watched().size > 0);
  /**
   * iPhone in a regular Safari or Chrome tab: notifications aren't possible there at all (Apple
   * only allows them for Home Screen apps), so the card offers the install steps instead.
   */
  showInstallForNotify = computed(() => !this.watch.canNotify && ['ios', 'ios-chrome'].includes(this.install.help())
    && !this.watch.askDismissed() && this.watch.watched().size > 0);

  /** "Friends can see" for the open list (missing on old lists = on, the default). */
  listVisible = signal(true);

  now = signal(Date.now());
  private clock = setInterval(() => this.now.set(Date.now()), 60_000);
  /**
   * Re-checks checked-out games every 2 minutes while this page is open, so a
   * game that comes back moves to "Available now" without tapping refresh.
   * Only checked-out games are re-requested, to keep traffic small.
   */
  private outRefresh = setInterval(() => {
    if (document.visibilityState === 'visible') {
      this.refreshCheckedOut();
    }
  }, 2 * 60_000);

  uid = signal<string | undefined>(undefined);
  lists = signal<UserGameListRef[] | null>(null);
  selectedId = signal<string | undefined>(undefined);
  private selectedId$ = new BehaviorSubject<string | undefined>(undefined);
  /** Games stored in the selected list (live, so friends' changes appear). */
  games = signal<Game[] | null>(null);
  /** The selected list's played history (GameList.playedHistory). */
  playedHistory = signal<PlayedGame[]>([]);
  /** The Played section at the bottom starts collapsed (asked 2026-11-19); open stays open while here. */
  playedOpen = signal(false);
  /** Played section just opened by a tap: its rows ease down into place (styles.css Motion 9). */
  playedOpening = signal(false);
  /**
   * A game's fresh details. One that changed between available and checked out moves to the other
   * section: its row glides there instead of jumping (Motion 22).
   */
  applyDetail(id: string, item: BggItem): void {
    const before = this.details().get(id);
    const moved = !!before && !!before.is_checked_out !== !!item.is_checked_out;
    const apply = () => this.details.update(m => new Map(m).set(id, item));
    if (moved) void animateListChange(this.appRef, apply); else apply();
  }

  /** Played section just closed: its rows ease up for 150 ms before they go (Motion 16). */
  playedClosing = signal(false);
  togglePlayedOpen(): void {
    const open = !this.playedOpen();
    if (!open && !this.playedClosing() && !(typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)) {
      this.playedClosing.set(true);
      setTimeout(() => { this.playedClosing.set(false); this.playedOpen.set(false); }, 150);
      return;
    }
    this.playedOpen.set(open);
    if (open) { this.playedOpening.set(true); setTimeout(() => this.playedOpening.set(false), 350); }
  }

  /**
   * Tabletop.Events details (availability, players, time, shelf) per game id.
   * Kept while the page is open, so switching lists or ticking Played doesn't
   * re-download them; the refresh button gets fresh availability.
   */
  details = signal<Map<string, BggItem>>(this.cache.items());

  /**
   * Watched games that just came back while this page is open (a glow on the row) and any status
   * flip (a crossfade on the pill): ReturnTracker, shared with the Library (Dec 27, 2026).
   */
  readonly returns = new ReturnTracker();
  readonly vtName = vtName;
  private appRef = inject(ApplicationRef);
  /**
   * Switching to another list: its rows fade in quickly once they're on the page (Motion 35).
   * Not the first list shown, and not while it's still loading (the skeleton crossfade, #14, does that).
   */
  private listsHost = inject(ElementRef);
  private listsInjector = inject(Injector);
  private shownListId: string | undefined | null = null;
  private listSwap = effect(() => {
    const id = this.selectedId(), hasRows = this.entries().some(e => !!e.row);
    untracked(() => {
      if (!hasRows) return;
      if (this.shownListId !== null && this.shownListId !== id) {
        afterNextRender(() => swapFade(this.listsHost.nativeElement), { injector: this.listsInjector });
      }
      this.shownListId = id;
    });
  });
  readonly justBack = this.returns.justBack;
  private trackBack = effect(() => {
    const details = this.details(), watched = this.watch.watched();
    untracked(() => this.returns.update([...details].map(([id, item]) => [id, !!item.is_checked_out] as const), id => watched.has(id)));
  });
  private failedIds = signal<Set<string>>(new Set());
  private pendingIds = new Set<string>();
  private detailRequests = new Subject<string[]>();
  /**
   * "Checking 12 of 30…" under the list name (Dec 30, 2026). NN/g: a spinner alone is fine for 2-10 s;
   * past 10 s people need to see how far along it is, and a list of 30-40 games on con Wi-Fi takes
   * that long. Counts every game queued since the queue was last empty, failed ones included.
   */
  checkTotal = signal(0);
  checkDone = signal(0);
  private queueDetails(ids: string[]): void {
    if (this.pendingIds.size === 0) { this.checkTotal.set(0); this.checkDone.set(0); }
    ids.forEach(id => this.pendingIds.add(id));
    this.checkTotal.update(n => n + ids.length);
    this.detailRequests.next(ids);
  }
  updatedAt = signal<number | null>(null);
  refreshing = signal(false);

  sheet = signal<ListSheet>(null);
  selectedGame = signal<{ game: Game; item: BggItem } | null>(null);
  /**
   * iPad list-and-details layout (util/two-pane.ts, as in the Library): on the "My lists" tab the
   * chosen game's details sit in a pane beside the list instead of a pop-up. paneOpen = a game is
   * showing there; turning or resizing the iPad moves it between the pane and the pop-up.
   */
  readonly twoPane = twoPane();
  paneOpen = signal(false);
  readonly split = computed(() => this.twoPane() && this.view() === 'lists' && !!this.uid() && !!this.selectedList());
  readonly paneId = computed(() => this.split() && this.paneOpen() ? this.selectedGame()?.item.id ?? null : null);
  private readonly paneFollowsWidth = effect(() => {
    const wide = this.split();
    untracked(() => {
      if (wide && this.sheet() === 'details') { this.sheet.set(null); this.paneOpen.set(true); }
      else if (!wide && this.paneOpen()) { this.paneOpen.set(false); if (this.twoPane() === false && this.selectedGame()) this.sheet.set('details'); }
    });
  });
  busy = signal(false);
  formValue = signal('');

  selectedList = computed(() => this.lists()?.find(l => l.id === this.selectedId()));
  isOwner = computed(() => this.gameService.isListOwner(this.selectedList()));

  private rows = computed<ListRow[]>(() => {
    const now = this.now();
    const details = this.details();
    const failed = this.failedIds();
    const reactions = this.reactions.byGame();
    this.copyStatus.live(); // re-run when another copy's status arrives (bestCopy reads it)
    // One row per game (copyKey): two copies of a game added to a list show once, the unplayed one first.
    const groups = new Map<string, Game[]>();
    for (const g of this.games() || []) {
      const k = copyKey(g.name || '');
      const list = groups.get(k);
      if (list) list.push(g); else groups.set(k, [g]);
    }
    return [...groups.values()].map(group => {
      const game = group.find(g => !g.played) ?? group[0];
      const alsoIds = group.filter(g => g !== game).map(g => g.id!);
      const reaction = reactions.get(game.id!) || {};
      const own = details.get(game.id!);
      const item = this.bestCopy(own);
      // Until the live record arrives, players, time, shelf and cover come from the phone's saved
      // list (2026-12-28: rows used to show only the name and "Checking…" for the first second or
      // two). Only Available / Out waits for Tabletop.Events.
      const saved = item ? undefined : this.localSearch.game(game.id!);
      const savedItem = saved && itemFromSaved(saved);
      const facts = item ?? savedItem;
      const shelf = facts ? shelfText(facts) : '';
      return {
        game, item, own, alsoIds, savedItem, failed: failed.has(game.id!), shelf, shelfFit: LETTERED_SHELVES[shelf.toUpperCase()] ? 'two' : shelf.length <= 2 ? 'short' : shelf.length === 3 ? 'mid' : 'long', badgeShelf: shelfBadgeText(shelf),
        badgeTop: LETTERED_SHELVES[shelf.toUpperCase()] ?? '', badgeLetter: LETTERED_SHELVES[shelf.toUpperCase()] ? shelfLetterOf(game.name || '') : '',
        liked: reaction.liked ?? null, buy: !!reaction.buy,
        checkedIn: item ? checkedInText(item, now) : '',
        status: item ? statusText(item, now) : '',
        /** Also on the Hot Games tables (tag on the row). */
        hot: isHotGame(game.name || '', now),
        players: facts ? playersText(facts) : '',
        minutes: facts ? minutesText(facts) : '',
        // Sort key for "Checked out": soonest due first; stale checkouts (likely
        // never checked back in) go last since they say nothing about when it's back.
        dueAt: (() => {
          const due = item ? dueInfo(item, now) : null;
          return !due ? Infinity : due.stale ? Number.MAX_SAFE_INTEGER : due.dueAt;
        })(),
      };
    });
  });

  /**
   * Rows that fit the players / play time filters. Rows still loading stay (they're
   * filtered as soon as their details arrive) so the list doesn't look empty meanwhile.
   */
  private playRows = computed(() => {
    const p = this.players(), t = this.playTime();
    return this.rows().filter(r => !r.item || (fitsPlayers(r.item, p) && fitsPlayTime(r.item, t)));
  });

  /** "4 players and up to 1 hour", for the no-matches message. */
  playFilterText = computed(() => {
    const p = this.players(), t = this.playTime();
    return [p ? playersFilterText(p) : '', t ? PLAY_TIME_CHOICES.find(c => c.value === t)!.label.toLowerCase() : ''].filter(Boolean).join(' and ');
  });

  /**
   * Available games first (what you can grab now), in shelf order (shelfWalkOrder: NEW, the
   * card racks, then A–Z), then checked-out ones by soonest due back.
   * Under All, played games leave those two and go in a collapsed "Played" section at the
   * bottom, with games removed from the list after being played (asked 2026-11-19: the
   * unplayed part should shrink as the group plays through it).
   */
  sections = computed(() => {
    const byName = (a: ListRow, b: ListRow) => (a.game.name || '').localeCompare(b.game.name || '');
    const f = this.filter();
    const rows = this.playRows().filter(r => f === 'all' || (f === 'toplay' && !r.game.played) || (f === 'liked' && r.liked === true) || (f === 'buy' && r.buy) || (f === 'sale' && !!this.fleaFor(r)));
    const splitPlayed = f === 'all';
    const active = splitPlayed ? rows.filter(r => !r.game.played) : rows;
    const available = active.filter(r => r.item && !r.item.is_checked_out).sort((a, b) => shelfWalkOrder(a.shelf) - shelfWalkOrder(b.shelf)
      // Within a shelf, the order it's filed in ("The Crew" under C), so the list reads the way you walk it.
      || shelfKey(a.game.name || '').localeCompare(shelfKey(b.game.name || '')));
    const out = active.filter(r => r.item?.is_checked_out).sort((a, b) => a.dueAt - b.dueAt || byName(a, b));
    const unknown = active.filter(r => !r.item).sort(byName);
    const played = splitPlayed ? this.playedRows() : [];
    return [
      { key: 'available', title: `Available now · ${available.length}`, rows: available, out: false },
      { key: 'out', title: `Checked out · ${out.length}`, rows: out, out: true },
      { key: 'unknown', title: unknown.some(r => !r.failed) ? 'Checking availability…' : "Couldn't check availability", rows: unknown, out: false },
      { key: 'played', title: `Played · ${played.length}`, rows: played, out: false },
    ].filter(s => s.rows.length);
  });

  /**
   * "3 of 8 played" over the list (Dec 29, design round 2: goal-gradient effect, people speed up
   * as a goal gets close). One per game like the rows (two copies count once); played = the row is
   * in Played. Shown from 2 games up.
   */
  progress = computed(() => {
    const rows = this.rows();
    if (rows.length < 2) return null;
    const played = rows.filter(r => r.game.played).length;
    return { played, total: rows.length, left: rows.length - played };
  });

  /** Played games on the list (newest first by when they were played), then ones since removed. */
  private playedRows = computed<ListRow[]>(() => {
    const when = new Map(this.playedHistory().map(h => [h.id, h.playedAt || 0]));
    const onList = this.playRows().filter(r => r.game.played);
    const ids = new Set((this.games() || []).map(g => g.id));
    const reactions = this.reactions.byGame();
    const removed: ListRow[] = this.playedHistory().filter(h => !ids.has(h.id)).map(h => {
      const reaction = reactions.get(h.id!) || {};
      return { game: { ...h, played: true }, failed: false, shelf: '', shelfFit: 'short', badgeShelf: '', badgeTop: '', badgeLetter: '', status: '', hot: false,
        players: '', minutes: '', dueAt: Infinity, liked: reaction.liked ?? null, buy: !!reaction.buy, checkedIn: '', historyOnly: true };
    });
    const newest = (a: ListRow, b: ListRow) => (when.get(b.game.id) || 0) - (when.get(a.game.id) || 0)
      || (a.game.name || '').localeCompare(b.game.name || '');
    return [...onList.sort(newest), ...removed.sort(newest)];
  });

  /**
   * The sections as one flat list of headings and rows, each with a stable key (the
   * section name, or the game's id).
   *
   * Why: the list used to be drawn section by section, tracked by heading text. The
   * heading includes the count ("Available now · 3"), so each time a game's status
   * arrived the whole section was rebuilt, and a game moving from "Checking
   * availability…" to "Available now" was rebuilt too: 53 thumbnail reloads for a
   * 6-game list, seen as flickering (reported 2026-11-16). In one list tracked by
   * game, a row just moves to its new place and its image stays put.
   */
  /**
   * "1 of 3" on a saved game that's checked out when the library has other copies (walkthrough
   * 2026-12-29): you see another copy is on the shelf even though the one you saved is out. Other
   * copies' statuses are asked for only for checked-out rows, through ShelfService (4 at a time,
   * paused when Tabletop.Events is busy), so a list of available games costs nothing extra.
   */
  private copyStatus = inject(ShelfService);
  private otherCopies(item: BggItem): string[] {
    return this.localSearch.copiesByName(item.name || '').filter(g => g.id !== item.id).map(g => g.id);
  }
  /** A copy's latest record: asked for by ShelfService, or the list's own lookup for a saved copy. */
  private copyRecord(id: string): BggItem | undefined {
    return this.copyStatus.live().get(id) ?? this.details().get(id);
  }
  /**
   * The copy a row shows: the saved one while it's in; when it's out, another copy on the shelf
   * (first on the walk, so the shelf badge sends you to a box you can take; Blorp! has copies on NEW
   * and B); when every copy is known to be out, the one due back first.
   */
  private bestCopy(own: BggItem | undefined): BggItem | undefined {
    if (!own || !own.is_checked_out) return own;
    const others = this.otherCopies(own).map(id => this.copyRecord(id));
    const free = others.filter((c): c is BggItem => !!c && !c.is_checked_out)
      .sort((a, b) => shelfWalkOrder(shelfText(a)) - shelfWalkOrder(shelfText(b)));
    if (free.length) return free[0];
    if (others.some(c => !c)) return own;
    const due = (c: BggItem) => dueInfo(c, this.now())?.dueAt ?? Infinity;
    return [own, ...(others as BggItem[])].sort((a, b) => due(a) - due(b))[0];
  }
  // Ask about every multi-copy row's other copies, not only rows whose saved copy is out: the
  // "N of M" label needs all of them, and skipping the in ones left Drillers at "2 of 4" when all 4
  // were in (Dec 29 2026). A few small lookups per list; ShelfService caps how many run at once.
  private askOtherCopies = effect(() => {
    for (const row of this.rows()) {
      if (!row.own) continue;
      const ids = this.otherCopies(row.own);
      untracked(() => { for (const id of ids) this.copyStatus.want(id); });
    }
  });
  /** Every copy of the row's game (null for a one-copy game): "1 of 3" and the notice tag's "1 of 2 copies: …". */
  copyItems(row: ListRow): (BggItem | undefined)[] | null {
    const own = row.own;
    if (!own) return null;
    const others = this.otherCopies(own);
    return others.length ? [own, ...others.map(id => this.copyRecord(id))] : null;
  }
  copiesFor(row: ListRow): string {
    const all = this.copyItems(row);
    return all ? copiesText(all.map(i => i ? !Number(i.is_checked_out) : undefined)) : '';
  }
  /** The saved entries a row stands for (the game, plus a second copy added to the list). */
  private rowIds(id: string): string[] {
    const row = this.rows().find(r => r.game.id === id);
    return [id, ...(row?.alsoIds ?? [])];
  }

  entries = computed(() => {
    const sections = this.sections();
    // "Checked out ↓" on the first heading jumps past the available games (asked 2026-11-18:
    // long lists meant scrolling all the way down). Only when there is something to jump past.
    const outCount = sections[0]?.key !== 'out' ? sections.find(s => s.key === 'out')?.rows.length ?? 0 : 0;
    const open = this.playedOpen();
    return sections.flatMap((s, i) => {
      const played = s.key === 'played';
      return [
        { key: 'head:' + s.key, head: s.title, out: s.out, played, row: null as ListRow | null, first: i === 0, jumpOut: i === 0 ? outCount : 0 },
        // Played starts collapsed: its heading is a button that shows / hides the rows.
        ...(played && !open ? [] : s.rows.map(row => ({ key: 'game:' + row.game.id, head: '', out: s.out, played, row, first: false, jumpOut: 0 }))),
      ];
    });
  });

  /** Scrolls so the "Checked out" heading sits right under the page header. */
  jumpToOut(): void {
    const head = document.getElementById('list-sec-out');
    if (!head) return;
    const headerH = ((this.host.nativeElement as HTMLElement).querySelector('.bl-header') as HTMLElement | null)?.offsetHeight ?? 0;
    // pageScroll*: on a wide iPad the list scrolls by itself, not the page (util/scrolled.ts).
    pageScrollTo(head.getBoundingClientRect().top + pageScrollTop() - headerH, 'smooth');
  }

  /**
   * The section headings stick right under the page header (asked 2026-11-18: the list's
   * heading stays on top while scrolling, and "Checked out" takes over once reached). The
   * header's height changes (offline bar, list switcher, text size), so it's measured and
   * passed to the CSS as --lists-head-h.
   */
  private watchHeaderHeight(): void {
    const host = this.host.nativeElement as HTMLElement;
    const ro = new ResizeObserver(() => {
      const h = (host.querySelector('.bl-header') as HTMLElement | null)?.offsetHeight ?? 0;
      host.style.setProperty('--lists-head-h', h + 'px');
    });
    const header = host.querySelector('.bl-header');
    if (header) ro.observe(header);
    this.destroyRef.onDestroy(() => ro.disconnect());
  }
  private host = inject(ElementRef);

  summary = computed(() => {
    // Count rows, not saved entries: two saved copies of one game are one row now,
    // so "6 games" over five rows would look like a game had gone missing.
    const games = this.rows();
    const available = this.rows().filter(r => r.item && !r.item.is_checked_out).length;
    // Checked out too, so the line adds up at a glance ("12 games · 9 available · 3 out").
    // "out", like the rows' "Out 1d" pills: "checked out" wrapped onto a second line
    // next to "Updated just now" on smaller iPhones. Games still being checked aren't
    // counted in either.
    const out = this.rows().filter(r => r.item?.is_checked_out).length;
    const count = games.length === 1 ? '1 game' : `${games.length} games`;
    return this.details().size ? `${count} · ${available} available · ${out} out` : count;
  });

  updatedText = computed(() => {
    const at = this.updatedAt();
    if (!at) return '';
    const ago = this.now() - at;
    return ago < 60_000 ? 'Updated just now' : `Updated ${shortDuration(ago)} ago`;
  });

  ngOnInit(): void {
    this.flea.loadIfInSeason(); // only loads while a flea market is current
    this.openGameFromLink();
    // The header is in this component's own template, so it exists once the first render is done.
    setTimeout(() => this.watchHeaderHeight());
    document.addEventListener('visibilitychange', this.retryFailed);
    window.addEventListener('online', this.retryFailed);
    // One stream for detail requests: mergeMap caps parallel requests,
    // catchError per request keeps one failure from stopping the rest, and
    // takeUntilDestroyed cancels anything still queued when the page is left.
    this.detailRequests.pipe(
      mergeMap(ids => from(ids)),
      mergeMap(id => this.bggService.getBggGameInfo(id).pipe(
        map(response => ({ id, item: response?.result as BggItem | undefined })),
        catchError(() => of({ id, item: undefined })),
        finalize(() => {
          this.pendingIds.delete(id);
          this.checkDone.update(n => n + 1);
          if (this.pendingIds.size === 0) {
            this.refreshing.set(false);
            this.updatedAt.set(Date.now());
            this.afterRefresh?.();
            this.afterRefresh = undefined;
          }
        })
      ), DETAIL_REQUEST_CONCURRENCY),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({ id, item }) => {
      if (!item) {
        this.failedIds.update(s => new Set(s).add(id));
        return;
      }
      this.cache.set(id, item);
      this.applyDetail(id, item);
      this.failedIds.update(s => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    });

    this.userService.checkAuth().pipe(
      switchMap((user) => {
        this.uid.set(user?.uid);
        if (!user) {
          this.lists.set([]);
          return EMPTY;
        }
        return merge(
          this.userService.fetchUser(user.uid).pipe(ignoreElements()),
          this.userService.fetchUserGameLists(user.uid)
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(lists => {
      this.lists.set(lists || []);
      this.keepListCovers(lists || []);
      // Keep the list being viewed if it still exists; otherwise start on the
      // list the + button adds to, so both tabs agree by default.
      const stillThere = lists?.some(l => l.id === this.selectedId());
      if (!stillThere) {
        this.select(this.userService.getCurrentGameList()?.id || lists?.[0]?.id);
      }
    });

    this.selectedId$.pipe(
      switchMap(id => id ? this.gameService.watchGameList(id).pipe(catchError(err => {
        // permission-denied = the list was just deleted, or its owner removed you
        // (firestore.rules only lets holders read a list). Not a connection problem:
        // the lists stream drops it and picks another list, so stay quiet.
        if (err?.code === 'permission-denied') return of(undefined);
        console.error('Failed to load game list', err);
        this.toast.error("Couldn't load this list. Check your connection.");
        return of(undefined);
      })) : of(undefined)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(list => {
      // Changes waiting on this phone (offline) stay shown on top of what the server has.
      this.rawServer = this.selectedId() ? list?.gameList || [] : null;
      this.lastServer = this.rawServer && this.outbox.applyTo(this.selectedId()!, this.rawServer);
      this.games.set(this.lastServer);
      this.playedHistory.set(list?.playedHistory || []);
      this.listVisible.set(list?.visible !== false);
      // Lists made before friends existed: the owner fills in owner/visible so friends can find it.
      if (list && !list.owner && this.isOwner()) this.friends.backfill(this.selectedId()!, list);
      this.loadDetails();
    });
  }

  /**
   * Availability checks that failed (bad Wi-Fi, app in the background) used to stay
   * failed until you left My Lists and came back: rows showed grey placeholders and
   * no shelf. Now they're retried when the app comes back into view or the phone
   * reconnects, and 20 s after a failure.
   */
  private retryFailed = () => {
    if (document.visibilityState !== 'visible' || !this.failedIds().size) return;
    const ids = [...this.failedIds()].filter(id => !this.pendingIds.has(id));
    if (!ids.length) return;
    this.queueDetails(ids);
  };
  private retryTimer = setInterval(this.retryFailed, 20_000);

  ngOnDestroy(): void {
    clearInterval(this.clock);
    clearInterval(this.outRefresh);
    clearInterval(this.retryTimer);
    document.removeEventListener('visibilitychange', this.retryFailed);
    window.removeEventListener('online', this.retryFailed);
  }

  private refreshCheckedOut(): void {
    // Only games on the list being viewed. details() also holds games saved on the phone
    // from other lists and Friends' picks (GameDetailsCache), up to a few hundred; re-checking
    // all of those every 30 s would flood Tabletop.Events.
    const onList = new Set((this.games() || []).map(g => g.id));
    const ids = [...this.details().values()]
      .filter(item => onList.has(item.id) && item.is_checked_out && !this.pendingIds.has(item.id))
      .map(item => item.id);
    if (ids.length) {
      this.queueDetails(ids);
    }
  }

  select(id: string | undefined): void {
    // Picks belong to one list: switching lists leaves Select mode.
    if (id !== this.selectedId()) this.stopSelecting();
    this.selectedId.set(id);
    if (this.selectedId$.value !== id) {
      this.games.set(null);
      this.lastServer = null;
      this.selectedId$.next(id);
    }
  }

  /**
   * Picking a list here also makes it the Library's "Adding to" list: one current list for the
   * whole app, so the two tabs never show different lists.
   */
  pickList(list: UserGameListRef): void {
    this.userService.setCurrentGameList(list);
    this.select(list.id);
    this.sheet.set(null);
  }

  createList(name: string): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.gameService.createGameList(name)
      .then(id => {
        this.pickList({ id, name, owner: this.uid() });
        this.toast.show({ text: `Created ${name}` });
      })
      .catch(err => {
        console.error('Failed to create list', err);
        // Offline: say so (signed-in outage tests, 2026-12-16).
        this.toast.error(navigator.onLine ? "Couldn't create the list. Check your connection and try again." : "You're offline. Creating a list needs a connection.");
      })
      .finally(() => this.busy.set(false));
  }

  /** Owner only: turn "Friends can see" on or off for the open list. */
  toggleVisible(): void {
    const id = this.selectedId();
    if (!id) return;
    const next = !this.listVisible();
    this.listVisible.set(next);
    this.friends.setVisible(id, next).then(() => this.toast.show({ text: next ? 'Friends can see this list' : 'Hidden from friends' }))
      .catch(() => {
        this.listVisible.set(!next);
        this.toast.error("Couldn't change that. Check your connection.");
      });
  }

  /** "Edit together" with a friend, picked by name instead of typing their email. */
  shareWithFriend(friend: Friend): void {
    const list = this.selectedList();
    if (!list || this.busy()) return;
    this.busy.set(true);
    this.gameService.shareWithUser(list, friend.uid)
      .then(() => { this.sheet.set(null); this.toast.show({ text: `${friend.name} can now edit ${list.name}` }); })
      .catch(() => this.toast.error("Couldn't share. Check your connection."))
      .finally(() => this.busy.set(false));
  }

  /** Requests details for games that aren't loaded or in flight. force=true re-downloads everything (refresh button). */
  loadDetails(force = false): void {
    if (force) {
      this.failedIds.set(new Set());
    }
    // In the order they're on screen (2026-12-28), so the top of the list fills in first; games
    // not shown (collapsed Played) go last.
    const order = new Map(this.visibleIds().map((id, i) => [id, i]));
    const ids = (this.games() || [])
      .map(g => g.id!)
      .filter(id => !!id && !this.pendingIds.has(id) && (force || !this.cache.isFresh(id)))
      .sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9));
    if (!ids.length) {
      return;
    }
    this.refreshing.set(true);
    this.queueDetails(ids);
  }

  /** Set while a refresh the person asked for is running; called once every game is back. */
  private afterRefresh?: () => void;

  /**
   * The refresh button: re-checks every game, spins while it does, then says what
   * changed ("2 games came back", "Availability is up to date"). Before, it looked
   * like nothing happened when nothing had changed.
   */
  refresh(): void {
    if (this.refreshing() || !this.games()?.length) return;
    // A tap means "check now", so don't reuse answers from the last 90 s.
    this.bggService.forgetGameInfo();
    const before = new Map([...this.details()].map(([id, item]) => [id, !!item.is_checked_out]));
    const started = Date.now();
    this.afterRefresh = () => {
      const after = this.details();
      let back = 0, out = 0;
      for (const [id, wasOut] of before) {
        const nowOut = after.get(id)?.is_checked_out;
        if (nowOut === undefined) continue;
        if (wasOut && !nowOut) back++;
        if (!wasOut && nowOut) out++;
      }
      const failed = this.failedIds().size;
      const text = failed ? `Couldn't check ${failed} ${failed === 1 ? 'game' : 'games'}. Check your connection.`
        : back || out ? [back ? `${back} ${back === 1 ? 'game' : 'games'} came back` : '', out ? `${out} checked out` : ''].filter(Boolean).join(' · ')
        : 'Availability is up to date';
      // Keep the spin visible for a moment so a quick answer still registers.
      setTimeout(() => this.toast.show({ text }), Math.max(0, 600 - (Date.now() - started)));
    };
    this.loadDetails(true);
  }

  // ---------- Rows ----------

  openGame(row: ListRow): void {
    if (row.item) {
      // Counts toward the Library's "Recently viewed" too.
      this.recent.add(row.item);
      this.selectedGame.set({ game: row.game, item: row.item });
      if (this.split()) this.paneOpen.set(true); else this.sheet.set('details');
    }
  }

  toggleWatch(row: ListRow): void {
    if (row.item) {
      this.toggleWatchItem(row.item);
    }
  }

  toggleWatchItem(item: BggItem): void {
    this.watch.toggle({ id: item.id, name: item.name, shelf: shelfText(item) });
  }

  /** Opens "How was it?" for a game (the row's rating line). */
  rate(game: Game): void {
    this.rating.set(game);
    this.sheet.set('rate');
  }

  /** Counts for the filter chips. */
  filterCounts = computed(() => {
    // Counts follow the players / play time filters, so they match what each chip shows.
    const rows = this.playRows();
    return { all: rows.length, toplay: rows.filter(r => !r.game.played).length, liked: rows.filter(r => r.liked === true).length, buy: rows.filter(r => r.buy).length,
      sale: rows.filter(r => !!this.fleaFor(r)).length };
  });

  /**
   * Optimistic list changes (Dec 30, 2026; "optimistic UI"). A list's games live in one document and
   * every change is a transaction, so the row only moved once the server answered: 1-3 s on con
   * Wi-Fi. Now the change shows at once; the save runs behind it, and if it fails the rows go back to
   * what the server last sent, with a message. (The December outage tests are why the message waits
   * for the save: "Moved to Played" used to show while the save was quietly failing.)
   */
  private lastServer: Game[] | null = null;
  private rawServer: Game[] | null = null;
  readonly outbox = inject(ListOutboxService);
  /** "Saved on this phone · will sync" while this list has changes waiting (offline). */
  waiting = computed(() => { this.outbox.queue(); const id = this.selectedId(); return id ? this.outbox.pendingFor(id) : 0; });
  private outboxRejected = this.outbox.rejected$.pipe(takeUntilDestroyed()).subscribe(listId => {
    if (listId !== this.selectedId() || !this.rawServer) return;
    this.lastServer = this.outbox.applyTo(listId, this.rawServer);
    animateListChange(this.appRef, () => this.games.set(this.lastServer));
  });
  private optimistic(change: (games: Game[]) => Game[], save: () => Promise<unknown>): Promise<unknown> {
    const now = this.games();
    // A game just added fills in its shelf and status like any other row.
    if (now) animateListChange(this.appRef, () => this.games.set(change(now))).then(() => this.loadDetails());
    return save().catch(err => {
      animateListChange(this.appRef, () => this.games.set(this.lastServer));
      throw err;
    });
  }

  togglePlayed(game: Game): void {
    const list = this.selectedList();
    if (!list) return;
    const played = !game.played;
    // Every saved copy of the game together, so a second copy on the list doesn't stay "to play".
    const ids = this.rowIds(game.id!);
    // The bell as it was, so Undo can put it back exactly (marking Played turns yours off).
    const bellBefore = this.watch.watched().get(game.id!);
    const undo = { done: false, run: () => this.undoPlayed(game, ids, bellBefore, save, undo) };
    // Right after playing is when the group says whether they liked it, so ask then. The pop-up
    // has its own Undo link (owner, Dec 30, 2026): it covers most of the screen, so a mis-tap on
    // the circle is fixed where the person is looking.
    if (played) { this.rating.set(game); this.playedUndo.set(undo); this.sheet.set('rate'); }
    // Your bell for it goes off once you've played it; unticking (a mistake) lets it come back.
    // Confirmed only after the save (signed-in outage tests, 2026-12-16): with Firebase unreachable,
    // "Moved to Played" showed at once, the row didn't move, and an error came 10 s later. Now the
    // message and the bell change wait for the save, and a failed save leaves the bell as it was.
    const save = this.optimistic(gs => gs.map(g => ids.includes(g.id!) ? { ...g, played } : g),
      () => Promise.all(ids.map(id => this.gameService.setPlayed(list.id, id, played))));
    save.then(() => {
      if (!played) { this.watch.unmuteForPlayed(game.id!); return; }
      if (undo.done) return;
      const bellWasOn = this.watch.muteForPlayed(game.id!);
      // Every time, with Undo (owner, Dec 30, 2026), like Remove and Add. Under All the row leaves for
      // the collapsed Played section, so say where it went.
      const first = this.filter() === 'all' ? 'Moved to Played' : `Marked ${game.name} as played`;
      const bell = bellWasOn ? 'Your alert is off (tap its bell to turn it back on)' : '';
      this.toast.show({ text: [first, bell].filter(Boolean).join('. ') + '.', actionLabel: 'Undo', action: () => undo.run() }, 6000);
    }).catch(err => {
      console.error('Failed to update played', err);
      if (this.playedUndo() === undo) { this.playedUndo.set(null); if (this.sheet() === 'rate') this.sheet.set(null); }
      this.toast.error(navigator.onLine ? "Couldn't save that. Try again." : "You're offline. Changes to lists need a connection.");
    });
  }

  /** The rating pop-up's "Not played yet? Undo", while it's open for the game just marked played. */
  playedUndo = signal<{ done: boolean; run: () => void } | null>(null);

  /**
   * Undo for Played: back out of Played at once, the pop-up closes, the bell comes back as it was.
   * A rating picked meanwhile stays (it's an opinion of the game, not of the tick). The save waits
   * for the Played save, so the two can't land in the wrong order.
   */
  private undoPlayed(game: Game, ids: string[], bellBefore: WatchedGame | undefined,
                     pending: Promise<unknown>, undo: { done: boolean }): void {
    const list = this.selectedList();
    if (!list || undo.done) return;
    undo.done = true;
    if (this.playedUndo() === undo) this.playedUndo.set(null);
    if (this.sheet() === 'rate' && this.rating()?.id === game.id) this.sheet.set(null);
    this.optimistic(gs => gs.map(g => ids.includes(g.id!) ? { ...g, played: false } : g),
      () => pending.catch(() => undefined).then(() => Promise.all(ids.map(id => this.gameService.setPlayed(list.id, id, false))))).then(() => {
      this.watch.unmuteForPlayed(game.id!);
      if (bellBefore) this.watch.restoreWatch(bellBefore);
    }).catch(() => this.toast.error(navigator.onLine ? "Couldn't undo that. Untick Played on the game instead." : "You're offline. Changes to lists need a connection."));
  }

  // ---------- Select several games to remove ----------

  /**
   * "Select" mode: tap rows to pick them, then remove them all at once.
   *
   * Why: removing games meant opening each one and tapping Remove (asked for 2026-11-16).
   * Same pattern as iPhone's Photos and Mail: Select in the header, tap to check rows,
   * actions in a bar at the bottom, Done to leave. Removing offers Undo instead of an
   * "Are you sure?" question (Nielsen Norman Group: undo beats confirmation dialogs,
   * which people click through without reading).
   */
  selecting = signal(false);
  picked = signal<Set<string>>(new Set());
  /** Rows on screen right now (filters applied): what "Select all" picks. */
  private visibleIds = computed(() => this.entries().filter(e => e.row).map(e => e.row!.game.id!));
  allPicked = computed(() => { const v = this.visibleIds(), p = this.picked(); return v.length > 0 && v.every(id => p.has(id)); });

  startSelecting(): void { this.picked.set(new Set()); this.selecting.set(true); }
  stopSelecting(): void { this.selecting.set(false); this.picked.set(new Set()); }

  togglePick(id: string): void {
    this.picked.update(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  toggleAll(): void {
    this.picked.set(this.allPicked() ? new Set() : new Set(this.visibleIds()));
  }

  removePicked(): void {
    const list = this.selectedList();
    // A row can stand for two saved copies of the same game: remove both.
    const ids = [...this.picked()].flatMap(id => this.rowIds(id));
    if (!list || !ids.length || this.busy()) return;
    const removed = (this.games() || []).filter(g => ids.includes(g.id!));
    const label = this.picked().size === 1 ? removed[0]?.name || '1 game' : `${this.picked().size} games`;
    this.busy.set(true);
    // The rows fade and the rest close the gap (Motion 23), like removing one.
    this.stopSelecting();
    this.optimistic(gs => gs.filter(g => !ids.includes(g.id!)), () => this.gameService.removeGamesFromList(list.id, ids)).then(() => {
      this.toast.show({
        text: `Removed ${label} from ${list.name}`,
        actionLabel: 'Undo',
        // Undo: they glide back into their places instead of popping in.
        action: () => this.optimistic(gs => [...gs, ...removed.filter(r => !gs.some(g => g.id === r.id))], () => this.gameService.addGamesToList(list.id, removed))
          .catch(() => this.toast.error("Couldn't put them back. Add them again from the Library.")),
      }, 6000);
    }).catch(err => {
      console.error('Failed to remove games', err);
      this.toast.error(navigator.onLine ? "Couldn't remove the games. Try again." : "You're offline. Removing games needs a connection.");
    }).finally(() => this.busy.set(false));
  }

  /** Details sheet button on this page always removes, with Undo. */
  /**
   * ?game=<id> on My Lists: More like this (and Back) in a game's pop-up open the next game right
   * here, so the page behind stays My Lists (owner, Dec 27, 2026: it used to switch to the Library).
   * A game that's on the list opens as its row would; any other game opens with "Add to <list>".
   */
  private openGameFromLink(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const id = params.get('game');
      if (!id) return;
      this.router.navigate([], { queryParams: { game: null }, queryParamsHandling: 'merge', replaceUrl: true });
      this.lookup.get(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(found => {
        if (!found) { this.toast.error("Couldn't open that game. It opens once you have a signal again."); return; }
        const onList = (this.games() || []).find(g => g.id === found.id);
        this.recent.add(found);
        this.selectedGame.set({ game: onList ?? { bgg_id: found.bgg_id, name: found.name, photo: found.bgg_icon_uri, id: found.id }, item: found });
        if (this.split()) this.paneOpen.set(true); else this.sheet.set('details');
      });
    });
  }

  /**
   * Covers offline, A (CoverCacheService): the covers of every game on all your lists are saved in
   * the background, once per list per visit, so they show without a signal at the con.
   */
  private covers = inject(CoverCacheService);
  private coveredLists = new Set<string>();
  private keepListCovers(lists: UserGameListRef[]): void {
    for (const l of lists) {
      if (!l.id || this.coveredLists.has(l.id)) continue;
      this.coveredLists.add(l.id);
      this.gameService.fetchGameList(l.id)
        .then(gl => this.covers.keep((gl?.gameList || []).map(g => g.photo)))
        .catch(() => this.coveredLists.delete(l.id!));
    }
  }

  /** The pop-up's main button: Remove for a game on the list, Add for one opened from More like this. */
  toggleSelected(): void {
    if (this.selectedInList()) { this.removeSelected(); return; }
    const list = this.selectedList(), selected = this.selectedGame();
    if (!list || !selected || this.busy()) return;
    this.busy.set(true);
    this.optimistic(gs => gs.some(g => g.id === selected.game.id) ? gs : [...gs, selected.game], () => this.gameService.addGameToList(list.id, selected.game)).then(() => {
      this.toast.show({
        text: `Added ${selected.game.name} to ${list.name}`, actionLabel: 'Undo',
        action: () => this.optimistic(gs => gs.filter(g => g.id !== selected.game.id), () => this.gameService.removeGamefromList(list.id, { id: selected.game.id }))
          .catch(() => this.toast.error("Couldn't undo. Remove it from the list instead.")),
      });
    }).catch(() => this.toast.error(navigator.onLine ? "Couldn't add the game. Try again." : "You're offline. Adding games needs a connection."))
      .finally(() => this.busy.set(false));
  }

  removeSelected(): void {
    const list = this.selectedList();
    const selected = this.selectedGame();
    if (!list || !selected) return;
    this.busy.set(true);
    // The row fades and the rest close the gap (Motion 23). A second saved copy of the game goes too.
    const ids = this.rowIds(selected.game.id!);
    this.sheet.set(null);
    this.paneOpen.set(false);
    this.optimistic(gs => gs.filter(g => !ids.includes(g.id!)), () => this.gameService.removeGamesFromList(list.id, ids)).then(() => {
      this.toast.show({
        text: `Removed from ${list.name}`,
        actionLabel: 'Undo',
        action: () => this.optimistic(gs => gs.some(g => g.id === selected.game.id) ? gs : [...gs, selected.game], () => this.gameService.addGameToList(list.id, selected.game))
          .catch(() => this.toast.error("Couldn't put it back. Add it again from the Library.")),
      });
    }).catch(err => {
      console.error('Failed to remove game', err);
      this.toast.error(navigator.onLine ? "Couldn't remove the game. Try again." : "You're offline. Removing games needs a connection.");
    }).finally(() => this.busy.set(false));
  }

  // ---------- List actions ----------

  openForm(sheet: 'create' | 'rename' | 'share'): void {
    this.formValue.set(sheet === 'rename' ? this.selectedList()?.name || '' : '');
    this.sheet.set(sheet);
  }

  submitForm(): void {
    const value = this.formValue().trim();
    const list = this.selectedList();
    if (!value || this.busy()) return;
    this.busy.set(true);
    let action: Promise<unknown>;
    if (this.sheet() === 'create') {
      action = this.gameService.createGameList(value).then(id => {
        this.userService.setCurrentGameList({ id, name: value, owner: this.uid() });
        this.select(id);
        this.toast.show({ text: `Created ${value}` });
      });
    } else if (this.sheet() === 'rename' && list) {
      action = this.gameService.renameGameList(list, value).then(() => this.toast.show({ text: 'List renamed' }));
    } else if (this.sheet() === 'share' && list) {
      action = this.gameService.shareGameList(list, value.toLocaleLowerCase()).then(id => {
        if (!id) {
          throw new Error('no-account');
        }
        this.toast.show({ text: `Shared with ${value}` });
      });
    } else {
      action = Promise.resolve();
    }
    action.then(() => this.sheet.set(null)).catch(err => {
      console.error('List action failed', err);
      this.toast.error(err?.message === 'no-account'
        ? 'No account uses that email. They need to sign up first.'
        : "That didn't work. Check your connection and try again.");
    }).finally(() => this.busy.set(false));
  }

  /** Owners delete the list for everyone; people it was shared with only remove it from their account. */
  deleteOrLeave(): void {
    const list = this.selectedList();
    if (!list) return;
    const owner = this.isOwner();
    this.busy.set(true);
    (owner ? this.gameService.deleteGameListAndReferences(list.id) : this.gameService.leaveGameList(list.id)).then(() => {
      this.sheet.set(null);
      this.toast.show({ text: owner ? 'List deleted' : 'You left the list' });
    }).catch(err => {
      console.error('Failed to delete/leave list', err);
      this.toast.error(owner ? "Couldn't delete the list" : "Couldn't leave the list");
    }).finally(() => this.busy.set(false));
  }
}

/**
 * My Lists' "Available now" in walking order, one shelf after another (2026-12-16, owner's
 * order): NEW first (new games are what the group wants to play first), then the card racks
 * and the other small racks and bins, then # and A–Z. Small groups go first because at the end
 * of a long A–Z list they'd be lost below it. Warehouse pick lists are ordered by location for
 * the same reason: walk the floor once instead of back and forth.
 */
const WALK_FIRST = ['NEW', 'CARD RACK NEW', 'CARD RACK', 'OVERSIZED', 'FLUXX BIN', '#'];

/**
 * Shelves filed A–Z inside (owner, 2026-12-16): NEW (~1,000 games) and the card racks. Their
 * badge shows the game's letter under a short shelf name, like an aisle and bay, so you go
 * straight to the right stretch of a long shelf. Short names because "CARD RACK NEW" plus a letter
 * doesn't fit the 56 pt badge (measured); screen readers get the full name.
 */
const LETTERED_SHELVES: Record<string, string> = { 'NEW': 'NEW', 'CARD RACK': 'RACK', 'CARD RACK NEW': 'NEW RACK' };
export function shelfWalkOrder(shelf: string): number {
  const s = (shelf || '').trim().toUpperCase();
  const first = WALK_FIRST.indexOf(s);
  if (first >= 0) return first;
  // A–Z shelves, then any other rack (a new one the library adds) before unknown ("?").
  if (/^[A-Z]$/.test(s)) return WALK_FIRST.length + s.charCodeAt(0) - 65;
  return s && s !== '?' ? WALK_FIRST.length + 26 : WALK_FIRST.length + 27;
}

/**
 * The shelf as My Lists' badge shows it: one-word names too wide for the 56 pt badge get a soft
 * hyphen, so OVERSIZED wraps as OVER-SIZED instead of running out of the box (2026-12-16).
 * A soft hyphen is invisible unless the word actually breaks there.
 */
export function shelfBadgeText(shelf: string): string {
  return shelf.split(' ').map(w => w.length > 6 ? w.slice(0, Math.ceil(w.length / 2) - 1) + '\u00AD' + w.slice(Math.ceil(w.length / 2) - 1) : w).join(' ');
}
