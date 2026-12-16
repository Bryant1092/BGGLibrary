import { shelfGamesFrom, shelfIndexFrom } from './shelf.service';
import { SearchGame } from './local-search.service';

// Offline test (2026-12-16): shelves are rebuilt from the saved search list when the shelf
// files were never saved. Both lists come from scripts/build-shelf-index.mjs in shelf order.

const game = (id: string, name: string, shelf: string): SearchGame => ({
  id, name, shelf, minPlayers: 2, maxPlayers: 4, minMinutes: 30, maxMinutes: 60,
  thumb: 'https://cf.geekdo-images.com/' + id + '.jpg', added: 0, checkouts: 0, bggId: 0, key: '',
});
// In saved-list order (already shelf order).
const saved = [game('1', 'Azul', 'A'), game('2', 'Brass', 'B'), game('3', 'Cards', 'CARD RACK'), game('4', 'Arboretum', 'CARD RACK'), game('5', 'Bohnanza', 'B')];

describe('shelfIndexFrom', () => {
  it('counts each shelf, sorted like the shelf index file', () => {
    const index = shelfIndexFrom(saved);
    expect(index.total).toBe(5);
    expect(index.shelves.map(s => [s.shelf, s.count])).toEqual([['A', 1], ['B', 2], ['CARD RACK', 2]]);
  });
  it('needs no image host: the saved list has full cover links', () => {
    expect(shelfIndexFrom(saved).thumbHost).toBe('');
  });
});

describe('shelfGamesFrom', () => {
  it('keeps the saved order (shelf order), only that shelf', () => {
    expect(shelfGamesFrom(saved, 'CARD RACK').map(g => g.name)).toEqual(['Cards', 'Arboretum']);
  });
  it('carries what a shelf row shows', () => {
    expect(shelfGamesFrom(saved, 'A')[0]).toEqual({ id: '1', name: 'Azul', minPlayers: 2, maxPlayers: 4, minMinutes: 30, maxMinutes: 60, thumb: 'https://cf.geekdo-images.com/1.jpg' });
  });
});
