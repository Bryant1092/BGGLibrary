// Writes one convention's map into src/app/config/venue-maps.ts, keeping the other conventions
// already in the file. Usage: node gen-venue-ts.mjs <repo>/src/app/config/venue-maps.ts cons/<con>.mjs
// (run from the scratch folder that has the con's floors/*.json).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [, , out, conFile] = process.argv;
const con = (await import(pathToFileURL(resolve(conFile)).href)).default;

// Patch mode: the con's built floors aren't here (e.g. BGG.CON 2026's scratch folder is gone),
// but its entry is in venue-maps.ts. Keep that entry and only bring its hand-added icons
// (MARKS) and notes up to date; nothing else changes.
if (!existsSync(con.floorsFile)) {
  const text = readFileSync(out, 'utf8');
  const line = new RegExp(`^ {2}'${con.name.replace(/\./g, '\\.')}': (\\{.*\\}) as ConventionMaps,$`, 'm');
  const m = text.match(line);
  if (!m) throw new Error(`${con.floorsFile} not found and no ${con.name} entry to patch`);
  const entry = JSON.parse(m[1]);
  const same = (a, b) => a.floor === b.floor && a.kind === b.kind && a.x === b.x && a.y === b.y;
  entry.marks = entry.marks.filter(q => !q.hand).concat((con.MARKS ?? []).map(q => ({ ...q, hand: true })))
    .filter((q, i, all) => all.findIndex(o => same(o, q)) === i);
  // MOVES: put an icon where it belongs on the drawing. Safe to run again (an icon already at
  // `to` is left alone); one found at neither spot means the data changed: stop.
  for (const mv of con.MOVES ?? []) {
    const at = (q, [x, y]) => q.floor === mv.floor && q.kind === mv.kind && Math.hypot(q.x - x, q.y - y) < 0.5;
    if (entry.marks.some(q => at(q, mv.to))) continue;
    const q = entry.marks.find(o => at(o, mv.near));
    if (!q) throw new Error(`no ${mv.kind} at ${mv.near} on ${mv.floor} to move`);
    Object.assign(q, { x: mv.to[0], y: mv.to[1] });
  }
  if (con.DROP_TEXT) { const re = new RegExp(con.DROP_TEXT); entry.marks = entry.marks.filter(q => !(q.kind === 'text' && re.test(q.text ?? ''))); }
  if (con.NOTES) Object.assign(entry, { notes: con.NOTES, notesSource: con.notesSource ?? '' });
  writeFileSync(out, text.replace(m[0], `  '${con.name}': ${JSON.stringify(entry)} as ConventionMaps,`));
  console.log('patched', con.name, '| hand-added icons:', (con.MARKS ?? []).length);
  process.exit(0);
}
const floors = JSON.parse(readFileSync(con.floorsFile, 'utf8'));
const booths = con.boothsFile ? JSON.parse(readFileSync(con.boothsFile, 'utf8')) : [];
const tteOf = id => Object.entries(con.TTE).filter(([, ids]) => ids.includes(id)).map(([n]) => n);

// Every TTE name must point at rooms that exist (a typo here = a room that never lights up).
const ids = new Set(floors.flatMap(f => f.rooms.map(r => r.id)));
for (const [n, list] of Object.entries(con.TTE)) for (const id of list) if (!ids.has(id)) throw new Error(`${n}: no room "${id}"`);

const data = {
  ...(con.home ? { home: con.home } : {}),
  floors: floors.map(f => ({ id: f.id, short: con.shorts[f.id], name: f.name, src: `${con.srcDir}/${f.file ?? con.files[f.id]}`, crop: f.crop })),
  rooms: floors.flatMap(f => f.rooms.map(r => ({ id: r.id, floor: f.id, name: r.name, sub: r.sub, kind: r.kind, poly: r.poly, tte: tteOf(r.id) }))),
  booths: booths.map(b => ({ num: b.num, name: b.name, logo: b.logo ? `maps/logos/${b.logo}` : '', poly: b.poly })),
  marks: [
    ...floors.flatMap(f => f.marks.map(m => ({
      floor: f.id, kind: m.kind, x: m.x, y: m.y, ...(m.text ? { text: m.text } : {}), ...(m.rotate ? { rotate: m.rotate } : {}),
      ...(con.markDetail?.[m.kind] ? { detail: con.markDetail[m.kind] } : {}),
    }))),
    ...(con.MARKS ?? []),
  ],
  points: con.POINTS,
  ...(con.NOTES ? { notes: con.NOTES, notesSource: con.notesSource ?? '' } : {}),
};

// Other conventions already in the file stay exactly as they are.
const entries = new Map();
if (existsSync(out)) {
  for (const m of readFileSync(out, 'utf8').matchAll(/^ {2}'([^']+)': (\{.*\}) as ConventionMaps,$/gm)) entries.set(m[1], m[2]);
}
entries.set(con.name, JSON.stringify(data));

const ts = `/**
 * Venue maps (generated; see scripts/venue-maps/README.md to rebuild), one entry per convention,
 * keyed by its name in config/conventions.ts.
 *
 * Floors are each hotel's floor-plan PDF's own vector drawing, one SVG per level in
 * public/maps/<convention>/. Coordinates below are that PDF's page units.
 *  - rooms: the PDF's room shapes, cut along its own walls and dashed dividers, with the con's
 *    use of each (from the con's map; 'room' = use not announced yet). \`tte\` lists the
 *    Tabletop.Events room names (exact spelling, typos included) that should circle the room.
 *  - booths: the exhibit hall's booths from the con's hall map, placed into the hotel plan.
 *    Booth assignments come from that map's directory because Tabletop.Events only shows them
 *    to logged-in staff.
 *  - logos: saved by exhibitor name in public/maps/logos, so a later con can reuse a logo when
 *    the exhibitor's name matches (logos/index.json).
 *  - marks: elevators, escalators, restrooms and place names from the PDF's labels, plus stairs
 *    and dining added by hand (cons/<con>.mjs MARKS).
 *  - points: schedule rooms the plan doesn't outline, circled at a spot instead.
 *  - home: the floor the map opens on (default Lobby).
 */
// Dallas (BGG.CON 2026): Third, Atrium, Lobby, Exhibition. DFW Airport (BGG.Spring): Ground, Lobby, 11th.
export type FloorId = '3' | 'A' | 'L' | 'E' | 'G' | '11';
export type PlaceKind = 'open' | 'sched' | 'special' | 'exhibit' | 'library' | 'hot' | 'quiet' | 'calm' | 'rpg' | 'war' | 'proto' | 'service' | 'room' | 'other';
export type Pt = [number, number];

export interface VenueFloor { id: FloorId; short: string; name: string; src: string; crop: [number, number, number, number]; }
export interface VenueRoom { id: string; floor: FloorId; name: string; sub: string; kind: PlaceKind; poly: Pt[]; tte: string[]; }
export interface VenueBooth { num: string; name: string; logo: string; poly: Pt[]; }
/**
 * A landmark. Icons (elev, esc, wc, stairs, food) can be tapped: title/detail/hours fill the card.
 * hours: daily [open, close] in Dallas time ("24:00" = midnight); none = not posted.
 */
export interface VenueMark {
  floor: FloorId; kind: 'elev' | 'esc' | 'wc' | 'stairs' | 'food' | 'text'; x: number; y: number;
  text?: string; title?: string; detail?: string; hours?: [string, string][];
  /** Price range from the menus, e.g. "Breakfast $12–25 · lunch $14–21". */
  prices?: string;
  /** Links to the place's own menus (opened on its website). */
  menus?: { label: string; url: string }[];
  /** Hours in words when they differ by day (shown instead of Open/Closed). */
  hoursNote?: string;
  /** Degrees, for a place name the plan prints turned (e.g. -90 = reading upward). */
  rotate?: number;
}
export interface ConventionMaps {
  home?: FloorId;
  floors: VenueFloor[];
  rooms: VenueRoom[];
  booths: VenueBooth[];
  marks: VenueMark[];
  points: Record<string, { floor: FloorId; x: number; y: number }>;
  /** "More places to play" (e.g. the 25s rooms): floor = the floor it's about; show = an icon type to point at. */
  notes?: { title: string; text: string; floor?: FloorId; show?: 'wc' | 'elev' | 'esc' | 'stairs' | 'food' }[];
  /** Where the notes come from, when not yet confirmed for this con. */
  notesSource?: string;
}

export const VENUE_MAPS: Record<string, ConventionMaps> = {
${[...entries].map(([name, json]) => `  '${name}': ${json} as ConventionMaps,`).join('\n')}
};
`;
writeFileSync(out, ts);
console.log('wrote', out, Math.round(ts.length / 1024) + ' KB | conventions:', [...entries.keys()].join(', '),
  `| ${con.name}: rooms ${data.rooms.length}, with schedule names ${data.rooms.filter(r => r.tte.length).length}, booths ${data.booths.length}, marks ${data.marks.length}`);
