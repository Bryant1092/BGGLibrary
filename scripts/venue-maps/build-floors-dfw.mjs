// Builds per-floor SVGs and room data from the Hyatt Regency DFW International Airport
// floor-plan PDF (BGG.Spring's hotel; converted by pdf2svg.mjs: page 1 Lobby, page 2 11th-floor
// Executive Conference Level, page 3 Ground). Same approach as build-floors.mjs (Dallas):
// rooms are the PDF's own lavender shapes, cut only along the PDF's own walls and dashed
// dividers; coordinates are PDF page units.
//
// Room uses: only where Tabletop.Events' 2027 room names state them (War Games HQ, Quiet Games,
// RPGs). Every other room is kind 'room' (use not announced) until BGG posts the 2027 con map;
// then edit the add(...) lines like the Dallas script. Usage: node build-floors-dfw.mjs (from
// the scratch folder that has floors/dfw-p1..3.json from pdf2svg).
import { readFileSync, writeFileSync } from 'node:fs';

const pages = Object.fromEntries([1, 2, 3].map(p => [p, JSON.parse(readFileSync(`floors/dfw-p${p}.json`, 'utf8'))]));
const ROOM_FILL = '#ccd1de'; // the PDF's lavender for bookable rooms
const S = (p, i) => {
  const s = pages[p].shapes[i];
  if (s.fill !== ROOM_FILL) throw new Error(`page ${p} shape ${i} is ${s.fill}, not a room: the PDF changed, re-check indexes`);
  // From the shape's drawing (d), not its corner list (pts): pts keeps only each curve's end point,
  // so a curved wall became a straight cut (owner, 2026-12-16: the Stinson Room's outline didn't
  // follow its curve; Aviators Hall's curved corner too).
  return pathPoints(s.d);
};

/** A path's outline as points, with each curve sampled every 1/8 (SVG M, L, C, S, Z; absolute). */
function pathPoints(d) {
  const tok = d.match(/[MLCSZ]|-?\d*\.?\d+(?:e-?\d+)?/gi);
  const pts = [];
  let i = 0, cmd = '', cur = [0, 0], lastCtrl = null;
  const num = () => Number(tok[i++]);
  const cubic = (p0, p1, p2, p3) => {
    for (let k = 1; k <= 8; k++) {
      const t = k / 8, u = 1 - t;
      pts.push([0, 1].map(j => u * u * u * p0[j] + 3 * u * u * t * p1[j] + 3 * u * t * t * p2[j] + t * t * t * p3[j]));
    }
  };
  while (i < tok.length) {
    if (/[MLCSZ]/i.test(tok[i])) cmd = tok[i++].toUpperCase();
    if (cmd === 'Z') { lastCtrl = null; continue; }
    if (cmd === 'M' || cmd === 'L') { cur = [num(), num()]; pts.push(cur); lastCtrl = null; }
    else if (cmd === 'C') { const c1 = [num(), num()], c2 = [num(), num()], end = [num(), num()]; cubic(cur, c1, c2, end); cur = end; lastCtrl = c2; }
    else if (cmd === 'S') {
      // The first control point mirrors the previous curve's second one (or is the current point).
      const c1 = lastCtrl ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : cur;
      const c2 = [num(), num()], end = [num(), num()]; cubic(cur, c1, c2, end); cur = end; lastCtrl = c2;
    }
  }
  // Drop a closing point equal to the first (the polygon closes itself).
  const [a, z] = [pts[0], pts[pts.length - 1]];
  if (pts.length > 2 && Math.hypot(a[0] - z[0], a[1] - z[1]) < 0.01) pts.pop();
  return pts;
}

// Keep the part of a polygon on the same side of line a-b as point ref (Sutherland–Hodgman).
function clip(poly, [ax, ay, bx, by], [rx, ry]) {
  const side = (x, y) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const keep = Math.sign(side(rx, ry));
  const inside = p => Math.sign(side(p[0], p[1])) === keep || side(p[0], p[1]) === 0;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
    const cin = inside(cur), pin = inside(prev);
    if (cin !== pin) {
      const s1 = side(prev[0], prev[1]), s2 = side(cur[0], cur[1]); const t = s1 / (s1 - s2);
      out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
    }
    if (cin) out.push(cur);
  }
  return out;
}
const cut = (poly, cuts, ref) => cuts.reduce((p, c) => clip(p, c, ref), poly);
const H = y => [0, y, 1000, y];           // horizontal line
const V = x => [x, 0, x, 1000];           // vertical line
// The middle of a double dashed divider (Enterprise's movable walls are drawn as two lines).
const midLine = (a, b) => a.map((v, i) => (v + b[i]) / 2);

const rooms = [];
const add = (floor, id, name, sub, kind, poly) => {
  if (poly.length < 3) throw new Error(`${id}: empty after cutting`);
  rooms.push({ floor, id, name, sub, kind, poly: poly.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]) });
};
// A room whose BGG.Spring 2027 use isn't announced: named, neutral tint, searchable.
const room = (floor, id, name, poly, sub = '') => add(floor, id, name, sub, 'room', poly);

// ---- Lobby level (page 1) ----
const innov = S(1, 4); // Innovation Ballroom, dashed dividers at x 312.73 / 350.71 / 390.69
room('L', 'innovA', 'Innovation Ballroom A', cut(innov, [V(312.73)], [290, 360]));
room('L', 'innovB', 'Innovation Ballroom B', cut(innov, [V(312.73), V(350.71)], [330, 360]));
room('L', 'innovC', 'Innovation Ballroom C', cut(innov, [V(350.71), V(390.69)], [370, 360]));
room('L', 'innovD', 'Innovation Ballroom D', cut(innov, [V(390.69)], [410, 360]));
room('L', 'dennard', 'Dennard', S(1, 9));
room('L', 'kilby', 'Kilby', S(1, 8));
room('L', 'matthews', 'Matthews', S(1, 7));
room('L', 'wetzel', 'Wetzel', S(1, 6));
room('L', 'debakey', 'DeBakey', S(1, 5));
// Hotel spaces Tabletop.Events doesn't list for the con (private dining, restaurant side room).
// (For 'other' rooms the map labels the room by `sub`, as for Dallas's McCommas Bluff.)
add('L', 'stinson', 'Hotel space', 'Stinson Room · not listed for the con', 'other', S(1, 11));
add('L', 'munsons', 'Hotel space', 'Munson’s · not listed for the con', 'other', S(1, 3));

// ---- Executive Conference Level, 11th floor (page 2) ----
const p2 = { 1101: 13, 1103: 12, 1104: 17, 1109: 11, 1110: 16, 1111: 9, 1112: 8, 1113: 5, 1114: 7 };
for (const [n, i] of Object.entries(p2)) room('11', 'r' + n, 'Room ' + n, S(2, i), 'Executive Conference Level');
room('11', 'r1105', 'Room 1105', cut(S(2, 3), [V(306.12)], [280, 400]), 'Executive Conference Level');
room('11', 'r1107', 'Room 1107', cut(S(2, 3), [V(306.12)], [330, 400]), 'Executive Conference Level');
room('11', 'r1106', 'Room 1106', cut(S(2, 4), [V(306.24)], [280, 480]), 'Executive Conference Level');
room('11', 'r1108', 'Room 1108', cut(S(2, 4), [V(306.24)], [330, 480]), 'Executive Conference Level');

// ---- Ground level (page 3) ----
// Enterprise Ballroom 1–8: one shape; a lengthwise dashed divider splits the even (north) row from
// the odd row, and three movable walls (double dashed lines) split the columns 1/2 | 3/4 | 5/6 | 7/8.
const ent = S(3, 14);
const row = [301.21, 354.64, 558.39, 428.34];
const w12 = midLine([386.15, 330.33, 358.97, 424.16], [373.87, 325.89, 346.69, 419.72]);
const w34 = midLine([445.74, 347.06, 418.56, 440.88], [439.47, 344.18, 412.29, 438.01]);
const w56 = midLine([512.39, 367.44, 485.2, 461.27], [499.32, 363, 472.14, 456.83]);
// Each section is cut toward the PDF's own "1"–"8" label inside it (a point known to be in it).
const walls = [w12, w34, w56];
const inEnt = t => { let c = false; for (let i = 0, k = ent.length - 1; i < ent.length; k = i++) { const [xi, yi] = ent[i], [xk, yk] = ent[k]; if (((yi > t[1]) !== (yk > t[1])) && t[0] < (xk - xi) * (t[1] - yi) / (yk - yi) + xi) c = !c; } return c; };
const entLabels = pages[3].text.filter(t => /^[1-8]$/.test(t.str.trim())).map(t => ({ n: +t.str.trim(), p: [t.x + t.w / 2, t.y - t.size / 3] })).filter(l => inEnt(l.p));
if (entLabels.length !== 8) throw new Error(`expected 8 Enterprise labels, found ${entLabels.length}`);
for (const { n, p } of entLabels.sort((a, b) => a.n - b.n)) {
  const k = Math.floor((n - 1) / 2); // column: 1/2, 3/4, 5/6, 7/8
  let poly = clip(ent, row, p);
  if (k > 0) poly = clip(poly, walls[k - 1], p);
  if (k < 3) poly = clip(poly, walls[k], p);
  room('G', 'ent' + n, 'Enterprise ' + n, poly, 'Enterprise Ballroom');
}

// Aviators Hall: dashed divider at y 594.63 splits A (north) and B.
room('G', 'aviatorsA', 'Aviators A', cut(S(3, 6), [H(594.63)], [140, 560]), 'Aviators Hall');
room('G', 'aviatorsB', 'Aviators B', cut(S(3, 6), [H(594.63)], [140, 630]), 'Aviators Hall');

// Wildcatters | Harvesters: the wall from (107.5, 478.5) to (113.4, 508.6).
const wh = [107.5, 478.5, 113.4, 508.6];
room('G', 'wildcatters', 'Wildcatters', cut(S(3, 11), [wh], [80, 500]));
room('G', 'harvesters', 'Harvesters', cut(S(3, 11), [wh], [125, 490]));

// The Leadership Wing rooms: walls at y 564 (Carter | Hobby, Glasscock | Jonsson).
room('G', 'carter', 'Carter', cut(S(3, 10), [H(564)], [190, 540]));
room('G', 'hobby', 'Hobby', cut(S(3, 10), [H(564)], [190, 590]));
room('G', 'glasscock', 'Glasscock', cut(S(3, 9), [H(564)], [230, 540]));
room('G', 'jonsson', 'Jonsson', cut(S(3, 9), [H(564)], [230, 590]));
room('G', 'hill', 'Hill', S(3, 3));
// Lady Bird | McCombs (north) and McKee | Vandergriff (south): walls at y 641.7 and x 210.
const lb = S(3, 8);
room('G', 'ladybird', 'Lady Bird', cut(lb, [H(641.7), V(210)], [185, 632]));
room('G', 'mccombs', 'McCombs', cut(lb, [H(641.7), V(210)], [235, 632]));
room('G', 'mckee', 'McKee', cut(lb, [H(641.7), V(210)], [185, 652]));
room('G', 'vandergriff', 'Vandergriff', cut(lb, [H(641.7), V(210)], [235, 652]));

// One shape holds Dallas, Austin, the four city rooms and Lonestar Hall; its walls are solid
// lines, traced here from the PDF (shape corners and wall segments, page units).
const big = S(3, 4);
room('G', 'dallas', 'Dallas', [[268.6, 497.2], [328.4, 497.2], [328.4, 526], [268.6, 526]]);
room('G', 'austin', 'Austin', [[328.4, 497.2], [354.8, 497.2], [354.8, 534], [328.4, 534]]);
const city = cut(big, [V(304)], [280, 600]);
room('G', 'fortworth', 'Fort Worth', cut(city, [H(535.5), H(565)], [280, 550]));
room('G', 'grapevine', 'Grapevine', cut(city, [H(565), H(593)], [280, 580]));
add('G', 'houston', 'RPGs', 'Houston', 'rpg', cut(city, [H(593), H(622)], [280, 608])); // "Houston - RPG's" in TTE
room('G', 'sanantonio', 'San Antonio', cut(city, [H(622)], [280, 635]));
// Lonestar Hall: everything east of x 304 below Dallas and Austin, plus the strip under Dallas.
// (Its dashed "Lonestar 1" and "Lonestar 2" areas aren't separate in Tabletop.Events.)
room('G', 'lonestar', 'Lonestar Hall', [
  [268.7, 526], [328.4, 526], [328.4, 534], [354.8, 534], [354.8, 523.2], [371.8, 523.2],
  [371.6, 556.8], [376.3, 556.8], [375, 565.2], [372.5, 565.2], [372.5, 604.3], [380.9, 604.5],
  [381.1, 612], [379.4, 612.8], [376.4, 618.7], [375, 620.6], [371.7, 620.6], [371.7, 638.5],
  [366.6, 646], [355.2, 660.8], [303.5, 660.6], [304, 535.5], [268.7, 535.5],
]);
room('G', 'maverick', 'Maverick', S(3, 7));
room('G', 'doolin', 'Doolin', S(3, 5));
// Uses stated in Tabletop.Events' own 2027 room names.
add('G', 'cattlebarons', 'War Games HQ', 'Cattle Barons', 'war', S(3, 12));
add('G', 'developers', 'Quiet games', 'Developers', 'quiet', S(3, 13));

// ---- No overlapping rooms (owner's feedback, 2026-12-15) ----
// The PDF's room shapes run under shared walls (1–4 units) and room 1109 is a plain rectangle with
// the stairs drawn on top. Trim each along the real wall, dashed divider or stair box, keeping the
// side with `ref`. Checked with an overlap test over every pair of rooms on each floor (all zero).
const trim = (id, line, ref) => { const r = rooms.find(q => q.id === id); r.poly = clip(r.poly, line, ref).map(p => p.map(v => Math.round(v * 10) / 10)); };
const setPoly = (id, poly) => { rooms.find(q => q.id === id).poly = poly; };
/**
 * Like trim, but only where the neighbouring wall is: corners from x = xFrom eastward that cross
 * the line move onto it (straight up or down); the rest of the room keeps its own shape. trim cuts
 * along the whole line, which sliced off Wildcatters' south-west corner, where it reaches lower
 * than Aviators Hall's north wall (owner, 2026-12-16).
 */
const trimFrom = (id, [ax, ay, bx, by], ref, xFrom) => {
  const r = rooms.find(q => q.id === id);
  const yAt = x => ay + (by - ay) * (x - ax) / (bx - ax);
  const keepAbove = ref[1] < yAt(ref[0]);
  r.poly = r.poly.map(([x, y]) => x >= xFrom && (keepAbove ? y > yAt(x) : y < yAt(x)) ? [x, Math.round(yAt(x) * 10) / 10] : [x, y]);
  // A corner moved onto one already there would repeat: keep one.
  r.poly = r.poly.filter((p, i) => i === 0 || p[0] !== r.poly[i - 1][0] || p[1] !== r.poly[i - 1][1]);
};
// 11th floor: walls between the side-by-side rooms, and the dashed dividers on the east side.
trim('r1105', V(259.24), [300, 400]);   // wall with 1103
trim('r1106', V(258.83), [300, 480]);   // wall with 1104
trim('r1110', V(354.94), [380, 480]);   // wall with 1108
trim('r1112', H(406.35), [440, 420]);   // dashed divider with 1111
trim('r1113', H(442.35), [440, 460]);   // wall with 1112
trim('r1113', H(479.36), [440, 460]);   // dashed divider with 1114
// 1109: stops at its wall with 1107, and the stairwell (375–399.8 × 416.7–438) is cut out of it.
setPoly('r1109', [[354.8, 382.5], [399.8, 382.5], [399.8, 416.7], [375, 416.7], [375, 430.7], [354.8, 430.7]]);
// Ground: Aviators' east wall vs Carter/Hobby and Lady Bird/McKee; its north wall vs Wildcatters
// and Harvesters; Cattle Barons' west wall vs Developers; Lonestar's west wall vs the city rooms.
trim('carter', V(177.5), [190, 540]);
trim('hobby', V(177.5), [190, 590]);
trim('ladybird', V(171.5), [185, 632]);
trim('mckee', V(171.5), [185, 652]);
// (0.4 units above Aviators' wall line, so rounding can't leave a sliver.)
// Only east of x 96.5: west of there Wildcatters reaches below Aviators' wall line (trimFrom).
trimFrom('wildcatters', [96.6, 510.9, 151.2, 502.0], [80, 500], 96.5);
trim('harvesters', [96.6, 510.9, 151.2, 502.0], [125, 490]);
trim('developers', [131.47, 437.76, 133.58, 460.42], [110, 450]);
trim('lonestar', V(304), [340, 600]);

// ---- Landmarks: the PDF's labels (merged into lines), elevators, restrooms ----
function lines(j) {
  const items = j.text.map(t => ({ s: t.str.trim(), x: t.x + t.w / 2, y: t.y - t.size / 3 })).filter(t => t.s);
  const out = [];
  for (const t of items) {
    const prev = out.find(o => Math.abs(o.x - t.x) < 12 && t.y - o.y2 > 0 && t.y - o.y2 < 7.5);
    if (prev) { prev.s += ' ' + t.s; prev.y2 = t.y; prev.y = (prev.y1 + t.y) / 2; } else out.push({ s: t.s, x: t.x, y: t.y, y1: t.y, y2: t.y });
  }
  return out;
}
const want = {
  // Restaurants (Jett's, Jacob's, ACES, Mr. G's) and the stairs are icons from cons/bggspring-2027.mjs.
  L: /^(MAIN ENTRY|FRONT DESK|GIFT SHOP|POOL|JOHN B|COLEMAN|INNOVATION FOYER|INNOVATION WING|ADMINISTRATION|MAIN LOBBY)/,
  '11': /^(PANTRY)/,
  G: /^(ENTERPRISE FOYER|MAVERICK FOYER|INDUSTRY WING|LEADERSHIP WING|REG\. DESK|ENTRY$)/,
};
const floorOfPage = { 1: 'L', 2: '11', 3: 'G' };
const marks = [];
for (const p of [1, 2, 3]) {
  const f = floorOfPage[p];
  for (const l of lines(pages[p])) {
    if (l.y < 290) continue; // page header
    // MEN + WOMEN labels side by side become one restroom icon.
    if (/^(MEN|WOMEN|MENS|WOMENS|RESTROOMS)$/.test(l.s)) { if (!marks.some(m => m.floor === f && m.kind === 'wc' && Math.hypot(m.x - l.x, m.y - l.y) < 20)) marks.push({ floor: f, kind: 'wc', x: l.x, y: l.y }); continue; }
    if (/^ELEVATORS/.test(l.s)) { marks.push({ floor: f, kind: 'elev', x: l.x, y: l.y - 7 }); continue; }
    if (want[f]?.test(l.s)) marks.push({ floor: f, kind: 'text', text: l.s.replace(/\s+/g, ' '), x: l.x, y: l.y });
  }
}

// ---- Hand placements (owner's feedback on the Lobby, 2026-12-15) ----
const moveMark = (floor, kind, near, to, extra = {}) => {
  const m = marks.find(q => q.floor === floor && q.kind === kind && Math.hypot(q.x - near[0], q.y - near[1]) < 4);
  if (!m) throw new Error(`no ${kind} mark near ${near} on ${floor}: the PDF changed, re-check`);
  Object.assign(m, { x: to[0], y: to[1] }, extra);
};
// Restroom icon: into the restroom area right of the MEN/WOMEN labels.
moveMark('L', 'wc', [338.5, 430.3], [350, 438]); // clear of the turned "Innovation Wing" label
// Elevator icon: centered on the six elevator cars (the middle of their boxes on the plan), as on
// the Ground level.
moveMark('L', 'elev', [340.6, 489.1], [342.2, 516.8]);
// "Innovation Wing" is printed turned 90° (reading upward) along its corridor; the label-merging
// above assumes level text, so place it at the PDF's own spot and turn it the same way.
moveMark('L', 'text', [384.2, 463], [364.9, 446.4], { rotate: -90 });
// Ground level (owner's feedback, same day):
// Restroom icon: at the point where the plan's "RESTROOMS" pointer lines meet.
moveMark('G', 'wc', [199.7, 490.6], [186, 490.5]);
// Elevator icon: between the two columns of three elevators, not on the label above them.
moveMark('G', 'elev', [227.8, 440.8], [225.4, 465]);
// "Reg. Desk": turned like the plan (reading upward), in the open space right of the two elevators.
moveMark('G', 'text', [237.8, 430.9], [245.5, 422.5], { rotate: -90 });
// "Leadership Wing": the plan prints it turned (reading downward) down its corridor, between
// Carter/Hobby and Glasscock/Jonsson; the label merging above misses turned text, so add it here.
marks.push({ floor: 'G', kind: 'text', text: 'LEADERSHIP WING', x: 209.1, y: 599, rotate: 90 });
// 11th floor: elevator icon centered on the two rows of three elevator cars; restroom icons at
// the top end of the plan's pointer lines under WOMENS and MENS.
moveMark('11', 'elev', [156.1, 400.8], [156.2, 409.1]);
moveMark('11', 'wc', [149.3, 441.8], [142.7, 445]);
moveMark('11', 'wc', [176.6, 441.8], [163.9, 445]);
// "Industry Wing": the plan tilts it ~8.8° up to the right to follow the walkway between
// Developers/Cattle Barons and Wildcatters/Harvesters (its text matrix 4.19, 0.65, -0.65, 4.19).
moveMark('G', 'text', [92.1, 479.9], [91.7, 477.4], { rotate: -8.8 });

// ---- Floors: crop boxes (page units) and the PDF paths drawn on each ----
// Top floor first: the floor picker lists them like elevator buttons, 11 on top and Ground at the
// bottom (owner's request, 2026-12-15; same order as the Dallas map's Third → Exhibition).
const floors = [
  { id: '11', name: '11th floor (Executive Conference Level)', page: 2, crop: [130, 368, 332, 148], file: 'floor-11.svg' },
  { id: 'L', name: 'Lobby level', page: 1, crop: [45, 315, 525, 258], file: 'floor-lobby.svg' },
  { id: 'G', name: 'Ground level', page: 3, crop: [28, 290, 558, 424], file: 'floor-ground.svg' },
];
for (const f of floors) {
  const j = pages[f.page];
  const paths = j.paths.filter(p => {
    const [x0, y0, x1, y1] = p.bbox; const cy = (y0 + y1) / 2;
    if (cy < 290 || y1 - y0 > 700) return false; // header block, photo, page background
    const fill = (p.svg.match(/fill="(#[0-9a-f]{6})"/) || [])[1];
    if (fill === '#f2f2f2' || fill === '#9ea8c0' || fill === '#748388') return false;
    return true;
  }).map(p => p.svg
    // Room fills come from the app (room uses); the PDF's lavender stays only as a light floor tint.
    .replace(/fill="#ccd1de"/g, 'fill="#f4f2ee"')
    .replace(/stroke="#727478"/g, 'stroke="#8d8a86"'));
  const [x, y, w, h] = f.crop;
  writeFileSync(`floors/${f.file}`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${Math.round(w * 4)}" height="${Math.round(h * 4)}" stroke-linejoin="round" stroke-linecap="round">${paths.join('')}</svg>`);
  f.paths = paths.length;
}
const data = floors.map(f => ({
  id: f.id, name: f.name, crop: f.crop, file: f.file,
  rooms: rooms.filter(r => r.floor === f.id).map(({ floor, ...r }) => r),
  marks: marks.filter(m => m.floor === f.id).map(({ floor, ...m }) => ({ ...m, x: Math.round(m.x * 10) / 10, y: Math.round(m.y * 10) / 10 })),
}));
writeFileSync('floors/floors-dfw.json', JSON.stringify(data));
for (const f of floors) console.log(f.id, f.name, '| paths', f.paths, '| rooms', data.find(d => d.id === f.id).rooms.length, '| marks', data.find(d => d.id === f.id).marks.length);
console.log(data.map(d => d.id + ': ' + d.marks.filter(m => m.kind === 'text').map(m => m.text).join(' | ')).join('\n'));
