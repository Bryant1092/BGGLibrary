// Downloads BoardGameGeek's rating, weight, rank and best player count for every game in the BGG
// convention library, into public/bgg/ratings.json (shipped with the app; phones never call BGG).
//
// Uses the BGG XML API with the app's approved token (non-commercial license, approved 2026-12-15).
// The token comes from the BGG_TOKEN environment variable (a GitHub Actions secret); it is never
// written anywhere. Run from the "BGG ratings" workflow before each con, or locally:
//   BGG_TOKEN=... node scripts/bgg-ratings.mjs
//
// Gentle by design (BGG's guidance; being blocked would break this for everyone):
//  - 20 games per request (the API's maximum), one request at a time, at least 5 s apart;
//  - 202 (queued) / 429 / 5xx: wait and retry with a growing pause, then give up on that batch.
// Library list: Tabletop.Events' public API (same source as npm run shelves), only for the BGG ids.
//
// Output: { fetchedAt, source, games: { "<bggId>": [avgRating, weight, rank, bestMin, bestMax, ratings] } }
// avgRating 0–10 (1 decimal), weight 1–5 (2 decimals), rank 0 = not ranked, best* 0 = no poll result.
import { mkdirSync, writeFileSync } from 'node:fs';

const TOKEN = process.env.BGG_TOKEN;
if (!TOKEN) { console.error('BGG_TOKEN is not set'); process.exit(1); }

const LIBRARY = 'https://tabletop.events/api/library/0AEB11DA-2B7D-11EC-B400-855F800FD618/librarygames';
const BGG = 'https://boardgamegeek.com/xmlapi2/thing'; // no "www": BGG says it can break authorization
const BATCH = 20, GAP_MS = 5000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1. Every BGG id in the library (in circulation), from Tabletop.Events, 4 pages at a time.
async function libraryIds() {
  const page = async n => {
    const q = new URLSearchParams({ _items_per_page: 100, _page_number: n, _order_by: 'name', is_in_circulation: '1' });
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const res = await fetch(`${LIBRARY}?${q}`);
        if (res.ok) return (await res.json()).result;
      } catch { /* retry */ }
      await sleep(3000 * attempt);
    }
    throw new Error(`Tabletop.Events page ${n} failed`);
  };
  const first = await page(1);
  const pages = Number(first.paging?.total_pages) || 1;
  const ids = new Set(first.items.map(g => Number(g.bgg_id)).filter(n => n > 0));
  for (let p = 2; p <= pages; p += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, pages - p + 1) }, (_, i) => page(p + i)));
    batch.forEach(r => r.items.forEach(g => { const n = Number(g.bgg_id); if (n > 0) ids.add(n); }));
    process.stdout.write(`\r  library pages ${Math.min(p + 3, pages)}/${pages}`);
  }
  console.log();
  return [...ids].sort((a, b) => a - b);
}

// 2. One batch from BGG, with retries for "queued" and rate-limit answers.
async function bggBatch(ids) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(`${BGG}?id=${ids.join(',')}&stats=1`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    if (res.status === 200) return res.text();
    if (res.status === 401 || res.status === 403) throw new Error(`BGG refused the token (${res.status})`);
    const wait = res.status === 202 ? 5000 : 15000 * attempt;
    console.log(`  BGG answered ${res.status}; waiting ${wait / 1000}s`);
    await sleep(wait);
  }
  return null;
}

// 3. The few fields we show, from BGG's XML (no XML library needed for these flat attributes).
const attr = (s, re) => { const m = s.match(re); return m ? m[1] : ''; };
function parse(xml, out) {
  for (const item of xml.split('<item ').slice(1)) {
    const id = Number(attr(item, /^[^>]*\bid="(\d+)"/));
    if (!id) continue;
    const avg = Number(attr(item, /<average value="([\d.]+)"/)) || 0;
    const weight = Number(attr(item, /<averageweight value="([\d.]+)"/)) || 0;
    const ratings = Number(attr(item, /<usersrated value="(\d+)"/)) || 0;
    const rank = Number(attr(item, /<rank type="subtype"[^>]*name="boardgame"[^>]*value="(\d+)"/)) || 0;
    // "Best with": player counts whose Best votes beat Recommended + Not recommended, from BGG's poll.
    const poll = item.match(/<poll name="suggested_numplayers"[\s\S]*?<\/poll>/)?.[0] ?? '';
    const best = [];
    let votes = 0;
    for (const r of poll.matchAll(/<results numplayers="(\d+)\+?">([\s\S]*?)<\/results>/g)) {
      const v = k => Number(attr(r[2], new RegExp(`value="${k}" numvotes="(\\d+)"`))) || 0;
      const b = v('Best'), rec = v('Recommended'), not = v('Not Recommended');
      votes = Math.max(votes, b + rec + not);
      if (b > 0 && b >= rec + not) best.push(Number(r[1]));
    }
    // Fewer than 10 votes isn't a real "best with": leave it blank.
    const bestMin = votes >= 10 && best.length ? Math.min(...best) : 0;
    const bestMax = votes >= 10 && best.length ? Math.max(...best) : 0;
    out[id] = [Math.round(avg * 10) / 10, Math.round(weight * 100) / 100, rank, bestMin, bestMax, ratings];
  }
}

const ids = await libraryIds();
console.log(`${ids.length} BGG games in the library; ${Math.ceil(ids.length / BATCH)} BGG requests (~${Math.ceil(ids.length / BATCH * GAP_MS / 60000)} min)`);
const games = {};
let failed = 0;
for (let i = 0; i < ids.length; i += BATCH) {
  const started = Date.now();
  const xml = await bggBatch(ids.slice(i, i + BATCH));
  if (xml) parse(xml, games); else failed++;
  process.stdout.write(`\r  BGG ${Math.min(i + BATCH, ids.length)}/${ids.length}`);
  await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
}
console.log();
const got = Object.keys(games).length;
if (got < ids.length * 0.9) { console.error(`Only ${got} of ${ids.length} games came back (${failed} batches failed); not saving.`); process.exit(1); }
mkdirSync(new URL('../public/bgg/', import.meta.url), { recursive: true });
writeFileSync(new URL('../public/bgg/ratings.json', import.meta.url), JSON.stringify({
  fetchedAt: new Date().toISOString(), source: 'BoardGameGeek XML API', fields: ['rating', 'weight', 'rank', 'bestMin', 'bestMax', 'ratings'], games,
}));
console.log(`Saved ${got} games (${failed} batches failed) to public/bgg/ratings.json`);
