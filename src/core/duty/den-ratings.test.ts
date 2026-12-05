import { describe, expect, it } from 'vitest';
import { rateDenForage, rateDenNavigation } from './den-ratings';
import { PERFORMANCE } from './ratings';

describe('provisional Den forage ratings', () => {
  it.each([
    [7, 'Lethargic', 'Asleep'],
    [14, 'Steady', 'Lethargic'],
    [21, 'Brisk', 'Steady'],
    [28, 'Swift', 'Brisk'],
    [35, 'Frenetic', 'Swift'],
  ])('includes the rate boundary for %i points in four minutes', (score, atBoundary, belowBoundary) => {
    expect(PERFORMANCE[rateDenForage([score, 0, 0], 240)!]).toBe(atBoundary);
    expect(PERFORMANCE[rateDenForage([score, 0, 0], 240.001)!]).toBe(belowBoundary);
  });

  it.each([
    [2, 'Lethargic', 'Asleep'],
    [4, 'Steady', 'Lethargic'],
    [6, 'Brisk', 'Steady'],
    [7, 'Swift', 'Brisk'],
    [9, 'Frenetic', 'Swift'],
  ])('also requires the inclusive minimum total of %i', (score, atBoundary, belowBoundary) => {
    // Every rate here exceeds Frenetic; the total-score gate decides the rating.
    expect(PERFORMANCE[rateDenForage([score, 0, 0], 1)!]).toBe(atBoundary);
    expect(PERFORMANCE[rateDenForage([score - 1, 0, 0], 1)!]).toBe(belowBoundary);
  });

  it('weights crate sizes 1/2/3, regardless of how the points were collected', () => {
    expect(rateDenForage([1, 1, 2], 60)).toBe(12);
    expect(rateDenForage([0, 0, 3], 60)).toBe(12);
    expect(rateDenForage([0, 4, 0], 60)).toBe(11);
    expect(rateDenForage([0, 0, 2], 60)).toBe(10);
  });

  it('uses actual cumulative time for early stops, two-minute and five-minute sessions', () => {
    expect(rateDenForage([18, 0, 0], 120)).toBe(12);
    expect(rateDenForage([18, 0, 0], 300)).toBe(9);
    expect(rateDenForage([9, 0, 0], 60)).toBe(12);
    expect(rateDenForage([9, 0, 0], 300)).toBe(8);
    expect(rateDenForage([0, 0, 0], 60)).toBe(7);
  });
});

describe('provisional Dennav ratings', () => {
  it.each([
    [125, 'Lethargic', 'Asleep'],
    [250, 'Steady', 'Lethargic'],
    [375, 'Brisk', 'Steady'],
    [500, 'Swift', 'Brisk'],
    [625, 'Frenetic', 'Swift'],
  ])('includes the rate boundary for %i raw points in two minutes', (score, atBoundary, belowBoundary) => {
    expect(PERFORMANCE[rateDenNavigation(score, 120)!]).toBe(atBoundary);
    expect(PERFORMANCE[rateDenNavigation(score - 0.001, 120)!]).toBe(belowBoundary);
  });

  it('rates raw points without another factor of 125 or a total-score gate', () => {
    expect(rateDenNavigation(125, 60)).toBe(9);
    expect(rateDenNavigation(1, 0.192)).toBe(12);
    expect(rateDenNavigation(0, 60)).toBe(7);
    expect(rateDenNavigation(625, 300)).toBe(9);
  });
});

describe('unknown station duration', () => {
  it.each([undefined, null, 0, -1, NaN, Infinity])('leaves both classifications unknown for %s seconds', (seconds) => {
    expect(rateDenForage([9, 0, 0], seconds)).toBeNull();
    expect(rateDenNavigation(625, seconds)).toBeNull();
  });

  it('does not classify invalid scores or invent tiers above Frenetic', () => {
    expect(rateDenForage([NaN, 0, 0], 60)).toBeNull();
    expect(rateDenNavigation(Infinity, 60)).toBeNull();
    expect(rateDenNavigation(-1, 60)).toBeNull();
    expect(rateDenForage([1000, 0, 0], 60)).toBe(12);
    expect(rateDenNavigation(1000000, 60)).toBe(12);
  });
});
