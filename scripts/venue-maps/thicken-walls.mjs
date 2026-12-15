// Draws each floor's outer walls thicker (map polish, 2026-12-15): floor plans show the building's
// outline heavier than inside walls, so its shape reads at a glance. The hotel PDFs draw every wall
// at the same hairline. Each plan's footprint is one large white shape; this adds a heavier stroke
// along it, right after it, so inside walls and rooms still draw on top.
// Usage: node thicken-walls.mjs <svg>...   (idempotent: an already thickened file is left alone)
import { readFileSync, writeFileSync } from 'node:fs';

const OUTER = 'stroke="#6f6c68" stroke-width="1.3" data-outer="1"';
for (const file of process.argv.slice(2)) {
  let svg = readFileSync(file, 'utf8');
  if (svg.includes('data-outer="1"')) { console.log(file, 'already done'); continue; }
  const [, , vw, vh] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
  let added = 0;
  svg = svg.replace(/<path d="([^"]+)" fill="#ffffff"([^>]*)\/>/g, (all, d) => {
    const n = [...d.matchAll(/-?[\d.]+/g)].map(m => +m[0]);
    const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    // The footprint: a white shape spanning over a third of the floor's width or height.
    if (w < vw * 0.35 && h < vh * 0.35) return all;
    added++;
    return `${all}<path d="${d}" fill="none" ${OUTER}/>`;
  });
  writeFileSync(file, svg);
  console.log(file, 'outer outlines:', added);
}
