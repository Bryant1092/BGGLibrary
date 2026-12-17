// Reads a BGG.CON Virtual Flea Market GeekList (BGG XML API v1) into listings (2026-12-16).
// Sellers write free text, mostly from a community posting tool's template ("Condition: Very Good
// ... Starting Bid (SB): $10 Buy it Now (BIN): $20"), so price, type and condition are read with
// patterns measured on the 2026 list (10,696 listings): 86% have a $ price, 61% Buy it now, 14%
// auctions; sold is marked several ways ("SOLD", "+sold+", "Sold to …", struck-through text).
// Tested in scripts/test/flea-parse.test.mjs.

/** Detail files: listing id % CHUNKS (must match FLEA_CHUNKS in the app's flea-market.service.ts). */
export const CHUNKS = 32;
const DESC_MAX = 1500, COMMENT_MAX = 600;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', deg: '°', times: '×' };
export const decode = t => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : NAMED[e.toLowerCase()] ?? m);

/**
 * BGG's markup ("BBCode") to plain text. Struck-through text ([-]…[/-], how sellers cross out sold
 * items or old prices) becomes ~~…~~ so the app can still show it crossed out.
 */
export function bbText(raw) {
  let t = decode(decode(raw || ''));
  t = t.replace(/\[-\]([\s\S]*?)\[\/-\]/g, (m, x) => x.trim() ? `~~${x.trim()}~~` : '');
  t = t.replace(/\[(thing|user|boardgame|geeklist|person|family)=[^\]]*\]([\s\S]*?)\[\/\1\]/gi, '$2');
  t = t.replace(/\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi, '$1').replace(/\[url\]([\s\S]*?)\[\/url\]/gi, '$1');
  t = t.replace(/\[imageid=[^\]]*\]/gi, '').replace(/\[geeklist=\d+\]\[\/geeklist\]/gi, '');
  t = t.replace(/:[a-z][a-z0-9]*:/gi, '');                       // BGG emoticons like :arrowE:
  t = t.replace(/\[\/?[a-z]+(=[^\]]*)?\]/gi, '');                  // remaining tags: b, i, size=…, COLOR=…, center…
  t = t.replace(/[ \t]+/g, ' ').split('\n').map(l => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return t;
}
const unstruck = t => t.replace(/~~[\s\S]*?~~/g, ' ');
const money = s => Math.round(Number(s) * 100) / 100;

/** Price and type from the seller's text (crossed-out text ignored). */
export function priceOf(text) {
  const t = unstruck(text);
  const bin = t.match(/(?:\bBIN\b|buy[- ]it[- ]now)[^$\d\n]{0,20}\$\s?(\d+(?:\.\d\d)?)/i);
  const sb = t.match(/(?:starting bid|\bSB\b|opening bid|start(?:ing)? at)[^$\d\n]{0,20}\$\s?(\d+(?:\.\d\d)?)/i);
  const auction = /\bauction\b|starting bid|\bSB\b/i.test(t);
  if (bin) return { price: money(bin[1]), kind: 'b' };
  if (sb || auction) {
    const any = sb || t.match(/\$\s?(\d+(?:\.\d\d)?)/);
    return { price: any ? money(any[1]) : 0, kind: 'a' };
  }
  const any = t.match(/\$\s?(\d+(?:\.\d\d)?)/);
  return any ? { price: money(any[1]), kind: 'b' } : { price: 0, kind: '' };
}

const CONDITIONS = [
  [/new in shrink|\bNIS\b|\bBNIS\b|sealed|shrink[- ]?wrapped|still in shrink/i, 'New, sealed'],
  [/like new|mint\b|excellent/i, 'Like new'],
  [/very good/i, 'Very good'],
  [/\bgood\b/i, 'Good'],
  [/\bfair\b|acceptable|worn/i, 'Fair'],
  [/\bnew\b/i, 'New'],
];
/** Condition, normalized to a few words people compare by. '' when the seller doesn't say. */
export function conditionOf(text) {
  const t = unstruck(text);
  const said = (t.match(/condition\s*:?\s*([^\n.;]{2,40})/i) || [])[1] || '';
  for (const [re, label] of CONDITIONS) if (re.test(said)) return label;
  // No "Condition:" line: only the clearest words anywhere in the text.
  for (const [re, label] of CONDITIONS.slice(0, 2)) if (re.test(t)) return label;
  return '';
}

/** Marked sold by the seller: near the top, where sellers put it. */
export function isSold(text) {
  const top = unstruck(text).slice(0, 120);
  // How sellers mark it: "SOLD" in capitals, "Sold to …", "+sold+", or "sold"/"traded" first thing.
  // Not any "sold" ("Never sold before?" is a description).
  // "Sold to:" with nothing after it is the posting tool's empty template field, not a sale.
  return /\bSOLD\b/.test(top) || /\+sold\+|\bsold to\s*[^\s:]|\b(is|was) sold\b|\bsold out\b/i.test(top) || /^\W*(sold|traded)\b/i.test(top.trim());
}

/**
 * The seller said it's sold in a comment ("Sold to Heidi", "SOLD", "sold!"), which many do
 * instead of editing the listing (seen on the 2026 list).
 */
export function soldInComments(comments) {
  return comments.some(c => c.bySeller && (/\bSOLD\b|\+sold\+/.test(c.text) || /^\W*(sold|traded)\b|\bsold to\s*[^\s:]|\bit'?s sold\b|\bis sold\b/i.test(c.text)));
}

/** Taken down by the seller: "removed", "withdrawn" (also misspelled), "auction closed", or all crossed out. */
export function isRemoved(text) {
  const top = unstruck(text).slice(0, 120);
  return /\+?removed\+?|\bwithd[a-z]*wn\b|no longer (available|for sale)|auction (is )?(closed|ended|over)|not available/i.test(top)
    || (/~~/.test(text) && !unstruck(text).replace(/\s+/g, ''));
}

/** Someone said they'll take it (a buyer's comment), which usually means it's spoken for. */
export const CLAIM = /\b(i'?ll|i’ll|i will|i'd|i’d|i would) (take|buy|like)\b|\bdibs\b|\bclaim(ed)?\b|\bmine\b/i;

/** Highest bid in buyers' short comments ("$13", "bid $20", "$15 please"), 0 when none. */
export function latestBid(comments) {
  let top = 0;
  for (const c of comments) {
    if (c.bySeller || c.text.length > 80) continue;
    const m = c.text.match(/^\s*(?:bid\s*:?\s*)?\$\s?(\d+(?:\.\d\d)?)/i) || c.text.match(/\bbid\s*(?:of\s*)?\$\s?(\d+(?:\.\d\d)?)/i);
    if (m) top = Math.max(top, money(m[1]));
  }
  return top;
}

const attr = (s, name) => (s.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1] || '';
const secs = d => Math.round((Date.parse(d) || 0) / 1000);

/** The whole list: { title, editedAt, items }. The organizer's RULES entries are left out. */
export function parseGeeklist(xml) {
  const head = xml.slice(0, xml.indexOf('<item ') > 0 ? xml.indexOf('<item ') : 4000);
  const title = decode((head.match(/<title>([^<]*)<\/title>/) || [])[1] || '');
  const editedAt = Number((head.match(/<editdate_timestamp>(\d+)/) || [])[1]) || 0;
  const items = [];
  for (const chunk of xml.split('<item ').slice(1)) {
    const tag = chunk.slice(0, chunk.indexOf('>'));
    const objectName = decode(attr(tag, 'objectname'));
    if (/^rules$/i.test(objectName.trim())) continue;
    const seller = decode(attr(tag, 'username'));
    const body = bbText((chunk.match(/<body>([\s\S]*?)<\/body>/) || [])[1]);
    const comments = [...chunk.matchAll(/<comment ([^>]*)>([\s\S]*?)<\/comment>/g)].map(m => {
      const user = decode(attr(m[1], 'username'));
      return { user, bySeller: user === seller, date: secs(attr(m[1], 'postdate')), text: bbText(m[2]).slice(0, COMMENT_MAX) };
    });
    // Not a game on BGG ("Outside the Scope of BGG", accessories): the seller's first line names it.
    const subtype = attr(tag, 'subtype');
    const isGame = subtype === 'boardgame' && !/outside the scope/i.test(objectName);
    const firstLine = (body.split('\n').find(l => l.trim() && !/^~~/.test(l) && !/^(\+?sold|\+?removed|withdr|auction closed)/i.test(l.trim())) || '').replace(/[.:]$/, '').slice(0, 90);
    const name = isGame ? objectName : (firstLine || objectName);
    const { price, kind } = priceOf(body);
    const buyers = comments.filter(c => !c.bySeller);
    items.push({
      id: Number(attr(tag, 'id')), bggId: isGame ? Number(attr(tag, 'objectid')) || 0 : 0, name, seller, posted: secs(attr(tag, 'postdate')),
      price, kind, cond: conditionOf(body), sold: isSold(body) || soldInComments(comments), removed: !isSold(body) && isRemoved(body), claimed: buyers.some(c => CLAIM.test(c.text)), bid: latestBid(comments),
      description: body.slice(0, DESC_MAX), comments,
    });
  }
  return { title, editedAt, items };
}
