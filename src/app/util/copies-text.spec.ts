import { copiesText, copyKey } from './game-format';

// "1 of 3" on game rows (walkthrough 2026-12-29, option B): one row per game, copies counted inside.
describe('copiesText', () => {
  it('says nothing for a single copy', () => {
    expect(copiesText([true])).toBe('');
    expect(copiesText([])).toBe('');
  });
  it('counts the copies on the shelf', () => {
    expect(copiesText([false, true, false])).toBe('1 of 3');
    expect(copiesText([true, true])).toBe('2 of 2');
    // Not "1 of 3" while two copies are unchecked: that undercounted (Drillers, Dec 29 2026).
    expect(copiesText([true, undefined, undefined])).toBe('3 copies');
  });
  it('says "all out" only when every copy is known to be out', () => {
    expect(copiesText([false, false])).toBe('all 2 out');
    expect(copiesText([false, undefined])).toBe('2 copies');
  });
  it('groups copies by name, ignoring case and outer spaces', () => {
    expect(copyKey(' Heat: Pedal to the Metal ')).toBe(copyKey('heat: pedal to the metal'));
  });
});
