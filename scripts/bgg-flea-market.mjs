// BGG.CON Virtual Flea Market: downloads the con's GeekList(s) from the BGG XML API (2026-12-16,
// owner: a section in the app to browse games people are selling, with box covers).
//
// Step 1 (now): probe. Downloads the lists and saves the raw XML to data/flea-raw/ so the format
// can be studied; prints only counts (this repo's Actions logs are public).
//
// Run from the BGG ratings workflow (flea_ids option). Uses the app's approved BGG XML API token (BGG_TOKEN, a GitHub Actions secret; never written
// anywhere). Gentle like bgg-ratings.mjs: one request at a time, 5 s apart, waits on 202/429.
//   BGG_TOKEN=... FLEA_IDS=383945,363504 node scripts/bgg-flea-market.mjs
import { mkdirSync, writeFileSync } from 'node:fs';

const TOKEN = process.env.BGG_TOKEN;
if (!TOKEN) { console.error('BGG_TOKEN is not set'); process.exit(1); }
const IDS = (process.env.FLEA_IDS || '').split(',').map(s => s.trim()).filter(s => /^\d+$/.test(s));
if (!IDS.length) { console.error('FLEA_IDS is empty'); process.exit(1); }
const GAP_MS = 5000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function geeklist(id) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(`https://boardgamegeek.com/xmlapi/geeklist/${id}?comments=1`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    if (res.status === 200) return { status: 200, xml: await res.text() };
    if (res.status === 401 || res.status === 403 || res.status === 404) return { status: res.status, xml: '' };
    const wait = res.status === 202 ? 5000 : 15000 * attempt;
    console.log(`  ${id}: BGG answered ${res.status}; waiting ${wait / 1000}s`);
    await sleep(wait);
  }
  return { status: 0, xml: '' };
}

const dir = new URL('../data/flea-raw/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const id of IDS) {
  const started = Date.now();
  const { status, xml } = await geeklist(id);
  const items = (xml.match(/<item /g) || []).length;
  const games = (xml.match(/<item [^>]*subtype="boardgame"/g) || []).length;
  const comments = (xml.match(/<comment /g) || []).length;
  const title = xml.match(/<title>([^<]*)<\/title>/)?.[1] || '';
  console.log(`${id}: HTTP ${status}, ${xml.length} bytes, "${title}", ${items} items (${games} board games), ${comments} comments`);
  if (xml) writeFileSync(new URL(`${id}.xml`, dir), xml);
  await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
}
