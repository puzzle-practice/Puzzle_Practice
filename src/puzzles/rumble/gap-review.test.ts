import { describe, expect, it } from 'vitest';
import { GapReview } from './gap-review';
import { Random } from '../../core/random';

describe('gap revision order', () => {
  const keys = ['current', 'difficult', 'b', 'c', 'd'];
  function frequency(results: Array<[boolean, boolean]>): number {
    let count = 0;
    for (let i = 0; i < 1000; i++) {
      const review = new GapReview();
      for (const [hit, corrected] of results) review.record('difficult', hit, corrected);
      if (review.next(keys, 'current', () => (i + .5) / 1000) === 'difficult') count++;
    }
    return count;
  }

  it('makes missed tests more likely, retains priority after a guided retry, and reduces it after clean hits', () => {
    const normal = frequency([]);
    const missed = frequency([[false, false]]);
    expect(missed).toBeGreaterThan(normal * 2);
    expect(frequency([[false, false], [true, true]])).toBe(missed);
    const recovered = frequency([[false, false], [true, false]]);
    expect(recovered).toBeLessThan(missed);
    expect(recovered).toBeGreaterThan(normal);
    expect(frequency([[true, false], [true, false]])).toBeLessThan(normal);
    expect(frequency([[false, false], [false, false]])).toBeGreaterThan(missed);
  });

  it('leaves two other tests between repeat appearances', () => {
    const review = new GapReview(), recent = ['current'];
    for (let i = 0; i < 100; i++) {
      const current = recent.at(-1)!;
      review.record(current, false, false);
      const next = review.next(keys, current, () => .01)!;
      expect(recent.slice(-2)).not.toContain(next);
      recent.push(next);
    }
  });

  it('brings neglected tests back even when another test is repeatedly missed', () => {
    const review = new GapReview(), seen = new Set<string>(), rng = new Random(42);
    let current = 'current';
    for (let i = 0; i < 100; i++) {
      review.record(current, current !== 'difficult', false);
      current = review.next(keys, current, () => rng.random())!;
      seen.add(current);
    }
    expect([...seen].sort()).toEqual([...keys].sort());
  });
});
