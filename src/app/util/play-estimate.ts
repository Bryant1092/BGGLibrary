/**
 * Play-time estimates for the game pop-up: how long a game is usually out per checkout, how long
 * it usually sits on the shelf, and, for a copy that's out now, when it's likely back.
 * Designed with the owner on 2026-12-16.
 *
 * The numbers come from three places, best first:
 * 1. This game at this season's cons (BGG.CON = Fall, BGG.Spring = Spring), past cons
 *    (public/con-times/*.json, scripts/save-con-times.mjs) and the con happening now
 *    (meta/conPlayTimes), added together play by play. Pooling by count means there's no
 *    sudden switch from "history" to "live": each new play this con simply joins the pile.
 * 2. This game at the other season's cons, counted at half weight (a different crowd and
 *    library, but the same game).
 * 3. Similar games: same BGG play time and weight range. A game with only 1-2 plays of its own
 *    is pulled toward what similar games do ("Bayesian shrinkage"), so one odd play can't make
 *    a 30-minute game look like a 4-hour one. settings.priorStrength plays' worth.
 *    With no similar-games data, the library's own all-time average from Tabletop.Events.
 *
 * Typical time is the median (half the plays were shorter), from time bands, once there are
 * settings.minBanded plays with bands; until then the average. "Likely back" for a copy already out a
 * while uses only plays at least that long (a game out 2 hours isn't "back in 40 minutes").
 *
 * Every time is library-open minutes: midnight to 8 AM doesn't count (same as the server).
 */

/** Band upper edges in minutes. MUST MATCH functions/play-bands.js. */
export const BAND_EDGES = [30, 60, 90, 120, 150, 180, 240, 300, 360, 480, 600];
export const BAND_COUNT = BAND_EDGES.length + 1;
/** The last band (10 h and over) is open-ended; treated as 2 hours wide for in-band math. */
const LAST_BAND_WIDTH = 120;

/**
 * The knobs of the estimate (2026-12-16). These defaults are judgment; after each con,
 * scripts/score-play-estimates.mjs replays that con's real checkouts, scores the predictions
 * and saves the settings that predicted best in public/con-times/tuning.json, which the app
 * uses instead (PlayHistoryService). This file must not import anything: the script
 * compiles it on its own so the app and the scoring use exactly the same math.
 */
export interface EstimateSettings {
  /** How many plays' worth the similar-games estimate counts for. */
  priorStrength: number;
  /** The other season's plays count this much (0.5 = two plays there are worth one here). */
  otherSeasonWeight: number;
  /** Plays with bands needed before the median is used instead of the average. */
  minBanded: number;
  /**
   * Where "usually between" starts: 0.25 = the range holds the middle half of past plays. Tuned
   * so that about half of real returns land inside it.
   */
  rangeLow: number;
}

export const DEFAULT_SETTINGS: EstimateSettings = { priorStrength: 3, otherSeasonWeight: 0.5, minBanded: 5, rangeLow: 0.25 };
/** Plays a similar-games group needs before it's trusted as a prior. */
export const MIN_GROUP = 20;

/** "0.3.5.2" -> 12 counts. MUST MATCH functions/play-bands.js decodeBands. */
export function decodeBands(text: string | undefined | null): number[] {
  const out = new Array(BAND_COUNT).fill(0);
  String(text || '').split('.').forEach((v, i) => { if (i < BAND_COUNT) out[i] = Number(v) || 0; });
  return out;
}

/** Times added together: total minutes, how many, and how many fell in each band. */
export interface Tally {
  /** Total minutes. */
  sum: number;
  n: number;
  bands: number[];
  /** How many of n have a band (cons saved before 2026-12-16 have none). */
  banded: number;
}

export function emptyTally(): Tally {
  return { sum: 0, n: 0, bands: new Array(BAND_COUNT).fill(0), banded: 0 };
}

/** a += b × weight (changes a). */
export function addTally(a: Tally, b: Tally, weight = 1): Tally {
  a.sum += b.sum * weight;
  a.n += b.n * weight;
  a.banded += b.banded * weight;
  b.bands.forEach((c, i) => a.bands[i] += c * weight);
  return a;
}

/** A tally from a total (or average × count) plus band text. */
export function tallyOf(sum: number, n: number, bandText?: string): Tally {
  const bands = decodeBands(bandText);
  return { sum, n, bands, banded: bands.reduce((s, c) => s + c, 0) };
}

/** Time (minutes) by which a share q (0–1) of the plays were done, from band counts. */
export function quantileFromBands(bands: number[], q: number): number {
  const total = bands.reduce((s, c) => s + c, 0);
  if (!total) return 0;
  let target = q * total;
  for (let i = 0; i < bands.length; i++) {
    const lo = i ? BAND_EDGES[i - 1] : 0;
    const hi = i < BAND_EDGES.length ? BAND_EDGES[i] : lo + LAST_BAND_WIDTH;
    if (bands[i] >= target && bands[i] > 0) return lo + (hi - lo) * (target / bands[i]);
    target -= bands[i];
  }
  return BAND_EDGES[BAND_EDGES.length - 1];
}

/** Share of plays that took longer than t minutes (plays spread evenly within each band). */
function longerThan(bands: number[], t: number): number {
  const total = bands.reduce((s, c) => s + c, 0);
  if (!total) return 0;
  let left = 0;
  for (let i = 0; i < bands.length; i++) {
    const lo = i ? BAND_EDGES[i - 1] : 0;
    const hi = i < BAND_EDGES.length ? BAND_EDGES[i] : lo + LAST_BAND_WIDTH;
    if (t <= lo) left += bands[i];
    else if (t < hi) left += bands[i] * (hi - t) / (hi - lo);
  }
  return left / total;
}

/** What similar games do (or the library's own average), used to steady games with few plays. */
export interface Prior {
  /** Typical minutes (average). */
  minutes: number;
  /** Band shares (sum 1) when known, so the prior also shapes the median. */
  shares?: number[];
  kind: 'similar' | 'library';
}

export interface TimeEstimate {
  /** Typical minutes. */
  minutes: number;
  /**
   * "Usually between" range in minutes (settings.rangeLow to 1 - rangeLow of past plays), only
   * from bands: an average alone says nothing about how spread out the plays are.
   */
  low?: number;
  high?: number;
  /** Weighted band counts behind a median, null when it's an average. */
  bands: number[] | null;
  /** This game's own plays (both seasons, not weighted). */
  plays: number;
  /** Where most of the number comes from: the game itself, or its similar-games prior. */
  basis: 'own' | 'mixed' | 'similar' | 'library';
}

/**
 * Typical time for one game. thisSeason already includes the con happening now.
 * null when there's nothing to go on at all.
 */
export function estimateTime(thisSeason: Tally, otherSeason: Tally, prior: Prior | null,
  settings: EstimateSettings = DEFAULT_SETTINGS): TimeEstimate | null {
  const w = settings.otherSeasonWeight;
  const ownN = thisSeason.n + w * otherSeason.n;
  const k = prior ? settings.priorStrength : 0;
  if (ownN + k <= 0) return null;
  const plays = thisSeason.n + otherSeason.n;
  // Share of the answer that is the prior: k prior plays vs ownN real ones.
  const priorShare = k / (ownN + k);
  const basis: TimeEstimate['basis'] = priorShare < 0.25 ? 'own' : plays > 0 ? 'mixed' : prior!.kind;

  const banded = thisSeason.banded + w * otherSeason.banded;
  if (banded >= settings.minBanded) {
    const bands = addTally(addTally(emptyTally(), thisSeason), otherSeason, w).bands;
    if (prior?.shares) prior.shares.forEach((s, i) => bands[i] += s * k);
    return {
      minutes: Math.round(quantileFromBands(bands, 0.5)),
      low: Math.round(quantileFromBands(bands, settings.rangeLow)),
      high: Math.round(quantileFromBands(bands, 1 - settings.rangeLow)),
      bands, plays, basis,
    };
  }
  const sum = thisSeason.sum + w * otherSeason.sum + (prior ? k * prior.minutes : 0);
  return { minutes: Math.round(sum / (ownN + k)), bands: null, plays, basis };
}

/** Likely total minutes out for a copy that's out: typical, plus a range when there are bands. */
export interface ExpectedOut { mid: number; low?: number; high?: number; }

/**
 * Likely total minutes out for a copy already out `elapsed` open minutes, using only plays
 * that lasted at least that long ("given it's been out 2 hours…"). Without bands: the typical
 * time while it's still ahead, else null (no honest guess). null too once it's out longer than
 * nearly every play (5%).
 */
export function expectedOut(est: TimeEstimate, elapsed: number, settings: EstimateSettings = DEFAULT_SETTINGS): ExpectedOut | null {
  if (!est.bands) return elapsed < est.minutes ? { mid: est.minutes } : null;
  const still = elapsed > 0 ? longerThan(est.bands, elapsed) : 1;
  if (still < 0.05) return null;
  // Of the plays still going at `elapsed`, the time by which a share p of them were done.
  const at = (p: number) => Math.max(elapsed, Math.round(quantileFromBands(est.bands!, 1 - still * (1 - p))));
  return { mid: at(0.5), low: at(settings.rangeLow), high: at(1 - settings.rangeLow) };
}

/** BGG play-time ranges (box maximum, minutes) for similar games. */
const TIME_GROUPS = [20, 45, 75, 120, 180];
/** BGG weight ranges: light under 2, medium under 3, heavy. */
const WEIGHT_GROUPS = [2, 3];

/**
 * Similar-games group for a game from its BGG box time and weight, e.g. "t2w1", or "t2" when the
 * weight is unknown; null without a play time.
 */
export function similarGroup(boxMinutes: number, weight: number): { fine: string; coarse: string } | null {
  if (!(boxMinutes > 0)) return null;
  const t = TIME_GROUPS.findIndex(m => boxMinutes <= m);
  const coarse = `t${t === -1 ? TIME_GROUPS.length : t}`;
  if (!(weight > 0)) return { fine: coarse, coarse };
  const w = WEIGHT_GROUPS.findIndex(x => weight < x);
  return { fine: `${coarse}w${w === -1 ? WEIGHT_GROUPS.length : w}`, coarse };
}

/** A group's tally as a prior, if it has enough plays (bands only if enough of those too). */
export function priorFrom(group: Tally | undefined): Prior | null {
  if (!group || group.n < MIN_GROUP) return null;
  const shares = group.banded >= MIN_GROUP ? group.bands.map(c => c / group.banded) : undefined;
  return { minutes: group.sum / group.n, shares, kind: 'similar' };
}
