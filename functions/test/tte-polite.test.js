// Run: node --test functions/test   (also runs before every deploy)
// Being a good client of Tabletop.Events (tte-polite.js), and the saved game list (game-list.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter, createBreaker, retryAfterMs, fastPolling, prizeCheckDue, statsDue, FIRST_PAUSE_MS, LONG_PAUSE_MS, BUSY_PAUSE_MS } = require('../tte-polite');
const { indexSearchList, createGameList } = require('../game-list');

const MIN = 60000;
/** Dallas is UTC-6 in November. */
const dallas = (h, m = 0) => Date.UTC(2027, 10, 19, h + 6, m);

test('the request cap never lets more than N through in a rolling minute; it waits instead of failing', async () => {
  let t = 0;
  const lim = createRateLimiter({ perMinute: 3, now: () => t, sleep: async ms => { t += ms; } });
  for (let i = 0; i < 3; i++) assert.equal(await lim.take(), true);
  assert.equal(t, 0);
  assert.equal(await lim.take(70000), true, 'waited for a slot');
  assert.ok(t >= MIN);
  t = 2 * MIN;
  for (let i = 0; i < 3; i++) await lim.take();
  assert.equal(await lim.take(1000), false, 'gives up when the wait is too long');
  assert.equal(lim.used(), 3);
});

test('the back-off: 2 failures pause 5 min; failing again soon after pauses 15; success resets', () => {
  let t = 0;
  const b = createBreaker({ now: () => t });
  assert.equal(b.failure(), 0);
  assert.equal(b.failure(), FIRST_PAUSE_MS);
  assert.equal(b.coolingDown(), true);
  t = FIRST_PAUSE_MS + MIN; // pause over; fails again right away
  b.failure();
  assert.equal(b.failure(), LONG_PAUSE_MS);
  t += LONG_PAUSE_MS + 60 * MIN; // much later
  b.failure(); b.success(); assert.equal(b.failure(), 0, 'a success in between resets the count');
});

test('"too busy" pauses at least 10 minutes, longer if they say so', () => {
  let t = 0;
  const b = createBreaker({ now: () => t });
  assert.equal(b.busy(), BUSY_PAUSE_MS);
  assert.equal(b.busy(30 * MIN), 30 * MIN);
  assert.equal(retryAfterMs('120'), 120000);
  assert.equal(retryAfterMs(new Date(1000 + 90000).toUTCString(), 1000), 90000);
  assert.equal(retryAfterMs('soon'), 0);
});

test('fast checks only while the library is open (8 AM to midnight Dallas)', () => {
  assert.equal(fastPolling(dallas(7, 59)), false);
  assert.equal(fastPolling(dallas(8)), true);
  assert.equal(fastPolling(dallas(23, 59)), true);
  assert.equal(fastPolling(dallas(24, 30)), false); // 12:30 AM
});

test('prize posts: every run 5 PM to midnight, otherwise every 30 minutes', () => {
  assert.equal(prizeCheckDue(dallas(18), dallas(17, 58)), true);
  assert.equal(prizeCheckDue(dallas(12), dallas(11, 50)), false);
  assert.equal(prizeCheckDue(dallas(12), dallas(11, 30)), true);
  assert.equal(prizeCheckDue(dallas(12), 0), true, 'first run after a start');
  assert.equal(statsDue(dallas(12), dallas(11, 52)), false);
  assert.equal(statsDue(dallas(12), dallas(11, 50)), true);
});

test('game names and copies come from the app\'s own list', async () => {
  const json = { games: [['A1', 'Hell of a Deal'], ['A2', ' hell of a deal '], ['B1', 'Azul'], ['', 'x']] };
  const { keyOf, idsOf } = indexSearchList(json);
  assert.equal(keyOf.get('A2'), 'hell of a deal');
  assert.deepEqual(idsOf.get('hell of a deal'), ['A1', 'A2']);
  let t = 0, downloads = 0, broken = false;
  const list = createGameList({ url: 'x', now: () => t, fetchJson: async () => { downloads++; if (broken) throw new Error('down'); return json; } });
  await list.refresh(); await list.refresh();
  assert.equal(downloads, 1, 'once an hour');
  t = 2 * 60 * MIN; broken = true;
  await list.refresh();
  assert.equal(list.keyOf('B1'), 'azul', 'a failed download keeps the last copy');
});
