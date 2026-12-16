// Saves a finished convention's "Most played this con" ranking as a file shipped with the app, for
// the Top 100 by con page (designed Dec 14–15, 2026; built Dec 16).
//
// Why a file, not the database: the live ranking (Firestore meta/conCheckouts, written by
// functions/index.js trackConCheckouts every 10 minutes during a con) is overwritten by the next
// con. Older cons can't be rebuilt later: Tabletop.Events only keeps a lifetime checkout count per
// copy. A static file costs no database reads, works offline and is free on the Spark plan.
//
// Run after each con ends, before the next con's library opens:
//   node scripts/save-con-top.mjs                (reads the test project, bgg-library-test)
//   node scripts/save-con-top.mjs bgg-library    (the friend's project)
// Writes public/con-top/<conId>.json (top 100) and updates public/con-top/index.json (newest first).
// The document is publicly readable (firestore.rules: meta/conCheckouts allow read: if true).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

const project = process.argv[2] || 'bgg-library-test';
const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/meta/conCheckouts`;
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

const conId = val(doc.conId), conName = val(doc.conName);
const games = (val(doc.games) || []).slice(0, 100).map(g => ({ name: g.name, ids: g.ids, count: g.count, thumb: g.thumb || '', bggId: g.bggId ?? null }));
if (!conId || !games.length) { console.error('No ranking in meta/conCheckouts'); process.exit(1); }

const total = (val(doc.games) || []).reduce((n, g) => n + (g.count || 0), 0);
const updatedAt = val(doc.updatedAt), countingSince = val(doc.countingSince);
const dir = new URL('../public/con-top/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`${conId}.json`, dir), JSON.stringify({ conId, conName, savedAt: new Date().toISOString(), updatedAt, countingSince, totalCheckouts: total, games }));

// The index lists every saved con, newest first (by when its counting started).
const indexFile = new URL('index.json', dir);
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : { cons: [] };
index.cons = index.cons.filter(c => c.conId !== conId);
index.cons.push({ conId, conName, countingSince, totalCheckouts: total, top: games[0] ? { name: games[0].name, count: games[0].count } : null });
index.cons.sort((a, b) => String(b.countingSince || '').localeCompare(String(a.countingSince || '')));
writeFileSync(indexFile, JSON.stringify(index, null, 1));
console.log(`Saved ${conName} (${conId}): ${games.length} games, ${total} checkouts in all, #1 ${games[0].name} (${games[0].count}×)`);
