// BGG.CON Virtual Flea Market: the con's GeekList, made into files the app reads (2026-12-16; owner:
// a section in the app to browse games people are selling, with box covers).
//
// Why files: phones never call BGG (the app's BGG token stays in GitHub), and a static file costs
// nothing, works offline and is served compressed by GitHub Pages.
//
// Output (public/flea/):
//   index.json        { listId, title, savedAt, listEditedAt, total, sellers, detailChunks }
//   list.json         { listId, rows: [[itemId, bggId, name, price, kind, cond, flags, bid, seller,
//                       comments, postedSec]], games: { bggId: [name, thumb, rating, weight, minP, maxP, minT, maxT] } }
//                       Each game is stored once (~6,000 games for ~10,700 listings); a row's name is ''
//                       when it's the game's own name. kind: 'b' buy it now / fixed price, 'a' auction
//                       ("bids from"), '' no price. flags: 1 = marked sold, 2 = claimed in the comments,
//                       4 = removed by the seller.
//   d/<itemId % 32>.json  { "<itemId>": { d: description, c: [[bySeller 0|1, user, dateSec, text]] } }
//                       Loaded only when a listing is opened (~120 KB each).
// Game covers, ratings, weight, players and time: from the app's BGG data for games in the con
// library (data/bgg-thumbs.json, public/bgg/ratings.json); other games are looked up once with the
// BGG XML API (20 per request, 5 s apart) and kept in data/flea-games.json for next time.
//
// Run from the BGG ratings workflow (flea_ids option), or locally from a saved list:
//   BGG_TOKEN=... FLEA_IDS=383945 node scripts/bgg-flea-market.mjs
//   node scripts/bgg-flea-market.mjs --xml data/flea-raw/383945.xml      (no token: cached game data only)
// Gentle with BGG like bgg-ratings.mjs: one request at a time, 5 s apart, waits on 202/429.
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { parseGeeklist, CHUNKS } from './lib/flea-parse.mjs';

const TOKEN = process.env.BGG_TOKEN;
const args = process.argv.slice(2);
const xmlFile = args[args.indexOf('--xml') + 1] && args.includes('--xml') ? args[args.indexOf('--xml') + 1] : null;
const IDS = (process.env.FLEA_IDS || '').split(',').map(s => s.trim()).filter(s => /^\d+$/.test(s));
if (!xmlFile && (!TOKEN || !IDS.length)) { console.error('Needs BGG_TOKEN and FLEA_IDS, or --xml <file>'); process.exit(1); }
const GAP_MS = 5000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const root = new URL('../', import.meta.url);

async function bgg(url) {
  for (let attempt = 1; attempt <= 12; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` } });
    if (res.status === 200) return res.text();
    if (res.status === 401 || res.status === 403 || res.status === 404) throw new Error(`BGG answered ${res.status} for ${url.split('?')[0]}`);
    // 202: BGG is preparing a big list (the first ask can take a minute or two).
    const wait = res.status === 202 ? 10000 : 15000 * Math.min(attempt, 4);
    console.log(`  BGG answered ${res.status}; waiting ${wait / 1000}s`);
    await sleep(wait);
  }
  throw new Error('BGG kept answering "not ready"');
}

const listId = xmlFile ? (xmlFile.match(/(\d+)\.xml$/) || [])[1] : IDS[0];
const xml = xmlFile ? readFileSync(xmlFile, 'utf8') : await bgg(`https://boardgamegeek.com/xmlapi/geeklist/${listId}?comments=1`);
const list = parseGeeklist(xml);
console.log(`"${list.title}": ${list.items.length} listings, ${new Set(list.items.map(i => i.seller)).size} sellers`);

// Game data: the app's own for library games, then the flea cache, then BGG for the rest.
const read = (p, fallback) => { try { return JSON.parse(readFileSync(new URL(p, root), 'utf8')); } catch { return fallback; } };
const libThumbs = read('data/bgg-thumbs.json', {});
const ratings = read('public/bgg/ratings.json', { games: {} }).games;
const cache = read('data/flea-games.json', {});
const gameOf = id => {
  if (!id) return null;
  const r = ratings[id];
  if (libThumbs[id] || r) { const box = r?.[12] || [0, 0, 0, 0]; return [libThumbs[id] || '', r?.[0] || 0, r?.[1] || 0, ...box]; }
  return cache[id] || null;
};
const missing = [...new Set(list.items.map(i => i.bggId).filter(id => id && !gameOf(id)))];
if (missing.length && TOKEN) {
  console.log(`${missing.length} games not in the app's BGG data: looking them up (${Math.ceil(missing.length / 20)} requests, ~${Math.ceil(missing.length / 20 * GAP_MS / 60000)} min)`);
  const attr = (s, re) => (s.match(re) || [])[1] || '';
  for (let i = 0; i < missing.length; i += 20) {
    const started = Date.now();
    try {
      const x = await bgg(`https://boardgamegeek.com/xmlapi2/thing?id=${missing.slice(i, i + 20).join(',')}&stats=1`);
      for (const item of x.split('<item ').slice(1)) {
        const id = Number(attr(item, /^[^>]*\bid="(\d+)"/));
        const num = re => Number(attr(item, re)) || 0;
        cache[id] = [attr(item, /<thumbnail>\s*([^<\s]+)\s*<\/thumbnail>/).replace('https://cf.geekdo-images.com/', '~'),
          Math.round(num(/<average value="([\d.]+)"/) * 10) / 10, Math.round(num(/<averageweight value="([\d.]+)"/) * 100) / 100,
          num(/<minplayers value="(\d+)"/), num(/<maxplayers value="(\d+)"/), num(/<minplaytime value="(\d+)"/), num(/<maxplaytime value="(\d+)"/)];
      }
    } catch (err) { console.log(`  batch skipped: ${err.message}`); }
    process.stdout.write(`\r  games ${Math.min(i + 20, missing.length)}/${missing.length}`);
    await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
  }
  console.log();
  mkdirSync(new URL('data/', root), { recursive: true });
  writeFileSync(new URL('data/flea-games.json', root), JSON.stringify(cache));
} else if (missing.length) {
  console.log(`${missing.length} games without cached BGG data (no token): they show a letter tile`);
}

// Write the app's files.
const out = new URL('public/flea/', root);
rmSync(new URL('d/', out), { recursive: true, force: true });
mkdirSync(new URL('d/', out), { recursive: true });
const games = {};
for (const i of list.items) if (i.bggId && !games[i.bggId]) games[i.bggId] = [i.name, ...(gameOf(i.bggId) || ['', 0, 0, 0, 0, 0, 0])];
const rows = list.items.map(i => [i.id, i.bggId, i.bggId && games[i.bggId][0] === i.name ? '' : i.name, i.price, i.kind, i.cond,
  (i.sold ? 1 : 0) | (i.claimed ? 2 : 0) | (i.removed ? 4 : 0), i.bid, i.seller, i.comments.length, i.posted]);
writeFileSync(new URL('list.json', out), JSON.stringify({ listId, rows, games }));
const chunks = Array.from({ length: CHUNKS }, () => ({}));
for (const i of list.items) chunks[i.id % CHUNKS][i.id] = { d: i.description, c: i.comments.map(c => [c.bySeller ? 1 : 0, c.user, c.date, c.text]) };
chunks.forEach((c, n) => writeFileSync(new URL(`d/${n}.json`, out), JSON.stringify(c)));
const index = { listId, title: list.title, savedAt: new Date().toISOString(), listEditedAt: list.editedAt, total: rows.length,
  sellers: new Set(list.items.map(i => i.seller)).size, detailChunks: CHUNKS };
writeFileSync(new URL('index.json', out), JSON.stringify(index, null, 1));
const size = f => Math.round(readFileSync(new URL(f, out)).length / 1024);
console.log(`Saved public/flea/: ${rows.length} listings (list.json ${size('list.json')} KB, details ${CHUNKS} files ~${size('d/0.json')} KB each); ${rows.filter(r => r[6] & 1).length} marked sold, ${rows.filter(r => r[6] & 4).length} removed, ${rows.filter(r => r[6] & 2).length} claimed, ${Object.values(games).filter(g => g[1]).length} of ${Object.keys(games).length} games with covers`);
if (!existsSync(new URL('index.json', out))) process.exit(1);
