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
  // Schedule rooms with no outlined room on the plan: a point to circle instead (Hyatt PDF units).
  POINTS: {
    'Trinity A': { floor: 'L', x: 264, y: 341 },
    'Reunion Lobby': { floor: 'L', x: 352, y: 352 },
    'Centennial Restaurant': { floor: 'A', x: 216, y: 579 },
  },
};
