import { expect, it } from 'vitest';
import type { Group } from './logic';
import { clearPoints } from './scoring';
import { completionScore } from '../../core/scoring';

const group = (size: number, colour = 0): Group => ({ colour, sparkles: [],
  cells: Array.from({ length: size }, (_, col) => [0, col]) });
const batten = (...steps: Group[][]): number => steps.reduce((sum, groups, i) => sum + clearPoints(groups, i + 1), 0);
const uw = (...sizes: number[]): Group[] => sizes.map((size, i) => group(size, i % 4));

it('scores each thread and each chain step, with no Looming Large threshold bonus', () => {
  expect(clearPoints([group(4)], 1)).toBe(4);
  expect(clearPoints([group(9)], 1)).toBe(9);
  expect([1, 2, 3, 4].reduce((sum, chain) => sum + clearPoints([group(4)], chain), 0)).toBe(40);
});

it('counts separate simultaneous groups, including groups of the same colour', () => {
  expect(clearPoints([group(4), group(4)], 1)).toBe(12);
  expect(clearPoints([group(4), group(4, 1)], 2)).toBe(24);
  expect(clearPoints([], 1)).toBe(0);
});

it('reproduces the supplied ordinary and seven-group double Unbeweavable examples', () => {
  expect(clearPoints(uw(4, 4, 4, 4), 2)).toBe(160); // 16 × 2 × 2 × 2.5
  expect(clearPoints(uw(5, 5, 5, 5, 5, 5, 4), 2)).toBe(544); // 34 × 2 × 2 × 4
  expect(batten([group(4)], uw(5, 5, 5, 5, 5, 5, 4))).toBe(548);
});

it('doubles only the Unbeweavable step and requires all four colours', () => {
  // The supplied 96-point example has four groups on its double but no Unbeweavable.
  expect(batten([group(4)], [group(4), group(4, 1), group(4, 2), group(4, 2)], [group(4)])).toBe(96);
  expect(batten([group(4)], uw(5, 5, 4, 4))).toBe(184);
  expect(clearPoints([group(4), group(4), group(4), group(4)], 1)).toBe(40);
});

it('reproduces all eight rows and the 1,027-point total in the first supplied session', () => {
  const scores = [
    batten([group(4)]),
    batten([group(5)]),
    batten([group(4), group(4)]),
    batten([group(4), group(4)], [group(6)], uw(6, 6, 5, 5)),
    batten([group(4)]),
    batten([group(4)], uw(5, 5, 5, 5, 5, 5, 4)),
    batten([group(4)]),
    batten([group(4)], [group(4), group(4, 1), group(4, 2), group(4, 2)], [group(4)]),
  ];
  expect(scores).toEqual([4, 5, 12, 354, 4, 548, 4, 96]);
  expect(scores.reduce((a, b) => a + b, 0)).toBe(1027);
});

it('retains fractional clear points and projects only an early bolt finish', () => {
  const points = batten([group(4)], [group(4), group(4)], [group(5), group(6)]);
  expect(points).toBe(77.5); // The supplied example labels this row 78 after rounding.
  expect(completionScore(points, 5, 25, false)).toBe(77.5);
  expect(completionScore(points, 5, 25, true)).toBe(387.5);
  expect(completionScore(points, 5, 5, true)).toBe(77.5);
});
