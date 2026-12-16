// Builds public/bgg/images/<bggId % 64>.json ({ "<bggId>": "~…original/…jpg" }) from the details
// files already downloaded, without calling BGG. scripts/bgg-ratings.mjs writes the same files on
// every download; this is for rebuilding them on their own:  node scripts/bgg-image-index.mjs
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const IMG_CHUNKS = 64; // must match bgg-ratings.mjs and IMG_CHUNKS in src/app/service/bgg-data.service.ts
const detailsDir = new URL('../public/bgg/details/', import.meta.url);
const imgDir = new URL('../public/bgg/images/', import.meta.url);
const chunks = Array.from({ length: IMG_CHUNKS }, () => ({}));
let n = 0;
for (const f of readdirSync(detailsDir)) {
  for (const [id, d] of Object.entries(JSON.parse(readFileSync(new URL(f, detailsDir), 'utf8')))) {
    if (d.img) { chunks[Number(id) % IMG_CHUNKS][id] = d.img; n++; }
  }
}
mkdirSync(imgDir, { recursive: true });
chunks.forEach((c, i) => writeFileSync(new URL(`${i}.json`, imgDir), JSON.stringify(c)));
console.log(`Wrote ${n} cover links in ${IMG_CHUNKS} files to public/bgg/images/`);
