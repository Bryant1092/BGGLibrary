import { playTimeText, shelfLetterOf } from './game-format';
import { shelfBadgeText, shelfWalkOrder } from '../lists/lists.component';

// Row redesign (2026-12-16): long play times read in hours, and My Lists' walking order.
describe('playTimeText', () => {
  it('keeps minutes under 2 hours', () => {
    expect(playTimeText(30, 45)).toBe('30–45 min');
    expect(playTimeText(90, 90)).toBe('90 min');
    expect(playTimeText(60, 115)).toBe('60–115 min');
  });
  it('reads 2 hours and up in hours, to the nearest half', () => {
    expect(playTimeText(180, 360)).toBe('3–6 hr');
    expect(playTimeText(90, 150)).toBe('1.5–2.5 hr');
    expect(playTimeText(120, 120)).toBe('2 hr');
  });
  it('mixes units when the short end is under an hour', () => {
    expect(playTimeText(30, 120)).toBe('30 min–2 hr');
  });
  it('shows a dash when the library has no time', () => {
    expect(playTimeText(0, 0)).toBe('–');
  });
});

describe('shelfWalkOrder', () => {
  it('puts NEW, then the racks, then # and A–Z, then unknown', () => {
    const shelves = ['B', '?', 'A', 'CARD RACK', '#', 'NEW', 'Z', 'FLUXX BIN', 'CARD RACK NEW', 'OVERSIZED', 'SOME NEW RACK'];
    const sorted = [...shelves].sort((a, b) => shelfWalkOrder(a) - shelfWalkOrder(b));
    expect(sorted).toEqual(['NEW', 'CARD RACK NEW', 'CARD RACK', 'OVERSIZED', 'FLUXX BIN', '#', 'A', 'B', 'Z', 'SOME NEW RACK', '?']);
  });
});

describe('shelfBadgeText', () => {
  it('lets long one-word shelves break in the middle, leaves the rest alone', () => {
    expect(shelfBadgeText('OVERSIZED')).toBe('OVER\u00ADSIZED');
    expect(shelfBadgeText('CARD RACK NEW')).toBe('CARD RACK NEW');
    expect(shelfBadgeText('NEW')).toBe('NEW');
  });
});

describe('shelfLetterOf', () => {
  it('files games the way the library does', () => {
    expect(shelfLetterOf('The Crew')).toBe('C');           // the old copy's typo filed this under T
    expect(shelfLetterOf('A Carnivore Did It!')).toBe('C');
    expect(shelfLetterOf('¡Adiós Calavera!')).toBe('A');
    expect(shelfLetterOf('Écrire')).toBe('E');
    expect(shelfLetterOf('7 Wonders')).toBe('#');
    expect(shelfLetterOf('Anachrony')).toBe('A');           // "An" only when it's a whole word
  });
});
