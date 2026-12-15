/**
 * The Library's Type filter: BoardGameGeek categories and mechanics people actually ask for at a
 * con table ("a co-op?", "a party game for 8?"), in plain words.
 *
 * Why a short list (2026-12-15): BGG has ~85 categories and ~190 mechanics; a full list is a
 * wall of jargon ("Action Drafting", "Variable Phase Order"). Baymard's filter research: promote
 * the few filters most people use, in the words they use. Ids are BGG's. Checked against the data 2026-12-15 (e.g. 2814 is "Traitor Game",
 * hidden roles is 2891; "Legacy Game" had only 23 games, so it's left out). A tag missing from
 * the downloaded data is hidden (library/library.component.ts typeChoices).
 */
export const TYPE_GROUPS: { title: string; tags: { id: number; label: string }[] }[] = [
  {
    title: 'How it plays',
    tags: [
      { id: 2023, label: 'Co-op' },
      { id: 2019, label: 'Teams' },
      { id: 2819, label: 'Solo' },
      { id: 2891, label: 'Hidden roles' },
      { id: 2814, label: 'Traitor' },
      { id: 2664, label: 'Deck building' },
      { id: 2082, label: 'Worker placement' },
      { id: 2002, label: 'Tile placement' },
      { id: 2080, label: 'Area control' },
      { id: 2041, label: 'Drafting' },
      { id: 2004, label: 'Set collection' },
      { id: 2009, label: 'Trick-taking' },
      { id: 2661, label: 'Push your luck' },
      { id: 2072, label: 'Dice rolling' },
      { id: 2012, label: 'Auction' },
      { id: 2686, label: 'Take that' },
      { id: 2081, label: 'Route building' },
      { id: 2822, label: 'Campaign' },
    ],
  },
  {
    title: 'What kind of game',
    tags: [
      { id: 1030, label: 'Party' },
      { id: 1002, label: 'Card game' },
      { id: 1039, label: 'Deduction' },
      { id: 1023, label: 'Bluffing' },
      { id: 1025, label: 'Word' },
      { id: 1027, label: 'Trivia' },
      { id: 1009, label: 'Abstract' },
      { id: 1028, label: 'Puzzle' },
      // The category, not mechanic 2831: BGG tags more games with it (284 vs 196 here, Dec 2026).
      { id: 1037, label: 'Real-time' },
      { id: 1045, label: 'Memory' },
      { id: 1041, label: 'Kids' },
      { id: 1079, label: 'Humor' },
      { id: 1021, label: 'Economic' },
      { id: 1019, label: 'Wargame' },
    ],
  },
  {
    title: 'Theme',
    tags: [
      { id: 1010, label: 'Fantasy' },
      { id: 1016, label: 'Science fiction' },
      { id: 1024, label: 'Horror' },
      { id: 1089, label: 'Animals' },
      { id: 1020, label: 'Exploration' },
      { id: 1022, label: 'Adventure' },
      { id: 1084, label: 'Environmental' },
      { id: 1050, label: 'Ancient' },
      { id: 1035, label: 'Medieval' },
      { id: 1047, label: 'Miniatures' },
    ],
  },
];

const LABELS = new Map(TYPE_GROUPS.flatMap(g => g.tags.map(t => [t.id, t.label] as const)));

/** The plain label for a tag, or BGG's own name for one not in the list (e.g. tapped in a game's details). */
export function typeLabel(id: number, bggName: string): string {
  return LABELS.get(id) ?? bggName.replace(/\s*\/.*$/, '');
}
