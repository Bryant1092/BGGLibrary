// Which belled games came back, from Tabletop.Events' check-in list (rewritten 2026-12-16 for
// 10-second checks; owner: alerts "within seconds" without causing Tabletop.Events problems).
//
// Each poll asks for the check-ins since the last poll, newest first: usually ONE small request
// (25 games). The previous version (in index.js until 2026-12-16) had two habits that could
// flood Tabletop.Events:
// - after a server restart or any failed request it asked about every bell one by one (with a
//   couple of hundred bells, hundreds of requests in a minute);
// - it learned each bell's name and other copies from Tabletop.Events, including a name search,
//   their slowest kind of request.
// Now the place in the list is kept (cursor, saved in Firestore so a restart resumes from it),
// a failed poll just reads from the same place next time, and names and copies come from the
// app's own list (game-list.js). Bells added in the last few minutes are matched against the
// check-ins seen recently, so a game that came back just before its bell reached the server
// still counts.
//
// No Firebase here: Tabletop.Events is passed in (listPage, fetchGame), so the logic is tested
// against a pretend Tabletop.Events (functions/test/watcher.test.js).
const { matchCheckins } = require('./copies');

/** Page sizes: a normal 10-second poll needs a handful of check-ins; catching up needs more. */
const FAST_PAGE = 25;
const CATCH_UP_PAGE = 100;
/** Never more pages than this in one poll (1,200 check-ins when catching up). */
const MAX_PAGES = 12;
/** Re-read this much before the last poll: clock differences between us and Tabletop.Events. */
const OVERLAP_MS = 60 * 1000;
/** No saved place at all (first ever run): look this far back. */
const FIRST_LOOKBACK_MS = 15 * 60 * 1000;
/** Check-ins remembered for bells added in the last few minutes. */
const RECENT_MS = 5 * 60 * 1000;
/** An answer slower than this means Tabletop.Events is busy: poll less often for a while. */
const SLOW_ANSWER_MS = 2000;
const SLOW_FOR_MS = 5 * 60 * 1000;
/** The list came back out of order (it happened 2026-11-19): don't trust it for this long. */
const SORT_DISTRUST_MS = 30 * 60 * 1000;
/** While it's distrusted: bells checked one by one, this many per poll, in turn. */
const FALLBACK_PER_POLL = 3;
/** Names of bells missing from the app's list (added since it was built): looked up, this many per poll. */
const LEARN_PER_POLL = 2;

/** True when items are newest first by that date field (a few seconds' slack for ties). */
function newestFirst(items, field, tteTime) {
  for (let i = 1; i < items.length; i++) {
    if (tteTime(items[i][field]) > tteTime(items[i - 1][field]) + 5000) return false;
  }
  return true;
}

class CheckinWatcher {
  /**
   * @param listPage (page, size) => items newest check-in first, or null on failure
   * @param fetchGame id => { status, result }
   */
  constructor({ listPage, fetchGame, tteTime, log = () => {}, clock = Date.now }) {
    Object.assign(this, { listPage, fetchGame, tteTime, log, clock });
    /** Check-ins are read up to here (ms). null = not restored from Firestore yet; 0 = none saved. */
    this.cursor = null;
    this.recent = new Map();
    this.known = new Set();
    this.learned = new Map();
    this.slowUntil = 0;
    this.sortBrokenUntil = 0;
    this.turn = 0;
  }

  /** Tabletop.Events answered slowly in the last few minutes. */
  isSlow(now) { return now < this.slowUntil; }

  /** Bell id -> copies key: from the app's list, else learned from Tabletop.Events (a few per poll). */
  async keysFor(bellIds, keyOf) {
    const keys = new Map();
    let asked = 0;
    for (const id of bellIds) {
      let key = keyOf(id) || this.learned.get(id) || '';
      if (!key && !this.learned.has(id) && asked < LEARN_PER_POLL) {
        asked++;
        const { status, result } = await this.fetchGame(id);
        if (result?.name) key = String(result.name).trim().toLowerCase();
        if (result || status === 404) this.learned.set(id, key);
      }
      keys.set(id, key);
    }
    return keys;
  }

  /**
   * One look at the check-in list. bells: Map bell's game id -> copies key.
   * Returns { back: Map bell id -> the copy on the shelf, ok } (ok = the list was read in full).
   */
  async poll(bells, now, deadline = Infinity) {
    if (now < this.sortBrokenUntil) return this.fallback(bells);
    const since = (this.cursor || now - FIRST_LOOKBACK_MS) - OVERLAP_MS;
    const pageSize = now - since > RECENT_MS + OVERLAP_MS ? CATCH_UP_PAGE : FAST_PAGE;
    const items = [];
    let ok = true, reached = false;
    for (let page = 1; page <= MAX_PAGES; page++) {
      // Out of time (the job's limit is 90 s): keep the place and carry on next look.
      if (page > 1 && this.clock() > deadline) { ok = false; break; }
      const asked = this.clock();
      const r = await this.listPage(page, pageSize);
      if (this.clock() - asked > SLOW_ANSWER_MS) this.slowUntil = now + SLOW_FOR_MS;
      if (!r) { ok = false; break; }
      if (!newestFirst(r, 'last_checkin_date', this.tteTime)) {
        this.sortBrokenUntil = now + SORT_DISTRUST_MS;
        this.log(`check-in list out of order: checking bells one by one (${FALLBACK_PER_POLL} per poll) for ${SORT_DISTRUST_MS / 60000} min`);
        ok = false;
        break;
      }
      items.push(...r);
      if (r.length < pageSize || this.tteTime(r[r.length - 1].last_checkin_date) < since) { reached = true; break; }
    }
    // More than MAX_PAGES since the last look (e.g. the overnight drop-offs): the oldest are
    // skipped rather than asking for ever more pages; those games came back long ago anyway.
    if (ok && !reached) this.log(`check-in list: over ${MAX_PAGES} pages since the last look; older check-ins skipped`);

    // Remember the last few minutes of check-ins for bells that are new to the server.
    for (const g of items) {
      const at = this.tteTime(g.last_checkin_date), prev = this.recent.get(g.id);
      if (at >= now - RECENT_MS && (!prev || this.tteTime(prev.last_checkin_date) <= at)) this.recent.set(g.id, g);
    }
    for (const [id, g] of this.recent) if (this.tteTime(g.last_checkin_date) < now - RECENT_MS) this.recent.delete(id);

    const known = new Map(), fresh = new Map();
    for (const [id, key] of bells) (this.known.has(id) ? known : fresh).set(id, key);
    // Whatever was read counts, even if a later page failed (the next poll re-reads from the
    // same place; index.js skips a check-in it already handled).
    const back = matchCheckins(items, known, since, this.tteTime).back;
    if (fresh.size) {
      const seen = new Map(items.map(g => [g.id, g]));
      for (const [id, g] of this.recent) if (!seen.has(id)) seen.set(id, g);
      const list = [...seen.values()].sort((a, b) => this.tteTime(b.last_checkin_date) - this.tteTime(a.last_checkin_date));
      for (const [id, g] of matchCheckins(list, fresh, Math.min(since, now - RECENT_MS), this.tteTime).back) if (!back.has(id)) back.set(id, g);
    }
    if (ok) {
      this.cursor = now;
      for (const id of bells.keys()) this.known.add(id);
    }
    return { back, ok };
  }

  /** List distrusted: ask about a few bells' own copies directly, in turn. */
  async fallback(bells) {
    const ids = [...bells.keys()];
    const back = new Map();
    for (let i = 0; i < Math.min(FALLBACK_PER_POLL, ids.length); i++) {
      const id = ids[(this.turn + i) % ids.length];
      const { result: game } = await this.fetchGame(id);
      if (game && Number(game.is_checked_out) === 0) back.set(id, game);
    }
    this.turn = ids.length ? (this.turn + FALLBACK_PER_POLL) % ids.length : 0;
    return { back, ok: true };
  }
}

module.exports = { CheckinWatcher, newestFirst, FAST_PAGE, CATCH_UP_PAGE, MAX_PAGES, OVERLAP_MS, RECENT_MS, SORT_DISTRUST_MS, FALLBACK_PER_POLL };
