// BGG.Spring 2027 at the Hyatt Regency DFW Airport (floors from build-floors-dfw.mjs).
export default {
  // Filed under the event, not the year (config/venues.ts, 2026-12-16): every BGG.Spring is at this hotel.
  name: 'BGG.CON Spring',
  floorsFile: 'floors/floors-dfw.json',
  boothsFile: null, // add when BGG posts the 2027 exhibit hall map
  srcDir: 'maps/bggspring-2027',
  // Every map opens on the Lobby level, where people come in (owner's request 2026-12-15).
  home: 'L',
  shorts: { G: 'G', L: 'L', '11': '11' },
  // Tabletop.Events room_name (exact spelling) -> room shapes. All 30 rooms of BGG.Spring 2027 as of
  // Dec 2026; check again when the schedule is published (new rooms need an entry here or in POINTS).
  TTE: {
    'Aviators Hall': ['aviatorsA', 'aviatorsB'], 'Carter': ['carter'], 'Cattle Barons - War Games HQ': ['cattlebarons'],
    'DeBakey': ['debakey'], 'Dennard': ['dennard'], 'Developers - Quiet Games Room': ['developers'],
    'Enterprise Ballroom': ['ent1', 'ent2', 'ent3', 'ent4', 'ent5', 'ent6', 'ent7', 'ent8'],
    'Executive Conference Level (Floor 11)': ['r1101', 'r1103', 'r1104', 'r1105', 'r1106', 'r1107', 'r1108', 'r1109', 'r1110', 'r1111', 'r1112', 'r1113', 'r1114'],
    'Fort Worth': ['fortworth'], 'Glasscock': ['glasscock'], 'Grapevine': ['grapevine'], 'Harvesters': ['harvesters'],
    'Hobby': ['hobby'], "Houston - RPG's": ['houston'], 'Innovation Ballroom': ['innovA', 'innovB', 'innovC', 'innovD'],
    'Jonsson': ['jonsson'], 'Kilby': ['kilby'], 'Lady Bird': ['ladybird'], 'Lonestar': ['lonestar'], 'Matthews': ['matthews'],
    'Maverick': ['maverick'], 'McCombs': ['mccombs'], 'McKee': ['mckee'], 'San Antonio': ['sanantonio'],
    'Vandergriff': ['vandergriff'], 'Wetzel': ['wetzel'], 'Wildcatters': ['wildcatters'],
  },
  // What an elevator's card says (tap the icon). Same elevators serve every floor.
  markDetail: { elev: 'To every floor: Ground, Lobby, the 11th floor and the guest floors (the 25s gaming rooms)' },
  // Places drawn as icons, added to the plan's own labels (Hyatt PDF units).
  MARKS: [
    // Guest stairs, as circled by the owner on the hotel plan (2026-12-15). Exit stairwells are left
    // off: staff-only or emergency use.
    { floor: 'L', kind: 'stairs', x: 410, y: 521, title: 'Stairs', detail: 'Down to the Ground level · Enterprise Foyer' },
    { floor: 'G', kind: 'stairs', x: 286, y: 469, title: 'Stairs', detail: 'Up to the Lobby · front desk and main entry' },
    { floor: '11', kind: 'stairs', x: 386, y: 428, title: 'Stairs', detail: 'Next to room 1109' },
    // Hotel dining, all on the Lobby level, from the hotel's dining page (Dec 2026; check again before
    // the con). Hours are daily, Dallas time; [open, close] pairs, '24:00' = midnight. Menus link to the
    // hotel's own PDFs; prices are ranges from the June 2026 menus. (Jett's menu says 5 AM–1 AM; the
    // dining page says 5 AM–1 PM, which is used.)
    { floor: 'L', kind: 'food', x: 249.5, y: 489, title: 'Jett’s Coffee Bar', detail: 'illy coffee and espresso, pastries, smoothies, sandwiches and salads, all-day breakfast and pizza, grab-and-go', hours: [['05:00', '13:00']], prices: 'Coffee $3.75–7.25 · pastries $5–8 · breakfast and pizza $9 · sandwiches $11–13', menus: [{ label: 'Menu', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwap/documents/en_us/dining/jett%27s-coffee-bar/Jetts-6-2026.pdf' }] },
    { floor: 'L', kind: 'food', x: 227.8, y: 437, title: 'Jacob’s Spring Grille', detail: 'American, aviation-themed · breakfast buffet, then à la carte lunch (nachos, wings, salads, burgers, sandwiches)', hours: [['06:00', '10:00'], ['11:00', '14:00']], prices: 'Lunch: starters $15–22 · salads $18–21 · sandwiches and plates $17–26', menus: [{ label: 'Lunch', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwap/documents/en_us/dining/jacobs/JSL-LUNCH-6-2026.pdf' }] },
    { floor: 'L', kind: 'food', x: 209, y: 495, title: 'ACES Lobby Bar', detail: 'Cocktails and beer, sports on 7 TVs · American dinner: nachos, wings, burgers, steaks · kitchen closes 11 PM · online wait list', hours: [['11:00', '24:00']], prices: 'Starters $15–22 · sandwiches $18–24 · plates $18–39 · steaks $33–53', menus: [{ label: 'Dinner', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwap/documents/en_us/dining/aces/Aces-Dinner-6-2026-Menu.pdf' }] },
    { floor: 'L', kind: 'food', x: 138.6, y: 510, title: 'Mister G’s', detail: 'Sushi, sashimi, poke bowls, beer and cocktails · reopening January 11, 2027', hoursNote: 'Not posted · ask the hotel', prices: 'Starters $10–21 · nigiri $8–18 · poke bowls $18–24 · rolls $16–24', menus: [{ label: 'Menu', url: 'https://www.hyatt.com/content/dam/hotel/propertysites/assets/regency/dfwap/documents/en_us/dining/mr-gs/Mr-Gs-6-2026.pdf' }] },
  ],
  // "More places to play" notes, shown from a button on the map (owner's request 2026-12-15). From
  // BGG's BGG.Spring 2025 map; the 2027 schedule lists both the "25's" and the 11th-floor rooms.
  // Check against the 2027 map when BGG posts it, then drop `source`.
  NOTES: [
    { title: 'Open gaming on the 25s', text: 'Guest rooms ending in 25 (225, 325 … 1325) are open gaming, on every floor except the 11th. Take the elevators.', show: 'elev' },
    { title: '16+ open gaming on the 11th floor', text: 'The Executive Conference Level rooms (1101–1114) are open gaming for ages 16 and up.', floor: '11' },
  ],
  notesSource: 'From BGG’s 2025 map; the 2027 map isn’t out yet.',
  // Schedule rooms the plan doesn't outline: a spot to circle (Hyatt PDF units).
  POINTS: {
    'Enterprise Foyer': { floor: 'G', x: 354, y: 455 },
    'Maverick Foyer': { floor: 'G', x: 494, y: 536 },
    // Open gaming in guest rooms ending in 25 (225–1325) on every hotel floor: circled at the
    // Ground-level elevators, which go to them.
    "25's": { floor: 'G', x: 225, y: 466 },
  },
};
