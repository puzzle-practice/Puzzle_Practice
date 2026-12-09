import { describe, expect, it } from 'vitest';
import { addBingoFinishes, groupStrategies } from './strategies';
import { plan, wave, type Line, type Times } from './plan';

const line = (...moves: string[]): Line => ({ t: moves.length * 10, pts: moves.length * 200,
  booch: moves[0] === 'Booch', special: moves.includes('Donkey'),
  steps: moves.map((move, i) => ({ what: move, move, t: i * 10, pts: i * 200 })),
});

describe('opportunistic Bingo finishes', () => {
  it('pairs the requested 1:36 and 1:41 plans from the real search', () => {
    const times: Times = { booch: 9, single: 12, cascade: -1, double: -1, triple: 40, bingo: 80, donkey: 51, vegas: -1,
      consecutive: { booch: 2, triple: 24, bingo: 41 } };
    const w = wave(4, 4);
    const plans = plan(w.need, times);
    const combined = addBingoFinishes(plans, w.need, times, w.time);
    const [group] = groupStrategies(combined);
    expect(group.line.t).toBe(96);
    expect(group.bingo?.t).toBe(101);
    expect(group.sharedSteps).toBe(2);
    expect(group.line.steps.map((s) => s.move)).toEqual(['Booch', 'Donkey', 'Triple', 'Single']);
    expect(group.bingo?.steps.map((s) => s.move)).toEqual(['Booch', 'Donkey', 'Bingo']);
    expect(groupStrategies(combined)).toHaveLength(plans.length);
  });

  it('keeps the pair together when the Bingo plan is listed first', () => {
    const fallback = line('Booch', 'Donkey', 'Triple', 'Single');
    const bingo = line('Booch', 'Donkey', 'Bingo');
    expect(groupStrategies([bingo, fallback])).toEqual([{ line: fallback, bingo, sharedSteps: 2 }]);
  });

  it('does not combine plans with different shared moves or timing', () => {
    const fallback = line('Booch', 'Donkey', 'Triple', 'Single');
    const other = line('Donkey', 'Booch', 'Bingo');
    expect(groupStrategies([fallback, other])).toHaveLength(2);
    const differentTiming = line('Booch', 'Donkey', 'Bingo');
    differentTiming.steps[1].t++;
    expect(groupStrategies([fallback, differentTiming])).toHaveLength(2);
  });

  it('keeps unpaired plans and their order', () => {
    const plans = [line('Donkey', 'Single'), line('Booch', 'Triple', 'Triple')];
    expect(groupStrategies(plans).map((g) => g.line)).toEqual(plans);
    expect(groupStrategies(plans).every((g) => !g.bingo)).toBe(true);
  });

  it('adds only reachable Bingo finishes that meet the target and time limit', () => {
    const times: Times = { booch: 9, single: 12, cascade: -1, double: -1, triple: 40, bingo: 80, donkey: 51, vegas: -1,
      consecutive: { booch: 2, triple: 24, bingo: 41 } };
    const [fallback] = plan(wave(4, 4).need, times);
    expect(addBingoFinishes([fallback], 1307, times, 100)).toEqual([fallback]);
    expect(addBingoFinishes([fallback], 1318, times, 300)).toEqual([fallback]);
    expect(addBingoFinishes([fallback], 1307, { ...times, consecutive: { bingo: -1 } }, 300)).toEqual([fallback]);
    const once = addBingoFinishes([fallback], 1307, times, 300);
    expect(addBingoFinishes(once, 1307, times, 300)).toEqual(once);
  });
});
