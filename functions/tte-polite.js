// Being a good client of Tabletop.Events (2026-12-16, owner: "make sure we don't cause problems
// to Tabletop.Events ... or get our app flagged and blocked").
//
// Tabletop.Events publishes no rate limit but blocks abuse (tabletop.events/developer). What gets
// clients blocked: hammering a server that's struggling, bursts, and heavy requests. So:
// - a hard cap on our own requests per minute (a bug can never flood them),
// - a back-off when they fail or hang, growing if they keep failing (5 min, then 15),
// - "Retry-After" obeyed when they send it,
// - fast checking only while the library is open.
//
// Pure functions, no Firebase or network, so they're tested with `node --test functions/test`.

const MINUTE = 60 * 1000;

/**
 * Requests allowed per rolling minute, per server job (each job runs on its own instance, so the
 * two jobs together stay under 48). Normal use is ~7-8 a minute for the 10-second game checks and
 * a few for the prize job; the cap is only there so a bug can never flood Tabletop.Events.
 */
const MAX_REQUESTS_PER_MIN = 24;

/**
 * At most `perMinute` requests in any rolling minute. take() waits (up to maxWaitMs) for a free
 * slot instead of failing at once, so a long job (the first "Most played" run, ~91 pages) is
 * spread out rather than sent in a burst.
 */
function createRateLimiter({ perMinute, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  const sent = [];
  return {
    async take(maxWaitMs = 15000) {
      const deadline = now() + maxWaitMs;
      for (;;) {
        const t = now();
        while (sent.length && sent[0] <= t - MINUTE) sent.shift();
        if (sent.length < perMinute) { sent.push(t); return true; }
        const wait = sent[0] + MINUTE - t + 5;
        if (t + wait > deadline) return false;
        await sleep(wait);
      }
    },
    /** Requests in the last minute (for logs and tests). */
    used() { const t = now(); return sent.filter(s => s > t - MINUTE).length; },
  };
}

/**
 * Back-off when Tabletop.Events fails or hangs. Before 2026-12-16 the server only paused after a
 * "too busy" answer (429/503); a hang just cost 20 s per request every minute (Nov 21: ~7x the
 * normal function cost, and more load on a server that was already down).
 * - 2 failures in a row (time-out, network error, 5xx) -> pause 5 min;
 * - failing again within 10 min of a pause ending -> 15 min;
 * - 429/503 -> 10 min, or longer if Retry-After says so.
 */
const FAILS_BEFORE_PAUSE = 2;
const FIRST_PAUSE_MS = 5 * MINUTE;
const LONG_PAUSE_MS = 15 * MINUTE;
const BUSY_PAUSE_MS = 10 * MINUTE;

function createBreaker({ now = Date.now } = {}) {
  let fails = 0, until = 0, lastPauseEnd = 0;
  const pause = ms => {
    const t = now();
    until = Math.max(until, t + ms);
    lastPauseEnd = until;
    fails = 0;
    return until - t;
  };
  return {
    coolingDown: () => now() < until,
    pausedUntil: () => until,
    success() { fails = 0; },
    /** Returns the pause length (ms) if this failure started one, else 0. */
    failure() {
      fails++;
      if (fails < FAILS_BEFORE_PAUSE) return 0;
      const again = lastPauseEnd && now() - lastPauseEnd < 10 * MINUTE;
      return pause(again ? LONG_PAUSE_MS : FIRST_PAUSE_MS);
    },
    /** 429 / 503: they asked us to slow down. */
    busy(retryAfterMs = 0) { return pause(Math.max(BUSY_PAUSE_MS, retryAfterMs)); },
  };
}

/** Retry-After as ms: seconds ("120") or an HTTP date. 0 when missing or unreadable. */
function retryAfterMs(value, nowMs = Date.now()) {
  if (!value) return 0;
  const s = Number(value);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const at = Date.parse(value);
  return isNaN(at) ? 0 : Math.max(0, at - nowMs);
}

const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' });
/** Hour of the day in Dallas (0-23). */
function dallasHour(ms) {
  return Number(hourFormat.format(ms)) % 24;
}

/**
 * Fast game checks (every 10 s) while the library is open: 8 AM to midnight Dallas. Outside that,
 * one check a minute is plenty (late scans after closing, the overnight drop-off box scanned
 * before opening); 2-7 AM nothing runs at all (libraryQuietHours in index.js).
 */
function fastPolling(ms) {
  return dallasHour(ms) >= 8;
}

/**
 * Prize drawings: BGG posted the winners in the evening at BGG.CON 2026 (7-11 PM, around when the
 * winner emails go out), so 5 PM to midnight they're checked every run (every 2 minutes); the
 * rest of the day every 30 minutes, in case of a daytime post (a Big Group Game drawing).
 */
const PRIZE_DAYTIME_EVERY_MS = 30 * MINUTE;
function prizeEvening(ms) {
  return dallasHour(ms) >= 17;
}
function prizeCheckDue(ms, lastAt) {
  return prizeEvening(ms) || !lastAt || ms - lastAt >= PRIZE_DAYTIME_EVERY_MS - 30 * 1000;
}

/** "Most played" and play times: every 10 minutes, as before (30 s slack for schedule jitter). */
const STATS_EVERY_MS = 10 * MINUTE;
function statsDue(ms, lastAt) {
  return !lastAt || ms - lastAt >= STATS_EVERY_MS - 30 * 1000;
}

module.exports = {
  MAX_REQUESTS_PER_MIN, createRateLimiter, createBreaker, retryAfterMs,
  dallasHour, fastPolling, prizeEvening, prizeCheckDue, statsDue,
  FIRST_PAUSE_MS, LONG_PAUSE_MS, BUSY_PAUSE_MS,
};
