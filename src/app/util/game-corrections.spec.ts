import { correctGame, setBggBoxLookup } from './game-corrections';

// Blank player counts / times: hand corrections first, then BoardGameGeek's box numbers (2026-12-15).
describe('correctGame', () => {
  beforeEach(() => setBggBoxLookup(id => (id === 13 ? [3, 4, 60, 120] : null)));
  afterEach(() => setBggBoxLookup(() => null));

  it('keeps the library numbers when they are there', () => {
    const g = { id: 'x', bgg_id: 13, min_players: 2, max_players: 6, min_play_time: 30, max_play_time: 45 };
    expect(correctGame(g)).toBe(g);
  });

  it('fills a blank player count from BGG', () => {
    const g = correctGame({ id: 'x', bgg_id: 13, min_players: 2, max_players: 0, min_play_time: 30, max_play_time: 45 });
    expect([g.min_players, g.max_players]).toEqual([3, 4]);
    // The library's own time stays.
    expect([g.min_play_time, g.max_play_time]).toEqual([30, 45]);
  });

  it('fills a blank play time from BGG', () => {
    const g = correctGame({ id: 'x', bgg_id: 13, min_players: 2, max_players: 4, min_play_time: 0, max_play_time: 0 });
    expect([g.min_play_time, g.max_play_time]).toEqual([60, 120]);
  });

  it('uses the hand correction before BGG', () => {
    // Cows in Space, corrected by hand to 2 players / 10 min.
    const g = correctGame({ id: 'DA5640D4-7A07-11F0-BE33-F15DABAE8E50', bgg_id: 13, min_players: 2, max_players: 0, min_play_time: 0, max_play_time: 0 });
    expect([g.max_players, g.max_play_time]).toEqual([2, 10]);
  });

  it('leaves the blank when BGG has nothing', () => {
    const g = { id: 'x', bgg_id: 99, min_players: 2, max_players: 0, min_play_time: 30, max_play_time: 45 };
    expect(correctGame(g)).toBe(g);
  });
});
