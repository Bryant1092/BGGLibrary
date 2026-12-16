import { bestText, BggStats, bggSortWhy, countText, weightBand } from './bgg-data.service';
import { conDatesText } from './con-top.service';

// Added in the Dec 15, 2026 audit: the BGG data helpers behind the row facts, the weight filter,
// the BGG sorts' fourth line, and the Top 100 by con header.

describe('weightBand (the Light / Medium / Heavy filter)', () => {
  it('has no band without a weight', () => {
    expect(weightBand(0)).toBeNull();
  });
  it('splits at 2 and 3', () => {
    expect(weightBand(1.99)).toBe('light');
    expect(weightBand(2)).toBe('medium');
    expect(weightBand(2.99)).toBe('medium');
    expect(weightBand(3)).toBe('heavy');
  });
});

describe('countText', () => {
  it('shortens big counts', () => {
    expect(countText(845)).toBe('845');
    expect(countText(1000)).toBe('1k');
    expect(countText(1234)).toBe('1.2k');
    expect(countText(12_345)).toBe('12k');
  });
});

describe('bestText', () => {
  it('shows a range or a single count', () => {
    expect(bestText({ bestMin: 3, bestMax: 4 })).toBe('3–4');
    expect(bestText({ bestMin: 2, bestMax: 2 })).toBe('2');
  });
  it('is empty when BGG has no poll result', () => {
    expect(bestText({ bestMin: 0, bestMax: 0 })).toBe('');
  });
});

describe('bggSortWhy', () => {
  const stats = (s: Partial<BggStats>) => ({ rank: 0, ratings: 0, ...s }) as BggStats;
  it('shows the rank for the BGG rank sort', () => {
    expect(bggSortWhy(stats({ rank: 1234 }), 'rank')).toBe('BGG #1,234');
    expect(bggSortWhy(stats({ rank: 0 }), 'rank')).toBe('Not ranked on BGG');
  });
  it('shows the rating count for Highest rated', () => {
    expect(bggSortWhy(stats({ ratings: 1 }), 'rating')).toBe('1 rating');
    expect(bggSortWhy(stats({ ratings: 12_345 }), 'rating')).toBe('12k ratings');
    expect(bggSortWhy(stats({ ratings: 0 }), 'rating')).toBe('');
  });
  it('adds nothing for other sorts or games without BGG data', () => {
    expect(bggSortWhy(stats({ rank: 5 }), 'name')).toBe('');
    expect(bggSortWhy(null, 'rank')).toBe('');
  });
});

describe('conDatesText', () => {
  it('uses the con’s days from config/conventions.ts', () => {
    expect(conDatesText('CC4FC78E-17EC-11F1-9082-3FD444321FD1')).toBe('Nov 18–22, 2026');
  });
  it('falls back to the day counting started for a con no longer in the config', () => {
    expect(conDatesText('unknown', '2026-11-18T14:25:01.822Z')).toBe('Nov 18, 2026');
    expect(conDatesText('unknown')).toBe('');
  });
});
