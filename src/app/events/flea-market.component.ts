import { ChangeDetectionStrategy, Component, computed, effect, inject, OnDestroy, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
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
  money, nextBid, PRICE_CHOICES, pricePill, SORT_CHOICES, struckParts,
} from '../util/flea-market';
import { formatLibraryTime } from '../util/library-time';
import { playTimeText } from '../util/game-format';

/** Rows drawn at first and per "load more" (10,000+ listings would be slow to draw at once). */
const PAGE = 40;

/**
 * The BGG.CON Virtual Flea Market (Events → Exhibitors → Flea market; built 2026-12-16 from the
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
  imports: [IconComponent, InViewDirective, SheetComponent, ThumbComponent, FleaEnvelopesComponent],
  styleUrl: './flea-market.component.css',
  templateUrl: './flea-market.component.html',
})
export class FleaMarketComponent implements OnDestroy {
  flea = inject(FleaMarketService);
  private mapService = inject(MapService);
  private localSearch = inject(LocalSearchService);
  private toast = inject(ToastService);
  private router = inject(Router);

  readonly priceChoices = PRICE_CHOICES;
  readonly conditionChoices = CONDITION_CHOICES;
  readonly sortChoices = SORT_CHOICES;
  readonly money = money;
  readonly pill = pricePill;
  readonly gone = isGone;

  query = signal('');
  mine = signal(false);
  newOnly = signal(false);
  savedOnly = signal(false);
  price = signal<FleaPrice>('');
  cond = signal<FleaCondition>('');
  sort = signal<FleaSort>('new');
  showGone = signal(false);
  /** "New" means listed since the last visit; fixed for this visit so rows don't change under you. */
  private since = this.flea.newSince();
  now = signal(Date.now());

  private filters = computed<FleaFilters>(() => ({
    query: this.query(), mine: this.mine(), newOnly: this.newOnly(), saved: this.savedOnly(), price: this.price(),
    cond: this.cond(), sort: this.sort(), showGone: this.showGone(), bggId: this.flea.focusGame(),
  }));
  results = computed(() => {
    const all = this.flea.listings();
    return all ? filterListings(all, this.filters(), { myBggIds: this.flea.myBggIds(), saved: this.flea.saved(), seenAt: this.since }) : null;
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
  /** A new search or filter starts again from the top. */
  private resetPaging = effect(() => { this.filters(); untracked(() => this.shown.set(PAGE)); });
  focusName = computed(() => {
    const id = this.flea.focusGame();
    return id ? (this.flea.listings() || []).find(l => l.bggId === id)?.name ?? 'this game' : '';
  });
  anyFilter = computed(() => !!(this.query() || this.mine() || this.newOnly() || this.savedOnly() || this.price() || this.cond() || this.flea.focusGame()));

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
  }

  ngOnDestroy(): void {
    this.flea.markSeen();
    this.flea.focusGame.set(0);
  }

  /** What the Price / Condition / Sort chips say once something is picked. */
  priceLabel = computed(() => PRICE_CHOICES.find(c => c.value === this.price())?.label ?? 'Price');
  condLabel = computed(() => CONDITION_CHOICES.find(c => c.value === this.cond())?.label ?? 'Condition');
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
  clearFilters(): void {
    this.query.set(''); this.mine.set(false); this.newOnly.set(false); this.savedOnly.set(false);
    this.price.set(''); this.cond.set(''); this.flea.focusGame.set(0);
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
  details = toSignal(toObservable(this.open).pipe(switchMap(l => l ? this.flea.details(l.id) : of(null))), { initialValue: null });
  descOpen = signal(false);
  private resetDesc = effect(() => { this.open(); untracked(() => this.descOpen.set(false)); });
  descParts = computed(() => {
    const d = this.details()?.d || '';
    return struckParts(this.descOpen() || d.length <= 320 ? d : d.slice(0, 300).replace(/\s+\S*$/, '') + '…');
  });
  descLong = computed(() => (this.details()?.d || '').length > 320);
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

  showSeller(seller: string): void {
    this.open.set(null);
    this.clearFilters();
    this.query.set(seller);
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
