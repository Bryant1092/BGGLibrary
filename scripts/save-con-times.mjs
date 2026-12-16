// Saves a finished convention's play times (time out per checkout, time on the shelf) and adds
// them to its season's history file, which ships with the app (built 2026-12-16).
//
// Why: the live numbers (Firestore meta/conPlayTimes, written by functions/index.js trackPlayTimes
// every 10 minutes during a con) are wiped when the next con starts. Kept con after con, they make
// the pop-up's "usually out about…" and "often back around…" better every year. Fall (BGG.CON,
// Hyatt Regency Dallas) and Spring (BGG.Spring, Hyatt Regency DFW) are kept apart: different
// crowds, different library. The app blends them itself (util/play-estimate.ts).
//
// Run after each con ends, before the next con's library opens (with save-con-top.mjs):
//   node scripts/save-con-times.mjs                (reads the test project, bgg-library-test)
//   node scripts/save-con-times.mjs bgg-library    (the friend's project)
//   node scripts/save-con-times.mjs --rebuild      (only rebuild the season files from data/)
// Writes data/con-times/<conId>.json (the con's own numbers, kept in the repo, not shipped) and
// rebuilds public/con-times/fall.json and spring.json from every saved con.
// Size: ~3,000 games a season, ~40 bytes each without bands (~120 KB), stays about that size as
// cons are added because each game's numbers are added together, not listed per con.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Same band text as the server writes (functions/play-bands.js).
const { BAND_COUNT, encodeBands, decodeBands } = require('../functions/play-bands.js');

const args = process.argv.slice(2);
const rebuildOnly = args.includes('--rebuild');
const project = args.find(a => !a.startsWith('--')) || 'bgg-library-test';
const archiveDir = new URL('../data/con-times/', import.meta.url);
const outDir = new URL('../public/con-times/', import.meta.url);
mkdirSync(archiveDir, { recursive: true });
mkdirSync(outDir, { recursive: true });

/** MUST MATCH venueKey in src/app/config/venues.ts. */
const season = name => /spring/i.test(name || '') ? 'BGG.CON Spring' : /^BGG\.CON/i.test(name || '') ? 'BGG.CON Fall' : null;
const SEASON_FILES = { 'BGG.CON Fall': 'fall.json', 'BGG.CON Spring': 'spring.json' };

if (!rebuildOnly) {
  const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/meta/conPlayTimes`;
  const res = await fetch(url);
  if (!res.ok) { console.error(`Firestore answered ${res.status}`); process.exit(1); }
  const doc = (await res.json()).fields;
  // Firestore's REST format wraps every value in its type ({ stringValue: … }, { arrayValue: … }).
  const val = v => v == null ? null
    : 'stringValue' in v ? v.stringValue
    : 'integerValue' in v ? Number(v.integerValue)
    : 'doubleValue' in v ? v.doubleValue
    : 'booleanValue' in v ? v.booleanValue
    : 'nullValue' in v ? null
    : 'timestampValue' in v ? v.timestampValue
    : 'arrayValue' in v ? (v.arrayValue.values || []).map(val)
    : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)]))
    : null;
  const conId = val(doc.conId), conName = val(doc.conName), games = val(doc.games) || {};
  if (!conId || !Object.keys(games).length) { console.error('No play times in meta/conPlayTimes'); process.exit(1); }
  if (!season(conName)) { console.error(`"${conName}" isn't a BGG.CON or BGG.Spring; not saved`); process.exit(1); }
  writeFileSync(new URL(`${conId}.json`, archiveDir), JSON.stringify({ conId, conName, savedAt: new Date().toISOString(), updatedAt: val(doc.updatedAt), games }));
  console.log(`Saved ${conName} (${conId}): ${Object.keys(games).length} games`);
}

// Rebuild each season from every saved con. Per game: [total minutes out, plays, total minutes on
// the shelf, times, out bands, shelf bands]. Totals (not averages) so cons add up correctly; a
// con saved before bands existed (BGG.CON 2026) adds to the totals but not to the bands.
const seasons = Object.fromEntries(Object.keys(SEASON_FILES).map(s => [s, { cons: [], games: {} }]));
for (const file of readdirSync(archiveDir).filter(f => f.endsWith('.json'))) {
  const con = JSON.parse(readFileSync(new URL(file, archiveDir), 'utf8'));
  const target = seasons[season(con.conName)];
  if (!target) continue;
  target.cons.push({ conId: con.conId, conName: con.conName, games: Object.keys(con.games).length });
  for (const [key, [avgOut, plays, avgShelf, times, ob, sb]] of Object.entries(con.games)) {
    const t = target.games[key] || (target.games[key] = [0, 0, 0, 0, new Array(BAND_COUNT).fill(0), new Array(BAND_COUNT).fill(0)]);
    t[0] += avgOut * plays; t[1] += plays; t[2] += avgShelf * times; t[3] += times;
    decodeBands(ob).forEach((n, i) => t[4][i] += n);
    decodeBands(sb).forEach((n, i) => t[5][i] += n);
  }
}
for (const [name, s] of Object.entries(seasons)) {
  const games = {};
  for (const [key, [o, on, sh, sn, ob, sb]] of Object.entries(s.games)) {
    const row = [o, on, sh, sn];
    const obText = encodeBands(ob), sbText = encodeBands(sb);
    if (obText || sbText) row.push(obText, sbText);
    games[key] = row;
  }
  s.cons.sort((a, b) => a.conName.localeCompare(b.conName));
  writeFileSync(new URL(SEASON_FILES[name], outDir), JSON.stringify({ season: name, savedAt: new Date().toISOString(), cons: s.cons, games }));
  console.log(`${SEASON_FILES[name]}: ${s.cons.length} con(s), ${Object.keys(games).length} games`);
}
