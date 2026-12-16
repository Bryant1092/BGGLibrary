// Run: node --test functions/test   (also runs before every deploy)
// Time bands for play times (play-bands.js, added 2026-12-16).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BAND_COUNT, bandOf, encodeBands, decodeBands, addPlayTime, publicPlayTimes, playLogEntry, parsePlayLogEntry, playLogDay } = require('../play-bands');

const MIN = 60000;

test('times land in the right band; edges belong to the band above', () => {
  assert.equal(BAND_COUNT, 12);
  assert.equal(bandOf(5), 0);
  assert.equal(bandOf(29.9), 0);
  assert.equal(bandOf(30), 1);
  assert.equal(bandOf(95), 3);
  assert.equal(bandOf(599), 10);
  assert.equal(bandOf(600), 11);
  assert.equal(bandOf(5000), 11);
});

test('bands round-trip through the short text, trailing empty bands dropped', () => {
  const c = [0, 3, 5, 2, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(encodeBands(c), '0.3.5.2');
  assert.deepEqual(decodeBands('0.3.5.2'), c);
  assert.equal(encodeBands(undefined), '');
  assert.deepEqual(decodeBands(''), new Array(12).fill(0));
});

test('a play adds to the total, the count and its band', () => {
  const s = { o: 0, on: 0, s: 0, sn: 0 };
  addPlayTime(s, 'o', 45 * MIN);
  addPlayTime(s, 'o', 50 * MIN);
  addPlayTime(s, 's', 10 * MIN);
  assert.equal(s.o, 95 * MIN);
  assert.equal(s.on, 2);
  assert.equal(s.ob[1], 2);
  assert.equal(s.sb[0], 1);
});

test('totals saved before bands existed keep working and gain bands', () => {
  const s = { o: 600 * MIN, on: 10, s: 0, sn: 0 }; // BGG.CON 2026 state: no ob/sb
  assert.deepEqual(publicPlayTimes({ 'bgg:1': s })['bgg:1'], [60, 10, 0, 0]);
  addPlayTime(s, 'o', 70 * MIN);
  assert.deepEqual(publicPlayTimes({ 'bgg:1': s })['bgg:1'], [61, 11, 0, 0, '0.0.1', '']);
});

test('a full con of games stays far below the 1 MiB document limit', () => {
  const sums = {};
  for (let i = 0; i < 3000; i++) {
    const s = sums[`bgg:${100000 + i}`] = { o: 0, on: 0, s: 0, sn: 0 };
    for (let p = 0; p < 40; p++) { addPlayTime(s, 'o', (20 + (p * 37) % 500) * MIN); addPlayTime(s, 's', ((p * 53) % 700) * MIN); }
  }
  assert.ok(JSON.stringify(publicPlayTimes(sums)).length < 500_000);
});

test('the app uses the same band edges (src/app/util/play-estimate.ts)', () => {
  const ts = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../src/app/util/play-estimate.ts'), 'utf8');
  const edges = ts.match(/export const BAND_EDGES = \[([^\]]+)\]/)[1].split(',').map(Number);
  assert.deepEqual(edges, require('../play-bands').BAND_EDGES);
});

test('play log entries round-trip, even with "|" in a name key', () => {
  const out = Date.UTC(2026, 10, 20, 2, 30), back = Date.UTC(2026, 10, 20, 4, 0); // 8:30-10 PM Dallas, Nov 19
  const e = playLogEntry('name:odd | game', out, back, 90 * MIN);
  assert.deepEqual(parsePlayLogEntry(e), { key: 'name:odd | game', out, back, minutes: 90 });
  // Filed under the Dallas day of the checkout (Nov 19), not the UTC day (Nov 20).
  assert.equal(playLogDay(e), '2026-11-19');
});
