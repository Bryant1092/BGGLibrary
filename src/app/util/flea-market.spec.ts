import { envelopeLabel, envelopesFrom, FleaFilters, FleaListFile, filterListings, listedLong, listedText, inSeason, listingUrl, listingsFrom, money, nextBid, pricePill, struckParts, cleanDescription, copiesCheapestFirst, listedShort } from './flea-market';

// BGG.CON Virtual Flea Market helpers (2026-12-16), on listings shaped like the 2026 list.
describe('flea market', () => {
  const file: FleaListFile = {
    listId: '383945',
    games: { 318084: ['Furnace', '~a__small/img/x=/pic5934958.png', 7.4, 2.31, 2, 4, 30, 60], 254708: ['Roll Player Adventures', '', 8.1, 2.36, 1, 4, 90, 150] },
    rows: [
      [1, 318084, '', 20, 'b', 'Very good', 0, 13, 'dlandrum', 5, 1790831421],
      [2, 254708, '', 60, 'a', '', 0, 75, 'cardboardcarl', 4, 1790900000],
      [3, 318084, '', 15, 'b', 'Like new', 1, 0, 'heidi', 2, 1790800000],
      [4, 0, 'Vizzles Series 11: Garden Party (jigsaw puzzle)', 1, 'b', 'New', 0, 0, 'wendy', 0, 1790700000],
      [5, 254708, '', 0, '', '', 4, 0, 'sam', 0, 1790600000],
      [6, 318084, '', 0, '', 'New, sealed', 2, 0, 'kev', 1, 1791000000],
    ],
  };
  const all = listingsFrom(file);
  const base: FleaFilters = { query: '', mine: false, newOnly: false, saved: false, price: '', cond: '', minRating: 0, weight: [], sort: 'new', showGone: false, bggId: 0, seller: '' };
  const ctx = { myBggIds: new Set([254708]), saved: new Set([4]), seenAt: 1790850000 * 1000 };
  const ids = (f: Partial<FleaFilters>) => filterListings(all, { ...base, ...f }, ctx).map(l => l.id);

  it('filters by BGG rating "and up" and by weight band (listings without BGG numbers drop out)', () => {
    expect(ids({ minRating: 8 })).toContain(2);
    expect(ids({ minRating: 8 })).not.toContain(1);
    expect(ids({ weight: ['medium'] })).toContain(1);
    expect(ids({ weight: ['medium'] })).not.toContain(4);
    expect(ids({ weight: ['heavy'] })).toEqual([]);
    expect(ids({ weight: ['light', 'medium'] })).toEqual(ids({ weight: ['medium'] }));
  });

  it('reads the compact rows: game names and covers stored once per game', () => {
    expect(all[0].name).toBe('Furnace');
    expect(all[0].thumb).toBe('https://cf.geekdo-images.com/a__small/img/x=/pic5934958.png');
    expect(all[3].name).toContain('Vizzles');
    expect(all[3].thumb).toBe('');
    expect(all[2].sold).toBeTrue(); expect(all[4].removed).toBeTrue(); expect(all[5].claimed).toBeTrue();
  });

  it('price pill: price, auction with the highest bid, sold, removed, no price', () => {
    expect(pricePill(all[0])).toEqual({ text: '$20', tone: 'price' });
    expect(pricePill(all[1])).toEqual({ text: 'Bid $75+', tone: 'auction' });
    expect(pricePill(all[2])).toEqual({ text: '$15 · Sold?', tone: 'gone' });
    expect(pricePill(all[4]).text).toBe('Removed');
    expect(pricePill(all[5])).toEqual({ text: 'Ask seller', tone: 'ask' });
    expect(money(7.5)).toBe('$7.50');
  });

  it('hides sold and removed unless asked, then lists them last', () => {
    expect(ids({})).toEqual([6, 2, 1, 4]);
    expect(ids({ showGone: true }).slice(-2)).toEqual([3, 5]);
  });

  it('filters: my lists, new, saved, price, condition, one game, search by name or seller', () => {
    expect(ids({ mine: true })).toEqual([2]);
    expect(ids({ newOnly: true })).toEqual([6, 2]);
    expect(ids({ saved: true })).toEqual([4]);
    expect(ids({ price: 'u10' })).toEqual([4]);
    expect(ids({ price: '50+' })).toEqual([2], 'an auction counts at its highest bid');
    expect(ids({ cond: 'new' })).toEqual([6, 4]);
    expect(ids({ bggId: 318084 })).toEqual([6, 1]);
    expect(ids({ query: 'furnace' })).toEqual([6, 1]);
    expect(ids({ query: 'carl' })).toEqual([2]);
    expect(ids({ seller: 'dlandrum' })).toEqual([1], 'one seller (exact name, not a search)');
  });

  it('sorts by price with unpriced listings last, and by name', () => {
    expect(ids({ sort: 'low' })).toEqual([4, 1, 2, 6]);
    expect(ids({ sort: 'high' })[0]).toBe(2);
    expect(ids({ sort: 'az' })[0]).toBe(1);
  });

  it('shows crossed-out parts of a seller\'s text as crossed out', () => {
    expect(struckParts('~~BIN: $30~~ BIN: $25')).toEqual([{ text: 'BIN: $30', struck: true }, { text: ' BIN: $25', struck: false }]);
    expect(struckParts('plain')).toEqual([{ text: 'plain', struck: false }]);
  });

  it('flea season lasts until the day after the handover', () => {
    const x = { start: Date.UTC(2026, 10, 20, 1), end: Date.UTC(2026, 10, 20, 2), room: 'Reunion EFGH' };
    expect(inSeason(x, Date.UTC(2026, 10, 10))).toBeTrue();
    expect(inSeason(x, Date.UTC(2026, 10, 20, 20))).toBeTrue();
    expect(inSeason(x, Date.UTC(2026, 11, 17))).toBeFalse();
    expect(inSeason(null, Date.UTC(2026, 10, 10))).toBeFalse();
  });

  it('suggests the next bid and links to the listing on BGG', () => {
    expect(nextBid(all[0])).toBe(14);
    expect(nextBid({ ...all[1], bid: 0 })).toBe(60);
    expect(listingUrl('383945', 13268401)).toBe('https://boardgamegeek.com/geeklist/383945/item/13268401#item13268401');
  });
});

describe('flea market envelopes', () => {
  const file: FleaListFile = {
    listId: '1', games: { 1: ['Furnace', '', 0, 0, 0, 0, 0, 0], 2: ['Azul', '', 0, 0, 0, 0, 0, 0], 3: ['Brass', '', 0, 0, 0, 0, 0, 0] },
    rows: [
      [10, 1, '', 20, 'b', '', 0, 13, 'dlandrum', 0, 0],
      [11, 2, '', 25, 'b', '', 0, 0, 'dlandrum', 0, 0],
      [12, 3, '', 60, 'a', '', 0, 75, 'zed', 0, 0],
      [13, 2, '', 18, 'b', '', 0, 0, 'amy', 0, 0],
    ],
  };
  const listings = listingsFrom(file);

  it('groups buying listings by seller with exact totals; agreed amounts and auctions\' latest bids count', () => {
    const envs = envelopesFrom(listings, { items: { 10: { s: 1, b: true, pay: 15 }, 11: { s: 1, b: true }, 12: { s: 1, b: true }, 13: { s: 1 } }, tables: { zed: 'a3', dlandrum: 'C4' } });
    expect(envs.map(e => e.seller)).toEqual(['zed', 'dlandrum', 'amy'], 'by table (A3 before C4), only-saved last');
    expect(envs[1].total).toBe(40);
    expect(envs[0].total).toBe(75);
    expect(envs[2].buying).toBe(0);
    expect(envelopeLabel(envs[1])).toBe('dlandrum · Table C4 · Azul $25, Furnace $15 · Total $40');
  });

  it('an envelope is done when everything bought from that seller is picked up', () => {
    const envs = envelopesFrom(listings, { items: { 10: { s: 1, b: true, got: true }, 11: { s: 1, b: true, got: true } }, tables: {} });
    expect(envs[0].done).toBeTrue();
    expect(envelopesFrom(listings, { items: { 10: { s: 1, b: true, got: true }, 11: { s: 1, b: true } }, tables: {} })[0].done).toBeFalse();
  });
});

describe('flea market: when it was listed', () => {
  // 2026-10-03 9:15 PM in Dallas (UTC-5 in October) = 02:15 UTC on Oct 4.
  const posted = Date.UTC(2026, 9, 4, 2, 15);
  it('minutes and hours within a day, then the date and time in Dallas', () => {
    expect(listedText(posted, posted + 25 * 60000)).toBe('Listed 25 min ago');
    expect(listedText(posted, posted + 20 * 1000)).toBe('Listed 1 min ago');
    expect(listedText(posted, posted + 3 * 3600000)).toBe('Listed 3 h ago');
    expect(listedText(posted, posted + 3 * 864e5).replace(/\s/g, ' ')).toBe('Listed Oct 3, 9:15 PM');
  });
  it('keeps "PM" with its time (no-break space)', () => {
    expect(listedText(posted, posted + 3 * 864e5)).toContain('9:15 PM');
  });
  it('the opened listing says the day of the week too', () => {
    expect(listedLong(posted).replace(/\s/g, ' ')).toBe('Listed Sat, Oct 3 at 9:15 PM');
  });
});

describe('cleanDescription', () => {
  it('drops BGG\'s "Click here" line and empty template labels', () => {
    const d = 'Version:\nLanguage:\nCondition: Very Good\nBIN: $10\n\nClick here to view all my items available for sale';
    expect(cleanDescription(d)).toBe('Condition: Very Good\nBIN: $10');
  });
  it('keeps a label followed by a list, and strike marks on a dropped line', () => {
    expect(cleanDescription('Includes:\n- 2 promos')).toBe('Includes:\n- 2 promos');
    expect(cleanDescription('~~BIN: $30\nClick here to view all my items available for sale~~')).toBe('~~BIN: $30\n~~');
  });
});

describe('copiesCheapestFirst / listedShort', () => {
  const l = (id: number, kind: string, price: number, bid = 0) => ({ id, kind, price, bid, posted: id } as unknown as Parameters<typeof copiesCheapestFirst>[0][number]);
  it('sorts by price, an auction at its latest bid, unpriced last', () => {
    expect(copiesCheapestFirst([l(1, 'b', 40), l(2, 'a', 20, 31), l(3, '', 0), l(4, 'b', 25)]).map(x => x.id)).toEqual([4, 2, 1, 3]);
  });
  it('says the day only, without the clock time', () => {
    const now = Date.parse('2026-11-18T12:00:00-06:00');
    expect(listedShort(now - 5 * 60000, now)).toBe('Listed 5 min ago');
    expect(listedShort(Date.parse('2026-11-10T09:15:00-06:00'), now)).toBe('Listed Nov 10');
  });
});
