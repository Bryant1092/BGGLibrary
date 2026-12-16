// Scores the game pop-up's play-time guesses against a finished con's real returns, tunes the
// estimate's settings, and saves the best ones for the app (owner's request, 2026-12-16:
// "learn and adapt its estimate").
//
// How: the server logs every counted checkout's real out and back times (conPlayLog, from the
// con after BGG.CON 2026). This replays the con in order; each checkout is guessed from only what
// the app knew then, at checkout and 1 and 2 hours in, and compared with when it really came
// back. Every combination of settings (scripts/lib/replay-estimates.mjs GRID) is tried; the
// winner goes in public/con-times/tuning.json, which phones use instead of the built-in defaults.
//
// Run after save-con-times.mjs (it needs the con saved in data/con-times), then commit and deploy:
//   node scripts/score-play-estimates.mjs                    newest saved con, test project
//   node scripts/score-play-estimates.mjs <conId> [project]  a given con / the friend's project
//   options: --no-save (report only)   --log <file.json> (plays from a file: { conId, conName, plays })
// Keeps the downloaded log in data/con-plays/<conId>.json, so later runs (and future tuning over
// several cons) don't need Firestore.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CHECKPOINTS, loadEstimateMath, replay, scorecard, tune } from './lib/replay-estimates.mjs';
import { fromRest, parsePlayLogEntry, readArchives, season } from './lib/seasons.mjs';

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const opt = name => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--log');
const project = positional[1] || 'bgg-library-test';
/** Fewer guesses than this and one con's luck could pick the settings; report, don't save. */
const MIN_GUESSES = 300;

const archives = readArchives();
let conId, conName, entries;
if (opt('--log')) {
  ({ conId, conName, plays: entries } = JSON.parse(readFileSync(opt('--log'), 'utf8')));
} else {
  const con = positional[0] ? archives.find(a => a.conId === positional[0]) : [...archives].sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
  if (!con) { console.error('Save the con first: node scripts/save-con-times.mjs'); process.exit(1); }
  ({ conId, conName } = con);
  const logFile = new URL(`../data/con-plays/${conId}.json`, import.meta.url);
  if (existsSync(logFile)) {
    entries = JSON.parse(readFileSync(logFile, 'utf8')).plays;
  } else {
    entries = [];
    let page = '';
    do {
      const res = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/conPlayLog?pageSize=100${page ? '&pageToken=' + page : ''}`);
      if (!res.ok) { console.error(`Firestore answered ${res.status}`); process.exit(1); }
      const body = await res.json();
      for (const d of body.documents || []) if (d.name.split('/').pop().startsWith(conId + '_')) entries.push(...(fromRest(d.fields.plays) || []));
      page = body.nextPageToken || '';
    } while (page);
    if (!entries.length) { console.error(`No play log for ${conName}: the log started after BGG.CON 2026 (conPlayLog).`); process.exit(1); }
    mkdirSync(new URL('../data/con-plays/', import.meta.url), { recursive: true });
    writeFileSync(logFile, JSON.stringify({ conId, conName, plays: entries }));
  }
}
const plays = entries.map(parsePlayLogEntry);
const thisSeason = season(conName);
if (!thisSeason) { console.error(`"${conName}" has no season`); process.exit(1); }

const est = await loadEstimateMath();

// History as the app had it during the con: every other saved con, by season (not this one,
// or the test would know the answers).
const history = new Map(), otherHistory = new Map(), baseGroups = new Map();
const ratings = JSON.parse(readFileSync(new URL('../public/bgg/ratings.json', import.meta.url), 'utf8')).games;
const groupOf = key => {
  const r = key.startsWith('bgg:') ? ratings[key.slice(4)] : null;
  const box = r?.[12] || [0, 0, 0, 0];
  return r ? est.similarGroup(box[3] || box[2], r[1]) : null;
};
for (const con of archives) {
  if (con.conId === conId || !season(con.conName)) continue;
  const target = season(con.conName) === thisSeason ? history : otherHistory;
  for (const [key, [avgOut, n, , , ob]] of Object.entries(con.games)) {
    if (!n) continue;
    const t = est.tallyOf(avgOut * n, n, ob);
    target.set(key, est.addTally(target.get(key) || est.emptyTally(), t));
    const g = groupOf(key);
    if (g) for (const name of new Set([g.fine, g.coarse])) baseGroups.set(name, est.addTally(baseGroups.get(name) || est.emptyTally(), t));
  }
}

const input = { est, plays, history, otherHistory, baseGroups, groupOf };
const started = Date.now();
console.log(`${conName}: ${plays.length} checkouts. Scoring the current settings, then tuning (a minute or two)…`);
const tuningFile = new URL('../public/con-times/tuning.json', import.meta.url);
const current = existsSync(tuningFile) ? JSON.parse(readFileSync(tuningFile, 'utf8')).settings : null;
const before = { ...est.DEFAULT_SETTINGS, ...(current || {}) };
const beforeCard = scorecard(replay({ ...input, settings: before }));
const tuned = tune(input, before);
const afterCard = scorecard(replay({ ...input, settings: tuned }));

const pct = x => x == null ? '–' : Math.round(x * 100) + '%';
const min = x => x == null ? '–' : Math.round(x) + ' min';
const show = (title, card) => {
  console.log(`\n${title}`);
  for (const at of CHECKPOINTS) {
    const c = card[at];
    console.log(`  ${at ? `${at / 60} h after checkout` : 'At checkout     '}: ${c.guessed}/${c.checkouts} guessed · within 15 min ${pct(c.within15)}, 30 min ${pct(c.within30)}, 1 h ${pct(c.within60)} · typical miss ${min(c.medianMiss)} · "usually between" held it ${pct(c.inRange)} (typical width ${min(c.medianRangeWidth)})`);
  }
};
show(`Before (settings ${JSON.stringify(before)})`, beforeCard);
show(`Tuned (settings ${JSON.stringify(tuned)})`, afterCard);

// Hindsight: guessing each checkout with its game's real middle time this con (games with 5+
// checkouts), which no guess made during the con can beat. The gap between this and "Tuned" is
// what better math could still win; the rest is how differently people keep the same game.
const byGame = new Map();
for (const p of plays) (byGame.get(p.key) || byGame.set(p.key, []).get(p.key)).push(p.minutes);
const mid = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const hindsight = plays.filter(p => byGame.get(p.key).length >= 5).map(p => Math.abs(p.minutes - mid(byGame.get(p.key))));
const hShare = lim => hindsight.filter(e => e <= lim).length / hindsight.length;
const hindsightCard = { checkouts: hindsight.length, within15: hShare(15), within30: hShare(30), within60: hShare(60), medianMiss: mid(hindsight) };
console.log(`\nHindsight best (${hindsight.length} checkouts of games out 5+ times): within 15 min ${pct(hindsightCard.within15)}, 30 min ${pct(hindsightCard.within30)}, 1 h ${pct(hindsightCard.within60)} · typical miss ${min(hindsightCard.medianMiss)}`);
console.log(`\nTook ${Math.round((Date.now() - started) / 1000)} s.`);

if (flag('--no-save')) process.exit(0);
if (afterCard[0].guessed < MIN_GUESSES) { console.log(`Not saved: only ${afterCard[0].guessed} guesses (needs ${MIN_GUESSES}).`); process.exit(0); }
writeFileSync(tuningFile, JSON.stringify({
  savedAt: new Date().toISOString(), tunedOn: { conId, conName, checkouts: plays.length },
  settings: tuned, scorecard: { before: beforeCard, tuned: afterCard, hindsight: hindsightCard },
}, null, 1));
console.log('Saved public/con-times/tuning.json. Commit and deploy; add the scorecard to the README.');
