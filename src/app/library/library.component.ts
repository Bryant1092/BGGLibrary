import { afterNextRender, ApplicationRef, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, Injectable, Injector, OnDestroy, OnInit, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { BehaviorSubject, catchError, EMPTY, from, ignoreElements, map, merge, mergeMap, Observable, of, shareReplay, Subject, Subscription, switchMap } from 'rxjs';
import { BggItem } from '../model/bgg.model';
import { UserGameListRef } from '../model/user-gamelist-ref.model';
import { BggService, LibrarySearch, LibrarySort, PlayTimeFilter, SearchResult } from '../service/bgg.service';
import { GameService } from '../service/game.service';
import { ToastService } from '../service/toast.service';
import { UserService } from '../service/user.service';
import { WatchService } from '../service/watch.service';
import { RecentService } from '../service/recent.service';
import { GameSheetComponent } from '../shared/game-sheet.component';
import { IconComponent } from '../shared/icon.component';
import { ListPickerSheetComponent } from '../shared/list-picker-sheet.component';
import { SheetComponent } from '../shared/sheet.component';
import { ThumbComponent } from '../shared/thumb.component';
import { OfflineBarComponent } from '../shared/offline-bar.component';
import { ShelfIndex, ShelfInfo, ShelfService } from '../service/shelf.service';
import { ShelfListComponent } from './shelf-list.component';
import { animateListChange, drill, fadeClear, vtName } from '../util/view-transition';
import { ReturnTracker } from '../util/return-tracker';
import { conventionOn, currentOrNextConvention, dallasDateKey, formatDeadline, formatLibraryDate, formatLibraryTime, libraryStatus, shortDuration } from '../util/library-time';
import { deskDownSince, deskManual } from '../util/desk-state';
import { copiesText, copyKey, isNewArrival, minutesText, playerChoiceText, playersFilterText, playersText, returnedText, shelfText, statusText } from '../util/game-format';
import { isHotGame, matchHotGames } from '../util/hot-games';
import { MapService } from '../service/map.service';
import { NetworkHealth } from '../service/network-health';
import { UpNextComponent } from '../shared/up-next.component';
import { twoPane } from '../util/two-pane';
import { ConNowService, hourLabel, NowGame } from '../service/con-now.service';
import { ConPopularComponent } from '../shared/con-popular.component';
import { LocalResultsComponent } from './local-results.component';
import { LocalSearchService, SearchGame } from '../service/local-search.service';
import { NewsPromptComponent } from '../shared/news-prompt.component';
import { LibraryRulesComponent } from '../shared/library-rules.component';
import { FirstRunService } from '../service/first-run.service';
import { PrizeCardComponent } from '../shared/prize-card.component';
import { ConCheckoutsService } from '../service/con-checkouts.service';
import { pageScrollTo, pageScrollTop, revealControls, scrolledPast, scrollToTop } from '../util/scrolled';
import { PrizeService } from '../service/prize.service';
import { InViewDirective } from '../shared/in-view.directive';
import { ChangedDirective } from '../shared/changed.directive';
import { RatingControlsComponent } from '../shared/rating-controls.component';
import { NoticeTagComponent } from '../shared/notice-tag.component';
import { NewGamesService } from '../service/new-games.service';
import { parseTteDate } from '../util/time-ago';
import { checkoutsText } from './checkouts-text';
import { BggDataService, bggSortWhy, MIN_RATINGS, WEIGHT_LABELS, WeightBand } from '../service/bgg-data.service';
import { RowFactsComponent } from '../shared/row-facts.component';
import { GameLookup } from '../service/game-lookup.service';
import { itemFromSaved } from '../util/saved-game';
import { ConTopService, conDatesText } from '../service/con-top.service';
import { FleaMarketService } from '../service/flea-market.service';
import { saleSummary } from '../util/flea-market';
import { TYPE_GROUPS, typeLabel } from './bgg-types';

/**
 * 12 per page. Tabletop.Events' response time grows with page size (measured
 * Nov 2026: 10 games ~1.3 s, 15 ~1.7 s, 25 ~2.6 s), and most people search for
 * a specific game, so a small first page shows results about twice as fast.
 * "Load more" covers browsing.
 */
const PAGE_SIZE = 12;
/** Preview rows from the saved list while the first page loads (previewRows): enough to fill a tall phone. */
const PREVIEW_ROWS = 6;
const SEARCH_DEBOUNCE_MS = 350;
/**
 * A page fetched ahead (fetchAhead) is used only if it's younger than this. Older, its Available /
 * Out could be out of date, so it's asked for again (same wait as before this was added).
 */
const AHEAD_MAX_AGE_MS = 60_000;
/** One page's answer from Tabletop.Events, or the error instead. */
interface PageResult { data: SearchResult | null; error: unknown }
/** The filters Tabletop.Events answers (the BGG ones are applied on the phone), to tell if a page ahead still fits. */
function aheadKey(f: Filters): string {
  return JSON.stringify([f.query, f.availableOnly, f.players, f.playTime, f.sort]);
}

const PLAY_TIME_LABELS: Record<PlayTimeFilter, string> = {
  upTo30: 'Up to 30 min',
  upTo60: 'Up to 1 hour',
  over60: 'Over 1 hour',
};

/** Shown in the Sort sheet; `chip` is the short label on the sort chip. */
const SORT_OPTIONS: { value: LibrarySort; label: string; chip: string; note: string }[] = [
  { value: 'name', label: 'Name A–Z', chip: 'A–Z', note: 'Alphabetical' },
  { value: 'nameDesc', label: 'Name Z–A', chip: 'Z–A', note: 'Reverse alphabetical' },
  { value: 'availability', label: 'Available first', chip: 'Available first', note: 'Checked-out games go to the end' },
  // "(all time)": the con-only ranking ("Most played this con") sits right above it during the con.
  { value: 'popular', label: 'Most played (all time)', chip: 'Most played', note: 'Checked out most often at past conventions' },
  { value: 'newest', label: 'Newest to the library', chip: 'Newest', note: 'Games added most recently come first' },
  { value: 'returned', label: 'Just returned', chip: 'Just returned', note: 'New arrivals first, then games just checked back in' },
  // BoardGameGeek (2026-12-15), sorted on the phone. "Highest rated" is the shopper's word for it
  // (Baymard: sort by user rating is one of the sorts people expect).
  { value: 'rating', label: 'Highest rated', chip: 'Top rated', note: 'BoardGameGeek’s Geek rating: games rated by few people don’t jump ahead' },
  { value: 'rank', label: 'BGG rank', chip: 'BGG rank', note: 'BoardGameGeek’s overall board game ranking' },
];

/** Weight sheet: BGG's 1–5 complexity votes, in three bands (bgg-data.service weightBand). */
const WEIGHT_OPTIONS: { value: WeightBand; label: string; note: string }[] = [
  { value: 'light', label: 'Light', note: 'Under 2 of 5 · quick to learn' },
  { value: 'medium', label: 'Medium', note: '2 to 3 of 5 · some strategy' },
  { value: 'heavy', label: 'Heavy', note: '3 of 5 and up · longer rules, deep strategy' },
];

interface Filters {
  /** "Browse a shelf": a shelf name like "M" or "CARD RACK", or null for the whole library. */
  shelf: string | null;
  query: string;
  availableOnly: boolean;
  players: number | null;
  playTime: PlayTimeFilter | null;
  sort: LibrarySort;
  /** BoardGameGeek filters (2026-12-15), applied on the phone: weight band, "best with" the players count, a category / mechanic id. */
  weight: WeightBand | null;
  bestWith: boolean;
  tag: number | null;
  /** BGG rating "and up" (7 = every 7.x and higher), added 2026-12-15. */
  minRating: number | null;
  /** Only games someone is selling at the flea market (Dec 29, 2026); its chip shows during flea season. */
  forSale: boolean;
}

const DEFAULT_FILTERS: Filters = { shelf: null, query: '', availableOnly: false, players: null, playTime: null, sort: 'name', weight: null, bestWith: false, tag: null, minRating: null, forSale: false };

/**
 * Rating sheet: "and up" thresholds, the e-commerce standard ("4 stars & up"): people want
 * "good or better", and a threshold needs no decision about where 7.9 ends and 8.0 starts.
 * Half steps because BGG averages bunch between 6 and 8 (this library, Dec 2026, expansions
 * included: 8+ = 740 games, 7.5+ = 2,220, 7+ = 4,496, 6.5+ = 6,350).
 */
const RATING_OPTIONS = [8, 7.5, 7, 6.5];

/**
 * Remembers the Library page's search, filters and loaded results while the
 * app is open. Switching to My Lists and back used to reset the search, which
 * is annoying when you're comparing a list against search results.
 */
@Injectable({ providedIn: 'root' })
export class LibraryPageState {
  filters: Filters = { ...DEFAULT_FILTERS };
  items: BggItem[] = [];
  page = 1;
  total = 0;
  scrollY = 0;
}

/** Cons where "Not now" was tapped on the Library's prize card. */
const PRIZE_ASK_KEY = 'bgglibrary.prizeAskSkipped';

@Component({
  selector: 'app-library',
  standalone: true,
  imports: [ChangedDirective, RowFactsComponent, NoticeTagComponent, InViewDirective, RatingControlsComponent, IconComponent, SheetComponent, GameSheetComponent, ListPickerSheetComponent, ThumbComponent, OfflineBarComponent, ShelfListComponent, UpNextComponent, ConPopularComponent, LocalResultsComponent, NewsPromptComponent, LibraryRulesComponent, PrizeCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './library.component.html',
})
export class LibraryComponent implements OnInit, OnDestroy {
  /** Tapping the page title scrolls back to the top, like an iPhone title bar (2026-12-12). */
  toTop(): void { scrollToTop(); }

  private bggService = inject(BggService);
  private userService = inject(UserService);
  private gameService = inject(GameService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private appRef = inject(ApplicationRef);
  private saved = inject(LibraryPageState);
  private route = inject(ActivatedRoute);
  watch = inject(WatchService);
  /** Opens the venue map (Hot Games room) from the Hot Games search card. */
  map = inject(MapService);
  recent = inject(RecentService);
  private shelfService = inject(ShelfService);
  /** Which shelves exist and their sizes (public/shelves/index.json); null until loaded. */
  shelfIndex = signal<ShelfIndex | null>(null);
  /** Recent games whose status was re-checked since the page opened; the rest show "Checking…". */
  private recentChecked = signal<Set<string>>(new Set());
  /** Recent games whose re-check failed (offline): shown with their last known status, unconfirmed. */
  private recentStale = signal<Set<string>>(new Set());
  private recentCheckedAt = 0;

  readonly playerOptions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly playTimeOptions = Object.entries(PLAY_TIME_LABELS) as [PlayTimeFilter, string][];
  readonly sortOptions = SORT_OPTIONS;

  // DEFAULT_FILTERS first: state saved before the BGG filters existed lacks them.
  filters = signal<Filters>({ ...DEFAULT_FILTERS, ...this.saved.filters });
  items = signal<BggItem[]>(this.saved.items);
  /** Status flips while the page is open: glow for watched games that came back, pill crossfade (Motion 3, 15). */
  readonly returns = new ReturnTracker();
  /** The "Load more" spot under the results, re-checked after each page (see the search stream). */
  private moreSpot = viewChild('moreSpot', { read: InViewDirective });
  private injector = inject(Injector);
  private health = inject(NetworkHealth);
  private trackReturns = effect(() => {
    const items = this.items(), watched = this.watch.watched();
    untracked(() => this.returns.update(items.map(i => [i.id, !!i.is_checked_out] as const), id => watched.has(id)));
  });
  total = signal(this.saved.total);
  private page = this.saved.page;
  loading = signal(false);
  loadingMore = signal(false);
  loadError = signal(false);

  /** Ticks every minute so "Out 45m", due times and library hours stay current without a reload. */
  now = signal(Date.now());
  /** Search and filters have scrolled out of view: the title row shows a search button. */
  readonly scrolled = scrolledPast(170);
  private clock = setInterval(() => this.now.set(Date.now()), 60_000);
  readonly prize = inject(PrizeService);
  /**
   * A prize you won that can still be picked up: a banner above the results until the deadline
   * (audit 2026-11-20). Before, it lived only in the one-time "You won!" sheet and on Account.
   */
  readonly win = computed(() => {
    const now = this.now();
    const w = this.prize.activeWin(now);
    if (!w) return null;
    const left = dallasDateKey(w.by) === dallasDateKey(now) ? shortDuration(w.by - now) : '';
    return { win: w.drawing.win!, label: w.drawing.label, by: formatDeadline(w.by, now), left };
  });

  /**
   * The con's name while the "Did your badge win a prize?" card should show: a con day, no badge number
   * saved, and "Not now" not tapped for this con (remembered per phone). Null otherwise, so it never
   * shows between cons.
   */
  readonly prizeAsk = computed(() => {
    const con = conventionOn(this.now());
    if (!con || this.prize.badge() || this.prizeAskSkipped().includes(con.name)) return null;
    return con.name;
  });
  private prizeAskSkipped = signal<string[]>((() => { try { return JSON.parse(localStorage.getItem(PRIZE_ASK_KEY) || '[]'); } catch { return []; } })());
  skipPrizeAsk(con: string): void {
    const next = [...this.prizeAskSkipped(), con];
    this.prizeAskSkipped.set(next);
    try { localStorage.setItem(PRIZE_ASK_KEY, JSON.stringify(next)); } catch { /* private mode: asks again next visit */ }
  }

  signedIn = signal(false);
  uid = signal<string | undefined>(undefined);
  lists = signal<UserGameListRef[]>([]);
  currentList = signal<UserGameListRef | undefined>(undefined);
  /** False until the account's lists arrive, so the switcher says "Loading…" instead of flashing "Choose a list". */
  listsLoaded = signal(false);
  private currentListId$ = new BehaviorSubject<string | undefined>(undefined);
  /** Ids of games in the current list, kept live so friends' changes show up. */
  /** The ids saved on the current list (the copies people added). */
  savedListIds = signal<Set<string>>(new Set());
  /**
   * Every copy of the games on the current list (2026-12-29): rows are one per game and show
   * whichever copy is on the shelf, so "on your list" goes by game. Before, a row showing the other
   * copy offered "+" again and the game was saved twice.
   */
  listGameIds = computed(() => {
    const saved = this.savedListIds();
    const all = new Set(saved);
    for (const id of saved) { const g = this.localSearch.game(id); if (g) for (const c of this.localSearch.copiesByName(g.name)) all.add(c.id); }
    return all;
  });
  /** Games with an add/remove in progress, keyed by id. */
  busyIds = signal<Set<string>>(new Set());

  sheet = signal<'prize' | 'howto' | 'details' | 'players' | 'time' | 'sort' | 'lists' | 'shelf' | 'weight' | 'type' | 'rating' | 'con' | 'hour' | 'out' | null>(null);
  selected = signal<BggItem | null>(null);
  /**
   * iPad list-and-details layout (util/two-pane.ts): list on the left, the chosen game's details in
   * a pane on the right. paneOpen = a game is showing there (× empties it again). Turning or
   * resizing the iPad moves an open game between the pane and the pop-up (constructor).
   */
  readonly twoPane = twoPane();
  paneOpen = signal(false);
  /** The row whose game is in the pane, highlighted in the list. */
  paneId = computed(() => this.twoPane() && this.paneOpen() ? this.selected()?.id ?? null : null);
  closePane(): void { this.paneOpen.set(false); }
  /** Turning or resizing the iPad past 1000 wide moves an open game between the pop-up and the pane. */
  private readonly paneFollowsWidth = effect(() => {
    const wide = this.twoPane();
    untracked(() => {
      if (wide && this.sheet() === 'details') { this.sheet.set(null); this.paneOpen.set(true); }
      else if (!wide && this.paneOpen()) { this.paneOpen.set(false); if (this.selected()) this.sheet.set('details'); }
    });
  });
  /** The open game in the shape lists and ratings store (same fields as adding it to a list). */
  selectedGame = computed(() => {
    const item = this.selected();
    return item ? { bgg_id: item.bgg_id, name: item.name, photo: item.bgg_icon_uri, id: item.id } : null;
  });
  /** A game the user tried to add before choosing/creating a list; added once they do. */
  private pendingAdd: BggItem | null = null;

  /**
   * Every search goes through this stream. switchMap cancels the previous
   * request, so a slow older response can't overwrite newer results.
   */
  private requests = new Subject<{ page: number; append: boolean }>();
  private debounceTimer?: ReturnType<typeof setTimeout>;

  status = computed(() => libraryStatus(this.now()));

  /** The picked shelf's details, when browsing a shelf. */
  shelfInfo = computed<ShelfInfo | null>(() => {
    const name = this.filters().shelf;
    return name ? this.shelfIndex()?.shelves.find(s => s.shelf === name) ?? null : null;
  });
  /** Shelf picker: NEW, # and A–Z as a grid; racks and bins as a list with their sizes. */
  shelfLetters = computed(() => {
    const shelves = this.shelfIndex()?.shelves || [];
    const order = ['NEW', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    return order.map(name => shelves.find(s => s.shelf === name)).filter((s): s is ShelfInfo => !!s);
  });
  shelfRacks = computed(() => (this.shelfIndex()?.shelves || [])
    .filter(s => s.shelf.length > 1 && s.shelf !== 'NEW' && s.shelf !== 'Unknown')
    .sort((a, b) => b.count - a.count));
  shelfChip = computed(() => this.filters().shelf ? `Shelf: ${this.filters().shelf}` : 'Shelf');
  /** "Available now", or "Available at 1:39 PM" while the desk isn't scanning (that's all it can know). */
  availableChip = computed(() => {
    const since = deskDownSince();
    if (since && deskManual()) return 'Likely available';
    return since ? `Available at ${formatLibraryTime(since)}` : 'Available now';
  });
  hasHotGames = computed(() => currentOrNextConvention(this.now())?.hasHotGames ?? false);
  hasMore = computed(() => this.items().length < this.total());
  /** "10+" for the top choice (util/game-format.ts). */
  choiceText = playerChoiceText;
  playersChip = computed(() => {
    const { players: p, bestWith } = this.filters();
    return p ? (bestWith ? `Best with ${playerChoiceText(p)}` : playersFilterText(p)) : 'Players';
  });

  // ---------- BoardGameGeek filters and sorts (2026-12-15) ----------
  readonly bggData = inject(BggDataService);
  readonly weightOptions = WEIGHT_OPTIONS;
  readonly ratingOptions = RATING_OPTIONS;
  readonly minRatings = MIN_RATINGS;
  ratingChip = computed(() => { const r = this.filters().minRating; return r ? `Rated ${r}+` : 'Rating'; });
  /** How many library games each threshold keeps (only ratings from MIN_RATINGS people or more count). */
  ratingCounts = computed(() => {
    const all = this.bggData.all().filter(([, s]) => s.ratings >= MIN_RATINGS);
    return new Map(RATING_OPTIONS.map(r => [r, all.filter(([, s]) => s.rating >= r).length]));
  });
  readonly typeGroups = TYPE_GROUPS;
  weightChip = computed(() => { const w = this.filters().weight; return w ? WEIGHT_LABELS[w] : 'Weight'; });
  typeChip = computed(() => { const t = this.filters().tag; return t ? typeLabel(t, this.bggData.tagName(t)) : 'Type'; });
  /** The Type sheet's choices that exist in the downloaded data, with how many library games have each. */
  typeChoices = computed(() => {
    const counts = new Map<number, number>();
    for (const [, s] of this.bggData.all()) for (const t of s.tags) counts.set(t, (counts.get(t) || 0) + 1);
    return TYPE_GROUPS.map(g => ({ ...g, tags: g.tags.filter(t => counts.get(t.id)).map(t => ({ ...t, count: counts.get(t.id)! })) }));
  });
  /** Any BoardGameGeek filter or sort: the list is filtered and sorted on the phone (localMode). */
  /**
   * "For sale" (Dec 29, 2026): library games someone is selling at the flea market, while one is
   * current. A chip and a filter, not a line on every row: about 1 in 4 library games had a listing
   * at BGG.CON 2026, so a line on each would crowd the rows people use to find a game to play.
   */
  private flea = inject(FleaMarketService);
  private fleaLoad = this.flea.loadIfInSeason();
  fleaByBgg = computed(() => {
    const x = this.flea.exchange(), now = this.now(), out = new Map<number, { count: number; from: string }>();
    for (const [id, listings] of this.flea.byBgg()) { const f = saleSummary(listings, x, now); if (f) out.set(id, f); }
    return out;
  });
  /** The chip shows once the list has loaded with something on it. */
  fleaChipShown = computed(() => this.fleaByBgg().size > 0);
  /** The filter only counts while there's a flea market to show (a saved "on" from last season does nothing). */
  forSaleOn = computed(() => this.filters().forSale && this.fleaChipShown());
  forSaleCount = computed(() => {
    const sale = this.fleaByBgg(); let n = 0;
    for (const id of new Set(this.localSearch.all().map(g => g.bggId))) if (id && sale.has(id)) n++;
    return n;
  });
  bggActive = computed(() => {
    const f = this.filters();
    return !!(f.weight || f.tag || f.minRating || this.forSaleOn() || (f.bestWith && f.players) || f.sort === 'rating' || f.sort === 'rank');
  });
  /** Row line 4 for the BGG sorts: "BGG #12" or "68k ratings" (bggSortWhy). */
  bggWhy(bggId: number): string {
    return bggSortWhy(this.bggData.stats(bggId), this.filters().sort);
  }
  sortChip = computed(() => this.conMode() ? 'This con' : SORT_OPTIONS.find(o => o.value === this.filters().sort)?.chip || 'A–Z');

  /**
   * "Most played this con" (ConPopularComponent): shows the server's ranking for this
   * convention instead of a library search. Separate from filters().sort because it
   * isn't a Tabletop.Events sort order. Turned off when another sort is picked.
   */
  /**
   * Name searches answered on the phone (LocalSearchService, LocalResultsComponent).
   * Tabletop.Events' name search took 11-60 s on 2026-11-16 while single-game requests
   * stayed fast. Used for every sort except "Just returned" (needs live check-in times),
   * and only when the saved list has matches (otherwise the library search runs).
   */
  private localSearch = inject(LocalSearchService);
  /** Opening / adding a game whatever the network is doing (outage tests, 2026-12-16). */
  private lookup = inject(GameLookup);
  localMatches = computed(() => {
    const list = this.baseMatches();
    if (!this.forSaleOn()) return list;
    const sale = this.fleaByBgg();
    return list.filter(g => g.bggId && sale.has(g.bggId));
  });
  private baseMatches = computed(() => {
    const f = this.filters();
    if (f.query && !f.shelf) return this.localSearch.search(f.query);
    // BoardGameGeek filters / sorts: Tabletop.Events can't do them, so the whole saved list is used.
    if (!f.shelf && this.bggActive()) return this.localSearch.all();
    // No search typed and Tabletop.Events down (desk-down switch on, or the list failed to
    // load): show every saved game instead of "Couldn't reach the game library" (Nov 21).
    if (!f.query && !f.shelf && (deskManual() || this.loadError())) return this.localSearch.all();
    return [];
  });
  localMode = computed(() => !this.conMode() && this.localMatches().length > 0
    && (this.bggActive() || (this.filters().sort !== 'returned' && this.filters().sort !== 'newest')));

  /** "New in the library" (NewGamesService): the New chip = the Newest sort, grouped by week. */
  newGames = inject(NewGamesService);
  newMode = computed(() => !this.conMode() && this.filters().sort === 'newest');
  newChip = computed(() => {
    const n = this.newGames.count();
    return n ? `New · ${n > 99 ? '99+' : n}` : 'New';
  });
  /** Banner above the results while there are unseen new games and you're not already looking. */
  /** "Nov 14": when the banner's count starts (your last look, or a week back on a first visit). */
  newSince = computed(() => formatLibraryDate(this.newGames.seenAt()));
  readonly firstRun = inject(FirstRunService);
  /** The one-time row-icons tip: on the plain Library home, once the BGG numbers have loaded. */
  // One first-visit card at a time (checked 2026-12-29: a new phone on a con day got the prize card,
  // this tip, the news banner and the tab toast all at once). The tip waits for the prize card.
  rowTip = computed(() => !this.prizeAsk() && !this.firstRun.seen('rowTip') && !this.filters().query && !this.filters().shelf && this.bggData.ready());
  newBanner = computed(() => !this.newMode() && !this.filters().query && !this.filters().shelf && this.newGames.count() > 0);

  toggleNew(): void {
    this.setSort(this.newMode() ? 'name' : 'newest');
  }

  conCheckouts = inject(ConCheckoutsService);
  /**
   * Top 100 by con (designed Dec 14–15, built Dec 16, 2026): 'live' = this con's ranking during
   * a con (ConCheckoutsService), a con id = that finished con's saved top 100 (ConTopService),
   * null = the normal Library. Shown inside the Library tab, so its chips, game sheet and +
   * work as everywhere else. Replaces the old "Most played this con" sort option.
   */
  topCon = signal<string | null>(null);
  conMode = computed(() => this.topCon() !== null);
  conTop = inject(ConTopService);
  /** The open saved con's file (null for the live ranking, or while it loads). */
  private topFile = toSignal(toObservable(this.topCon).pipe(
    switchMap(id => id && id !== 'live' ? this.conTop.load(id) : of(null))), { initialValue: null });
  /** Rows for a finished con; null = the live ranking. */
  topGames = computed(() => this.topCon() === 'live' ? null : this.topFile()?.games ?? null);
  topLoading = computed(() => !!this.topCon() && this.topCon() !== 'live' && !this.topFile());
  /** The Con ▾ choices, newest first: this con (live) during a con, then every saved con. */
  topChoices = computed(() => {
    const live = this.conCheckouts.available();
    const liveName = this.conCheckouts.conName();
    const saved = this.conTop.cons().filter(c => !(live && c.conName === liveName));
    return [
      ...(live ? [{ id: 'live', name: `This con (live)`, sub: `${liveName} · updates every 10 minutes` }] : []),
      ...saved.map(c => ({ id: c.conId, name: c.conName, sub: `${conDatesText(c.conId, c.countingSince)} · #1 ${c.top?.name ?? ''}` })),
    ];
  });
  topName = computed(() => this.topChoices().find(c => c.id === this.topCon())?.name ?? '');
  /** "Nov 18–22, 2026 · 2,576 checkouts" under the Con ▾ field. */
  topSub = computed(() => {
    const id = this.topCon();
    if (id === 'live') return `${this.conCheckouts.conName() ?? ''} · live, updates every 10 minutes`;
    const f = this.topFile();
    return f ? `${conDatesText(f.conId, f.countingSince)} · ${f.totalCheckouts.toLocaleString('en-US')} checkouts` : '';
  });
  /**
   * Library home between cons: one row, "Top 100 by con · BGG.CON 2026 · #1 …". During a con the
   * live "Most played this con" card takes its place (its "See all" opens the live list).
   */
  topRow = computed(() => {
    const latest = this.conTop.latest();
    // Not while "Popular right now" is on the home (ConNowService): one way in at a time.
    return latest && !this.conCheckouts.available() && !this.conNow.live() ? latest : null;
  });
  openTop(id: string, view: 'now' | 'top' = 'top'): void {
    // Everything that changes goes inside one step: the slide runs it a moment later, so anything
    // set after openTop() would be overwritten (bug found in the motion check, Dec 27).
    const apply = () => {
      this.sheet.set(null);
      this.topCon.set(id);
      this.popularView.set(view);
      if (view === 'now') this.nowHour.set(null);
      pageScrollTo(0);
    };
    // Already on the Popular page (picking another con): just switch, no slide.
    if (this.topCon()) { apply(); return; }
    this.homeScroll = pageScrollTop(); // for Back
    // Slides in from the right on iPhone (a page you go into; Back slides it out).
    drill('in', this.appRef, apply);
  }

  /**
   * Popular page (was "Top 100 by con"; renamed Dec 24, 2026, owner's OK): Right now | Top 100.
   * Right now (ConNowService) shows only while a con's library is open and the server is updating
   * it; between cons the page is Top 100 alone. nowHour = a saved hour's start (null = the live
   * last 60 minutes). Plan: README, Features to build → Popular page.
   */
  conNow = inject(ConNowService);
  popularView = signal<'now' | 'top'>('top');
  nowHour = signal<number | null>(null);
  showNow = computed(() => this.conMode() && this.conNow.live() && this.popularView() === 'now');
  nowGames = computed<NowGame[]>(() => {
    const h = this.nowHour();
    return h === null ? this.conNow.games() : this.conNow.hours().find(x => x.hourStart === h)?.games ?? [];
  });
  nowHourName = computed(() => { const h = this.nowHour(); return h === null ? 'Last 60 minutes' : hourLabel(h); });
  hourLabel = hourLabel;
  /** "Library: Busy · 52 checkouts this hour" (words, not just a color). */
  nowStatus = computed(() => {
    const level = this.conNow.busyLevel();
    if (!level) return '';
    const n = this.conNow.checkoutsThisHour();
    return `Library: ${level} · ${n.toLocaleString('en-US')} ${n === 1 ? 'checkout' : 'checkouts'} this hour`;
  });
  /** "52 checkouts this hour" (the status line's middle, after the Busy / Normal / Quiet label). */
  nowCount = computed(() => { const n = this.conNow.checkoutsThisHour(); return `${n.toLocaleString('en-US')} ${n === 1 ? 'checkout' : 'checkouts'} this hour`; });
  pct(out: number, total: number): number { return total ? Math.round(100 * out / total) : 0; }
  /** "Updated 2 min ago". */
  nowUpdated = computed(() => {
    const at = this.conNow.updatedAt();
    if (!at) return '';
    const min = Math.max(0, Math.round((this.now() - at) / 60_000));
    return min < 1 ? 'Updated just now' : `Updated ${min} min ago`;
  });
  openPopularNow(): void {
    this.openTop('live', 'now');
  }
  setPopularView(view: 'now' | 'top'): void {
    this.popularView.set(view);
    if (view === 'top' && this.topCon() !== 'live' && this.conCheckouts.available()) this.topCon.set('live');
    pageScrollTo(0);
  }
  openHours(): void {
    this.conNow.loadHours();
    this.sheet.set('hour');
  }
  /** An hour was picked from Hour ▾ (so going back to "This hour" crossfades too; Motion 20). */
  hourPicked = signal(false);
  pickHour(start: number | null): void {
    this.hourPicked.set(true);
    this.nowHour.set(start);
    this.sheet.set(null);
    pageScrollTo(0);
  }
  /** Where the Library list was scrolled when the Popular page opened. */
  private homeScroll = 0;
  closeTop(): void {
    const top = this.homeScroll; this.homeScroll = 0;
    drill('back', this.appRef, () => {
      this.topCon.set(null);
      this.search();
    }, () => pageScrollTo(top)); // before the slide, so the list doesn't jump after it
  }
  // The ranking's own con first: after BGG.CON ends the next con is BGG.Spring, but the list
  // still showing is BGG.CON's.
  conName = computed(() => this.conCheckouts.conName() || currentOrNextConvention(this.now())?.name || 'this convention');

  /** The live card's "See all": the Top 100 page on this con's live ranking. */
  setConSort(): void {
    this.openTop('live');
  }
  playTimeChip = computed(() => {
    const t = this.filters().playTime;
    return t ? PLAY_TIME_LABELS[t] : 'Play time';
  });
  hasFilters = computed(() => {
    const f = this.filters();
    return !!(f.shelf || f.query || f.availableOnly || f.players || f.playTime || f.weight || f.tag || f.minRating || this.forSaleOn());
  });

  /** Row view-models, so the template doesn't recompute text for every row on every change check. */
  rows = computed(() => {
    const now = this.now();
    const ids = this.listGameIds();
    const busy = this.busyIds();
    const list = this.currentList()?.name;
    const returnedMode = this.filters().sort === 'returned';
    const newestMode = this.filters().sort === 'newest';
    const tagSince = this.newGames.tagSince();
    // New view: copies of one game show once ("· 2 copies"), like the mockup.
    const copies = new Map<string, number>();
    let items = this.items();
    if (newestMode) {
      for (const item of items) { const k = (item.name || '').trim().toLowerCase(); copies.set(k, (copies.get(k) || 0) + 1); }
      const shown = new Set<string>();
      items = items.filter(item => { const k = (item.name || '').trim().toLowerCase(); if (shown.has(k)) return false; shown.add(k); return true; });
    }
    // A–Z / Z–A / Available first (walkthrough 2026-12-29, option B): one row per game, "1 of 3" after
    // the shelf, instead of one row per copy. The row shows (and opens) a copy on the shelf if any.
    // Not for Just returned (each return is news), Most played (counts are per copy) or New (above).
    // With "Available now" the checked-out copies aren't loaded, so the total comes from the saved list.
    const grouped = !newestMode && !returnedMode && this.filters().sort !== 'popular';
    const copyStates = new Map<string, (boolean | undefined)[]>();
    if (grouped) {
      const best = new Map<string, BggItem>();
      for (const item of items) {
        const k = copyKey(item.name);
        const free = !item.is_checked_out;
        const st = copyStates.get(k); if (st) st.push(free); else copyStates.set(k, [free]);
        const cur = best.get(k);
        if (!cur || (free && cur.is_checked_out)) best.set(k, item);
      }
      const kept = new Set(best.values());
      items = items.filter(item => kept.has(item));
      // Copies not loaded yet still count toward the total, from the saved game list. Before, a
      // 4-copy game read "2 of 2" under Available first, whose checked-out copies load at the very end
      // (same bug family as Drillers on My Lists, Dec 29 2026). With "Available now" or Available
      // first, a copy that isn't loaded is out (every copy on the shelf comes before it); in other
      // sorts it's just on the next page, so it stays unknown ("4 copies") until that page loads.
      const missingIsOut = this.filters().availableOnly || this.filters().sort === 'availability';
      for (const [k, st] of copyStates) {
        const total = this.localSearch.copiesNamed(items.find(i => copyKey(i.name) === k)?.name || '');
        while (st.length < total) st.push(missingIsOut ? false : undefined);
      }
    }
    return items.map(item => ({
      item,
      isNew: returnedMode && isNewArrival(item),
      status: !returnedMode ? statusText(item, now) : isNewArrival(item) ? 'New arrival' : returnedText(item, now),
      out: !!item.is_checked_out,
      shelf: shelfText(item),
      /** "1 of 3" when the game has several copies (grouped sorts only). */
      copies: grouped ? copiesText(copyStates.get(copyKey(item.name)) || []) : '',
      players: playersText(item),
      minutes: minutesText(item),
      /** Also on the Hot Games tables (tag on the row). */
      hot: isHotGame(item.name, now),
      inList: ids.has(item.id),
      busy: busy.has(item.id),
      addLabel: ids.has(item.id) ? `Remove ${item.name} from ${list}` : `Add ${item.name} to ${list || 'a list'}`,
      /** New view only: "Added Wed · 2 copies", the NEW tag, and its week (rowGroups). */
      /** Most played (all time) only: this copy's checkouts across every con (asked 2026-12-12). */
      checkouts: this.filters().sort === 'popular' ? checkoutsText(item.checkout_count) : '',
      added: newestMode ? addedText(item, now, copies.get((item.name || '').trim().toLowerCase()) || 1) : '',
      newTag: newestMode && (parseTteDate(item.date_created)?.getTime() || 0) > tagSince,
      week: newestMode ? weekLabel(parseTteDate(item.date_created)?.getTime() || 0, now) : '',
    }));
  });

  /**
   * Rows split into headed groups for the Just returned sort: new arrivals
   * first (the new games people are after), then real returns. Other sorts
   * are a single unheaded group. Only loaded results can be split, since
   * Tabletop.Events sorts by one field.
   */
  rowGroups = computed(() => {
    const rows = this.rows();
    if (this.filters().sort === 'newest') {
      // Grouped by the week they were added ("This week", "Last week", "Nov 10–16").
      const groups: { title: string; note: string; rows: typeof rows }[] = [];
      for (const row of rows) {
        const last = groups[groups.length - 1];
        if (last && last.title === row.week) last.rows.push(row);
        else groups.push({ title: row.week, note: '', rows: [row] });
      }
      return groups;
    }
    if (this.filters().sort !== 'returned') {
      return [{ title: '', note: '', rows }];
    }
    return [
      { title: 'New to the library', note: 'Just added by library staff, not returned by a player.', rows: rows.filter(r => r.isNew) },
      { title: 'Checked back in · newest first', note: '', rows: rows.filter(r => !r.isNew) },
    ].filter(group => group.rows.length);
  });

  /**
   * The first games in Tabletop.Events' A–Z order, from the saved list. The saved list itself
   * ignores punctuation ("¡Adiós Calavera!" under A), but Tabletop.Events puts names starting
   * with punctuation first ("-60°", "¡Adiós…", "…and then…"); a plain case-insensitive compare
   * matches it (checked against the live list). Picked in one pass (firstInTteOrder), not by
   * sorting all 9,106 names.
   */
  private savedByTteOrder = computed(() => firstInTteOrder(this.localSearch.all(), PREVIEW_ROWS));

  /**
   * True one task after the saved list is ready, so the preview rows render in their own step
   * instead of the same one that processes the 9,106-game list. Together they blocked a slow
   * phone for ~220 ms (Lighthouse blocking time 50 → 280–320 ms in an A/B test, Dec 16 2026).
   */
  private previewReady = signal(false);
  private previewReadyWhenSaved = effect(() => {
    if (this.localSearch.ready() && !untracked(this.previewReady)) setTimeout(() => this.previewReady.set(true));
  });

  /**
   * The top of the first page drawn from the phone's saved list while Tabletop.Events answers
   * (speed audit 2026-12-16). Measured on the live site: the saved list is ready at ~0.45 s, but
   * Tabletop.Events took 1.4 s for the first 12 games A–Z (much longer on con Wi-Fi), and the
   * covers couldn't start loading until then. Names, covers, shelves, players and times are all
   * in the saved list; only Available / Out is live, so that pill shimmers until it comes.
   *
   * Only for A–Z (the sort the app opens on) with no search or filters: savedByTteOrder matches
   * Tabletop.Events exactly there (checked: same 9,106 games, first 100 in the same order), so
   * the live rows replace these without anything on screen moving. Not Z–A: its end of the list
   * is Chinese, Japanese and Korean titles, which Tabletop.Events orders differently. Filters
   * like Players use Tabletop.Events' own rules (preferred_players), which the phone can't copy.
   * PREVIEW_ROWS (6) fill a tall phone's screen; the rest of the page arrives with the live rows.
   */
  previewRows = computed(() => {
    if (!this.previewReady() || !this.loading() || this.items().length || this.localMode() || this.conMode()) return [];
    const f = this.filters();
    if (f.query || f.shelf || f.availableOnly || f.players || f.playTime || this.bggActive()) return [];
    if (f.sort !== 'name') return [];
    const page = this.savedByTteOrder();
    const ids = this.listGameIds();
    const busy = this.busyIds();
    const list = this.currentList()?.name;
    const now = this.now();
    return page.map(g => {
      const item = itemFromSaved(g);
      return {
        item,
        shelf: shelfText(item),
        players: playersText(item),
        minutes: minutesText(item),
        hot: isHotGame(item.name, now),
        inList: ids.has(item.id),
        busy: busy.has(item.id),
        addLabel: ids.has(item.id) ? `Remove ${item.name} from ${list}` : `Add ${item.name} to ${list || 'a list'}`,
      };
    });
  });

  /**
   * Recently viewed games, shown above the results while the search box is
   * empty. Uses the last known details instantly and marks each "Checking…"
   * until its fresh status arrives (see checkRecent).
   */
  /**
   * Motion 46 (Dec 28): the game you open moves to the top of Recently viewed with a glide when you
   * close its pop-up (phone), instead of being there already when you come back. While the pop-up
   * is open the list keeps its order (recentFrozen: the ids before opening). iPad, where the list
   * stays visible beside the details: the glide plays right away.
   */
  private recentFrozen = signal<string[] | null>(null);
  readonly vtName = vtName;
  recentRows = computed(() => {
    if (this.filters().query) return [];
    const now = this.now();
    const checked = this.recentChecked();
    const stale = this.recentStale();
    const frozen = this.recentFrozen();
    let games = this.recent.games();
    if (frozen) {
      const at = new Map(frozen.map((id, i) => [id, i]));
      games = games.filter(g => at.has(g.item.id)).sort((a, b) => at.get(a.item.id)! - at.get(b.item.id)!);
    }
    return games.map(({ item, viewedAt }) => {
      const ago = now - viewedAt;
      return {
        item,
        checking: !checked.has(item.id) && !stale.has(item.id),
        stale: !checked.has(item.id) && stale.has(item.id),
        status: statusText(item, now),
        out: !!item.is_checked_out,
        hot: isHotGame(item.name, now),
        shelf: shelfText(item),
        when: ago < 60_000 ? 'just now' : `${shortDuration(ago)} ago`,
      };
    });
  });

  /** BGG.CON Hot Games matching the search; shown as cards above the results. */
  hotMatches = computed(() => matchHotGames(this.filters().query, this.now()));
  /** "Show Hot Games on the map" on the Hot Games search card. */
  hotGamesMap = computed(() => this.hotMatches().length ? this.map.hotGamesRequest() : null);

  ngOnInit(): void {
    this.newGames.refresh();
    this.requests.pipe(
      switchMap(({ page, append }) => {
        this.loadError.set(false);
        const f = this.filters();
        // "Load more" uses the page fetched ahead when it matches this search (usually already
        // here, so the rows appear at once); a new search drops it.
        const ready = append ? this.takeAhead(f, page) : (this.dropAhead(), undefined);
        // Set even when it's ready: a page already here arrives at once and clears it, and one
        // still on its way keeps "Load more" from asking for the same page twice.
        (append ? this.loadingMore : this.loading).set(true);
        return (ready ?? this.fetchPage(f, page)).pipe(map(r => ({ ...r, page, append, f })));
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({ data, page, append, error, f }) => {
      this.loading.set(false);
      this.loadingMore.set(false);
      if (error || !data) {
        console.error('Failed to load library games', error);
        if (append) {
          // During a "too busy" pause (NetworkHealth.busy) the connection is fine: say what's going on.
          this.toast.error(this.health.paused()
            ? `Tabletop.Events is busy. More games after ${formatLibraryTime(this.health.busyUntil())}.`
            : "Couldn't load more games. Check your connection.");
        } else {
          this.loadError.set(true);
          this.items.set([]);
        }
        return;
      }
      const newItems = data.result?.items || [];
      this.page = page;
      this.total.set(Number(data.result?.paging?.total_items) || 0);
      this.items.set(append ? [...this.items(), ...newItems] : newItems);
      // Start on the next page now, while people look at this one (2026-12-28: each page takes
      // ~1.3 s from Tabletop.Events, and waiting at the end of every 12 rows felt slow).
      if (this.hasMore()) this.fetchAhead(f, page + 1);
      // The "Load more" spot may still be near the screen after the new rows (a fast scroll):
      // ask again once they're drawn, so the next page follows without waiting for a scroll.
      afterNextRender(() => this.moreSpot()?.recheck(), { injector: this.injector });
    });

    // Signed-in user's lists. switchMap drops the previous user's listeners on
    // sign-in/out; takeUntilDestroyed closes them when the page is left.
    this.userService.checkAuth().pipe(
      switchMap((user) => {
        this.signedIn.set(!!user);
        this.uid.set(user?.uid);
        if (!user) {
          this.lists.set([]);
          this.setCurrentList(undefined);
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
      this.listsLoaded.set(true);
      this.setCurrentList(this.userService.getCurrentGameList());
    });

    // Live ids of the games in the current list (for the +/check buttons).
    this.currentListId$.pipe(
      switchMap(id => id ? this.gameService.watchGameList(id).pipe(catchError(() => of(undefined))) : of(undefined)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(list => {
      this.savedListIds.set(new Set((list?.gameList || []).map(g => g.id!).filter(Boolean)));
    });

    if (this.items().length === 0) {
      this.search();
    } else {
      // Coming back from another tab: show the saved results where they were.
      setTimeout(() => pageScrollTo(this.saved.scrollY));
    }
    this.checkRecent();
    this.openSharedGame();
    // Small file (shelf names and sizes); the shelf picker needs it.
    this.shelfService.index().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(index => this.shelfIndex.set(index));
  }

  /**
   * Re-checks the status of recently viewed games (one small request each,
   * at most 8). Skipped if done in the last minute, so switching tabs back and
   * forth doesn't repeat it.
   */
  private checkRecent(): void {
    const games = this.recent.games();
    if (!games.length || Date.now() - this.recentCheckedAt < 60_000) return;
    this.recentCheckedAt = Date.now();
    from(games.map(g => g.item.id)).pipe(
      mergeMap(id => this.bggService.getBggGameInfo(id).pipe(
        map(response => ({ id, response })), catchError(() => of({ id, response: null }))), 4),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({ id, response }) => {
      const item = response?.result as BggItem | undefined;
      if (item?.id) {
        this.recent.refresh(item);
        this.recentChecked.update(ids => new Set(ids).add(item.id));
        this.recentStale.update(ids => { const next = new Set(ids); next.delete(item.id); return next; });
      } else {
        // Offline or failed: stop saying "Checking…"; the row shows its last known status, marked
        // as not confirmed (offline test, 2026-12-16). The next check (a minute later) retries.
        this.recentStale.update(ids => new Set(ids).add(id));
      }
    });
  }

  /**
   * A link shared from a game's details ends in ?game=<id>; open that game's
   * details, then drop the parameter so a reload doesn't reopen it.
   *
   * Also how a "game is back" notification opens its game (2026-11-18): tapping it sends the
   * app to library/home?game=<id>. Watched live, not just once at startup, because when the
   * app is already on the Library tab, a new ?game= doesn't create this page again.
   */
  private openSharedGame(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      // ?type=<id>: a category / mechanic tapped in a game's details shows the library's games of that type.
      const type = Number(params.get('type'));
      if (type) {
        this.router.navigate([], { queryParams: { type: null }, queryParamsHandling: 'merge', replaceUrl: true });
        this.sheet.set(null);
        this.filters.update(f => ({ ...f, query: '', shelf: null, tag: type, sort: f.sort === 'returned' ? 'name' : f.sort }));
        this.topCon.set(null);
        this.search();
        return;
      }
      const id = params.get('game');
      if (!id) return;
      this.router.navigate([], { queryParams: { game: null }, queryParamsHandling: 'merge', replaceUrl: true });
      // Offline or Tabletop.Events down: opens from what the phone has (GameLookup; offline audit and
      // outage tests, 2026-12-16). Before, a "game is back" notification tapped without signal only
      // said "Couldn't open that game".
      this.lookup.get(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(found => {
        if (found) this.openDetails(found);
        else this.toast.error("Couldn't open that game. It opens once you have a signal again.");
      });
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.clock);
    this.dropAhead();
    clearTimeout(this.debounceTimer);
    Object.assign(this.saved, {
      filters: this.filters(), items: this.items(), page: this.page, total: this.total(), scrollY: pageScrollTop(),
    });
  }

  private setCurrentList(list: UserGameListRef | undefined): void {
    this.currentList.set(list);
    if (this.currentListId$.value !== list?.id) {
      this.currentListId$.next(list?.id);
    }
  }

  // ---------- Search and filters ----------

  search(): void {
    clearTimeout(this.debounceTimer);
    pageScrollTo(0);
    // Browsing a shelf filters on the phone (ShelfListComponent), so there's nothing to ask
    // Tabletop.Events; the normal results reload when the shelf is cleared.
    if (this.filters().shelf) return;
    // Searching by name is answered on the phone (localMode): no slow name search on
    // Tabletop.Events. It's only asked when the saved list has no match.
    if (this.localMode()) { this.loading.set(false); return; }
    this.requests.next({ page: 1, append: false });
  }

  /** Picking a shelf (or null for the whole library again). */
  setShelf(shelf: string | null): void {
    this.sheet.set(null);
    if (shelf === this.filters().shelf) return;
    this.filters.update(f => ({ ...f, shelf }));
    pageScrollTo(0);
    // Back to the whole library: reload its results with the current search and filters.
    if (!shelf) this.search();
  }

  /** One page from Tabletop.Events for these filters. Errors come back as a value so one failure doesn't end the stream. */
  private fetchPage(f: Filters, page: number): Observable<PageResult> {
    const search: LibrarySearch = {
      query: f.query, page, pageSize: PAGE_SIZE, availableOnly: f.availableOnly,
      players: f.players, playTime: f.playTime, sort: f.sort,
    };
    return this.bggService.searchLibrary(search).pipe(
      map(data => ({ data, error: null as unknown })),
      catchError(error => of({ data: null, error })),
    );
  }

  /**
   * The next page, fetched in the background as soon as the current one shows (2026-12-28), so
   * scrolling to the end of the list adds rows at once instead of waiting ~1.3 s each time. Only
   * one page ahead: Tabletop.Events gets at most one extra request per browse, never a burst.
   */
  private ahead?: { key: string; page: number; at: number; result$: Observable<PageResult>; warm: Subscription };

  private fetchAhead(f: Filters, page: number): void {
    this.dropAhead();
    // shareReplay keeps the answer for when "Load more" asks; refCount cancels the request if
    // the page ahead is dropped (a new search) before anyone used it.
    const result$ = this.fetchPage(f, page).pipe(shareReplay({ bufferSize: 1, refCount: true }));
    this.ahead = { key: aheadKey(f), page, at: Date.now(), result$, warm: result$.subscribe() };
  }

  /** The page fetched ahead, if it's this search's next page and fresh enough to trust its Available / Out. */
  private takeAhead(f: Filters, page: number): Observable<PageResult> | undefined {
    const a = this.ahead;
    const usable = a && a.key === aheadKey(f) && a.page === page && Date.now() - a.at < AHEAD_MAX_AGE_MS;
    if (!usable) { this.dropAhead(); return undefined; }
    this.ahead = undefined;
    // Its warm-up subscription stays until the request finishes, so handing it over never restarts it.
    return a.result$;
  }

  private dropAhead(): void {
    this.ahead?.warm.unsubscribe();
    this.ahead = undefined;
  }

  loadMore(): void {
    // Also called automatically when the end of the list scrolls into view. Skipped while a new
    // search is loading: switchMap would cancel that search in favour of page 2 of the old one.
    if (!this.loadingMore() && !this.loading() && this.hasMore()) {
      this.requests.next({ page: this.page + 1, append: true });
    }
  }

  onQuery(value: string): void {
    const query = value.trim();
    if (query === this.filters().query) {
      return; // e.g. only a trailing space was typed
    }
    this.filters.update(f => ({ ...f, query }));
    // Waits for a pause in typing so every letter doesn't send a request.
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.search(), SEARCH_DEBOUNCE_MS);
  }

  /** The X in the search field: words fade out, then clear (research build 7). */
  clearSearchFade(input: HTMLInputElement): void { fadeClear(input, () => this.clearQuery(input)); }

  clearQuery(input: HTMLInputElement): void {
    input.value = '';
    this.filters.update(f => ({ ...f, query: '' }));
    this.search();
    this.checkRecent();
    input.focus();
  }

  toggleAvailable(): void {
    this.filters.update(f => ({ ...f, availableOnly: !f.availableOnly }));
    this.search();
  }

  setPlayers(players: number | null): void {
    this.filters.update(f => ({ ...f, players }));
    this.sheet.set(null);
    this.search();
  }

  setPlayTime(playTime: PlayTimeFilter | null): void {
    this.filters.update(f => ({ ...f, playTime }));
    this.sheet.set(null);
    this.search();
  }

  setWeight(weight: WeightBand | null): void {
    this.sheet.set(null);
    this.setBggFilter({ weight });
  }

  setMinRating(minRating: number | null): void {
    this.sheet.set(null);
    this.setBggFilter({ minRating });
  }

  toggleForSale(): void {
    this.setBggFilter({ forSale: !this.filters().forSale });
  }

  setTag(tag: number | null): void {
    this.sheet.set(null);
    this.setBggFilter({ tag });
  }

  /** "Best with" in the Players sheet: stays open so the count can be picked next. */
  toggleBestWith(): void {
    this.setBggFilter({ bestWith: !this.filters().bestWith });
  }

  private setBggFilter(change: Partial<Filters>): void {
    // "Just returned" needs live check-in times, which the phone's list doesn't have: A–Z instead.
    this.filters.update(f => ({ ...f, ...change, sort: f.sort === 'returned' ? 'name' : f.sort }));
    this.topCon.set(null);
    this.search();
  }

  setSort(sort: LibrarySort): void {
    this.sheet.set(null);
    if (this.conMode()) {
      this.topCon.set(null);
      // Back to library results: run the search even if the sort itself didn't change.
      if (sort === this.filters().sort) { this.search(); return; }
    }
    if (sort === 'newest') this.newGames.markSeen();
    if (sort !== this.filters().sort) {
      this.filters.update(f => ({ ...f, sort }));
      this.search();
    }
  }

  clearAll(input: HTMLInputElement): void {
    input.value = '';
    this.filters.set({ ...DEFAULT_FILTERS, sort: this.filters().sort });
    this.search();
  }

  // ---------- Details and lists ----------

  openDetails(item: BggItem): void {
    this.selected.set(item);
    // Wide iPad window: details go in the pane beside the list instead of a pop-up.
    if (this.twoPane()) this.paneOpen.set(true);
    else this.sheet.set('details');
    if (this.twoPane()) animateListChange(this.appRef, () => this.recent.add(item));
    else {
      if (!this.recentFrozen()) this.recentFrozen.set(this.recent.games().map(g => g.item.id));
      this.recent.add(item);
    }
    // Just opened, so its details are current: no "Checking…" for it.
    this.recentChecked.update(ids => new Set(ids).add(item.id));
  }

  /**
   * A tap on a preview row (previewRows) before the live page arrives: opens or adds the game
   * with its live record (GameLookup: live within 4 s, else what the phone has), so the pop-up
   * shows the real status when it can.
   */
  openPreview(item: BggItem): void { this.withLive(item, live => this.openDetails(live)); }
  togglePreview(item: BggItem): void { this.withLive(item, live => this.toggleGame(live)); }

  private withLive(item: BggItem, then: (live: BggItem) => void): void {
    this.setBusy(item.id, true);
    this.lookup.get(item.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(found => {
      this.setBusy(item.id, false);
      then(found ?? item);
    });
  }

  isInList(item: BggItem): boolean {
    return this.listGameIds().has(item.id);
  }

  /** The + / check button and the details sheet's main button. */
  showControls(input: HTMLInputElement): void {
    revealControls(input);
  }

  toggleGame(item: BggItem): void {
    if (!this.signedIn()) {
      this.sheet.set(null);
      this.toast.show({
        text: 'Sign in to save games to a list',
        actionLabel: 'Sign in',
        action: () => this.router.navigate(['/login'], { queryParams: { redirectUrl: '/library/home' } }),
      });
      return;
    }
    const list = this.currentList();
    if (!list) {
      this.pendingAdd = item;
      this.sheet.set('lists');
      return;
    }
    if (this.isInList(item)) {
      this.removeGame(item, list, true);
    } else {
      this.addGame(item, list, true);
    }
  }

  private setBusy(id: string, busy: boolean): void {
    this.busyIds.update(ids => {
      const next = new Set(ids);
      if (busy) next.add(id); else next.delete(id);
      return next;
    });
  }

  private addGame(item: BggItem, list: UserGameListRef, offerUndo: boolean): void {
    this.setBusy(item.id, true);
    this.gameService.addGameToList(list.id, { bgg_id: item.bgg_id, name: item.name, photo: item.bgg_icon_uri, id: item.id })
      .then(() => {
        this.savedListIds.update(ids => new Set(ids).add(item.id));
        if (offerUndo) {
          this.toast.show({ text: `Added ${item.name} to ${list.name}`, actionLabel: 'Undo', action: () => this.removeGame(item, list, false) });
        }
      })
      .catch(err => {
        console.error('Failed to add game to list', err);
        // Adding uses a Firestore transaction, which needs a connection.
        this.toast.error(navigator.onLine ? "Couldn't add the game. Try again." : "You're offline. Adding games needs a connection.");
      })
      .finally(() => this.setBusy(item.id, false));
  }

  private removeGame(item: BggItem, list: UserGameListRef, offerUndo: boolean): void {
    this.setBusy(item.id, true);
    // The saved entry may be another copy of this game (or two copies): remove whichever are saved.
    const saved = this.savedListIds();
    const ids = [item.id, ...this.localSearch.copiesByName(item.name).map(c => c.id)].filter((id, i, a) => saved.has(id) && a.indexOf(id) === i);
    this.gameService.removeGamesFromList(list.id, ids.length ? ids : [item.id])
      .then(() => {
        this.savedListIds.update(cur => {
          const next = new Set(cur);
          for (const id of ids) next.delete(id);
          return next;
        });
        if (offerUndo) {
          this.toast.show({ text: `Removed ${item.name} from ${list.name}`, actionLabel: 'Undo', action: () => this.addGame(item, list, false) });
        }
      })
      .catch(err => {
        console.error('Failed to remove game from list', err);
        this.toast.error(navigator.onLine ? "Couldn't remove the game. Try again." : "You're offline. Removing games needs a connection.");
      })
      .finally(() => this.setBusy(item.id, false));
  }

  pickList(list: UserGameListRef): void {
    this.userService.setCurrentGameList(list);
    this.setCurrentList(list);
    this.sheet.set(null);
    if (this.pendingAdd) {
      const item = this.pendingAdd;
      this.pendingAdd = null;
      this.addGame(item, list, true);
    } else {
      this.toast.show({ text: `New games go to ${list.name}` });
    }
  }

  createList(name: string): void {
    this.gameService.createGameList(name)
      .then(id => this.pickList({ id, name, owner: this.uid() }))
      .catch(err => {
        console.error('Failed to create list', err);
        // Offline: say so (signed-in outage tests, 2026-12-16).
        this.toast.error(navigator.onLine ? "Couldn't create the list. Try again." : "You're offline. Creating a list needs a connection.");
      });
  }

  toggleWatch(item: BggItem): void {
    this.watch.toggle({ id: item.id, name: item.name, shelf: shelfText(item) });
  }

  /**
   * Motion 49 (Dec 28): "Clear" on Recently viewed: the rows, its heading and the band below fade
   * and close up (220 ms), then the list is cleared, instead of everything vanishing at once.
   */
  clearRecent(event?: Event): void {
    const head = (event?.target as Element | null)?.closest('.bl-section-head') as HTMLElement | null;
    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!head?.animate || reduce || this.clearingRecent) { this.recent.clear(); return; }
    this.clearingRecent = true;
    // The heading, its rows, the grey band and the "All games" heading that goes with it.
    const els: HTMLElement[] = [head];
    for (let el = head.nextElementSibling as HTMLElement | null; el; el = el.nextElementSibling as HTMLElement | null) {
      if (el.matches('.bl-row-compact, .bl-section-gap')) els.push(el);
      else { if (el.matches('h2.bl-section')) els.push(el); break; }
    }
    for (const el of els) {
      el.animate([
        { height: el.offsetHeight + 'px', opacity: 1, overflow: 'hidden' },
        { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderBottomWidth: '0px', overflow: 'hidden' },
      ], { duration: 220, easing: 'cubic-bezier(.22, .9, .3, 1)', fill: 'forwards' });
    }
    setTimeout(() => { this.clearingRecent = false; this.recent.clear(); }, 220);
  }
  private clearingRecent = false;

  closeSheet(): void {
    this.pendingAdd = null;
    this.sheet.set(null);
    // Recently viewed glides to its new order (Motion 46) once the pop-up has finished closing:
    // starting it during the close blended the header with the rows (Dec 29).
    if (this.recentFrozen()) setTimeout(() => { if (!this.sheet() && this.recentFrozen()) void animateListChange(this.appRef, () => this.recentFrozen.set(null)); }, 380);
  }
}

/** Central-time midnight of the Monday starting the week that holds `ms`. */
function weekStart(ms: number): number {
  const d = new Date(new Date(ms).toLocaleString('en-US', { timeZone: 'America/Chicago' }));
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** "This week", "Last week" or "Nov 10–16" for the New view's groups. */
export function weekLabel(addedMs: number, now: number): string {
  if (!addedMs) return 'Earlier';
  const start = weekStart(addedMs), thisWeek = weekStart(now);
  const weeks = Math.round((thisWeek - start) / (7 * 24 * 3600 * 1000));
  if (weeks <= 0) return 'This week';
  if (weeks === 1) return 'Last week';
  const a = new Date(start), b = new Date(start + 6 * 24 * 3600 * 1000);
  const month = (d: Date) => d.toLocaleDateString('en-US', { month: 'short' });
  return a.getMonth() === b.getMonth()
    ? `${month(a)} ${a.getDate()}–${b.getDate()}`
    : `${month(a)} ${a.getDate()} – ${month(b)} ${b.getDate()}`;
}

/**
 * The first `count` games in Tabletop.Events' A–Z order (punctuation first, case and accents
 * ignored), without sorting the whole list: one pass keeping the best `count` so far. Games with
 * the same name keep their saved-list order.
 */
export function firstInTteOrder(games: SearchGame[], count: number): SearchGame[] {
  const collator = new Intl.Collator('en', { sensitivity: 'base' });
  const top: SearchGame[] = [];
  for (const g of games) {
    if (top.length === count && collator.compare(g.name, top[count - 1].name) >= 0) continue;
    let i = top.length;
    while (i > 0 && collator.compare(g.name, top[i - 1].name) < 0) i--;
    top.splice(i, 0, g);
    if (top.length > count) top.pop();
  }
  return top;
}

/** "Added Wed · 2 copies" (this week) or "Added Nov 3". */
export function addedText(item: Pick<BggItem, 'date_created'>, now: number, copies: number): string {
  const ms = parseTteDate(item.date_created)?.getTime();
  if (!ms) return '';
  const opts: Intl.DateTimeFormatOptions = weekStart(ms) === weekStart(now)
    ? { weekday: 'short', timeZone: 'America/Chicago' }
    : { month: 'short', day: 'numeric', timeZone: 'America/Chicago' };
  return `Added ${new Date(ms).toLocaleDateString('en-US', opts)}${copies > 1 ? ` · ${copies} copies` : ''}`;
}

