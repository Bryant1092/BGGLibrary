import { venueKey } from './venues';
import { VENUE_MAPS } from './venue-maps';
import { DINING_EXTRAS } from './dining';

// Owner (2026-12-16): BGG.CON is always at the Hyatt Regency Dallas and BGG.Spring at the Hyatt
// Regency DFW Airport, so maps are filed by event and every year's con finds its map.
describe('venueKey', () => {
  it('matches every BGG.CON to the Fall map and every BGG.Spring to the Spring map', () => {
    expect(venueKey('BGG.CON 2026')).toBe('BGG.CON Fall');
    expect(venueKey('BGG.CON 2027')).toBe('BGG.CON Fall');
    expect(venueKey('BGG.Spring 2027')).toBe('BGG.CON Spring');
    expect(venueKey('BGG.Spring 2031')).toBe('BGG.CON Spring');
  });
  it('has no venue for other or missing names', () => {
    expect(venueKey('Dice Tower Con 2027')).toBeUndefined();
    expect(venueKey(undefined)).toBeUndefined();
  });
  it('points at maps and dining lists that exist', () => {
    for (const name of ['BGG.CON 2027', 'BGG.Spring 2027']) expect(VENUE_MAPS[venueKey(name)!]).toBeDefined();
    expect(DINING_EXTRAS[venueKey('BGG.Spring 2028')!]).toBeDefined();
  });
});
