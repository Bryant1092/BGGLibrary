import { searchKey, searchRank } from './local-search.service';

// Search order (walkthrough, 2026-12-29): exact title, then "starts with" by BGG rating count, then A–Z.
describe('searchRank', () => {
  const g = (name: string, ratings = 0) => ({ name, key: searchKey(name), ratings });
  const names = (list: { name: string }[]) => list.map(x => x.name);
  const pop = (x: { ratings: number }) => x.ratings;

  it('puts the game people mean above A–Z matches that only contain the word', () => {
    const list = [g('Beat the Heat', 900), g('Feel the Heat', 300), g('Heat: Heavy Rain', 4000),
      g('Heat: Pedal to the Metal', 22000), g('Wheat & Chaff', 80)];
    expect(names(searchRank(list, 'heat', pop))).toEqual(
      ['Heat: Pedal to the Metal', 'Heat: Heavy Rain', 'Beat the Heat', 'Feel the Heat', 'Wheat & Chaff']);
  });

  it('puts an exact title first even when a longer one is more rated', () => {
    const list = [g('Azul', 100), g('Azul: Summer Pavilion', 25000)];
    expect(names(searchRank(list, 'AZUL ', pop))).toEqual(['Azul', 'Azul: Summer Pavilion']);
  });

  it('keeps A–Z for matches further in the name, and leaves an empty search alone', () => {
    const list = [g('Crew Quarters', 40), g('Space Crew', 9000), g('Zombie Crew', 30)];
    expect(names(searchRank(list, 'crew', pop))).toEqual(['Crew Quarters', 'Space Crew', 'Zombie Crew']);
    expect(searchRank(list, '  ', pop)).toBe(list);
  });
});
