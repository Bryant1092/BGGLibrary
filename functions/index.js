/**
 * "Tell me when it's back", while the app is closed.
 *
 * The app's bells used to work only while the app was open (it checked every
 * 2 minutes on the phone). This scheduled job does the same check on the server
 * and sends a web push notification, so "Wingspan is back" reaches the lock
 * screen even when nobody has the app open.
 *
 * Data (written by the app, see WatchService / PushService):
 *   users/{uid}/watches/{gameId}   { name, shelf, at }   a bell that's on
 *   users/{uid}/pushSubs/{id}      { sub, at }           a phone that allowed notifications
 *
 * Every minute (every 2 minutes before Nov 21, 2026):
 *   1. Read ONE summary document, meta/watchIndex, listing every bell ("uid__gameId").
 *      It's kept up to date by syncWatchIndex below whenever a bell is added or
 *      removed. (Reading every bell each run cost one read per bell, ~43,000 reads
 *      a day for 10 people; the summary costs ~720.)
 *   2. Ask Tabletop.Events about each belled game once (not once per person).
 *      Those requests are free; only Firestore reads count against the quota.
 *   3. For games available again: read just those bells, notify their owners, and
 *      remove the bells (a bell fires once, like a "back in stock" alert).
 *   Paused 2-7 AM Dallas time while nothing moves at the library. 2 AM, not
 *   midnight: volunteers keep checking in and shelving returns for a while after
 *   closing, and start scanning the overnight front-desk drop-offs before opening.
 *   Event reminders (sendEventReminders) run in the same job at all hours.
 *
 * Cost (Firebase Blaze free allowance, Nov 2026): ~22,000 runs a month vs 2,000,000
 * free; one Cloud Scheduler job (3 free); ~1,500 Firestore reads a day vs 50,000
 * free. Web push itself is free (browser push services). Expected: $0.
 *
 * Web push uses the standard Push API with our own VAPID keys (no Firebase Cloud
 * Messaging SDK in the app): it's what iPhone Home Screen apps support (iOS 16.4+),
 * and Angular's service worker already shows these notifications and opens the
 * app when one is tapped.
 */
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onMessagePublished } = require('firebase-functions/v2/pubsub');
const { GoogleAuth } = require('google-auth-library');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const webpush = require('web-push');
const { publicPlayTimes, addPlayTime, playLogEntry, playLogDay } = require('./play-bands');
const { CheckinWatcher, newestFirst: newestFirstBy } = require('./watcher');
const { createGameList } = require('./game-list');
const { CAP_USD, TOPIC: BILLING_TOPIC, capReached, turnBillingOff } = require('./billing-cap');
const { MAX_REQUESTS_PER_MIN, createRateLimiter, createBreaker, retryAfterMs, fastPolling, prizeCheckDue, statsDue } = require('./tte-polite');

admin.initializeApp();

/** Private half of the push key pair. Set with: firebase functions:secrets:set VAPID_PRIVATE_KEY */
const VAPID_PRIVATE_KEY = defineSecret('VAPID_PRIVATE_KEY');
/** Public half; the same value is in the app (src/app/config/push.ts). */
const VAPID_PUBLIC_KEY = 'BFXUu1DwgPuypGBfDtIRruPRlR1XGT3b49BUQQp0QWUTWxdGeFS4Jb22EDwsm1k9OknQuCGdURx1MBiBMKRFsTY';
/** Where the app lives; also the push "subject" (a contact URL is allowed instead of an email). */
const APP_URL = 'https://bryant1092.github.io/BGGLibrary/';
const TTE_GAME = id => `https://tabletop.events/api/librarygame/${encodeURIComponent(id)}`;
/** Be gentle with Tabletop.Events: at most 2 requests at a time (was 4 until 2026-12-16: bursts). */
const PARALLEL = 2;
/**
 * Every job runs on a sixth of a CPU core (2026-12-16). Google bills function time by the CPU
 * size even while a job just waits for Tabletop.Events, which is nearly all of their time; at
 * BGG.CON 2026 the full core (the default) was ~$0.44 of the $0.45 bill before the free
 * allowance. This size requires one request per instance (concurrency 1).
 */
const SMALL_CPU = { cpu: 'gcf_gen1', memory: '256MiB', concurrency: 1 };

/** Summary of every bell: { bells: { "<uid>__<gameId>": true }, rebuiltAt }. Server-only (no client rule). */
const WATCH_INDEX = 'meta/watchIndex';
const KEY_SEP = '__';
/** Rebuild the summary from the bells themselves once a day, in case a sync was ever missed. */
const INDEX_REBUILD_MS = 24 * 60 * 60 * 1000;

/**
 * Keeps meta/watchIndex in step with users/{uid}/watches/{gameId}: adds the key when a
 * bell appears, removes it when the bell is deleted. Writes only (no reads), a few
 * hundred runs a day at most (2,000,000 free a month).
 */
// Small CPU like the scheduled jobs (2026-12-16); with one request per instance, a few instances may
// run at once when many bells change together (at most 10).
exports.syncWatchIndex = onDocumentWritten({ document: 'users/{uid}/watches/{gameId}', region: 'us-central1', ...SMALL_CPU, maxInstances: 10 }, async event => {
  const key = event.params.uid + KEY_SEP + event.params.gameId;
  const ref = admin.firestore().doc(WATCH_INDEX);
  if (event.data?.after?.exists) {
    await ref.set({ bells: { [key]: true } }, { merge: true });
  } else {
    await ref.update(new admin.firestore.FieldPath('bells', key), admin.firestore.FieldValue.delete())
      .catch(() => { /* summary doesn't exist yet: nothing to remove */ });
  }
});

/** 2:00-6:59 AM in Dallas: the library is closed and no one is shelving. */
function libraryQuietHours(now) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour >= 2 && hour < 7;
}

/**
 * The bells to check: from the summary (1 read). The summary is rebuilt from the bells
 * themselves when missing or a day old (one read per bell, once a day). The rebuild only
 * adds keys; stale keys are removed when their bell turns out not to exist.
 */
async function loadBellKeys(db, now) {
  const ref = db.doc(WATCH_INDEX);
  const snap = await ref.get();
  const data = snap.data() || {};
  const rebuiltAt = data.rebuiltAt?.toMillis?.() || 0;
  if (snap.exists && now - rebuiltAt < INDEX_REBUILD_MS) return Object.keys(data.bells || {});
  const all = await db.collectionGroup('watches').get();
  const bells = {};
  all.docs.forEach(d => { bells[d.ref.parent.parent.id + KEY_SEP + d.id] = true; });
  await ref.set({ bells, rebuiltAt: admin.firestore.Timestamp.fromMillis(now) }, { merge: true });
  logger.info(`watch summary rebuilt: ${all.size} bells`);
  return [...new Set([...Object.keys(data.bells || {}), ...Object.keys(bells)])];
}

// ---------------------------------------------------------------------------
// Library desk watcher (added 2026-11-19, BGG.CON day 2).
//
// That afternoon the desk's scanning went down for hours and staff wrote barcodes by hand.
// When they type the backlog in, Tabletop.Events stamps every entry with the time it was
// typed, so for a while: "game is back" alerts fire for games that came back hours ago
// (and may be out again), and play times get made-up lengths.
//
// So every minute (inside checkWatchedGames) the server reads the newest check-in times
// (checkDesk). A gap of DESK_OUTAGE_MS or more that started during the day, then a new
// check-in = staff catching up. For CATCH_UP_MS after:
// - alerts wait ALERT_HOLD_MS and are re-checked before sending (heldBack below), and
// - play times ignore checkouts / check-ins stamped in that window (trackPlayTimes).
// Saved in meta/deskStatus (public: the app reads lastScanAt to tell whether the desk is
// scanning). Written at most every 5 minutes, or when catch-up starts.
// ---------------------------------------------------------------------------
const DESK_STATUS = 'meta/deskStatus';
const DESK_OUTAGE_MS = 30 * 60 * 1000;
const CATCH_UP_MS = 90 * 60 * 1000;
const ALERT_HOLD_MS = 10 * 60 * 1000;
const DESK_SAVE_EVERY_MS = 5 * 60 * 1000;
let desk = null;

/** 9 AM-11 PM Dallas: a silent desk then is an outage, not a quiet night. */
function libraryDaytime(ms) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(ms));
  return hour >= 9 && hour < 23;
}

/**
 * Desk state after looking at the newest check-ins; catchingUp = in the window after an outage.
 *
 * Reads the 5 most recent check-ins (sorted by Tabletop.Events) and uses their real times.
 * First version (same evening) counted checked-out games instead, but Tabletop.Events refuses
 * that filter, so it never saw the desk come back. An out-of-order answer is ignored, not trusted.
 */
/**
 * The owner's manual switch in the app's public/notice.json ({ deskDown, deskDownSince, until }),
 * read from the live site: { since } when on, else null. Never throws.
 */
async function manualDeskDown(now) {
  try {
    const res = await fetch(`${APP_URL}notice.json?t=${now}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const n = await res.json();
    if (!n?.deskDown) return null;
    const until = Date.parse(n.until || '');
    if (!isNaN(until) && now > until) return null;
    const since = Date.parse(n.deskDownSince || '');
    return { since: isNaN(since) ? now : since };
  } catch { return null; }
}

async function checkDesk(db, now, manual = null) {
  if (!desk) {
    const saved = (await db.doc(DESK_STATUS).get()).data() || {};
    const ms = v => v?.toMillis?.() || 0;
    desk = { lastScanAt: ms(saved.lastScanAt), watchingSince: now,
      outageFrom: ms(saved.outageFrom), catchUpUntil: ms(saved.catchUpUntil), savedAt: 0 };
  }
  if (manual) {
    // Switch on: treat everything as catch-up until it's turned off (+ CATCH_UP_MS for the tail).
    const first = desk.outageFrom !== manual.since;
    desk.outageFrom = manual.since;
    desk.catchUpUntil = now + CATCH_UP_MS;
    // Counts as activity, so switching it off isn't then read as the end of a second outage
    // (2026-11-19: outageFrom jumped from 1:39 PM to 8:46 PM when the switch went off).
    desk.lastScanAt = now;
    if (first || now - desk.savedAt >= DESK_SAVE_EVERY_MS) {
      const ts = ms => ms ? admin.firestore.Timestamp.fromMillis(ms) : null;
      await db.doc(DESK_STATUS).set({ lastScanAt: ts(desk.lastScanAt), outageFrom: ts(desk.outageFrom),
        catchUpUntil: ts(desk.catchUpUntil), manual: true, updatedAt: ts(now) });
      desk.savedAt = now;
      if (first) logger.warn('desk: manual switch on (writing by hand): holding alerts and skipping play times');
    }
    return { catchingUp: true };
  }
  const r = await tteJson(`${LIBRARY_GAMES}?_items_per_page=5&_order_by=last_checkin_date&_sort_order=desc`);
  const items = r?.items || [];
  if (!items.length || !newestFirst(items, 'last_checkin_date')) return { catchingUp: now < desk.catchUpUntil };
  const newest = tteTime(items[0].last_checkin_date);
  if (!newest || newest > now + 5 * 60 * 1000) return { catchingUp: now < desk.catchUpUntil };

  let save = !desk.savedAt; // once after a start, so the app has a fresh time
  if (newest > desk.lastScanAt) {
    const since = desk.lastScanAt || desk.watchingSince;
    if (newest - since >= DESK_OUTAGE_MS && libraryDaytime(since)) {
      desk.outageFrom = since;
      desk.catchUpUntil = now + CATCH_UP_MS;
      save = true;
      logger.warn(`desk: scanning resumed after ${Math.round((newest - since) / 60000)} min; holding alerts and skipping play times for ${CATCH_UP_MS / 60000} min`);
    }
    desk.lastScanAt = newest;
    if (now - desk.savedAt >= DESK_SAVE_EVERY_MS) save = true;
  }
  if (save) {
    const ts = ms => ms ? admin.firestore.Timestamp.fromMillis(ms) : null;
    await db.doc(DESK_STATUS).set({ lastScanAt: ts(desk.lastScanAt), outageFrom: ts(desk.outageFrom),
      catchUpUntil: ts(desk.catchUpUntil), updatedAt: ts(now) });
    desk.savedAt = now;
  }
  return { catchingUp: now < desk.catchUpUntil };
}

/**
 * Alerts waiting to be confirmed: bell's gameId -> { since: first time seen back, copyId: the
 * copy that came back (the bell's own or, since 2026-11-20, another copy of the same game) }. Used during catch-up,
 * and when several belled games come back in one run (a burst of late entries looks like that).
 * In memory: after a restart the watcher resumes from its saved place in the check-in list
 * (meta/watcherState) a minute or so back, so a held game is found again rather than lost.
 */
const heldBack = new Map();
/** This many belled games back in one run = probably a backlog being typed in. */
const BURST = 3;

exports.checkWatchedGames = onSchedule({
  // Started every minute (the scheduler's shortest interval). Since 2026-12-16 each run stays
  // awake ~50 s and looks every 10 s while the library is open (fastPolling), so an alert
  // reaches the phone ~5-15 s after the desk scans the game (was ~41 s typical with one look a
  // minute). Cheap because of the small CPU (see SMALL_CPU): ~37,500 vCPU-s a con, ~21% of the
  // monthly free allowance. Slower (every 30 s) while Tabletop.Events answers slowly, paused
  // when it fails (tte-polite.js).
  schedule: 'every 1 minutes',
  timeZone: 'America/Chicago',
  region: 'us-central1',
  secrets: [VAPID_PRIVATE_KEY],
  ...SMALL_CPU,
  timeoutSeconds: 90,
  // One run at a time, so two overlapping runs can't send the same alert twice. Both are
  // needed: maxInstances alone still lets a second request into the same instance
  // (concurrency defaults to 80), and with runs a minute apart a slow run during a
  // Tabletop.Events outage could overlap the next. The overlapping run is just skipped.
  maxInstances: 1,
  retryCount: 0,
}, async () => {
  const db = admin.firestore();
  const started = Date.now();
  webpush.setVapidDetails(APP_URL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.value());

  // Starred-event reminders: every run, day and night (late-night events exist). Firestore only.
  await sendEventReminders(db, started).catch(err => logger.error('event reminders failed', err));

  if (libraryQuietHours(started) || tteCoolingDown()) return;
  // Between conventions there's nothing to watch (2026-12-16): if the jobs are ever left
  // deployed after a con, this stops them calling Tabletop.Events every minute. The bells stay.
  const { active: con } = await currentConvention();
  if (!con) return;
  const manual = await manualDeskDown(started);
  const { catchingUp } = await checkDesk(db, started, manual).catch(err => { logger.error('desk check failed', err); return { catchingUp: !!manual }; });
  const keys = await loadBellKeys(db, started);
  if (!keys.length) return;

  // gameId -> uids with a bell on it (several people can watch the same game).
  const byGame = new Map();
  for (const key of keys) {
    const at = key.indexOf(KEY_SEP);
    if (at < 0) continue;
    const uid = key.slice(0, at), gameId = key.slice(at + KEY_SEP.length);
    byGame.set(gameId, [...(byGame.get(gameId) || []), uid]);
  }

  await gameList.refresh();
  await restoreWatcher(db);
  const bells = await watcher.keysFor([...byGame.keys()], gameList.keyOf);
  const fast = fastPolling(started);
  for (;;) {
    if (tteCoolingDown()) break;
    const now = Date.now();
    const { back: found, ok } = await watcher.poll(bells, now, started + POLL_DEADLINE_MS);
    await deliver(db, byGame, found, catchingUp, now);
    if (ok) await saveWatcher(db, now);
    const every = watcher.isSlow(now) ? SLOW_POLL_MS : FAST_POLL_MS;
    if (!fast || Date.now() - started + every > POLL_UNTIL_MS) break;
    await sleep(Math.max(0, now + every - Date.now()));
  }
});

/** Every 10 s while the library is open; every 30 s while Tabletop.Events answers slowly. */
const FAST_POLL_MS = 10 * 1000;
const SLOW_POLL_MS = 30 * 1000;
/** Stop looking ~50 s into a run, so it ends before the next one starts (and before the 90 s limit). */
const POLL_UNTIL_MS = 52 * 1000;
/** A long catch-up (many pages) stops asking for more pages after this, well inside the 90 s limit. */
const POLL_DEADLINE_MS = 70 * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * The check-in watcher (watcher.js) and the game list it gets names and copies from
 * (game-list.js: the app's published shelves/search.json, not Tabletop.Events).
 */
const gameList = createGameList({
  url: `${APP_URL}shelves/search.json`,
  fetchJson: async url => (await fetch(url, { signal: AbortSignal.timeout(15000) })).json(),
});
const watcher = new CheckinWatcher({
  listPage: (page, size) => tteJson(`${LIBRARY_GAMES}?_items_per_page=${size}&_page_number=${page}&_order_by=last_checkin_date&_sort_order=desc`, 8000)
    .then(r => r?.items ?? null),
  fetchGame: id => fetchGame(id),
  tteTime: v => tteTime(v),
  log: msg => logger.warn(msg),
});

/**
 * Where the watcher is in the check-in list, saved so a restarted server resumes from it instead
 * of asking about every bell (meta/watcherState, server-only). Written at most every 5 minutes
 * (~290 writes a day, 20,000 free); read once per server start.
 */
const WATCHER_STATE = 'meta/watcherState';
const WATCHER_SAVE_EVERY_MS = 5 * 60 * 1000;
let watcherSavedAt = 0;
async function restoreWatcher(db) {
  if (watcher.cursor !== null) return;
  const saved = (await db.doc(WATCHER_STATE).get().catch(() => null))?.data();
  watcher.cursor = Number(saved?.cursor) || 0;
}
async function saveWatcher(db, now) {
  if (now - watcherSavedAt < WATCHER_SAVE_EVERY_MS) return;
  watcherSavedAt = now;
  await db.doc(WATCHER_STATE).set({ cursor: watcher.cursor, savedAt: now }).catch(err => logger.warn('could not save watcher place', err.message));
}

/**
 * Check-ins already handled ("gameId|copyId|checkin time" -> when): a poll re-reads the last minute
 * of the list (clocks differ), so the same return is seen by several polls; it's sent once.
 */
const handled = new Map();
const HANDLED_KEEP_MS = 15 * 60 * 1000;

/** Sends (or holds) the alerts for games found back in one poll. */
async function deliver(db, byGame, found, catchingUp, now) {
  for (const [k, at] of handled) if (now - at > HANDLED_KEEP_MS) handled.delete(k);
  const fresh = new Map();
  for (const [id, game] of found) {
    const k = `${id}|${game.id}|${game.last_checkin_date}`;
    if (!byGame.has(id) || handled.has(k)) continue;
    handled.set(k, now);
    fresh.set(id, game);
  }

  // Hold instead of sending when the check-ins may be late entries; send held games once
  // they've stayed on the shelf ALERT_HOLD_MS (re-checked directly), drop them if out again.
  const back = new Map();
  const hold = catchingUp || fresh.size >= BURST;
  for (const [id, game] of fresh) {
    if (hold || heldBack.has(id)) { if (!heldBack.has(id)) heldBack.set(id, { since: now, copyId: game.id }); }
    else back.set(id, game);
  }
  for (const [id, { since, copyId }] of heldBack) {
    if (!byGame.has(id)) { heldBack.delete(id); continue; }
    if (now - since < ALERT_HOLD_MS) continue;
    // Re-check the copy that came back (it may not be the bell's own).
    const { status, result: game } = await fetchGame(copyId);
    if (status === 404 || (game && Number(game.is_checked_out) !== 0)) { heldBack.delete(id); continue; }
    if (!game) continue; // couldn't reach Tabletop.Events: try again next poll
    heldBack.delete(id);
    back.set(id, { ...game, _late: true });
  }
  if (fresh.size && hold) logger.info(`holding ${fresh.size} alerts for ${ALERT_HOLD_MS / 60000} min (${catchingUp ? 'desk catching up' : 'burst'})`);

  let sent = 0;
  for (const [gameId, game] of back) {
    for (const uid of byGame.get(gameId)) {
      // Only now are the bells themselves read: one read per person to notify.
      const bell = await db.doc(`users/${uid}/watches/${gameId}`).get();
      if (!bell.exists) {
        // Already gone (removed in the app): drop the stale summary entry.
        await db.doc(WATCH_INDEX).update(new admin.firestore.FieldPath('bells', uid + KEY_SEP + gameId), admin.firestore.FieldValue.delete()).catch(() => {});
        continue;
      }
      await saveAlert(db, bell, game);
      const n = await notifyOwner(db, bell, game);
      sent += n;
      if (n === 0) {
        // No phone could be reached (e.g. the Home Screen app was re-added and has no push address
        // yet; 2026-11-17 this silently ate an alert). Keep the bell: the app shows the alert and
        // clears it when it's next opened. `handled` stops it being sent again here.
        logger.info('no push address, bell kept for the app', { uid: bell.ref.parent.parent.id, gameId: game.id });
        continue;
      }
      // Bell done: it fires once. The app sees the bell disappear and updates;
      // syncWatchIndex removes it from the summary.
      await bell.ref.delete().catch(err => logger.warn('could not remove bell', err.message));
    }
  }
  if (sent) logger.info(`${byGame.size} belled games, ${back.size} back, sent ${sent} notifications`);
}

/** True when items are newest first by that date field (watcher.js; used by the desk and stats too). */
function newestFirst(items, field) {
  return newestFirstBy(items, field, tteTime);
}

/**
 * Starred-event reminders.
 *
 * The app writes users/{uid}/eventStars/{eventId} { name, start, room, remindAt, at }
 * for each starred event, with remindAt = start minus the person's reminder time
 * (10/15/30 min; no remindAt when reminders are off). Each run asks only for
 * reminders that are due (remindAt <= now), so it costs one read when none are,
 * then clears remindAt so each reminder is sent once (Apple: don't send several
 * notifications about the same thing).
 *
 * Skipped (cleared without sending) when the event started more than 5 minutes ago,
 * e.g. the phone had no connection when it was due: a late "starting soon" is noise.
 * Needs the collection-group index on eventStars.remindAt (firestore.indexes.json).
 */
async function sendEventReminders(db, now) {
  const due = await db.collectionGroup('eventStars')
    .where('remindAt', '<=', admin.firestore.Timestamp.fromMillis(now))
    .limit(200).get();
  if (due.empty) return;
  let sent = 0;
  for (const star of due.docs) {
    const data = star.data();
    const start = data.start?.toMillis?.() || 0;
    if (start && start > now - 5 * 60 * 1000) sent += await remindOwner(db, star, start, now);
    await star.ref.update({ remindAt: admin.firestore.FieldValue.delete() }).catch(() => {});
  }
  logger.info(`event reminders: ${due.size} due, ${sent} notifications sent`);
}

async function remindOwner(db, star, start, now) {
  const uid = star.ref.parent.parent.id;
  const subs = await db.collection('users').doc(uid).collection('pushSubs').get();
  if (subs.empty) return 0;
  const data = star.data();
  const minutes = Math.round((start - now) / 60000);
  const time = new Date(start).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
  const when = minutes > 0 ? `Starts in ${minutes} min (${time})` : `Starting now (${time})`;
  const payload = JSON.stringify({
    notification: {
      // Apple: put the event name in the title; keep the body short and complete.
      title: data.name || 'Your starred event',
      body: `${when}${data.room ? ` · ${data.room}` : ''}.`,
      icon: `${APP_URL}icons/icon-192x192.png`,
      tag: `event-${star.id}`,
      // Opens the event's details in the Events tab.
      data: { onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: `${APP_URL}events?event=${encodeURIComponent(star.id)}` } } },
    },
  });
  let sent = 0;
  await Promise.all(subs.docs.map(async sub => {
    try {
      // TTL: no point delivering a "starts in 15 min" after the event began.
      await webpush.sendNotification(sub.data().sub, payload, { TTL: 20 * 60, urgency: 'high' });
      sent++;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) await sub.ref.delete().catch(() => {});
      else logger.warn('reminder push failed', err.statusCode);
    }
  }));
  return sent;
}

/**
 * Every server request to Tabletop.Events goes through here (tte-polite.js has the rules).
 * - Names the app and its public address in the User-Agent (no personal details), so if
 *   Tabletop.Events looks at its traffic it can see what this is and where to find us.
 * - A hard cap on our requests per minute, so a bug can never flood them (waits for a slot).
 * - Backs off: 429 (too many requests) / 503 (overloaded) pause all requests from this server
 *   10 minutes, or longer if they send Retry-After; since 2026-12-16 also time-outs, network
 *   errors and server errors (2 in a row: 5 min, again soon after: 15 min). Before, a hanging
 *   Tabletop.Events was asked again every minute (Nov 21 outage: ~7x the normal function cost).
 * - Shorter waits (10 s, was 20): a healthy answer takes well under a second.
 * Returns { status, result } (result null when the request failed; status -1 = our own cap).
 */
const TTE_HEADERS = { 'User-Agent': `BGGLibraryFanApp/1.1 (+${APP_URL}; convention library helper)` };
const tteLimiter = createRateLimiter({ perMinute: MAX_REQUESTS_PER_MIN });
const tteBreaker = createBreaker();

function tteCoolingDown() {
  return tteBreaker.coolingDown();
}

function logPause(ms, why) {
  if (ms) logger.warn(`Tabletop.Events ${why}: pausing requests for ${Math.round(ms / 60000)} min`);
}

async function tteGet(url, ms = 10000) {
  if (tteCoolingDown()) return { status: 0, result: null };
  if (!(await tteLimiter.take())) {
    logger.warn(`request cap reached (${MAX_REQUESTS_PER_MIN}/min): request skipped`);
    return { status: -1, result: null };
  }
  try {
    const res = await fetch(url, { headers: TTE_HEADERS, signal: AbortSignal.timeout(ms) });
    if (res.status === 429 || res.status === 503) {
      logPause(tteBreaker.busy(retryAfterMs(res.headers.get('retry-after'))), `answered ${res.status}`);
      return { status: res.status, result: null };
    }
    if (res.status >= 500) { logPause(tteBreaker.failure(), `failing (${res.status})`); return { status: res.status, result: null }; }
    // Any other answer (even 404) means Tabletop.Events is up.
    tteBreaker.success();
    if (!res.ok) return { status: res.status, result: null };
    return { status: res.status, result: (await res.json())?.result || null };
  } catch {
    logPause(tteBreaker.failure(), 'not answering');
    return { status: 0, result: null };
  }
}

/** One library game: { status, result }; 404 = no longer in the library. */
function fetchGame(id) {
  return tteGet(TTE_GAME(id), 8000);
}

/**
 * Keeps the alert for the app's Alerts tab: users/{uid}/alerts/{gameId}_{checkedInMs}. The app saves
 * the alerts it shows under the same id, so each check-in is listed once. create() (not set): an alert
 * already there keeps its time, so a bell kept for the app (no push address) isn't "new" every run.
 */
async function saveAlert(db, bell, game) {
  const uid = bell.ref.parent.parent.id;
  const checkedInAt = tteTime(game.last_checkin_date) || 0;
  await db.collection('users').doc(uid).collection('alerts').doc(`${game.id}_${checkedInAt}`).create({
    gameId: game.id, name: bell.data().name || game.name || '', shelf: String(game.custom_fields?.Location || bell.data().shelf || ''),
    checkedInAt, createdAt: Date.now(), late: !!game._late,
  }).catch(err => { if (err.code !== 6) logger.warn('could not save alert', err.message); }); // 6 = already exists
}

/**
 * A game's name without trailing edition notes in parentheses, for notification titles:
 * "Night at the Zoo (Capstone English edition)" → "Night at the Zoo", so "is back" isn't cut
 * off on the lock screen (2026-11-20). The full name goes in the body instead.
 */
function shortGameName(name) {
  const short = String(name || '').replace(/(\s*\([^()]*\))+\s*$/, '').trim();
  return short || String(name || '').trim();
}

/** Sends "X is back" to every phone of the bell's owner; returns how many were sent. */
async function notifyOwner(db, bell, game) {
  const uid = bell.ref.parent.parent.id;
  const subs = await db.collection('users').doc(uid).collection('pushSubs').get();
  if (subs.empty) return 0;
  const name = bell.data().name || game.name;
  const shelf = game.custom_fields?.Location || bell.data().shelf || '';
  const when = checkedInTime(game.last_checkin_date);
  const short = shortGameName(name);
  const fullName = short !== name.trim() ? `${name.trim()}. ` : '';
  // Another copy than the one on your list (bells on any copy, 2026-11-20).
  const copy = game.id !== bell.id ? `Copy ${game.catalog_number || ''}`.trim() + ' ' : '';
  // Angular's service worker shows `notification`; the tag replaces the in-app alert's
  // notification for the same game. On tap it opens that game's details (?game=, the same
  // link as sharing a game; 2026-11-18, it used to open My Lists). "navigate…" rather than
  // "focus…": if the app is still open in the background, it's sent to the game too,
  // instead of just coming forward wherever it was.
  const payload = JSON.stringify({
    notification: {
      title: `${short} is back`,
      // _late: confirmed after a desk outage; the check-in time is when it was typed in.
      body: game._late
        ? `${fullName}${copy ? copy + 'available' : 'Available'}${shelf ? ` on shelf ${shelf}` : ''}. The library's check-in was recorded late, so it may have been back a while.`
        : `${fullName}${copy ? copy + 'available' : 'Available'}${shelf ? ` on shelf ${shelf}` : ''}${when ? `, checked in ${when}` : ''}.`,
      icon: `${APP_URL}icons/icon-192x192.png`,
      tag: bell.id,
      // Opens the Alerts tab with this game's details (2026-11-20; before, the Library tab).
      data: { onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: `${APP_URL}alerts?game=${encodeURIComponent(game.id)}` } } },
    },
  });
  let sent = 0;
  await Promise.all(subs.docs.map(async sub => {
    try {
      await webpush.sendNotification(sub.data().sub, payload, { TTL: 60 * 60, urgency: 'high' });
      sent++;
    } catch (err) {
      // 404/410: the phone unsubscribed or the app was removed. Forget that phone.
      if (err.statusCode === 404 || err.statusCode === 410) await sub.ref.delete().catch(() => {});
      else logger.warn('push failed', err.statusCode, err.body);
    }
  }));
  return sent;
}

/** "7:51 PM" in Dallas time from a Tabletop.Events UTC timestamp. */
function checkedInTime(value) {
  if (!value) return '';
  const date = new Date(String(value).trim().replace(' ', 'T') + 'Z');
  if (isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
}

// ---------------------------------------------------------------------------
// Prize drawings: "You won!" even when the app is closed.
//
// Every BGG.CON since 2023 (and BGG.Spring) posts the day's prize-drawing winners
// in the news as a table: Bundle # | Badge # | Name. Winners must pick up the next
// day or the prize goes back into the drawing. People who saved their badge number
// in the app (prizeBadges/{uid}) get a push notification when it appears.
//
// Started every 2 minutes since 2026-12-16 (was every 10), but it only does work when due
// (tte-polite.js): the news every run from 5 PM to midnight, when BGG posted the winners at
// BGG.CON 2026 (7-11 PM, around the winner emails), so a win arrives ~2 minutes after the post;
// every 30 minutes the rest of the day; "Most played" and play times every 10 minutes, as before.
// Runs with nothing due stop at once, without asking Tabletop.Events or Firestore anything.
// Only while a BGG convention is on (from 2 days before to 2 days after).
// Cost: ~22,000 runs a month (2,000,000 free) and the second Cloud Scheduler job
// (3 free). Expected: $0.
// ---------------------------------------------------------------------------
const BGG_LIBRARY_ID = '0AEB11DA-2B7D-11EC-B400-855F800FD618';
/** When each part last ran (in memory: a restarted server just does each part once more). */
let lastStatsAt = 0, lastPrizeAt = 0, lastBadgesAt = 0, lastCleanupAt = 0, lastPostsKey = '';
/** Badge numbers are re-read at least this often even if no post changed (people add theirs late). */
const BADGES_REREAD_MS = 30 * 60 * 1000;

exports.checkPrizeDrawings = onSchedule({
  schedule: 'every 2 minutes',
  timeZone: 'America/Chicago',
  region: 'us-central1',
  secrets: [VAPID_PRIVATE_KEY],
  ...SMALL_CPU,
  // The first run of a con downloads every game's count (~91 requests). With at most 2 at a time
  // and the request cap (24 a minute) that takes ~4 minutes, so it gets up to 9.
  timeoutSeconds: 540,
  maxInstances: 1,
  retryCount: 0,
}, async () => {
  // Paused 2-7 AM Dallas like the game alerts: no drawings, checkouts or news then, and
  // it spares Tabletop.Events overnight. The 7 AM run catches up from where it stopped.
  const now = Date.now();
  if (libraryQuietHours(now) || tteCoolingDown()) return;
  const stats = statsDue(now, lastStatsAt), prizes = prizeCheckDue(now, lastPrizeAt);
  const cleanup = now - lastCleanupAt >= 30 * 60 * 1000;
  if (!stats && !prizes && !cleanup) return;
  const { active: con, lastEnd } = await currentConvention();
  const db = admin.firestore();
  if (cleanup) lastCleanupAt = now;
  if (!con) {
    // Between conventions: badge numbers change every convention, so 14 days after
    // the last one ended, numbers saved before its end are deleted. This catches
    // people who never open the app again (the app clears its own copy on open,
    // PrizeService.start). Usually an empty query: one read every 30 minutes.
    if (!cleanup) return;
    if (lastEnd && Date.now() >= lastEnd + BADGE_KEEP_MS) {
      const old = await db.collection('prizeBadges').where('at', '<=', new Date(lastEnd)).limit(400).get();
      if (!old.empty) {
        const batch = db.batch();
        old.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
        logger.info(`prize badges cleared after the convention: ${old.size}`);
      }
    }
    return;
  }
  // "Most played this con" and play times ride along on this job (con-only, every 10 min).
  if (stats) {
    lastStatsAt = now;
    await trackConCheckouts(db, con).catch(err => logger.error('con checkouts failed', err));
  }
  if (!prizes) return;
  lastPrizeAt = now;
  // The news first (one request), and the saved badge numbers only when a post is new or changed,
  // or every 30 minutes for numbers added since: most evening checks find nothing new and so
  // cost no Firestore reads at all (every 2 minutes x every badge would be thousands a day).
  const updates = await tteJson(`https://tabletop.events/api/convention/${con.id}/updates?_items_per_page=100`);
  if (!updates) return; // couldn't ask: next run
  const posts = (updates.items || []).filter(u => Number(u.published) === 1)
    .map(u => ({ id: u.id, title: (u.name || '').trim(), html: u.body_html || '', date: u.date_posted || '' }));
  if (!posts.length) return;
  const postsKey = posts.map(p => `${p.id}:${p.date}:${p.html.length}`).join('|');
  if (postsKey === lastPostsKey && now - lastBadgesAt < BADGES_REREAD_MS) return;
  lastPostsKey = postsKey;
  lastBadgesAt = now;
  const people = await db.collection('prizeBadges').get();
  if (people.empty) return;

  webpush.setVapidDetails(APP_URL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.value());
  // Where BGG says the booth is this convention, in their words (newest post first).
  const newestFirst = [...posts].sort((a, b) => b.date.localeCompare(a.date));
  const booth = findPrizeBooth(newestFirst);
  const where = booth.quote ? `at the BGG Prize Booth, ${booth.quote},` : 'at the BGG Prize Booth';
  let sent = 0;
  for (const person of people.docs) {
    const { badge, notified = [] } = person.data();
    const fresh = findPrizeWins(posts, badge).filter(w => !notified.includes(w.key));
    if (!fresh.length) continue;
    const subs = await db.collection('users').doc(person.id).collection('pushSubs').get();
    for (const win of fresh) {
      const payload = JSON.stringify({
        notification: {
          title: '🎉 You won a BGG prize drawing!',
          body: `Badge #${win.badge}: ${win.section}${win.bundle ? `, bundle ${win.bundle}` : ''}. Pick it up ${where} the next day, or it goes back into the drawing.`,
          icon: `${APP_URL}icons/icon-192x192.png`,
          tag: `prize-${win.key}`,
          requireInteraction: true,
          data: { onActionClick: { default: { operation: 'focusLastFocusedOrOpen', url: APP_URL } } },
        },
      });
      await Promise.all(subs.docs.map(async sub => {
        try { await webpush.sendNotification(sub.data().sub, payload, { TTL: 24 * 60 * 60, urgency: 'high' }); sent++; }
        catch (err) {
          if (err.statusCode === 404 || err.statusCode === 410) await sub.ref.delete().catch(() => {});
          else logger.warn('prize push failed', err.statusCode);
        }
      }));
    }
    // Remember them even with no phone registered: the app shows "You won!" when opened.
    await person.ref.update({ notified: admin.firestore.FieldValue.arrayUnion(...fresh.map(w => w.key)) });
  }
  logger.info(`prize check: ${con.name}, ${posts.length} posts, ${people.size} badges, ${sent} notifications`);
});

// ---------------------------------------------------------------------------
// "Most played this con" (Library tab: Top 5 card and a sort option).
//
// Tabletop.Events only has each game's ALL-TIME checkout_count (individual checkouts
// aren't public). So: save every game's count just before the library opens
// (meta/conCheckoutBaseline, server-only), and during the con "this con" = current
// count - saved count. Each run only reads the games checked out since then (the API
// can sort by last_checkout_date), adds copies of the same game together (bgg_id),
// and saves the top 100 to meta/conCheckouts, which the app reads (one document).
// Staff scans that don't raise the count (e.g. intake on 2026-11-15) don't count.
// Cost: Tabletop.Events requests are free; one Firestore write per change.
// ---------------------------------------------------------------------------
const LIBRARY_GAMES = `https://tabletop.events/api/library/${BGG_LIBRARY_ID}/librarygames`;
const CON_BASELINE = 'meta/conCheckoutBaseline';
const CON_TOP = 'meta/conCheckouts';
/** The starting counts are taken again this long before opening, so pre-con staff scans aren't counted. */
const BASELINE_REFRESH_MS = 40 * 60 * 1000;
let baselineCache = null;
let openCache = null;
let lastWritten = '';

const tteTime = value => value ? new Date(String(value).trim().replace(' ', 'T') + 'Z').getTime() : 0;

/** When the library first opens: BGG lists the library's hours as "Library" events. */
async function libraryOpens(con) {
  if (openCache?.conId === con.id) return openCache.at;
  const res = await tteJson(`https://tabletop.events/api/convention/${con.id}/events?_items_per_page=100&_order_by=start_date`);
  const first = (res?.items || []).find(e => /^library$/i.test((e.name || '').trim()));
  const at = first ? tteTime(first.start_date) : tteTime(con.start_date);
  openCache = { conId: con.id, at };
  return at;
}

/** Every in-circulation game's checkout_count right now ({ id: count }), or null if a page failed. */
async function allCheckoutCounts() {
  const url = page => `${LIBRARY_GAMES}?_items_per_page=100&_page_number=${page}&_order_by=name&is_in_circulation=1`;
  const first = await tteJson(url(1));
  if (!first?.items) return null;
  const pages = Number(first.paging?.total_pages) || 1;
  const counts = {};
  first.items.forEach(g => { counts[g.id] = Number(g.checkout_count) || 0; });
  for (let p = 2; p <= pages; p += PARALLEL) {
    const batch = await Promise.all(Array.from({ length: Math.min(PARALLEL, pages - p + 1) }, (_, i) => tteJson(url(p + i))));
    if (batch.some(r => !r?.items)) return null;
    batch.forEach(r => r.items.forEach(g => { counts[g.id] = Number(g.checkout_count) || 0; }));
  }
  return counts;
}

async function conBaseline(db, con, open, now) {
  let base = baselineCache?.conId === con.id ? baselineCache : (await db.doc(CON_BASELINE).get()).data();
  const missing = !base || base.conId !== con.id;
  // Retake once in the last 40 minutes before opening (counts may have moved since).
  const refresh = !missing && now < open && now >= open - BASELINE_REFRESH_MS && base.takenAt < open - BASELINE_REFRESH_MS;
  if (missing || refresh) {
    const counts = await allCheckoutCounts();
    if (!counts) return base?.conId === con.id ? base : null; // try again next run
    base = { conId: con.id, conName: con.name, takenAt: now, open, counts };
    await db.doc(CON_BASELINE).set(base);
    logger.info(`con checkouts: starting counts saved for ${Object.keys(counts).length} games${now > open ? ' (after opening: late start)' : ''}`);
  }
  baselineCache = base;
  return base;
}

/**
 * Progress between runs (meta/conCheckoutState, server-only): which games have checkouts
 * this con, and the newest checkout already processed. Tabletop.Events took ~10 s per
 * page when tested (2026-11-16), so each run only fetches what's new since the last one
 * (usually 1-3 pages) instead of everything since the start.
 */
const CON_STATE = 'meta/conCheckoutState';
let stateCache = null;

async function trackConCheckouts(db, con) {
  const now = Date.now();
  const open = await libraryOpens(con);
  const base = await conBaseline(db, con, open, now);
  if (!base || now < open) return;

  let state = stateCache?.conId === con.id ? stateCache : (await db.doc(CON_STATE).get()).data();
  if (!state || state.conId !== con.id || state.takenAt !== base.takenAt) state = { conId: con.id, takenAt: base.takenAt, seenUntil: base.takenAt, perId: {} };
  // A little overlap, in case two checkouts share a timestamp across runs.
  const cutoff = state.seenUntil - 5 * 60 * 1000;

  // Games checked out since the last run, newest first; 4 pages at a time; stop at older ones.
  const url = page => `${LIBRARY_GAMES}?_items_per_page=100&_page_number=${page}&_order_by=last_checkout_date&_sort_order=desc&_include=bgg_icon_uri`;
  const recent = [];
  let newest = state.seenUntil, done = false;
  for (let page = 1; !done && page <= 80; page += PARALLEL) {
    const batch = await Promise.all(Array.from({ length: PARALLEL }, (_, i) => tteJson(url(page + i))));
    for (const r of batch) {
      if (!r?.items) return; // Tabletop.Events unreachable: keep the last list, try again next run
      if (!newestFirst(r.items, 'last_checkout_date')) { logger.warn('checkout list out of order: skipping this run'); return; }
      for (const g of r.items) {
        const at = tteTime(g.last_checkout_date);
        if (at < cutoff) { done = true; break; }
        newest = Math.max(newest, at);
        recent.push(g);
      }
      if (done || r.items.length < 100) { done = true; break; }
    }
  }

  // Update each recently checked-out game's count for this con.
  for (const g of recent) {
    const before = base.counts[g.id] ?? (tteTime(g.date_created) > base.takenAt ? 0 : null); // added during the con: from 0
    if (before == null) continue;
    const delta = (Number(g.checkout_count) || 0) - before;
    if (delta > 0) state.perId[g.id] = { c: delta, n: String(g.name || '').trim(), b: g.bgg_id || null, t: g.bgg_icon_uri || '' };
    else delete state.perId[g.id];
  }
  state.seenUntil = newest;
  stateCache = state;
  // Same checkouts feed this con's play-time / shelf-time averages (own state, own document).
  await trackPlayTimes(db, con, base, recent).catch(err => logger.error('play times failed', err));

  // Add copies of the same game together, most checkouts first.
  const byGame = new Map();
  for (const [id, g] of Object.entries(state.perId)) {
    const key = g.b ? `bgg:${g.b}` : `name:${g.n.toLowerCase()}`;
    const entry = byGame.get(key) || { name: g.n, ids: [], count: 0, thumb: '', bggId: g.b };
    entry.ids.push(id);
    entry.count += g.c;
    if (!entry.thumb && g.t) entry.thumb = g.t;
    if (g.n.length < entry.name.length) entry.name = g.n; // "Heat" over "Heat (English edition)"
    byGame.set(key, entry);
  }
  const games = [...byGame.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 100);
  const snapshot = JSON.stringify(games);
  if (snapshot === lastWritten) return; // nothing changed: no writes, so phones don't re-read it
  await db.doc(CON_STATE).set(state);
  await db.doc(CON_TOP).set({
    conId: con.id, conName: con.name, games,
    countingSince: admin.firestore.Timestamp.fromMillis(base.takenAt),
    updatedAt: admin.firestore.Timestamp.fromMillis(now),
  });
  lastWritten = snapshot;
  logger.info(`con checkouts: ${games.length} games ranked (${recent.length} checked out since the last run)`);
}

// ---------------------------------------------------------------------------
// This con's real play time and shelf time per game (asked for 2026-11-18 at the con).
//
// The library's own average_seconds_checked_out covers every past con and was often
// off. Tabletop.Events keeps only each copy's latest checkout and check-in time, so
// this job records each one as it happens:
// - Time out: when a copy comes back, its check-in minus its checkout.
// - Time on the shelf: when a copy goes out, its checkout minus its previous check-in
//   (only if that check-in was during this con).
// Hours the library is closed (midnight-8 AM Dallas) don't count, so a game out
// overnight isn't counted as 8 hours of play.
// Results go to meta/conPlayTimes (public, one document; the app switches from the
// library's average to this one once a game has PLAY_MIN_SAMPLES plays).
// Cost: 1-2 extra Tabletop.Events pages per 10-minute run (recent check-ins); two
// Firestore writes per run, only when something changed.
// ---------------------------------------------------------------------------
const PLAY_STATE = 'meta/conPlayState';
const PLAY_TIMES = 'meta/conPlayTimes';
let playCache = null;

/**
 * Milliseconds between a and b with the library's closed hours (midnight-8 AM Dallas)
 * left out. Dallas is UTC-6 for the whole of BGG.CON (November, standard time) and
 * UTC-5 for BGG.Spring (daylight time), so the closed window is 06:00-14:00 or
 * 05:00-13:00 UTC; the offset is read from the date itself.
 */
function openMs(a, b) {
  if (!(b > a)) return 0;
  let closed = 0;
  const day = 24 * 3600 * 1000;
  for (let d = Math.floor(a / day) * day - day; d <= b; d += day) {
    const offsetH = dallasUtcOffsetHours(d + 12 * 3600 * 1000);
    const start = d + offsetH * 3600 * 1000, end = start + 8 * 3600 * 1000; // local 00:00-08:00
    closed += Math.max(0, Math.min(b, end) - Math.max(a, start));
  }
  return b - a - closed;
}

/** Hours Dallas is behind UTC at that moment (6 in winter, 5 in summer). */
function dallasUtcOffsetHours(ms) {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));
  return (new Date(ms).getUTCHours() - h + 24) % 24;
}

/** Same grouping as the ranking: copies of a game count together. */
const playKey = g => g.bgg_id ? `bgg:${g.bgg_id}` : `name:${String(g.name || '').trim().toLowerCase()}`;

async function trackPlayTimes(db, con, base, recentCheckouts) {
  let state = playCache?.conId === con.id ? playCache : (await db.doc(PLAY_STATE).get()).data();
  if (!state || state.conId !== con.id) {
    // lastIn / lastOut: the check-in / checkout already counted per copy, so the overlap
    // between runs (and copies seen twice) never counts one twice.
    state = { conId: con.id, inSeenUntil: base.open, lastIn: {}, lastOut: {}, sums: {} };
  }
  // Times typed in after a desk outage are when they were entered, not when the game moved
  // (checkDesk / meta/deskStatus): leave anything stamped from the outage to the end of catch-up out.
  const deskDoc = (await db.doc(DESK_STATUS).get()).data() || {};
  const outageFrom = deskDoc.outageFrom?.toMillis?.() || 0, catchUpUntil = deskDoc.catchUpUntil?.toMillis?.() || 0;
  const typedLate = t => outageFrom && t >= outageFrom && t <= catchUpUntil;
  let changed = false;
  const add = (g, field, ms) => {
    const k = playKey(g);
    addPlayTime(state.sums[k] || (state.sums[k] = { o: 0, on: 0, s: 0, sn: 0 }), field, ms);
    changed = true;
  };

  /** One play (checkout -> check-in) of a copy, counted once per check-in (lastIn). */
  const play = (g, out, back) => {
    if (!out || !(back > out) || state.lastIn[g.id] === back) return;
    state.lastIn[g.id] = back;
    if (typedLate(out) || typedLate(back)) return;
    (state.inAt ||= {})[g.id] = Math.max(state.inAt[g.id] || 0, back);
    // A real play this con: checked out after opening. Over 10 open hours is a check-in
    // that was never scanned, not a play.
    const ms = openMs(out, back);
    if (out >= base.open && ms > 0 && ms <= 10 * 3600 * 1000) {
      add(g, 'o', ms);
      newPlays.push(playLogEntry(playKey(g), out, back, ms));
    }
  };
  // Every counted play with its real times (2026-12-16), for scoring the app's "usually back"
  // guesses after the con (scripts/score-play-estimates.mjs). Totals alone can't be replayed.
  const newPlays = [];

  // Copies that went out since the last run. Tabletop.Events keeps only each copy's latest
  // checkout and check-in, so between two runs (10 min) a copy can be in three states, all
  // handled here (logic re-checked 2026-11-18 after Hell of a Deal showed 2 plays, 8 pickups):
  // - Still out (check-in older than this checkout): that check-in ended its previous play
  //   (from outAt, the checkout we saw last time) and started its shelf time.
  // - Already back (a quick game): this checkout -> check-in is the play. Its shelf time
  //   started at the check-in we saw before (inAt), since Tabletop.Events has replaced it.
  // - Back and out again more than once between runs: the middle plays can't be recovered.
  // The check-in scan below also counts plays; lastIn stops the same play counting twice.
  for (const g of recentCheckouts) {
    const out = tteTime(g.last_checkout_date), back = tteTime(g.last_checkin_date);
    if (state.lastOut[g.id] === out) continue;
    const prevOut = state.outAt?.[g.id];
    let shelfFrom;
    if (back < out) {
      if (prevOut && prevOut < back) play(g, prevOut, back);
      shelfFrom = back;
    } else {
      // Read the earlier check-in first: play() records this new one in inAt.
      shelfFrom = state.inAt?.[g.id] && state.inAt[g.id] < out ? state.inAt[g.id] : 0;
      play(g, out, back);
    }
    (state.outAt ||= {})[g.id] = out;
    state.lastOut[g.id] = out;
    // Shelf time only from a check-in during this con (not the pre-con intake scan).
    if (shelfFrom >= base.open && shelfFrom < out && !typedLate(shelfFrom) && !typedLate(out)) add(g, 's', openMs(shelfFrom, out));
  }

  // Time out: copies checked in since the last run, newest first; stop at older ones.
  const cutoff = state.inSeenUntil - 5 * 60 * 1000;
  const url = page => `${LIBRARY_GAMES}?_items_per_page=100&_page_number=${page}&_order_by=last_checkin_date&_sort_order=desc&is_checked_out=0`;
  let newest = state.inSeenUntil;
  outer: for (let page = 1; page <= 40; page++) {
    const r = await tteJson(url(page));
    if (!r?.items) return; // Tabletop.Events unreachable: nothing saved, try again next run
    if (!newestFirst(r.items, 'last_checkin_date')) { logger.warn('check-in list out of order: play times skipped this run'); return; }
    for (const g of r.items) {
      const back = tteTime(g.last_checkin_date), out = tteTime(g.last_checkout_date);
      if (back < cutoff) break outer;
      newest = Math.max(newest, back);
      play(g, out, back);
    }
    if (r.items.length < 100) break;
  }
  state.inSeenUntil = newest;
  // Drop old marks to keep the saved state small all con. Kept 12 hours, not 1: a copy can sit
  // on the shelf for hours, and when it goes out again its check-in mark (lastIn) stops that
  // play being counted twice, and outAt is where its play started. Longer than a con day's
  // 10 counted hours, so nothing still needed is dropped.
  const keep = Date.now() - 12 * 3600 * 1000;
  for (const m of [state.lastIn, state.lastOut, state.outAt || {}, state.inAt || {}]) for (const id of Object.keys(m)) if (m[id] < keep) delete m[id];
  playCache = state;
  // Play log: one document per con day (conPlayLog/<conId>_<Dallas date>, ~150 KB at BGG.CON's
  // busiest), written before the state so a failed state save replays the same plays next run,
  // which arrayUnion ignores (identical entries are kept once). Public: game times only, no people.
  const byDay = {};
  for (const e of newPlays) (byDay[playLogDay(e)] ||= []).push(e);
  for (const [day, entries] of Object.entries(byDay)) {
    await db.doc(`conPlayLog/${con.id}_${day}`).set({ conId: con.id, plays: admin.firestore.FieldValue.arrayUnion(...entries) }, { merge: true });
  }
  if (!changed) {
    // No new averages, but new checkouts were noted (outAt): save those so a server restart
    // doesn't forget where those plays started. One small server-only write; phones don't read it.
    if (recentCheckouts.length) await db.doc(PLAY_STATE).set(state);
    return;
  }

  // Public summary per game (play-bands.js publicPlayTimes): averages, counts and time bands.
  const games = publicPlayTimes(state.sums);
  // Firestore refuses documents over 1 MiB. BGG.CON 2026 (2,609 games, no bands) was ~0.2 MB;
  // bands add ~50 bytes a game. Warn well before the limit so there's time to trim.
  const size = JSON.stringify(games).length;
  if (size > 800_000) logger.warn(`play times document is getting large: ~${Math.round(size / 1000)} KB`);
  await db.doc(PLAY_STATE).set(state);
  await db.doc(PLAY_TIMES).set({ conId: con.id, conName: con.name, games, updatedAt: admin.firestore.Timestamp.fromMillis(Date.now()) });
  logger.info(`play times: ${Object.keys(games).length} games`);
}

/** Saved badge numbers are kept this long after a convention's last day. */
const BADGE_KEEP_MS = 14 * 24 * 3600 * 1000;

/**
 * active: the BGG convention happening now (or within 2 days), or null.
 * lastEnd: when the most recent finished one ended (ms), for clearing old badges.
 */
async function conventionWindow() {
  const now = Date.now(), slack = 2 * 24 * 3600 * 1000;
  let lastEnd = 0;
  for (const q of ['BGG.CON', 'BGG.Spring']) {
    const res = await tteJson(`https://tabletop.events/api/convention?query=${encodeURIComponent(q)}&_items_per_page=50`);
    if (!res) return null; // couldn't ask: currentConvention keeps the last answer
    for (const c of res?.items || []) {
      if (c.library_id !== BGG_LIBRARY_ID || Number(c.cancelled) === 1) continue;
      const start = new Date(c.start_date.replace(' ', 'T') + 'Z').getTime();
      const end = new Date(c.end_date.replace(' ', 'T') + 'Z').getTime();
      if (now >= start - slack && now <= end + slack) return { active: c, lastEnd };
      // end_date is the last day at 00:00; +1 day covers that whole day.
      const lastDayOver = end + 24 * 3600 * 1000;
      if (lastDayOver < now) lastEnd = Math.max(lastEnd, lastDayOver);
    }
  }
  return { active: null, lastEnd };
}

/**
 * conventionWindow, asked at most once an hour (2026-12-16): both jobs need it on most runs, and
 * with the game checks now gated on it, asking every minute would be 2 extra requests a minute.
 * If Tabletop.Events can't be asked, the last answer is kept (never "no con" because of a glitch).
 */
const CON_CACHE_MS = 60 * 60 * 1000;
let conCache = null;
async function currentConvention() {
  if (conCache && Date.now() - conCache.at < CON_CACHE_MS) return conCache.value;
  const value = await conventionWindow();
  if (value) conCache = { at: Date.now(), value };
  return conCache?.value ?? { active: null, lastEnd: 0 };
}

async function tteJson(url, ms = 10000) {
  return (await tteGet(url, ms)).result;
}

// Same parser as the app's src/app/util/prize-drawing.ts (keep them in step).
function findPrizeBooth(posts) {
  const re = /prize booth\s*(?:[-–—(:,]\s*)*(?:is\s+)?(?:now\s+)?(?:located\s+)?(?:up\s+|right\s+|over\s+)?(?:near|by|next to|beside|inside|in|at)\s+(?:the\s+)?([^.)\n]{3,70})/i;
  for (const post of posts) {
    const m = strip(post.html || '').match(re);
    if (!m) continue;
    const place = m[1];
    const short = place.match(/^.*?(registration\s*\/\s*information desk|information desk|registration(?: desk| area)?|exhibit hall|marsalis hall [ab]?)/i)?.[0] ?? place.split(/\s+/).slice(0, 6).join(' ');
    const quote = (m[0].slice(0, m[0].length - m[1].length) + short).replace(/^prize booth\s*[-–—(:,]*\s*/i, '').replace(/\s+/g, ' ').trim();
    return { quote };
  }
  return { quote: '' };
}
const strip = html => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim();
const normalizeBadge = v => String(v || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
function findPrizeWins(posts, badgeInput) {
  const badge = normalizeBadge(badgeInput);
  if (!badge) return [];
  const wins = [];
  for (const post of posts) {
    let tableNo = 0;
    for (const table of post.html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
      tableNo++;
      const rows = [...table[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)].map(r => [...r[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(c => strip(c[1])));
      if (rows.length < 2) continue;
      const badgeCol = rows[0].findIndex(h => /badge/i.test(h));
      if (badgeCol < 0) continue;
      const bundleCol = rows[0].findIndex(h => /bundle|prize|place|game\s*#/i.test(h));
      const heading = [...post.html.slice(0, table.index).matchAll(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi)].pop();
      const section = heading ? strip(heading[1]) : 'Prize drawing';
      rows.slice(1).forEach((cells, i) => {
        if (normalizeBadge(cells[badgeCol]) !== badge) return;
        wins.push({ key: `${post.id}:${tableNo}:${i}`, badge, section,
          bundle: (bundleCol >= 0 ? cells[bundleCol] : cells[0] !== cells[badgeCol] ? cells[0] : '') || '' });
      });
    }
  }
  return wins;
}

// ---------------------------------------------------------------------------
// Spending cap (2026-12-16): turns billing off at $0.50 for the month (billing-cap.js). Runs only
// when the budget publishes a notification to the "billing-cap" topic (a few times a day), so
// no scheduler job and no cost. Set BILLING_CAP_DRY_RUN=1 in functions/.env to try it safely.
// ---------------------------------------------------------------------------
exports.capBilling = onMessagePublished({ topic: BILLING_TOPIC, region: 'us-central1', ...SMALL_CPU, maxInstances: 1, retry: false }, async event => {
  const message = event.data?.message?.json;
  if (!capReached(message)) {
    logger.info(`budget update: $${Number(message?.costAmount || 0).toFixed(2)} of the $${CAP_USD.toFixed(2)} cap`);
    return;
  }
  const projectId = process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId;
  const client = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-billing'] }).getClient();
  const result = await turnBillingOff({ projectId, request: opts => client.request(opts), dryRun: process.env.BILLING_CAP_DRY_RUN === '1' });
  logger.error(`spending cap: $${Number(message.costAmount).toFixed(2)} reached for ${projectId}: ${result}. ` +
    'The project is back on the free Spark plan; turn Blaze on again in the Firebase console when ready (README → Spending cap).');
});
