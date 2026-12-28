/**
 * Covers for offline use (Dec 27, 2026; owner's choice "A with B as an extra button").
 *
 * Copies BGG's small cover of every library game (the "__small" pictures in shelves/search.json,
 * 150 px, 5–13 KB) to the app's own site as thumbs/<picture>.<ext>. Pictures from BGG's image
 * server can't be saved on the phone efficiently (the browser hides their contents, and Chrome counts
 * each one as ~7 MB of storage); copies from the app's own address are saved at their real size
 * by the service worker (public/bl-sw.js), so covers show offline.
 *
 * The files are BGG's exactly, byte for byte (BGG's XML API terms: the data may be displayed but
 * not modified). Only new pictures are downloaded: the deploy keeps the folder in the Actions cache.
 * Pictures no longer in the library are deleted. Writes thumbs/info.json { builtAt, count, bytes }
 * (Account › "Save all covers" shows the size; the app turns the copies on only when it's there).
 *
 * Usage: node scripts/mirror-thumbs.mjs <cache dir> <output dir>
 */
import { mkdir, readFile, readdir, rm, stat, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';

const [cacheDir, outDir] = process.argv.slice(2);
if (!cacheDir || !outDir) { console.error('Usage: mirror-thumbs.mjs <cache dir> <output dir>'); process.exit(2); }

const search = JSON.parse(await readFile(new URL('../public/shelves/search.json', import.meta.url), 'utf8'));
const host = search.thumbHost;
const wanted = new Map(); // file name -> URL
for (const row of search.games) {
  const t = row[6] || '';
  if (!t.includes('__small/')) continue;
  const url = t.startsWith('~') ? host + t.slice(1) : t;
  const m = url.match(/\/(pic\d+)\.(\w+)$/);
  if (m) wanted.set(`${m[1]}.${m[2].toLowerCase()}`, url);
}

await mkdir(cacheDir, { recursive: true });
const have = new Set(await readdir(cacheDir));
const todo = [...wanted].filter(([name]) => !have.has(name));
console.log(`${wanted.size} covers in the library; ${wanted.size - todo.length} already copied; downloading ${todo.length}`);

let done = 0, failed = 0;
async function worker() {
  while (todo.length) {
    // BGG's image server unreachable (the first 30 all failed): stop instead of retrying 9,000 times.
    if (failed >= 30 && done === 0) { todo.length = 0; console.warn("BGG's image server isn't answering; skipping the rest this time."); break; }
    const [name, url] = todo.shift();
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'BGGLibrary (github.com/Bryant1092/BGGLibrary; offline covers)' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await writeFile(join(cacheDir, name), Buffer.from(await res.arrayBuffer()));
        done++;
        break;
      } catch (err) {
        if (attempt === 3) { failed++; console.warn(`Couldn't copy ${name}: ${err.message}`); }
        else await new Promise(r => setTimeout(r, 1000 * attempt));
      }
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

// Remove pictures no longer in the library, then copy the rest to the site.
for (const name of await readdir(cacheDir)) if (!wanted.has(name)) await rm(join(cacheDir, name));
await mkdir(outDir, { recursive: true });
let count = 0, bytes = 0;
for (const name of wanted.keys()) {
  try {
    const from = join(cacheDir, name);
    bytes += (await stat(from)).size;
    await copyFile(from, join(outDir, name));
    count++;
  } catch { /* not downloaded: the app falls back to BGG's server for it */ }
}
await writeFile(join(outDir, 'info.json'), JSON.stringify({ builtAt: new Date().toISOString(), count, bytes }));
console.log(`Downloaded ${done}, failed ${failed}; ${count} covers (${(bytes / 1e6).toFixed(1)} MB) in ${outDir}`);
