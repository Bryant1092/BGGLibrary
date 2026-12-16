// Run: node --test functions/test   (also runs before every deploy)
// The 10-second bell checker (watcher.js, 2026-12-16) against a pretend Tabletop.Events.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CheckinWatcher, FAST_PAGE, CATCH_UP_PAGE, FALLBACK_PER_POLL } = require('../watcher');

const tteTime = v => v ? new Date(String(v).trim().replace(' ', 'T') + 'Z').getTime() : 0;
const tte = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const T0 = Date.UTC(2027, 10, 19, 18, 0); // noon Dallas, a con day

/** Pretend Tabletop.Events: a check-in list (newest first) and per-game lookups, counting requests. */
function fakeTte(games) {
  const calls = { list: [], game: [] };
  let failNext = 0, outOfOrder = false, delay = 0;
  const sorted = () => [...games].sort((a, b) => tteTime(b.last_checkin_date) - tteTime(a.last_checkin_date));
  return {
    calls, games,
    fail(n = 1) { failNext = n; },
    scramble() { outOfOrder = true; },
    slow(ms) { delay = ms; },
    listPage: async (page, size) => {
      calls.list.push({ page, size });
      if (failNext) { failNext--; return null; }
      let rows = sorted().slice((page - 1) * size, page * size);
      if (outOfOrder && rows.length > 1) rows = [rows[rows.length - 1], ...rows.slice(0, -1)];
      if (delay) clock.t += delay;
      return rows.map(g => ({ ...g }));
    },
    fetchGame: async id => {
      calls.game.push(id);
      const g = games.find(x => x.id === id);
      return g ? { status: 200, result: { ...g } } : { status: 404, result: null };
    },
  };
}
const clock = { t: T0 };
const game = (id, name, checkinAt, out = 0) => ({ id, name, last_checkin_date: tte(checkinAt), is_checked_out: out });
const watcherFor = tteFake => new CheckinWatcher({ listPage: tteFake.listPage, fetchGame: tteFake.fetchGame, tteTime, clock: () => clock.t });

test('a normal poll is one small request, and finds a belled game that came back', async () => {
  clock.t = T0;
  const t = fakeTte([game('A1', 'Azul', T0 - 30 * 60000, 1), game('X', 'Other', T0 - 20 * 60000)]);
  const w = watcherFor(t);
  w.cursor = T0 - 10000; w.known.add('A1');
  const bells = new Map([['A1', 'azul']]);
  assert.equal((await w.poll(bells, T0)).back.size, 0);
  assert.deepEqual(t.calls.list, [{ page: 1, size: FAST_PAGE }]);
  // Azul is checked in; 10 s later the next poll sees it.
  t.games[0] = game('A1', 'Azul', T0 + 5000);
  const r = await w.poll(bells, T0 + 10000);
  assert.equal(r.back.get('A1').id, 'A1');
  assert.equal(t.calls.list.length, 2);
  assert.equal(t.calls.game.length, 0, 'no per-game requests');
});

test('any copy counts: copy B coming back answers a bell on copy A', async () => {
  const t = fakeTte([game('A1', 'Hell of a Deal', T0 - 3600000, 1), game('A2', 'Hell of a Deal', T0 - 4000)]);
  const w = watcherFor(t);
  w.cursor = T0 - 10000; w.known.add('A1');
  const r = await w.poll(new Map([['A1', 'hell of a deal']]), T0);
  assert.equal(r.back.get('A1').id, 'A2');
});

test('a failed request: no per-bell burst, and the next poll re-reads from the same place', async () => {
  const t = fakeTte([game('A1', 'Azul', T0 - 3600000, 1)]);
  const w = watcherFor(t);
  w.cursor = T0 - 10000;
  const bells = new Map(Array.from({ length: 200 }, (_, i) => [`B${i}`, `game ${i}`]));
  for (const id of bells.keys()) w.known.add(id);
  t.fail(1);
  const r = await w.poll(bells, T0);
  assert.equal(r.ok, false);
  assert.equal(w.cursor, T0 - 10000, 'place kept');
  t.games.push(game('B7', 'Game 7', T0 + 3000));
  const r2 = await w.poll(bells, T0 + 10000);
  assert.ok(r2.back.has('B7'));
  assert.equal(t.calls.game.length, 0, 'never asked about the 200 bells one by one');
  assert.equal(t.calls.list.length, 2);
});

test('after a restart it resumes from the saved place without asking about each bell', async () => {
  // Saved 4 minutes ago; Azul came back 2 minutes ago, while the server was restarting.
  const t = fakeTte([game('A1', 'Azul', T0 - 2 * 60000), game('X', 'Other', T0 - 10 * 60000)]);
  const w = watcherFor(t);
  w.cursor = T0 - 4 * 60000; // restored from meta/watcherState; no bell is "known" yet
  const r = await w.poll(new Map([['A1', 'azul'], ['C3', 'catan']]), T0);
  assert.equal(r.back.get('A1').id, 'A1');
  assert.equal(t.calls.game.length, 0);
  assert.equal(t.calls.list.length, 1);
});

test('a bell added just after its game came back still counts (recent check-ins)', async () => {
  const t = fakeTte([game('A1', 'Azul', T0 - 3600000, 1)]);
  const w = watcherFor(t);
  w.cursor = T0 - 10000;
  await w.poll(new Map(), T0);
  t.games[0] = game('A1', 'Azul', T0 + 2000);
  await w.poll(new Map(), T0 + 10000); // seen before anyone belled it
  // The bell reaches the server 3 minutes later (bells are loaded once a minute; a slow phone).
  const r = await w.poll(new Map([['A1', 'azul']]), T0 + 3 * 60000);
  assert.equal(r.back.get('A1')?.id, 'A1');
});

test('catching up after a long gap uses bigger pages, and stops at a page limit', async () => {
  const games = Array.from({ length: 2000 }, (_, i) => game(`G${i}`, `Game ${i}`, T0 - i * 15000));
  const t = fakeTte(games);
  const w = watcherFor(t);
  w.cursor = T0 - 6 * 3600000; // overnight
  const r = await w.poll(new Map(), T0);
  assert.ok(t.calls.list.every(c => c.size === CATCH_UP_PAGE));
  assert.ok(t.calls.list.length <= 12);
  assert.equal(r.ok, true);
  assert.equal(w.cursor, T0);
});

test('an out-of-order list switches to a few direct checks per poll, in turn', async () => {
  const t = fakeTte([game('A1', 'Azul', T0 - 60000), game('B1', 'Brass', T0 - 30000), game('C1', 'Catan', T0 - 10000, 1)]);
  t.scramble();
  const w = watcherFor(t);
  w.cursor = T0 - 10000;
  const bells = new Map(Array.from({ length: 10 }, (_, i) => [`Z${i}`, '']));
  bells.set('A1', 'azul');
  await w.poll(bells, T0);
  t.calls.game.length = 0;
  const r = await w.poll(bells, T0 + 10000);
  assert.equal(t.calls.game.length, FALLBACK_PER_POLL);
  assert.equal(r.ok, true);
});

test('a slow answer slows the polling down for a while', async () => {
  const t = fakeTte([game('A1', 'Azul', T0 - 60000)]);
  const w = watcherFor(t);
  w.cursor = T0 - 10000;
  clock.t = T0;
  t.slow(3000);
  await w.poll(new Map(), T0);
  assert.equal(w.isSlow(T0 + 60000), true);
  assert.equal(w.isSlow(T0 + 6 * 60000), false);
});

test('names missing from the app\'s list are looked up, at most 2 per poll', async () => {
  const t = fakeTte([game('N1', 'New A', T0), game('N2', 'New B', T0), game('N3', 'New C', T0)]);
  const w = watcherFor(t);
  const keys = await w.keysFor(['N1', 'N2', 'N3', 'K'], id => id === 'K' ? 'known' : '');
  assert.equal(t.calls.game.length, 2);
  assert.equal(keys.get('N1'), 'new a');
  assert.equal(keys.get('K'), 'known');
  await w.keysFor(['N1', 'N2', 'N3'], () => '');
  assert.equal(t.calls.game.length, 3, 'only the one not yet learned');
});

test('a long catch-up stops asking for pages at its deadline, keeping its place', async () => {
  const games = Array.from({ length: 2000 }, (_, i) => game(`G${i}`, `Game ${i}`, T0 - i * 15000));
  const t = fakeTte(games);
  t.slow(10000); // every page takes 10 s
  clock.t = T0;
  const w = watcherFor(t);
  w.cursor = T0 - 6 * 3600000;
  const r = await w.poll(new Map(), T0, T0 + 25000);
  assert.equal(r.ok, false);
  assert.ok(t.calls.list.length <= 4);
  assert.equal(w.cursor, T0 - 6 * 3600000, 'place kept for the next look');
});
