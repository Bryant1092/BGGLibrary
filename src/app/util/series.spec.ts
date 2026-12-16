import { inSeries } from './series';

// Owner's report (2026-12-16): Incan Gold's "series in the library" listed unrelated games from
// Gryphon's "Bookshelf" product line. Real series carry the series name; product lines don't.
describe('inSeries', () => {
  it('keeps real series of one game', () => {
    expect(inSeries('Tiny Epic Galaxies', 'Tiny Epic')).toBeTrue();
    expect(inSeries('Star Fluxx', 'Fluxx')).toBeTrue();
    expect(inSeries('Rivals for Catan', 'Catan')).toBeTrue();
    expect(inSeries('EXIT: The Game – The Pharaoh\'s Tomb', 'EXIT: The Game')).toBeTrue();
    expect(inSeries('Unlock!: Mythic Adventures', 'Unlock!')).toBeTrue();
    expect(inSeries('Ticket to Ride: Europe', 'Ticket to Ride')).toBeTrue();
  });

  it('drops publisher product lines of unrelated games', () => {
    expect(inSeries('Incan Gold', 'Bookshelf')).toBeFalse();
    expect(inSeries('For Sale', 'Bookshelf')).toBeFalse();
    expect(inSeries('Sushi Go!', 'Small Box Big Game')).toBeFalse();
    expect(inSeries('Lost Cities', 'Two-player games')).toBeFalse();
  });

  it('ignores case, accents, punctuation, a leading "The" and a publisher note', () => {
    expect(inSeries('Formula D', 'Formula Dé / Formula D')).toBeTrue();
    expect(inSeries('7th Continent: Classic Edition', 'The 7th Continent')).toBeTrue();
    expect(inSeries('Android: Netrunner', 'Android – Netrunner (LCG)')).toBeTrue();
  });

  it('accepts either name of an "A / B" series, and matches whole words only', () => {
    expect(inSeries('One Night Ultimate Werewolf', 'Werewolf / Mafia')).toBeTrue();
    expect(inSeries('Catania Express', 'Catan')).toBeFalse();
  });
});
