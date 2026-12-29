import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, OnDestroy, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { pageScrollTo, pageScrollTop } from '../util/scrolled';
import { twoPane } from '../util/two-pane';
import { fadeClear } from '../util/view-transition';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { of, switchMap } from 'rxjs';
import { FleaMarketService } from '../service/flea-market.service';
import { LocalSearchService } from '../service/local-search.service';
import { MapService } from '../service/map.service';
import { ToastService } from '../service/toast.service';
import { IconComponent } from '../shared/icon.component';
import { InViewDirective } from '../shared/in-view.directive';
import { SheetComponent } from '../shared/sheet.component';
import { FleaEnvelopesComponent } from './flea-envelopes.component';
import { ThumbComponent } from '../shared/thumb.component';
import {
  CONDITION_CHOICES, envelopesFrom, FleaCondition, FleaFilters, FleaListing, FleaPrice, FleaSort, filterListings, inSeason, isGone, listingUrl,
  listedLong, listedText, money, nextBid, PRICE_CHOICES, pricePill, SORT_CHOICES, struckParts, cleanDescription,
  FLEA_RATING_CHOICES, FLEA_WEIGHT_CHOICES, FleaWeight,
} from '../util/flea-market';
import { formatLibraryTime } from '../util/library-time';
import { playTimeText } from '../util/game-format';

/** Rows drawn at first and per "load more" (10,000+ listings would be slow to draw at once). */
const PAGE = 40;

/** The page's scroll offset, also while a sheet pins it (body position: fixed; top: -offset). */
function pageScrollY(): number {
  const body = document.body;
  // pageScrollTop: on a wide iPad the list scrolls by itself, not the page (util/scrolled.ts).
  return body.style.position === 'fixed' ? Math.max(0, -parseFloat(body.style.top || '0')) : pageScrollTop();
}
/** Runs fn once no sheet pins the page (a closing sheet restores the old offset when it lets go). */
function whenPageFree(fn: () => void, waited = 0): void {
  if (document.body.style.position !== 'fixed' || waited > 1500) { fn(); return; }
  setTimeout(() => whenPageFree(fn, waited + 50), 50);
}

/**
 * The BGG.CON Virtual Flea Market (Events → Shop → Flea market; built 2026-12-16 from the
 * owner-approved mockups). Rows follow the Library row (layout A): name; a price pill where
 * "Available" goes and the condition where the shelf goes; a grey facts line; tags. So both lists
 * read the same way and use the same type sizes (16 / 13 / 14 pt).
 *
 * Mobile practices: 44 pt targets, native pickers for Price / Condition / Sort (the phone's own
 * wheel or list), search with the keyboard's Search key, results drawn in pages of 40 as you
 * scroll, and buying handed to BGG (the API can't post; the app never holds BGG passwords).
 */
@Component({
  selector: 'app-flea-market',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, IconComponent, InViewDirective, SheetComponent, ThumbComponent, FleaEnvelopesComponent],
  styleUrl: './flea-market.component.css',
  templateUrl: './flea-market.component.html',
})
export class FleaMarketComponent implements OnDestroy {
  flea = inject(FleaMarketService);
  private mapService = inject(MapService);
  private localSearch = inject(LocalSearchService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private location = inject(Location);

  readonly priceChoices = PRICE_CHOICES;
  readonly conditionChoices = CONDITION_CHOICES;
  readonly ratingChoices = FLEA_RATING_CHOICES;
  readonly weightChoices = FLEA_WEIGHT_CHOICES;
  readonly sortChoices = SORT_CHOICES;
  readonly money = money;
  readonly pill = pricePill;
  readonly gone = isGone;
  readonly listedLong = listedLong;
  /** "Listed 3 h ago" / "Listed Oct 3, 9:15 PM" (2026-12-17). */
  listed(l: FleaListing): string { return listedText(l.posted, this.now()); }

  query = signal('');
  mine = signal(false);
  newOnly = signal(false);
  savedOnly = signal(false);
  price = signal<FleaPrice>('');
  cond = signal<FleaCondition>('');
  minRating = signal(0);
  weightPick = signal<FleaWeight>([]);
  weightSheet = signal(false);
  sort = signal<FleaSort>('new');
  showGone = signal(false);
  /** "New" means listed since the last visit; fixed for this visit so rows don't change under you. */
  private since = this.flea.newSince();
  now = signal(Date.now());

  /** One seller's listings (the listing's "See all"); '' = everyone. Set from the address (?seller=). */
  seller = signal('');
  private filters = computed<FleaFilters>(() => ({
    query: this.query(), mine: this.mine(), newOnly: this.newOnly(), saved: this.savedOnly(), price: this.price(),
    cond: this.cond(), minRating: this.minRating(), weight: this.weightPick(), sort: this.sort(), showGone: this.showGone(), bggId: this.flea.focusGame(), seller: this.seller(),
  }));
  results = computed(() => {
    const all = this.flea.listings();
    if (!all) return null;
    const f = this.filters(), ctx = { myBggIds: this.flea.myBggIds(), saved: this.flea.saved(), seenAt: this.since };
    const keep = this.lingering();
    if (f.showGone || !keep.size) return filterListings(all, f, ctx);
    // A listing that sold while you were looking stays a moment in its sold look, then fades out.
    return filterListings(all, { ...f, showGone: true }, ctx).filter(l => !isGone(l) || keep.has(l.id));
  });

  /**
   * Sold while this page is open (Motion 21; Dec 27, 2026): instead of vanishing, the row turns to
   * its sold look (grayed, "Sold") for 2 s, fades out, then goes. With "Show sold" on it just stays.
   */
  readonly lingering = signal<ReadonlySet<FleaListing['id']>>(new Set());
  readonly leaving = signal<ReadonlySet<FleaListing['id']>>(new Set());
  /**
   * Listings new since your last visit glow once when the page opens, and ones posted while it's
   * open glow when they arrive (Motion 38, Dec 27; same glow as new alerts, #19). Color only.
   */
  readonly glow = signal<ReadonlySet<FleaListing['id']>>(new Set());
  private knownListings: Set<FleaListing['id']> | null = null;
  private glowNew = effect(() => {
    const all = this.flea.listings();
    if (!all?.length) return;
    untracked(() => {
      const known = this.knownListings;
      const fresh = all.filter(l => !isGone(l) && (known ? !known.has(l.id) : this.isNew(l))).map(l => l.id);
      this.knownListings = new Set(all.map(l => l.id));
      if (!fresh.length) return;
      this.glow.update(s => new Set([...s, ...fresh]));
      setTimeout(() => this.glow.update(s => new Set([...s].filter(id => !fresh.includes(id)))), 1200);
    });
  });
  private lastGone = new Map<FleaListing['id'], boolean>();
  private watchSold = effect(() => {
    const all = this.flea.listings() || [];
    untracked(() => {
      const sold: FleaListing['id'][] = [];
      for (const l of all) {
        const g = isGone(l), before = this.lastGone.get(l.id);
        if (before === false && g) sold.push(l.id);
        this.lastGone.set(l.id, g);
      }
      if (!sold.length) return;
      const drop = (sig: typeof this.lingering) => sig.update(s => new Set([...s].filter(id => !sold.includes(id))));
      this.lingering.update(s => new Set([...s, ...sold]));
      setTimeout(() => this.leaving.update(s => new Set([...s, ...sold])), 2000);
      setTimeout(() => { drop(this.leaving); drop(this.lingering); }, 2300);
    });
  });
  /** Chip counts: what each chip would show on its own (ignoring the other chips), like the Library's. */
  counts = computed(() => {
    const all = (this.flea.listings() || []).filter(l => !isGone(l));
    const mine = this.flea.myBggIds();
    return {
      forSale: all.length,
      mine: all.filter(l => l.bggId && mine.has(l.bggId)).length,
      fresh: all.filter(l => l.posted > this.since).length,
      saved: (this.flea.listings() || []).filter(l => this.flea.saved().has(l.id)).length,
    };
  });
  shown = signal(PAGE);
  visible = computed(() => (this.results() || []).slice(0, this.shown()));
  /** A new search or filter starts again from the top (except when coming back from a seller). */
  private keepPaging = false;
  private resetPaging = effect(() => {
    this.filters();
    untracked(() => { if (this.keepPaging) this.keepPaging = false; else this.shown.set(PAGE); });
  });
  focusName = computed(() => {
    const id = this.flea.focusGame();
    return id ? (this.flea.listings() || []).find(l => l.bggId === id)?.name ?? 'this game' : '';
  });
  anyFilter = computed(() => !!(this.query() || this.mine() || this.newOnly() || this.savedOnly() || this.price() || this.cond() || this.minRating() || this.weightPick().length || this.flea.focusGame() || this.seller()));

  /** The handover card: "Thu 7–8 PM · Reunion EFGH", or that it's over. */
  handover = computed(() => {
    const x = this.flea.exchange();
    if (!x) return null;
    const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' }).format(x.start);
    const time = `${formatLibraryTime(x.start, x.start).replace(/ (AM|PM)$/, '')}–${formatLibraryTime(x.end, x.start)}`;
    return { title: this.flea.index()?.title || 'Virtual Flea Market', when: `${day}, ${time}`, room: x.room, over: !inSeason(x, this.now()) };
  });
  mapRequest = computed(() => { const x = this.flea.exchange(); return x ? this.mapService.roomRequest(x.room) : null; });

  updated = computed(() => {
    const at = Date.parse(this.flea.index()?.savedAt || '');
    if (isNaN(at)) return '';
    const mins = Math.round((this.now() - at) / 60000);
    return mins < 60 ? `Updated ${Math.max(1, mins)} min ago` : mins < 48 * 60 ? `Updated ${Math.round(mins / 60)} h ago` : `Updated ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  });

  constructor() {
    this.flea.load();
    // The seller view is a step in the browser's history (?seller=name), so the in-app Back, the
    // iPhone back swipe and the browser's back button all return to the full list the same way.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe(params => {
      const name = params.get('seller') || '';
      if (name === this.seller()) return;
      if (name) this.enterSeller(name); else this.leaveSeller();
    });
  }

  // ---------- One seller's listings (owner's request, 2026-12-17) ----------

  /** Where the person was before "See all": filters, how many rows were drawn, scroll position. */
  private before: { query: string; mine: boolean; newOnly: boolean; saved: boolean; price: FleaPrice; cond: FleaCondition; minRating: number; weight: FleaWeight; sort: FleaSort;
    showGone: boolean; focusGame: number; shown: number; scrollY: number } | null = null;

  /** The listing's "See all": remember the place, then step into the seller's listings. */
  showSeller(seller: string): void {
    // Read before closing the sheet: while a sheet is open the page is pinned (SheetComponent, for
    // iPhone Safari) and window.scrollY reads 0; the real offset is the pinned body's top.
    const scrollY = pageScrollY();
    this.open.set(null);
    this.before = {
      query: this.query(), mine: this.mine(), newOnly: this.newOnly(), saved: this.savedOnly(), price: this.price(), cond: this.cond(),
      minRating: this.minRating(), weight: this.weightPick(), sort: this.sort(), showGone: this.showGone(), focusGame: this.flea.focusGame(), shown: this.shown(), scrollY,
    };
    this.router.navigate([], { relativeTo: this.route, queryParams: { seller }, queryParamsHandling: 'merge' });
  }

  private enterSeller(name: string): void {
    // A fresh list for the seller: other filters off (they're restored on the way back).
    this.query.set(''); this.mine.set(false); this.newOnly.set(false); this.savedOnly.set(false);
    this.price.set(''); this.cond.set(''); this.minRating.set(0); this.weightPick.set([]); this.flea.focusGame.set(0);
    this.seller.set(name);
    // To the top once the sheet has let go of the page (it puts the old offset back when it closes).
    whenPageFree(() => pageScrollTo(0));
  }

  private leaveSeller(): void {
    this.seller.set('');
    const b = this.before;
    this.before = null;
    if (!b) return;
    this.keepPaging = true;
    this.query.set(b.query); this.mine.set(b.mine); this.newOnly.set(b.newOnly); this.savedOnly.set(b.saved);
    this.price.set(b.price); this.cond.set(b.cond); this.minRating.set(b.minRating); this.weightPick.set(b.weight); this.sort.set(b.sort); this.showGone.set(b.showGone); this.flea.focusGame.set(b.focusGame);
    this.shown.set(b.shown);
    // Back to the same spot once the rows are drawn again (twice: the first frame may be early).
    const go = () => pageScrollTo(b.scrollY);
    whenPageFree(() => { requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(go, 250); });
  }

  /** The banner's Back: the same as the phone's back (one step in history), else just leave. */
  backFromSeller(): void {
    if (this.before) this.location.back();
    else this.router.navigate([], { relativeTo: this.route, queryParams: { seller: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
  /** "119": how many of the seller's items match (for the banner). */
  sellerViewCount = computed(() => (this.results()?.length ?? 0).toLocaleString());

  ngOnDestroy(): void {
    this.flea.markSeen();
    this.flea.focusGame.set(0);
  }

  /** What the Price / Condition / Sort chips say once something is picked. */
  priceLabel = computed(() => PRICE_CHOICES.find(c => c.value === this.price())?.label ?? 'Price');
  condLabel = computed(() => CONDITION_CHOICES.find(c => c.value === this.cond())?.label ?? 'Condition');
  /** "Rated 7.5+" like the Library's chip; the weight chip says just the band. */
  ratingLabel = computed(() => this.minRating() ? `Rated ${this.minRating()}+` : 'Rating');
  weightLabel = computed(() => {
    const w = this.weightPick(), name = (b: string) => FLEA_WEIGHT_CHOICES.find(c => c.value === b)!.label;
    return !w.length ? 'Weight' : w.length === 3 ? 'All weights' : w.length === 2 ? name(w[0]) + ' & ' + name(w[1]) : name(w[0]);
  });
  /** Turns one weight band on or off; kept in Light, Medium, Heavy order for the chip. */
  toggleWeight(band: FleaWeight[number]): void {
    const on = new Set(this.weightPick());
    if (on.has(band)) on.delete(band); else on.add(band);
    this.weightPick.set(FLEA_WEIGHT_CHOICES.map(c => c.value).filter(v => on.has(v)));
  }
  sortLabel = computed(() => SORT_CHOICES.find(c => c.value === this.sort())?.label ?? 'Newest');
  /** The phone says it has no connection (the empty state then says why). */
  isOffline(): boolean { return typeof navigator !== 'undefined' && !navigator.onLine; }

  /** The envelope planner card's line: "3 sellers · $85 cash" or "4 saved · tick what you're buying". */
  envelopesOpen = signal(false);
  envSummary = computed(() => {
    // Only once the list is here: before that, buying picks can't be matched to listings yet.
    if (!this.flea.saved().size || !this.flea.listings()) return '';
    const envs = envelopesFrom(this.flea.listings() || [], this.flea.mine()).filter(e => e.buying);
    if (!envs.length) return `${this.flea.saved().size} saved · tick what you're buying`;
    const cash = envs.reduce((s, e) => s + e.total, 0);
    return `${envs.length} ${envs.length === 1 ? 'seller' : 'sellers'} · ${money(Math.round(cash * 100) / 100)} cash`;
  });

  more(): void { this.shown.update(n => n + PAGE); }
  /** The X in the search field: words fade out, then clear (research build 7). */
  clearFade(input: HTMLInputElement): void { fadeClear(input, () => { this.query.set(''); input.focus(); }); }

  clearFilters(): void {
    this.query.set(''); this.mine.set(false); this.newOnly.set(false); this.savedOnly.set(false);
    this.price.set(''); this.cond.set(''); this.minRating.set(0); this.weightPick.set([]); this.flea.focusGame.set(0);
  }
  showMap(): void { const r = this.mapRequest(); if (r) this.mapService.show(r); }

  /** Weight like Library rows: number and color band, or nothing when unknown. */
  weight(l: FleaListing): { text: string; band: string } | null {
    return l.weight ? { text: l.weight.toFixed(1), band: l.weight < 3 ? 'light' : l.weight < 4 ? 'mid' : 'heavy' } : null;
  }
  onMine(l: FleaListing): boolean { return !!l.bggId && this.flea.myBggIds().has(l.bggId); }
  isNew(l: FleaListing): boolean { return l.posted > this.since && !isGone(l); }
  isSaved(l: FleaListing): boolean { return this.flea.saved().has(l.id); }

  rowLabel(l: FleaListing): string {
    const p = pricePill(l).text;
    return `${l.name}, ${p}${l.cond ? ', ' + l.cond : ''}, sold by ${l.seller}`;
  }

  toggleSave(l: FleaListing): void {
    const on = this.flea.toggleSaved(l.id);
    this.toast.show({ text: on ? `Saved ${l.name}` : `Removed ${l.name} from Saved` }, 2500);
  }

  // ---------- The opened listing ----------
  open = signal<FleaListing | null>(null);
  /** iPad list-and-details layout (util/two-pane.ts): the opened listing sits in a pane beside the list. */
  readonly twoPane = twoPane();
  details = toSignal(toObservable(this.open).pipe(switchMap(l => l ? this.flea.details(l.id) : of(null))), { initialValue: null });
  /** Opens the copy tapped in a game pop-up, once the list has loaded (FleaMarketService.openListingId). */
  private openRequested = effect(() => {
    const id = this.flea.openListingId(), all = this.flea.listings();
    if (!id || !all) return;
    untracked(() => {
      this.flea.openListingId.set(0);
      const l = all.find(x => x.id === id);
      if (l) this.open.set(l);
    });
  });
  descOpen = signal(false);
  private resetDesc = effect(() => { this.open(); untracked(() => this.descOpen.set(false)); });
  /** The seller's text without BGG's dead "Click here…" line and empty template labels (cleanDescription). */
  private desc = computed(() => cleanDescription(this.details()?.d || ''));
  descParts = computed(() => {
    const d = this.desc();
    return struckParts(this.descOpen() || d.length <= 320 ? d : d.slice(0, 300).replace(/\s+\S*$/, '') + '…');
  });
  descLong = computed(() => this.desc().length > 320);
  private host = inject(ElementRef);
  private injector = inject(Injector);
  /** "More" / "Less" opens and closes smoothly, like the game pop-up's description (Dec 29, 2026). */
  toggleDesc(): void {
    const el = (this.host.nativeElement as HTMLElement).ownerDocument.querySelector('.fm-sheet .fm-desc') as HTMLElement | null;
    const from = el?.getBoundingClientRect().height ?? 0;
    const closing = this.descOpen();
    this.descOpen.set(!closing);
    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    afterNextRender(() => {
      if (!el) return;
      // "Less" far down a long description: bring its top back into view.
      const scroller = el.closest('.bl-sheet') as HTMLElement | null;
      if (closing && scroller && el.getBoundingClientRect().top < scroller.getBoundingClientRect().top) {
        scroller.scrollTo({ top: scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12, behavior: reduce ? 'auto' : 'smooth' });
      }
      if (!el.animate || reduce) return;
      const to = el.getBoundingClientRect().height;
      if (Math.abs(to - from) < 2) return;
      el.animate([{ height: from + 'px', overflow: 'hidden' }, { height: to + 'px', overflow: 'hidden' }], { duration: 220, easing: 'cubic-bezier(.22, .9, .3, 1)' });
    }, { injector: this.injector });
  }
  /** The game on BoardGameGeek, for the "Powered by BGG" credit (a condition of BGG's API license). */
  bggUrl(l: FleaListing): string { return 'https://boardgamegeek.com/boardgame/' + l.bggId; }
  comments = computed(() => (this.details()?.c || []).map(([bySeller, user, at, text]) => ({ bySeller: !!bySeller, user, at: at * 1000, parts: struckParts(text) })));
  sellerCount = computed(() => { const l = this.open(); return l ? (this.flea.listings() || []).filter(x => x.seller === l.seller && !isGone(x)).length : 0; });
  /** The con library's copy of this game, if it has one: "Play it before you buy". */
  libraryCopy = computed(() => { const l = this.open(); return l?.bggId ? this.localSearch.copiesOfBgg(l.bggId)[0] ?? null : null; });
  url = computed(() => { const l = this.open(); const id = this.flea.index()?.listId; return l && id ? listingUrl(id, l.id) : ''; });
  copyChoices = computed(() => {
    const l = this.open();
    if (!l || isGone(l)) return [];
    const out: string[] = [];
    if (l.kind === 'b' && l.price) out.push(`I'll buy it for ${money(l.price)}`);
    if (l.kind === 'a' || l.bid) out.push(money(nextBid(l)));
    return out;
  });
  players(l: FleaListing): string { const [a, b] = l.players; return a ? (a === b || !b ? `${a}` : `${a}–${b}`) : '–'; }
  time(l: FleaListing): string { const [a, b] = l.time; return a || b ? playTimeText(a, b) : '–'; }
  when(ms: number): string {
    const days = Math.floor((this.now() - ms) / 864e5);
    return days < 1 ? 'today' : days < 2 ? 'yesterday' : days < 30 ? `${days} days ago` : new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  openInLibrary(id: string): void {
    this.open.set(null);
    this.router.navigate(['/library'], { queryParams: { game: id } });
  }
  async copy(text: string): Promise<void> {
    // Must run inside the tap (browsers only allow clipboard writes from a user action).
    try {
      await navigator.clipboard.writeText(text);
      this.toast.show({ text: `Copied “${text}”. Paste it on BGG.` }, 3000);
    } catch {
      this.toast.error(`Couldn't copy. Type “${text}” on BGG.`);
    }
  }
}
