import { BAND_COUNT, decodeBands, DEFAULT_SETTINGS, emptyTally, estimateTime, expectedOut, MIN_GROUP, priorFrom, quantileFromBands, similarGroup, tallyOf } from './play-estimate';

// Play-time estimates (2026-12-16). Bands: under 30, 30-60, 60-90, 90-120, 120-150, 150-180,
// 180-240, 240-300, 300-360, 360-480, 480-600, 600+ minutes.
describe('play-estimate', () => {
  it('reads band text like the server writes it', () => {
    expect(decodeBands('0.3.5.2')).toEqual([0, 3, 5, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(decodeBands(undefined).length).toBe(BAND_COUNT);
  });

  it('finds the median within a band', () => {
    // 10 plays: 4 in 30-60, 6 in 60-90 -> the 5th play is 1/6 into 60-90 = 65 min.
    expect(Math.round(quantileFromBands(decodeBands('0.4.6'), 0.5))).toBe(65);
  });

  it('a few very long plays move the median far less than the average', () => {
    // 8 plays around 45 min, 2 left out for 8+ hours.
    const t = tallyOf(8 * 45 + 2 * 540, 10, '0.8.0.0.0.0.0.0.0.0.2');
    const est = estimateTime(t, emptyTally(), null)!;
    expect(est.minutes).toBeLessThan(60);
    expect((8 * 45 + 2 * 540) / 10).toBeGreaterThan(140);
  });

  it('uses the average until there are enough plays with bands (BGG.CON 2026 had none)', () => {
    const est = estimateTime(tallyOf(600, 10), emptyTally(), null)!;
    expect(est.minutes).toBe(60);
    expect(est.bands).toBeNull();
    expect(est.basis).toBe('own');
  });

  it('pulls a game with one play toward similar games', () => {
    const prior = { minutes: 60, kind: 'similar' as const };
    // One 4-hour play: (240 + 3 × 60) / 4 = 105, not 240.
    const est = estimateTime(tallyOf(240, 1), emptyTally(), prior)!;
    expect(est.minutes).toBe(105);
    expect(est.basis).toBe('mixed');
  });

  it('lets plenty of plays outweigh similar games', () => {
    const est = estimateTime(tallyOf(30 * 40, 40), emptyTally(), { minutes: 120, kind: 'similar' })!;
    expect(est.minutes).toBeLessThan(40);
    expect(est.basis).toBe('own');
  });

  it('counts the other season at half weight', () => {
    // This season: 2 plays of 60. Other season: 4 plays of 120 (worth 2). -> (120 + 240) / 4 = 90.
    expect(estimateTime(tallyOf(120, 2), tallyOf(480, 4), null)!.minutes).toBe(90);
  });

  it('falls back to the prior alone, or nothing', () => {
    expect(estimateTime(emptyTally(), emptyTally(), { minutes: 75, kind: 'library' })).toEqual({ minutes: 75, bands: null, plays: 0, basis: 'library' });
    expect(estimateTime(emptyTally(), emptyTally(), null)).toBeNull();
  });

  describe('likely total time for a copy already out', () => {
    // 20 plays: 10 in 30-60, 6 in 60-90, 4 in 90-120.
    const est = estimateTime(tallyOf(0, 20, '0.10.6.4'), emptyTally(), null)!;
    it('is the typical time when it has just gone out', () => {
      expect(expectedOut(est, 0)!.mid).toBe(est.minutes);
    });
    it('moves later once it has been out longer than typical', () => {
      const later = expectedOut(est, 80)!.mid;
      expect(later).toBeGreaterThan(80);
      expect(later).toBeLessThanOrEqual(120);
    });
    it('gives no guess once it has been out longer than almost every play', () => {
      expect(expectedOut(est, 200)).toBeNull();
    });
    it('gives a "usually between" range around the typical time', () => {
      // Middle half of 20 plays: the 5th (halfway into 30-60 = 45 min) to the 15th (5/6 into 60-90 = 85).
      expect(est.low).toBe(45);
      expect(est.high).toBe(85);
      const r = expectedOut(est, 0)!;
      expect(r.low!).toBeLessThan(r.mid);
      expect(r.high!).toBeGreaterThan(r.mid);
    });
    it('narrows the range to plays still going once it has been out a while', () => {
      const r = expectedOut(est, 80)!;
      expect(r.low!).toBeGreaterThanOrEqual(80);
      expect(r.high!).toBeLessThanOrEqual(120);
    });
    it('a wider setting widens the range', () => {
      const wide = estimateTime(tallyOf(0, 20, '0.10.6.4'), emptyTally(), null, { ...DEFAULT_SETTINGS, rangeLow: 0.1 })!;
      expect(wide.low!).toBeLessThan(est.low!);
      expect(wide.high!).toBeGreaterThan(est.high!);
    });
    it('without bands: the typical time while it is still ahead, then no guess', () => {
      const avg = estimateTime(tallyOf(600, 10), emptyTally(), null)!;
      expect(expectedOut(avg, 20)).toEqual({ mid: 60 });
      expect(expectedOut(avg, 75)).toBeNull();
    });
  });

  it('groups similar games by BGG play time and weight', () => {
    expect(similarGroup(30, 1.8)).toEqual({ fine: 't1w0', coarse: 't1' });
    expect(similarGroup(240, 3.9)).toEqual({ fine: 't5w2', coarse: 't5' });
    expect(similarGroup(60, 0)).toEqual({ fine: 't2', coarse: 't2' });
    expect(similarGroup(0, 2.5)).toBeNull();
  });

  it('trusts a group only with enough plays', () => {
    expect(priorFrom(tallyOf(60 * (MIN_GROUP - 1), MIN_GROUP - 1))).toBeNull();
    expect(priorFrom(tallyOf(60 * MIN_GROUP, MIN_GROUP))!.minutes).toBe(60);
  });
});
