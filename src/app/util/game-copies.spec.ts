import { BggItem } from '../model/bgg.model';
import { copiesSummary, copyNote, sortCopies } from './game-copies';

// The pop-up's Copies list (round 3, 2026-12-29), with notes from the real library data.
describe('game copies', () => {
  const copy = (code: string, extra: Partial<BggItem> = {}) => ({ id: code, catalog_number: code, name: 'Dune', is_checked_out: 0, ...extra }) as unknown as BggItem;

  it('labels missing pieces, extras and other notes', () => {
    expect(copyNote(copy('A'))).toBeNull();
    expect(copyNote(copy('B', { description: 'Includes Choam & Richese' }))).toEqual({ warn: false, label: 'Extras', text: 'Includes Choam & Richese' });
    expect(copyNote(copy('C', { description: 'REQUIRES BASE GAME' }))?.label).toBe('Note');
    // Flagged missing with no staff note: the library note says what's missing.
    const dino = copyNote(copy('D', { missing_components: 1, description: 'Missing a dinosaur type, Still playable at 2 players.' }));
    expect(dino?.warn).toBeTrue();
    expect(dino?.label).toBe('Missing pieces');
    expect(dino?.text).toContain('dinosaur');
  });

  it('puts extras first, missing pieces last, then checked-out copies', () => {
    const list = [copy('missing', { missing_components: 1 }), copy('plain'), copy('out', { is_checked_out: 1, last_checkout_date: '2026-11-21 19:20:00' }), copy('extras', { description: 'Includes an expansion' })];
    expect(sortCopies(list, Date.parse('2026-11-21T20:00:00Z')).map(c => c.catalog_number)).toEqual(['extras', 'plain', 'missing', 'out']);
  });

  it('says what differs between copies, or how many there are', () => {
    expect(copiesSummary(2, [copy('A'), copy('B', { missing_components: 1 })])).toBe('2 copies · one is missing pieces');
    expect(copiesSummary(2, [copy('A'), copy('B', { description: 'Includes Filled with Fright' })])).toBe('2 copies · one has extras');
    expect(copiesSummary(12, [copy('A'), copy('B')])).toBe('See all 12 copies');
  });
});
