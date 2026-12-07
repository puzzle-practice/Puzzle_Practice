import { describe, expect, it } from 'vitest';
import { GAUNTLET_POINT_CUTOFFS, LAIR_HAUL_CUTOFFS, twoMinuteScore } from './gauntlet-ratings';
import { rate } from './ratings';

describe('YPPedia speed thresholds', () => {
  it.each([
    [GAUNTLET_POINT_CUTOFFS, [3, 6, 9, 12, 15]],
    [LAIR_HAUL_CUTOFFS, [2, 3, 5, 6, 8]],
  ])('includes each lower boundary and excludes values just below it', (cutoffs, boundaries) => {
    boundaries.forEach((boundary, index) => {
      expect(rate(boundary, cutoffs, true)).toBe(8 + index);
      expect(rate(boundary - 0.001, cutoffs, true)).toBe(7 + index);
    });
  });

  it.each([
    [GAUNTLET_POINT_CUTOFFS, 18, 45, 10.5],
    [LAIR_HAUL_CUTOFFS, 8, 20, 5],
  ])('uses the same pace for two minutes, five minutes and unlimited play', (cutoffs, short, long, slow) => {
    const classify = (score: number, ms: number, limit = 0) => rate(twoMinuteScore(score, ms, limit)!, cutoffs, true);
    expect(classify(short, 120000, 120000)).toBe(12);
    expect(classify(long, 300000, 300000)).toBe(12);
    expect(classify(long * 2, 600000)).toBe(12);
    expect(classify(short, 300000, 300000)).toBeLessThan(12);
    expect(classify(slow, 120000, 120000)).toBe(10);
  });

  it('uses actual time for early stops and caps final animation time at the selected deadline', () => {
    expect(twoMinuteScore(4, 30000, 300000)).toBe(16);
    expect(twoMinuteScore(15, 120640, 120000)).toBe(15);
    expect(twoMinuteScore(45, 301000, 300000)).toBe(18);
    expect(twoMinuteScore(-3, 60000)).toBe(-6);
    expect(twoMinuteScore(0, 60000)).toBe(0);
  });

  it.each([0, -1, NaN, Infinity])('leaves unknown elapsed time %s unclassified', (ms) => {
    expect(twoMinuteScore(15, ms)).toBeNull();
  });
});
