// BGG.Spring 2027 at the Hyatt Regency DFW Airport (floors from build-floors-dfw.mjs).
export default {
  name: 'BGG.Spring 2027',
  floorsFile: 'floors/floors-dfw.json',
  boothsFile: null, // add when BGG posts the 2027 exhibit hall map
  srcDir: 'maps/bggspring-2027',
  // The map opens on the Ground level: almost all of the con is there.
  home: 'G',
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
  // Schedule rooms the plan doesn't outline: a spot to circle (Hyatt PDF units).
  POINTS: {
    'Enterprise Foyer': { floor: 'G', x: 354, y: 455 },
    'Maverick Foyer': { floor: 'G', x: 494, y: 536 },
    // Open gaming in guest rooms ending in 25 (225–1325) on every hotel floor: circled at the
    // Ground-level elevators, which go to them.
    "25's": { floor: 'G', x: 225, y: 466 },
  },
};
