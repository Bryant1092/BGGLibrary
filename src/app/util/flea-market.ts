import { searchKey } from '../service/local-search.service';

/**
 * BGG.CON Virtual Flea Market (built 2026-12-16): the listings people sell on BGG's GeekList, read
 * from public/flea/ (scripts/bgg-flea-market.mjs). Pure helpers here, tested in flea-market.spec.ts;
 * loading is FleaMarketService, the screen FleaMarketComponent.
 */

/** One listing, as the app uses it. */
export interface FleaListing {
  id: number;
  bggId: number;
  name: string;
  /** 0 = no price written. For an auction, the starting bid. */
  price: number;
  /** 'b' buy it now / fixed price, 'a' auction, '' no price. */
  kind: 'b' | 'a' | '';
  cond: string;
  sold: boolean;
  /** A buyer said "I'll take it" in the comments (spoken for, probably). */
  claimed: boolean;
  removed: boolean;
  /** Highest bid in the comments, 0 when none. */
  bid: number;
  seller: string;
  comments: number;
  /** When it was listed (ms). */
  posted: number;
  /** Cover link ('' = none: a letter tile). */
  thumb: string;
  rating: number;
  weight: number;
  players: [number, number];
  time: [number, number];
  /** Name and seller for search (searchKey form). */
  key: string;
}

/** list.json as written by the script. */
export interface FleaListFile {
  listId: string;
  rows: [number, number, string, number, string, string, number, number, string, number, number][];
  games: Record<string, [string, string, number, number, number, number, number, number]>;
}

export interface FleaIndexFile {
  listId: string; title: string; savedAt: string; listEditedAt: number; total: number; sellers: number; detailChunks: number;
}

/** A listing's description and comments (public/flea/d/<id % chunks>.json). */
export interface FleaDetails {
  d: string;
  /** [by the seller 0|1, BGG username, date (seconds), text] */
  c: [number, string, number, string][];
}

const IMG_HOST = 'https://cf.geekdo-images.com/';

/** The file's compact rows to listings. */
export function listingsFrom(file: FleaListFile): FleaListing[] {
  return file.rows.map(([id, bggId, ownName, price, kind, cond, flags, bid, seller, comments, posted]) => {
    const g = bggId ? file.games[bggId] : undefined;
    const name = ownName || g?.[0] || 'Untitled listing';
    const thumb = g?.[1] ? (g[1].startsWith('~') ? IMG_HOST + g[1].slice(1) : g[1]) : '';
    return {
      id, bggId, name, price, kind: (kind === 'b' || kind === 'a' ? kind : '') as FleaListing['kind'], cond,
      sold: !!(flags & 1), claimed: !!(flags & 2), removed: !!(flags & 4), bid, seller, comments, posted: posted * 1000,
      thumb, rating: g?.[2] || 0, weight: g?.[3] || 0, players: [g?.[4] || 0, g?.[5] || 0], time: [g?.[6] || 0, g?.[7] || 0],
      key: searchKey(`${name} ${seller}`),
    };
  });
}

/** Sold or taken down: shown greyed, at the end, and hidden unless "Show sold" is on. */
export function isGone(l: FleaListing): boolean {
  return l.sold || l.removed;
}

/** "$20", "$7.50". */
export function money(n: number): string {
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}

/**
 * The price pill: the same spot and size as the Library's "Available" pill (row layout A, owner's
 * choice 2026-12-16), so both lists read the same way.
 */
export function pricePill(l: FleaListing): { text: string; tone: 'price' | 'auction' | 'gone' | 'ask' } {
  if (l.sold) return { text: l.price ? `${money(l.price)} · Sold?` : 'Sold?', tone: 'gone' };
  if (l.removed) return { text: 'Removed', tone: 'gone' };
  if (l.kind === 'a') return { text: `Bid ${money(Math.max(l.price, l.bid))}+`, tone: 'auction' };
  if (!l.price) return { text: 'Ask seller', tone: 'ask' };
  return { text: money(l.price), tone: 'price' };
}

export type FleaPrice = '' | 'u10' | '10-25' | '25-50' | '50+';
export const PRICE_CHOICES: { value: FleaPrice; label: string }[] = [
  { value: '', label: 'Any price' }, { value: 'u10', label: 'Under $10' }, { value: '10-25', label: '$10–25' },
  { value: '25-50', label: '$25–50' }, { value: '50+', label: '$50 and up' },
];
export function inPriceBand(l: FleaListing, band: FleaPrice): boolean {
  const p = l.price;
  if (!band) return true;
  if (!p) return false;
  return band === 'u10' ? p < 10 : band === '10-25' ? p >= 10 && p <= 25 : band === '25-50' ? p > 25 && p <= 50 : p > 50;
}

export type FleaCondition = '' | 'sealed' | 'new' | 'vg' | 'good';
export const CONDITION_CHOICES: { value: FleaCondition; label: string }[] = [
  { value: '', label: 'Any condition' }, { value: 'sealed', label: 'New, sealed' }, { value: 'new', label: 'New or like new' },
  { value: 'vg', label: 'Very good or better' }, { value: 'good', label: 'Good or better' },
];
const COND_RANK: Record<string, number> = { 'New, sealed': 5, New: 4, 'Like new': 4, 'Very good': 3, Good: 2, Fair: 1 };
export function meetsCondition(l: FleaListing, want: FleaCondition): boolean {
  if (!want) return true;
  const r = COND_RANK[l.cond] || 0;
  return want === 'sealed' ? l.cond === 'New, sealed' : want === 'new' ? r >= 4 : want === 'vg' ? r >= 3 : r >= 2;
}

export type FleaSort = 'new' | 'low' | 'high' | 'az';
export const SORT_CHOICES: { value: FleaSort; label: string }[] = [
  { value: 'new', label: 'Newest' }, { value: 'low', label: 'Price: low to high' }, { value: 'high', label: 'Price: high to low' }, { value: 'az', label: 'Name A–Z' },
];

export interface FleaFilters {
  query: string;
  mine: boolean;
  newOnly: boolean;
  saved: boolean;
  price: FleaPrice;
  cond: FleaCondition;
  sort: FleaSort;
  showGone: boolean;
  /** One game (from the game pop-up's "For sale at the flea market"). */
  bggId: number;
}

/**
 * The listings to show. Gone listings (sold / removed) go last when shown; listings without a
 * price go after priced ones when sorting by price.
 */
export function filterListings(all: FleaListing[], f: FleaFilters, ctx: { myBggIds: Set<number>; saved: Set<number>; seenAt: number }): FleaListing[] {
  const words = searchKey(f.query).trim().split(' ').filter(Boolean);
  const out = all.filter(l =>
    (f.showGone || !isGone(l)) &&
    (!f.bggId || l.bggId === f.bggId) &&
    (!f.mine || (l.bggId > 0 && ctx.myBggIds.has(l.bggId))) &&
    (!f.newOnly || l.posted > ctx.seenAt) &&
    (!f.saved || ctx.saved.has(l.id)) &&
    inPriceBand(l, f.price) && meetsCondition(l, f.cond) &&
    words.every(w => l.key.includes(w)));
  const price = (l: FleaListing) => l.kind === 'a' ? Math.max(l.price, l.bid) : l.price;
  const by: Record<FleaSort, (a: FleaListing, b: FleaListing) => number> = {
    new: (a, b) => b.posted - a.posted,
    low: (a, b) => (price(a) || Infinity) - (price(b) || Infinity),
    high: (a, b) => price(b) - price(a),
    az: (a, b) => a.name.localeCompare(b.name),
  };
  return out.sort((a, b) => (+isGone(a) - +isGone(b)) || by[f.sort](a, b) || a.id - b.id);
}

/** A seller's text in parts, with crossed-out bits (~~…~~ from the script) marked. */
export function struckParts(text: string): { text: string; struck: boolean }[] {
  const parts: { text: string; struck: boolean }[] = [];
  const re = /~~([\s\S]*?)~~/g;
  let at = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > at) parts.push({ text: text.slice(at, m.index), struck: false });
    parts.push({ text: m[1], struck: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), struck: false });
  return parts;
}

/** The handover (from the convention's fleaMarket settings) as instants, Dallas time. */
export interface FleaExchange { start: number; end: number; room: string }

/**
 * Whether a list is "current": listed games are still to change hands (until the day after the
 * handover). Out of season the section still opens (last con's prices are useful), but the game
 * pop-up's "For sale" card and the "On your lists" counts don't nag.
 */
export function inSeason(exchange: FleaExchange | null, now: number): boolean {
  return !!exchange && now <= exchange.end + 24 * 3600 * 1000;
}

/** The next bid to suggest: $1 over the latest (or the starting bid). */
export function nextBid(l: FleaListing): number {
  return l.bid ? Math.floor(l.bid) + 1 : l.price;
}

/** BGG's page for one listing (where people comment to buy or bid). */
export function listingUrl(listId: string, itemId: number): string {
  return `https://boardgamegeek.com/geeklist/${listId}/item/${itemId}#item${itemId}`;
}
