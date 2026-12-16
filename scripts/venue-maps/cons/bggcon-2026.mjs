// BGG.CON 2026 at the Hyatt Regency Dallas (floors from build-floors.mjs, booths from build-hall.mjs).
export default {
  // Filed under the event, not the year (config/venues.ts, 2026-12-16): every BGG.CON is at this hotel.
  name: 'BGG.CON Fall',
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
    // Hotel dining, from the Hyatt Regency Dallas dining page and menus (owner's PDFs, menus dated
    // April 2026; check again before the con). Placed where the floor plan prints each name; hours
    // are daily [open, close] in Dallas time, or `hoursNote` when they vary by day. `menus` link to
    // the hotel's own menu PDFs (they keep them current); `prices` are ranges from the April 2026 menus.
    { floor: 'L', kind: 'food', x: 346, y: 357.4, title: 'Coffee’s Post', detail: 'Market: illy coffee and espresso, breakfast, pizza, hot and cold sandwiches, snacks, beer and wine', hours: [['06:00', '23:00']] },
    { floor: 'L', kind: 'food', x: 362, y: 404, title: 'Corner Market', detail: 'Overnight drinks, snacks and grab-and-go, next to the Front Desk', hours: [['00:00', '06:00'], ['23:00', '24:00']] },
    { floor: 'A', kind: 'food', x: 216.4, y: 579, title: 'Centennial', detail: 'Texas-inspired American · breakfast buffet $25, then lunch and dinner (salads, burgers, tacos, steaks)', hours: [['06:30', '10:30'], ['11:30', '14:00'], ['17:00', '21:00']], prices: 'Breakfast $12–25 · lunch $14–21 · dinner $15–42', menus: [{ label: 'Breakfast', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwrd/documents/en_us/dining/centennial-cafe/Centennial-Breakfast-Menu-4-2026.pdf' }, { label: 'Lunch', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwrd/documents/en_us/dining/centennial-cafe/Centennial-Lunch-Menu-4-2026.pdf' }, { label: 'Dinner', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwrd/documents/en_us/dining/centennial-cafe/Centennial-Dinner-Menu-4-2026.pdf' }] },
    { floor: 'A', kind: 'food', x: 125.5, y: 627.6, title: 'Monduel’s', detail: 'Bar with 16 big screens · wings, nachos, burgers · late-night menu 10 PM–midnight', hours: [['12:00', '24:00']], prices: 'Food $8–20 (ribeye $42) · cocktails $18 · beer $8–16', menus: [{ label: 'Menu', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwrd/documents/en_us/dining/monduels/Monduels-Cocktail-Menu-4-2026.pdf' }] },
    { floor: 'A', kind: 'food', x: 272.4, y: 585.6, title: 'Parrino’s Oven', detail: 'Italian · wood-fired pizza, pasta and salads', hoursNote: 'Vary · ask the front desk', prices: 'Salads $10–13 · flatbreads $17–18 · pasta $15 half, $26 full', menus: [{ label: 'Menu', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwrd/documents/en_us/dining/parrinos-oven/Parrinos-Menu-4-21-2026.pdf' }] },
    { floor: 'E', kind: 'food', x: 228, y: 546, title: 'Crown Block', detail: 'Steakhouse at the top of Reunion Tower · business casual (no T-shirts, shorts or caps) · take the Reunion Tower elevators', hoursNote: 'Dinner Mon–Thu 5–10 PM, Fri–Sat 5–11 PM, Sun 5–9 PM · Sun brunch 10:30 AM–2 PM' },
  ],
  // The plan's plain name labels for places that are now food icons (their names show with the icon).
  DROP_TEXT: '^(COFFEE’S POST|MONDUEL’S|CENTENNIAL CAFÉ|PARRINO’S OVEN)$',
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
