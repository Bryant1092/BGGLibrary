// Shared by save-con-times.mjs and score-play-estimates.mjs (2026-12-16).
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
/** Same band text as the server writes. */
export const { BAND_COUNT, encodeBands, decodeBands, parsePlayLogEntry } = require('../../functions/play-bands.js');

/** Season of a con by name. MUST MATCH venueKey in src/app/config/venues.ts. */
export const season = name => /spring/i.test(name || '') ? 'BGG.CON Spring' : /^BGG\.CON/i.test(name || '') ? 'BGG.CON Fall' : null;
export const SEASON_FILES = { 'BGG.CON Fall': 'fall.json', 'BGG.CON Spring': 'spring.json' };

/** Saved cons (data/con-times/<conId>.json): { conId, conName, savedAt, games }. */
export const archiveDir = new URL('../../data/con-times/', import.meta.url);
export function readArchives() {
  try {
    return readdirSync(archiveDir).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(new URL(f, archiveDir), 'utf8')));
  } catch { return []; }
}

/** Firestore's REST format wraps every value in its type ({ stringValue: … }, { arrayValue: … }). */
export const fromRest = v => v == null ? null
  : 'stringValue' in v ? v.stringValue
  : 'integerValue' in v ? Number(v.integerValue)
  : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue
  : 'nullValue' in v ? null
  : 'timestampValue' in v ? v.timestampValue
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(fromRest)
  : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromRest(x)]))
  : null;
