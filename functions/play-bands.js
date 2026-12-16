// Time bands for play times (added 2026-12-16).
//
// Why bands: an average is dragged around by a few odd plays (a copy left at a table for 9 hours
// pulls a 40-minute game's average past an hour). Counting how many plays fell in each time band
// lets the app find the typical (median) time and, for a game that's already been out a while,
// how much longer it usually takes. One small text per game keeps the public document under
// Firestore's 1 MiB limit (Firestore can't store a list inside a list).
//
// MUST MATCH src/app/util/play-estimate.ts (BAND_EDGES, encodeBands/decodeBands).

/** Band upper edges in minutes: under 30, 30-60, ... 8-10 h, 10 h and over (12 bands). */
const BAND_EDGES = [30, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600];
const BAND_COUNT = BAND_EDGES.length + 1;

/** Which band a time falls in (0-11). */
function bandOf(minutes) {
  const i = BAND_EDGES.findIndex(edge => minutes < edge);
  return i === -1 ? BAND_EDGES.length : i;
}

/** [0,3,5,2,0,...] -> "0.3.5.2" (trailing zero bands dropped, "" when empty). */
function encodeBands(counts) {
  const c = [...(counts || [])];
  while (c.length && !c[c.length - 1]) c.pop();
  return c.join('.');
}

/** "0.3.5.2" -> 12 counts. */
function decodeBands(text) {
  const out = new Array(BAND_COUNT).fill(0);
  String(text || '').split('.').forEach((v, i) => { if (i < BAND_COUNT) out[i] = Number(v) || 0; });
  return out;
}

/**
 * Adds one time to a game's running totals (state.sums in meta/conPlayState, server-only):
 * field 'o' = time out, 's' = time on the shelf. Keeps the total, the count and the bands.
 * Totals saved before bands existed get bands from their next play on.
 */
function addPlayTime(sums, field, ms) {
  sums[field] += ms;
  sums[field + 'n'] += 1;
  const b = sums[field + 'b'] || (sums[field + 'b'] = new Array(BAND_COUNT).fill(0));
  b[bandOf(ms / 60000)] += 1;
}

/**
 * Public summary (meta/conPlayTimes), per game: [avg minutes out, plays, avg minutes on the
 * shelf, times] plus, once a game has any, [time-out bands, shelf bands] as "0.3.5.2" text.
 * Games without bands stay four numbers long so the document stays small.
 */
function publicPlayTimes(sums) {
  const games = {};
  for (const [k, s] of Object.entries(sums)) {
    const row = [s.on ? Math.round(s.o / s.on / 60000) : 0, s.on, s.sn ? Math.round(s.s / s.sn / 60000) : 0, s.sn];
    const ob = encodeBands(s.ob), sb = encodeBands(s.sb);
    if (ob || sb) row.push(ob, sb);
    games[k] = row;
  }
  return games;
}

/**
 * One play for the play log (conPlayLog): "outSeconds|backSeconds|openMinutes|key". The key
 * goes last because a "name:" key can contain any character, "|" included.
 */
function playLogEntry(key, outMs, backMs, openMsCounted) {
  return `${Math.round(outMs / 1000)}|${Math.round(backMs / 1000)}|${Math.round(openMsCounted / 60000)}|${key}`;
}

/** The entry back as { key, out, back (ms), minutes (open minutes) }. */
function parsePlayLogEntry(text) {
  const [out, back, minutes, ...key] = String(text).split('|');
  return { key: key.join('|'), out: Number(out) * 1000, back: Number(back) * 1000, minutes: Number(minutes) };
}

const dallasDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Dallas date (YYYY-MM-DD) of the entry's checkout: which day's log document it goes in. */
function playLogDay(entry) {
  return dallasDay.format(new Date(parsePlayLogEntry(entry).out));
}

module.exports = { BAND_EDGES, BAND_COUNT, bandOf, encodeBands, decodeBands, addPlayTime, publicPlayTimes, playLogEntry, parsePlayLogEntry, playLogDay };
