// Replays a con's real checkouts in order and scores the app's play-time guesses (2026-12-16).
//
// Fair test: each checkout is predicted only from what the app knew at that moment (past cons
// plus plays of this con that had already come back), then compared with when it really came
// back. Used by scripts/score-play-estimates.mjs; tested in scripts/test/replay-estimates.test.mjs.
import { readFileSync } from 'node:fs';
import ts from 'typescript';

/**
 * The app's own estimate math (src/app/util/play-estimate.ts), compiled on the fly so the
 * scoring can never drift from what phones run. That file imports nothing, so it compiles alone.
 */
export async function loadEstimateMath() {
  const src = readFileSync(new URL('../../src/app/util/play-estimate.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
}

/** How long after checkout the guess is checked: as it goes out, and 1 and 2 hours in. */
export const CHECKPOINTS = [0, 60, 120];

/** A tally holding one play (with its band). */
function onePlay(est, minutes) {
  const t = est.emptyTally();
  const i = est.BAND_EDGES.findIndex(edge => minutes < edge);
  t.sum = minutes; t.n = 1; t.banded = 1; t.bands[i === -1 ? est.BAND_EDGES.length : i] = 1;
  return t;
}

const combine = (est, ...tallies) => tallies.reduce((acc, t) => t ? est.addTally(acc, t) : acc, est.emptyTally());

/**
 * plays: [{ key, out, back (ms), minutes (open minutes) }] of the con being scored.
 * history / otherHistory: Map key -> Tally of time out (this season's past cons / the other
 * season's). baseGroups: Map group -> Tally over both. groupOf(key) -> { fine, coarse } | null.
 * Returns one record per guess: { at (checkpoint minutes), actual, guess: { mid, low?, high? } | null }.
 */
export function replay({ est, plays, history, otherHistory, baseGroups, groupOf, settings }) {
  const byOut = [...plays].sort((a, b) => a.out - b.out);
  const byBack = [...plays].sort((a, b) => a.back - b.back);
  const live = new Map(), liveGroups = new Map();
  const records = [];
  let j = 0;
  for (const p of byOut) {
    // Everything that came back before this checkout is known by now.
    for (; j < byBack.length && byBack[j].back <= p.out; j++) {
      const q = byBack[j], t = onePlay(est, q.minutes);
      live.set(q.key, combine(est, live.get(q.key), t));
      const g = groupOf(q.key);
      if (g) for (const name of new Set([g.fine, g.coarse])) liveGroups.set(name, combine(est, liveGroups.get(name), t));
    }
    const g = groupOf(p.key);
    const group = name => combine(est, baseGroups.get(name), liveGroups.get(name));
    const prior = g ? est.priorFrom(group(g.fine)) ?? est.priorFrom(group(g.coarse)) : null;
    const e = est.estimateTime(combine(est, history.get(p.key), live.get(p.key)), combine(est, otherHistory.get(p.key)), prior, settings);
    for (const at of CHECKPOINTS) {
      // At 1 or 2 hours in, only copies really still out then are asked about.
      if (at > 0 && p.minutes <= at) continue;
      records.push({ at, actual: p.minutes, guess: e ? est.expectedOut(e, at, settings) : null });
    }
  }
  return records;
}

const median = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const share = (xs, f) => xs.length ? xs.filter(f).length / xs.length : null;

/** Scorecard per checkpoint: how close the guesses were, and how often the range held the return. */
export function scorecard(records) {
  const out = {};
  for (const at of CHECKPOINTS) {
    const all = records.filter(r => r.at === at);
    const guessed = all.filter(r => r.guess);
    const errs = guessed.map(r => Math.abs(r.actual - r.guess.mid));
    const ranged = guessed.filter(r => r.guess.low != null && r.guess.high != null);
    out[at] = {
      checkouts: all.length,
      guessed: guessed.length,
      within15: share(errs, e => e <= 15),
      within30: share(errs, e => e <= 30),
      within60: share(errs, e => e <= 60),
      medianMiss: median(errs),
      ranged: ranged.length,
      inRange: share(ranged, r => r.actual >= r.guess.low && r.actual <= r.guess.high),
      medianRangeWidth: median(ranged.map(r => r.guess.high - r.guess.low)),
    };
  }
  return out;
}

/** One number to compare settings by: the typical miss over every guess (smaller is better). */
function overallMiss(records) {
  return median(records.filter(r => r.guess).map(r => Math.abs(r.actual - r.guess.mid))) ?? Infinity;
}

export const GRID = {
  priorStrength: [1, 2, 3, 5, 8],
  otherSeasonWeight: [0.25, 0.5, 1],
  minBanded: [3, 5, 10],
  rangeLow: [0.1, 0.15, 0.2, 0.25, 0.3, 0.35],
};

/**
 * Tries every combination of the grid. First the settings that move the typical time (smallest
 * typical miss; ties: most within 30 min), then the range: the one whose "usually between" held
 * the real return closest to half the time, which is what "usually" promises.
 */
export function tune(input, defaults) {
  let best = null;
  for (const priorStrength of GRID.priorStrength) for (const otherSeasonWeight of GRID.otherSeasonWeight) for (const minBanded of GRID.minBanded) {
    const settings = { ...defaults, priorStrength, otherSeasonWeight, minBanded };
    const records = replay({ ...input, settings });
    const miss = overallMiss(records);
    const w30 = share(records.filter(r => r.guess), r => Math.abs(r.actual - r.guess.mid) <= 30) ?? 0;
    if (!best || miss < best.miss || (miss === best.miss && w30 > best.w30)) best = { settings, miss, w30 };
  }
  let bestRange = null;
  for (const rangeLow of GRID.rangeLow) {
    const settings = { ...best.settings, rangeLow };
    const card = scorecard(replay({ ...input, settings }));
    const off = card[0].inRange == null ? Infinity : Math.abs(card[0].inRange - 0.5);
    if (!bestRange || off < bestRange.off) bestRange = { settings, off };
  }
  return bestRange.settings;
}
