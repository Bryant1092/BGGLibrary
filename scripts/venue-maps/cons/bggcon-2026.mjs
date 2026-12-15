// BGG.CON 2026 at the Hyatt Regency Dallas (floors from build-floors.mjs, booths from build-hall.mjs).
export default {
  name: 'BGG.CON 2026',
  floorsFile: 'floors/floors.json',
  boothsFile: 'floors/hall-booths.json',
  srcDir: 'maps/bggcon-2026',
  home: 'L',
  shorts: { '3': '3', A: 'A', L: 'L', E: 'E' },
  files: { '3': 'floor-third.svg', A: 'floor-atrium.svg', L: 'floor-lobby.svg', E: 'floor-exhibition.svg' },
  // Tabletop.Events room_name (exact spelling, typos included) -> room shapes on the map.
  TTE: {
    'Gaston': ['gastonA', 'gastonB'], 'Moreno': ['morenoA', 'morenoB'], 'Kessler': ['kessler'], 'McMillan': ['mcmillan'],
    'Pryor-Crockett': ['pryor'], 'Bryan Beeman': ['bryanA', 'bryanB'], 'Cotton Bowl': ['cotton'],
    'Reverchon A - RPG Room': ['reverchonA'], 'Reverchon B - WarGamers HQ': ['reverchonB'], 'Sanger A - Quiet Games': ['sangerA'],
    'Ariel Queen': ['aerial'], 'Dallas Belt': ['dallasbelt'], 'The Central': ['central'], 'Shawnee Trail': ['shawnee'],
    'Reunion Ballroom': ['reunionSE', 'reunionOG'], 'Pegasus A': ['pegasusA'], 'Pegagus B': ['pegasusB'],
    'Cumberland IJKL': ['library'], 'Cumberland EFGH': ['hot'], 'Marsalis': ['hallA'],
  },
  // Icons added by hand (owner circled them on app screenshots, 2026-12-15): elevators the plan
  // draws but doesn't label, so the PDF-label pass missed them.
  MARKS: [
    { floor: 'E', kind: 'elev', x: 257.6, y: 492.2 }, // by the Marsalis Hall entrance (The Connection)
    { floor: 'L', kind: 'elev', x: 266.8, y: 328.7 }, // beside the restrooms west of Reunion Ballroom
    { floor: '3', kind: 'elev', x: 273.7, y: 321.8 }, // the middle of the six cars on the Third level
    { floor: 'A', kind: 'esc', x: 191, y: 622.5 },    // top of the escalator running from the Atrium star
  ],
  // Icons moved from where the PDF-label pass put them (owner's circles and arrows, 2026-12-15).
  // near = where it was; to = where it goes. Elevators: the middle of their cars on the plan.
  MOVES: [
    { floor: 'L', kind: 'elev', near: [401.3, 386.4], to: [408.9, 382.6] },  // between the two columns of cars
    { floor: 'A', kind: 'elev', near: [272.2, 633.6], to: [279.1, 628.1] },  // same, Atrium
    { floor: 'L', kind: 'esc', near: [355.7, 376.2], to: [378.8, 387.7] },   // "Escalator to Atrium", on it
    { floor: 'L', kind: 'esc', near: [386.7, 360.3], to: [390, 379.2] },     // "Escalator to Exhibit Hall", on it
    { floor: 'E', kind: 'esc', near: [294.5, 441.4], to: [267, 447.3] },     // was outside the building
  ],
  // Hotel uses escalators between floors; no guest stairs to add (owner, 2026-12-15).
  // Schedule rooms with no outlined room on the plan: a point to circle instead (Hyatt PDF units).
  POINTS: {
    'Trinity A': { floor: 'L', x: 264, y: 341 },
    'Reunion Lobby': { floor: 'L', x: 352, y: 352 },
    'Centennial Restaurant': { floor: 'A', x: 216, y: 579 },
  },
};
