// Run: node --test scripts/test   (also runs before every deploy)
// Scoring the pop-up's play-time guesses (scripts/lib/replay-estimates.mjs, 2026-12-16).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEstimateMath, replay, scorecard, tune } from '../lib/replay-estimates.mjs';

const est = await loadEstimateMath();
const MIN = 60_000, H = 60 * MIN;
const base = Date.UTC(2027, 4, 28, 15); // 10 AM Dallas
/** n plays of a game, each `minutes` long, one after another from `start`. */
const plays = (key, minutes, n, start = base) => Array.from({ length: n }, (_, i) => ({ key, out: start + i * (minutes + 5) * MIN, back: start + i * (minutes + 5) * MIN + minutes * MIN, minutes }));
const input = extra => ({ est, history: new Map(), otherHistory: new Map(), baseGroups: new Map(), groupOf: () => null, ...extra });

test('compiles the app\'s own estimate math', () => {
  assert.equal(typeof est.estimateTime, 'function');
  assert.equal(est.BAND_EDGES.length, 11);
});

test('a guess only uses returns from before its checkout (no peeking)', () => {
  const recs = replay({ ...input({ plays: plays('bgg:1', 100, 4) }), settings: est.DEFAULT_SETTINGS }).filter(r => r.at === 0);
  // First checkout: nothing known yet, so no guess. Later ones learn from the earlier returns.
  assert.equal(recs[0].guess, null);
  assert.ok(recs.slice(1).every(r => r.guess && Math.abs(r.guess.mid - 100) <= 15));
});

test('past cons give a guess from the very first checkout', () => {
  const history = new Map([['bgg:1', est.tallyOf(90 * 10, 10)]]);
  const recs = replay({ ...input({ plays: plays('bgg:1', 100, 2), history }), settings: est.DEFAULT_SETTINGS });
  assert.equal(recs[0].guess.mid, 90);
});

test('the scorecard counts how close the guesses were', () => {
  const recs = [
    { at: 0, actual: 100, guess: { mid: 90, low: 70, high: 120 } },
    { at: 0, actual: 200, guess: { mid: 100, low: 70, high: 120 } },
    { at: 0, actual: 50, guess: null },
  ];
  const c = scorecard(recs)[0];
  assert.equal(c.checkouts, 3);
  assert.equal(c.guessed, 2);
  assert.equal(c.within15, 0.5);
  assert.equal(c.inRange, 0.5);
  assert.equal(c.medianMiss, 55);
});

test('tuning picks a range that holds about half of the real returns', () => {
  // Two games with spread-out times: the range setting has something to get right.
  const spread = [30, 45, 60, 75, 90, 120, 150, 200].flatMap((m, i) => plays('bgg:' + (i % 2), m, 6, base + i * 13 * H));
  const settings = tune(input({ plays: spread }), est.DEFAULT_SETTINGS);
  const card = scorecard(replay({ ...input({ plays: spread }), settings }))[0];
  assert.ok(Math.abs(card.inRange - 0.5) <= 0.2, `inRange ${card.inRange}`);
});
