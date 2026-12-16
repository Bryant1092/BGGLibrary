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
// Output (2026-12-15: categories, mechanics, expansions and details added for the game pop-up):
//  public/bgg/ratings.json  { fetchedAt, source, fields, games: { "<bggId>": [avgRating, weight, rank, bestMin,
//     bestMax, ratings, isExpansion, tags, expansions, bases, geekRating, weightVotes, [minPlayers, maxPlayers,
//     minMinutes, maxMinutes], kindRanks, series] }, tags: { "<tagId>": [name, 'c' | 'm'] }, series: { "<id>": name } }
//     avgRating 0–10 (1 decimal), weight 1–5 (2 decimals), rank 0 = not ranked, best* 0 = no poll result;
//     tags = category and mechanic ids; expansions = this game's expansions that are IN the library (BGG lists
//     every promo ever made, up to hundreds); bases = the base games an expansion needs. Loaded at start,
//     because the Library's filters and sorts need every game's numbers.
//  public/bgg/details/<bggId % 32>.json  { "<bggId>": { pa, d, age, year, img, lang, des, bn } } — players'
//     suggested age (median vote), description, minimum age on the box, year, full-size cover, language dependence (BGG poll, 1–5), designers, base game names.
//     Split in 32 files so opening a game downloads ~1/32 of the text, not all 8 MB.
// Test without saving (prints what was parsed): BGG_TEST_IDS=13,822 node scripts/bgg-ratings.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const TOKEN = process.env.BGG_TOKEN;
if (!TOKEN) { console.error('BGG_TOKEN is not set'); process.exit(1); }

const LIBRARY = 'https://tabletop.events/api/library/0AEB11DA-2B7D-11EC-B400-855F800FD618/librarygames';
const BGG = 'https://boardgamegeek.com/xmlapi2/thing'; // no "www": BGG says it can break authorization
const BATCH = 20, GAP_MS = 5000;
const CHUNKS = 32; // details files; must match BggDataService.CHUNKS in the app
const IMG_CHUNKS = 64; // cover-link files; must match IMG_CHUNKS in bgg-data.service.ts
const TEST_IDS = (process.env.BGG_TEST_IDS || '').split(',').map(Number).filter(n => n > 0);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Tabletop.Events' picture number per BGG id ("pic8402537"), most copies' first, for the edition
 * pictures below (2026-12-16).
 */
const ttePics = new Map();
// The file name's number (2026-12-16): links can contain "pic1" inside their random code.
const picOf = url => String(url || '').match(/\/(pic\d+)\.\w+$/)?.[1];
function notePic(g) {
  const id = Number(g.bgg_id), pic = picOf(g.bgg_icon_uri);
  if (!(id > 0) || !pic) return;
  const counts = ttePics.get(id) || ttePics.set(id, new Map()).get(id);
  counts.set(pic, (counts.get(pic) || 0) + 1);
}
const mainTtePic = id => [...(ttePics.get(id) || new Map())].sort((a, b) => b[1] - a[1])[0]?.[0];

// 1. Every BGG id in the library (in circulation), from Tabletop.Events, 4 pages at a time.
async function libraryIds() {
  const page = async n => {
    const q = new URLSearchParams({ _items_per_page: 100, _page_number: n, _order_by: 'name', is_in_circulation: '1', _include: 'bgg_icon_uri' }); // the picture link, for the edition pictures (2026-12-16)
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
  first.items.forEach(notePic);
  for (let p = 2; p <= pages; p += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, pages - p + 1) }, (_, i) => page(p + i)));
    batch.forEach(r => r.items.forEach(g => { const n = Number(g.bgg_id); if (n > 0) ids.add(n); notePic(g); }));
    process.stdout.write(`\r  library pages ${Math.min(p + 3, pages)}/${pages}`);
  }
  console.log();
  return [...ids].sort((a, b) => a - b);
}

// 2. One batch from BGG, with retries for "queued" and rate-limit answers.
async function bggBatch(ids, extra = 'stats=1') {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(`${BGG}?id=${ids.join(',')}&${extra}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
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
// BGG's text is XML-escaped HTML-escaped text (e.g. "&amp;mdash;", "&#10;" for line breaks): undo both.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', eacute: 'é', egrave: 'è', uuml: 'ü', ouml: 'ö', auml: 'ä',
  times: '×', deg: '°', copy: '©', reg: '®', trade: '™', middot: '·', laquo: '«', raquo: '»', ntilde: 'ñ', aacute: 'á', oacute: 'ó', iacute: 'í', uacute: 'ú' };
const decodeOnce = t => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : NAMED[e.toLowerCase()] ?? m);
const decode = t => decodeOnce(decodeOnce(t));
const DESC_MAX = 1500; // the pop-up shows ~300 characters with "More"; longer text is cut at a sentence
function shortDesc(text) {
  const t = decode(text).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (t.length <= DESC_MAX) return t;
  const cut = t.slice(0, DESC_MAX), end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'));
  return (end > DESC_MAX / 2 ? cut.slice(0, end + 1) : cut.trimEnd() + '…');
}
const tagNames = {};
const seriesNames = {};
const details = {};
const thumbs = {};
let libraryIdSet = new Set();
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
    // Categories (Party Game, Fantasy…) and mechanics (Cooperative Game, Deck Building…) as ids + one name list.
    const links = [...item.matchAll(/<link type="(boardgamecategory|boardgamemechanic|boardgameexpansion|boardgamedesigner|boardgamefamily)" id="(\d+)" value="([^"]*)"( inbound="true")?/g)];
    const tags = [];
    for (const [, type, tid, name] of links) {
      if (type !== 'boardgamecategory' && type !== 'boardgamemechanic') continue;
      tagNames[tid] = [decode(name), type === 'boardgamecategory' ? 'c' : 'm'];
      tags.push(Number(tid));
    }
    const isExp = /^[^>]*type="boardgameexpansion"/.test(item) ? 1 : 0;
    // On a base game, expansion links point to its expansions; on an expansion, inbound links point to its base games.
    const exps = links.filter(l => l[1] === 'boardgameexpansion' && !l[4] && (TEST_IDS.length || libraryIdSet.has(Number(l[2])))).map(l => Number(l[2]));
    const baseLinks = isExp ? links.filter(l => l[1] === 'boardgameexpansion' && l[4]).slice(0, 6) : [];
    // Added 2026-12-15 (owner's picks 1–6 from the "what else" report):
    // Geek rating: BGG's average pulled toward ~5.5 until a game has many ratings (what BGG ranks by);
    // fairer than a raw average for "Highest rated".
    const bayes = Math.round((Number(attr(item, /<bayesaverage value="([\d.]+)"/)) || 0) * 100) / 100;
    // How many people voted on the weight: a weight from 3 votes is flagged in the app.
    const weightVotes = Number(attr(item, /<numweights value="(\d+)"/)) || 0;
    // BGG's own box numbers, to fill the library's blanks (players / minutes).
    const num = name => Number(attr(item, new RegExp(`<${name} value="(\\d+)"`))) || 0;
    const box = [num('minplayers'), num('maxplayers'), num('minplaytime'), num('maxplaytime')];
    // Ranks within BGG's kinds ("#3 in Party Games"): { strategygames: 12, … }.
    const kindRanks = {};
    for (const r of item.matchAll(/<rank type="family"[^>]*name="(\w+)"[^>]*value="(\d+)"/g)) kindRanks[r[1]] = Number(r[2]);
    // Series ("Game: Catan", "Series: Exit: The Game"): family links of those two kinds only (BGG's other
    // families are themes, components, countries… not a series).
    const series = [];
    for (const [, type, fid, name] of links) {
      if (type !== 'boardgamefamily') continue;
      const n = decode(name);
      if (!/^(Game|Series): /.test(n)) continue;
      seriesNames[fid] = n.replace(/^(Game|Series): /, '');
      series.push(Number(fid));
    }
    out[id] = [Math.round(avg * 10) / 10, Math.round(weight * 100) / 100, rank, bestMin, bestMax, ratings, isExp, tags, exps,
      baseLinks.map(l => Number(l[2])), bayes, weightVotes, box, kindRanks, series];
    // Language dependence: the level most voters picked (1 = no text needed … 5 = unplayable in another language).
    const lpoll = item.match(/<poll name="language_dependence"[\s\S]*?<\/poll>/)?.[0] ?? '';
    let lang = 0, top = 0, lvotes = 0;
    for (const r of lpoll.matchAll(/<result level="(\d)"[^>]*numvotes="(\d+)"/g)) {
      const n = Number(r[2]); lvotes += n;
      if (n > top) { top = n; lang = Number(r[1]); }
    }
    // Age from players' votes ("players say 10+"): the median vote, from 10 votes or more.
    const apoll = item.match(/<poll name="suggested_playerage"[\s\S]*?<\/poll>/)?.[0] ?? '';
    const ages = [...apoll.matchAll(/<result value="(\d+)[^"]*" numvotes="(\d+)"/g)].map(r => [Number(r[1]), Number(r[2])]);
    const ageVotes = ages.reduce((n, [, v]) => n + v, 0);
    let playerAge = 0;
    if (ageVotes >= 10) {
      let seen = 0;
      for (const [age, v] of ages) { seen += v; if (seen >= ageVotes / 2) { playerAge = age; break; } }
    }
    // BGG's thumbnail: its only size between the original and Tabletop.Events' 100×100 — 150×150
    // for a square box, 5–13 KB (Dec 2026). Kept for the list pictures (build-shelf-index.mjs).
    thumbs[id] = attr(item, /<thumbnail>\s*([^<\s]+)\s*<\/thumbnail>/).replace('https://cf.geekdo-images.com/', '~');
    details[id] = {
      pa: playerAge,
      d: shortDesc(attr(item, /<description>([\s\S]*?)<\/description>/)),
      age: Number(attr(item, /<minage value="(\d+)"/)) || 0,
      year: Number(attr(item, /<yearpublished value="(-?\d+)"/)) || 0,
      img: attr(item, /<image>\s*([^<\s]+)\s*<\/image>/).replace('https://cf.geekdo-images.com/', '~'),
      lang: lvotes >= 3 ? lang : 0,
      des: links.filter(l => l[1] === 'boardgamedesigner' && l[3] !== '(Uncredited)').slice(0, 3).map(l => decode(l[3])),
      bn: baseLinks.map(l => decode(l[3])),
    };
  }
}

const ids = TEST_IDS.length ? TEST_IDS : await libraryIds();
libraryIdSet = new Set(TEST_IDS.length ? [] : ids);
console.log(`${ids.length} BGG games in the library; ${Math.ceil(ids.length / BATCH)} BGG requests (~${Math.ceil(ids.length / BATCH * GAP_MS / 60000)} min)`);
const games = {};
let failed = 0;
// Editions only (BGG_EDITIONS_ONLY=1, 2026-12-16): reuse the BGG data already saved (thumbnails and
// details) and only run the edition-picture step below, ~2 minutes instead of ~35.
const EDITIONS_ONLY = process.env.BGG_EDITIONS_ONLY === '1' && !TEST_IDS.length;
if (EDITIONS_ONLY) {
  Object.assign(thumbs, JSON.parse(readFileSync(new URL('../data/bgg-thumbs.json', import.meta.url), 'utf8')));
  for (let c = 0; c < CHUNKS; c++) Object.assign(details, JSON.parse(readFileSync(new URL(`../public/bgg/details/${c}.json`, import.meta.url), 'utf8')));
  console.log(`Editions only: reusing ${Object.keys(thumbs).length} saved thumbnails and ${Object.keys(details).length} details`);
}
for (let i = 0; i < (EDITIONS_ONLY ? 0 : ids.length); i += BATCH) {
  const started = Date.now();
  const xml = await bggBatch(ids.slice(i, i + BATCH));
  if (xml) parse(xml, games); else failed++;
  process.stdout.write(`\r  BGG ${Math.min(i + BATCH, ids.length)}/${ids.length}`);
  await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
}
console.log();
const got = Object.keys(games).length;

/*
 * Edition pictures (2026-12-16). For ~300 games (mostly "(English edition)" entries), Tabletop.Events
 * shows a picture that isn't BGG's main image: the picture of the edition the library has. The app
 * only swaps in a sharp picture when it's the same one (so the box on screen is the box on the
 * shelf), so those stayed at Tabletop.Events' soft 100x100. BGG lists each game's editions
 * ("versions") with their own pictures: when one has Tabletop.Events' exact picture, its sharp
 * thumbnail and full-size image replace BGG's main ones for that game. Test runs: every test id.
 */
const mismatched = ids.filter(id => thumbs[id] && (TEST_IDS.length || (mainTtePic(id) && picOf(thumbs[id]) !== mainTtePic(id))));
let editionHits = 0;
const editionLog = [];
console.log(`${mismatched.length} games show a different picture on Tabletop.Events; checking their editions (~${Math.ceil(mismatched.length / BATCH * GAP_MS / 60000)} min)`);
for (let i = 0; i < mismatched.length; i += BATCH) {
  const started = Date.now();
  const xml = await bggBatch(mismatched.slice(i, i + BATCH), 'versions=1');
  if (xml) {
    // Edition entries are <item type="boardgameversion"> inside their game's <item>.
    let game = 0;
    for (const chunk of xml.split('<item ').slice(1)) {
      const type = attr(chunk, /^[^>]*\btype="([^"]+)"/), id = Number(attr(chunk, /^[^>]*\bid="(\d+)"/));
      if (type !== 'boardgameversion') { game = id; continue; }
      const thumb = attr(chunk, /<thumbnail>\s*([^<\s]+)\s*<\/thumbnail>/), image = attr(chunk, /<image>\s*([^<\s]+)\s*<\/image>/);
      const want = TEST_IDS.length ? null : mainTtePic(game);
      if (TEST_IDS.length) editionLog.push(`  ${game} edition ${id} "${attr(chunk, /<name type="primary"[^>]*value="([^"]*)"/)}" ${picOf(image) || '(no picture)'}`);
      if (!want || !thumb || !image || picOf(image) !== want || picOf(thumbs[game]) === want) continue;
      thumbs[game] = thumb.replace('https://cf.geekdo-images.com/', '~');
      if (details[game]) details[game].img = image.replace('https://cf.geekdo-images.com/', '~');
      editionHits++;
    }
  }
  process.stdout.write(`\r  editions ${Math.min(i + BATCH, mismatched.length)}/${mismatched.length}`);
  await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
}
console.log(`\nEdition pictures: ${editionHits} of ${mismatched.length} games now get Tabletop.Events' own picture in sharp form`);

if (TEST_IDS.length) {
  console.log(editionLog.join('\n'));
  for (const id of TEST_IDS) console.log('TTE-less test: BGG main picture', id, picOf(thumbs[id]));
  // Test run: show what was parsed, save nothing.
  for (const id of TEST_IDS) console.log(id, JSON.stringify(games[id]), JSON.stringify({ ...details[id], d: details[id]?.d.slice(0, 120) }));
  console.log('tags', Object.keys(tagNames).length, 'series', JSON.stringify(seriesNames));
  process.exit(0);
}
if (!EDITIONS_ONLY && got < ids.length * 0.9) { console.error(`Only ${got} of ${ids.length} games came back (${failed} batches failed); not saving.`); process.exit(1); }
mkdirSync(new URL('../public/bgg/', import.meta.url), { recursive: true });
const fetchedAt = new Date().toISOString();
// Editions only: ratings.json is left as it is (nothing in it changed).
if (!EDITIONS_ONLY) writeFileSync(new URL('../public/bgg/ratings.json', import.meta.url), JSON.stringify({
  fetchedAt, source: 'BoardGameGeek XML API',
  fields: ['rating', 'weight', 'rank', 'bestMin', 'bestMax', 'ratings', 'isExpansion', 'tags', 'expansions', 'bases',
    'geekRating', 'weightVotes', 'box [minPlayers, maxPlayers, minMinutes, maxMinutes]', 'kindRanks', 'series'],
  games, tags: tagNames, series: seriesNames,
}));
const dir = new URL('../public/bgg/details/', import.meta.url);
mkdirSync(dir, { recursive: true });
const chunks = Array.from({ length: CHUNKS }, () => ({}));
for (const [id, d] of Object.entries(details)) chunks[Number(id) % CHUNKS][id] = d;
chunks.forEach((c, i) => writeFileSync(new URL(`${i}.json`, dir), JSON.stringify(c)));
// Just the full-size cover links, in 64 small files (~14 KB): "More like this" swaps them in for the
// cards on screen (2026-12-16). The details files are ~290 KB each, mostly descriptions, so reading
// cover links from them would cost more than the pictures. Same format as scripts/bgg-image-index.mjs.
const imgDir = new URL('../public/bgg/images/', import.meta.url);
mkdirSync(imgDir, { recursive: true });
const imgChunks = Array.from({ length: IMG_CHUNKS }, () => ({}));
for (const [id, d] of Object.entries(details)) if (d.img) imgChunks[Number(id) % IMG_CHUNKS][id] = d.img;
imgChunks.forEach((c, i) => writeFileSync(new URL(`${i}.json`, imgDir), JSON.stringify(c)));
// Thumbnails go into the search and shelf lists (build-shelf-index.mjs), not to phones directly:
// outside public/ so the app never downloads this file.
mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../data/bgg-thumbs.json', import.meta.url), JSON.stringify(thumbs));
console.log(EDITIONS_ONLY ? `Saved edition pictures (details, cover links, thumbnails)` : `Saved ${got} games (${failed} batches failed) to public/bgg/ratings.json`);
