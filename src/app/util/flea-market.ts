import { formatLibraryTime } from './library-time';
import { searchKey } from '../service/local-search.service';
import { weightBand, WeightBand } from '../service/bgg-data.service';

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
  // "$1,239", not "$1239" (stress test, Dec 25, 2026).
  return '$' + n.toLocaleString('en-US', Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

/**
 * BGG rating and weight filters (Dec 29, 2026), the same choices as the Library's: rating "and up"
 * in half steps (BGG averages bunch between 6 and 8), weight in the Library's three bands
 * (weightBand: Light under 2, Medium 2 to 3, Heavy 3 and up). Listings BGG has no number for drop out.
 */
export const FLEA_RATING_CHOICES: { value: number; label: string }[] = [
  { value: 0, label: 'Any rating' }, { value: 8, label: '8 and up' }, { value: 7.5, label: '7.5 and up' },
  { value: 7, label: '7 and up' }, { value: 6.5, label: '6.5 and up' },
];
/** Weight bands to show; empty = any. More than one can be picked (owner, Dec 29, 2026). */
export type FleaWeight = WeightBand[];
export const FLEA_WEIGHT_CHOICES: { value: WeightBand; label: string; note: string }[] = [
  { value: 'light', label: 'Light', note: 'Under 2 of 5 · quick to learn' },
  { value: 'medium', label: 'Medium', note: '2 to 3 of 5 · some strategy' },
  { value: 'heavy', label: 'Heavy', note: '3 of 5 and up · longer rules, deep strategy' },
];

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
  /** BGG rating "and up"; 0 = any. */
  minRating: number;
  weight: FleaWeight;
  sort: FleaSort;
  showGone: boolean;
  /** One game (from the game pop-up's "For sale at the flea market"). */
  bggId: number;
  /** One seller (the listing's "See all", 2026-12-17); '' = everyone. */
  seller: string;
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
    (!f.seller || l.seller === f.seller) &&
    (!f.mine || (l.bggId > 0 && ctx.myBggIds.has(l.bggId))) &&
    (!f.newOnly || l.posted > ctx.seenAt) &&
    (!f.saved || ctx.saved.has(l.id)) &&
    inPriceBand(l, f.price) && meetsCondition(l, f.cond) &&
    (!f.minRating || l.rating >= f.minRating) &&
    (!f.weight.length || f.weight.includes(weightBand(l.weight) as WeightBand)) &&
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
  if (fleaPreviewOn() && exchange) return true;
  return !!exchange && now <= exchange.end + 24 * 3600 * 1000;
}

/**
 * TEMPORARY test switch (owner's request, Dec 29, 2026): Account → "Preview the last flea market"
 * treats the BGG.CON 2026 flea market as current on this phone only, to check the flea parts of
 * the app between cons. Stops working by itself on FLEA_PREVIEW_ENDS. Remove before BGG.Spring 2027
 * (README to-do).
 */
export const FLEA_PREVIEW_KEY = 'bgglibrary.fleaPreview';
export const FLEA_PREVIEW_ENDS = Date.parse('2027-02-01T00:00:00-06:00');
export function fleaPreviewOn(now = Date.now()): boolean {
  if (now >= FLEA_PREVIEW_ENDS) return false;
  try { return localStorage.getItem(FLEA_PREVIEW_KEY) === '1'; } catch { return false; }
}

/**
 * "2 listings, from $35 · pick up Thu 7–8 PM" for one game while a flea market is current, or null.
 * Shared by the game pop-up and the Buy list (Dec 24, 2026).
 */
export function saleSummary(listings: FleaListing[] | undefined, x: FleaExchange | null, now: number):
    { count: number; from: string; when: string } | null {
  if (!listings?.length || !inSeason(x, now)) return null;
  const prices = listings.map(l => l.kind === 'a' ? Math.max(l.price, l.bid) : l.price).filter(p => p > 0);
  const day = x ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short' }).format(x.start) : '';
  const when = x && (x.end > now || fleaPreviewOn(now)) ? `${day} ${formatLibraryTime(x.start, x.start).replace(/ (AM|PM)$/, '')}–${formatLibraryTime(x.end, x.start)}` : '';
  return { count: listings.length, from: prices.length ? money(Math.min(...prices)) : '', when };
}

/** The next bid to suggest: $1 over the latest (or the starting bid). */
export function nextBid(l: FleaListing): number {
  return l.bid ? Math.floor(l.bid) + 1 : l.price;
}

// ---------- Saved listings and the envelope planner (2026-12-16) ----------

/**
 * What you did with one listing: saved it (s), agreed to buy it (b), for how much (pay, when it
 * differs from the listing's price, e.g. an auction won), and picked it up (got).
 * Short keys: a person's whole flea market fits in one small Firestore document.
 */
export interface FleaPick { s?: 1; b?: boolean; pay?: number; got?: boolean }
/** Per flea market list: picks by listing id, and the table each seller got (A1–H10). */
export interface FleaMine { items: Record<string, FleaPick>; tables: Record<string, string> }
export const emptyMine = (): FleaMine => ({ items: {}, tables: {} });

/** What you'd pay for a listing unless you typed another amount: its price, or the latest bid. */
export function defaultPay(l: FleaListing): number {
  return l.kind === 'a' ? Math.max(l.price, l.bid) : l.price || l.bid;
}

export interface Envelope {
  seller: string;
  table: string;
  /** Your saved listings from this seller (buying or not), with the amount for each. */
  items: { listing: FleaListing; pick: FleaPick; amount: number }[];
  /** Exact cash: the amounts of the ones you're buying. */
  total: number;
  buying: number;
  /** Every listing you're buying from this seller is picked up. */
  done: boolean;
}

/**
 * The envelope planner (BGG.CON flea market rules 2.2.7-2.2.8: one envelope per seller, marked
 * with their username, table and items, with exact change). Sellers you're buying from come first,
 * by table (A1, A2 … H10, the room's own order) then name; sellers you only saved from go last.
 */
export function envelopesFrom(listings: FleaListing[], mine: FleaMine): Envelope[] {
  const byId = new Map(listings.map(l => [l.id, l]));
  const groups = new Map<string, Envelope>();
  for (const [id, pick] of Object.entries(mine.items)) {
    const listing = byId.get(Number(id));
    if (!listing || !(pick.s || pick.b)) continue;
    const env = groups.get(listing.seller) || { seller: listing.seller, table: mine.tables[listing.seller] || '', items: [], total: 0, buying: 0, done: true };
    const amount = pick.pay ?? defaultPay(listing);
    env.items.push({ listing, pick, amount });
    if (pick.b) { env.total += amount; env.buying++; if (!pick.got) env.done = false; }
    groups.set(listing.seller, env);
  }
  const tableKey = (t: string) => { const m = t.toUpperCase().match(/^([A-Z])(\d{1,2})$/); return m ? `${m[1]}${m[2].padStart(2, '0')}` : 'ZZZ'; };
  return [...groups.values()]
    .map(e => ({ ...e, done: e.buying > 0 && e.done, total: Math.round(e.total * 100) / 100,
      items: e.items.sort((a, b) => +!!b.pick.b - +!!a.pick.b || a.listing.name.localeCompare(b.listing.name)) }))
    .sort((a, b) => +!a.buying - +!b.buying || tableKey(a.table).localeCompare(tableKey(b.table)) || a.seller.localeCompare(b.seller));
}

/** The text to write on (or copy for) an envelope: seller, table, items and the total. */
export function envelopeLabel(e: Envelope): string {
  const items = e.items.filter(i => i.pick.b).map(i => `${i.listing.name} ${money(i.amount)}`);
  return `${e.seller}${e.table ? ` · Table ${e.table}` : ''} · ${items.join(', ')} · Total ${money(e.total)}`;
}

// ---------- When it was listed (owner's request, 2026-12-17) ----------
const dallasDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' });
const dallasLong = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' });
const dallasClockFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
/** "9:15 PM" with a no-break space, so "PM" never wraps onto a line of its own. */
const dallasClock = { format: (ms: number) => dallasClockFormat.format(ms).replace(/\s(AM|PM)$/, ' $1') };

/**
 * For a row: "Listed 25 min ago" / "Listed 3 h ago" within a day (people check for fresh ones),
 * then "Listed Oct 3, 9:15 PM" (Dallas time, like every time in the app).
 */
export function listedText(posted: number, now: number): string {
  const mins = Math.max(0, Math.round((now - posted) / 60000));
  if (mins < 60) return `Listed ${Math.max(1, mins)} min ago`;
  if (mins < 24 * 60) return `Listed ${Math.round(mins / 60)} h ago`;
  return `Listed ${dallasDay.format(posted)}, ${dallasClock.format(posted)}`;
}

/** For the opened listing: "Listed Sat, Oct 3 at 9:15 PM". */
export function listedLong(posted: number): string {
  return `Listed ${dallasLong.format(posted)} at ${dallasClock.format(posted)}`;
}

/** BGG's page for one listing (where people comment to buy or bid). */
export function listingUrl(listId: string, itemId: number): string {
  return `https://boardgamegeek.com/geeklist/${listId}/item/${itemId}#item${itemId}`;
}

const LABEL_ONLY = /^\s*[A-Za-z][A-Za-z /()#&'-]{0,30}:\s*$/;
const LABEL_LINE = /^\s*[A-Za-z][A-Za-z /()#&'-]{0,30}:/;
const CLICK_HERE = /^\s*click (here )?to view all (my|the)\b.*$/i;

/**
 * Tidies a seller's description from BGG's listing template (Dec 29, 2026). Drops:
 * - "Click here to view all my items available for sale" (on BGG it's a link; here it's dead text,
 *   in about 5,000 of 10,700 listings). Any ~~ strike marks on that line are kept so pairs still match.
 * - Template labels left empty ("Version:", "Language:"), when the next line with text is another
 *   label, or there is none. "Includes:" followed by a list stays.
 */
export function cleanDescription(text: string): string {
  const lines = text.split('\n').map(line => CLICK_HERE.test(line) ? (line.match(/~~/g) || []).join('') : line);
  const kept = lines.filter((line, i) => {
    if (!LABEL_ONLY.test(line)) return true;
    const next = lines.slice(i + 1).find(l => l.trim() !== '');
    return !(next === undefined || LABEL_LINE.test(next));
  });
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** "Listed 3 h ago" / "Listed Nov 18": listedText without the clock time, for the game pop-up's copy rows. */
export function listedShort(posted: number, now: number): string {
  const mins = Math.max(0, Math.round((now - posted) / 60000));
  if (mins < 60) return `Listed ${Math.max(1, mins)} min ago`;
  if (mins < 24 * 60) return `Listed ${Math.round(mins / 60)} h ago`;
  return `Listed ${dallasDay.format(posted)}`;
}

/**
 * One game's copies for sale, cheapest first (the game pop-up's list, Dec 29, 2026). An auction
 * counts at its latest bid (or starting price); copies with no price go last.
 */
export function copiesCheapestFirst(listings: FleaListing[]): FleaListing[] {
  const price = (l: FleaListing) => (l.kind === 'a' ? Math.max(l.price, l.bid) : l.price || l.bid) || Infinity;
  return [...listings].sort((a, b) => price(a) - price(b) || a.posted - b.posted);
}
