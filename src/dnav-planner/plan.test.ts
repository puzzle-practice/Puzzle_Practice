import { describe, expect, it } from 'vitest';
import { lineName, mostWithin, plan, wave, type Times } from './plan';

const DEFAULTS: Times = { booch: 9, single: 12, cascade: -1, double: -1, triple: 40, bingo: -1, donkey: 51, vegas: -1 };

describe('Solo Dnav Planner', () => {
  it('sizes waves from the crew, with a minimum pack of four', () => {
    const w = wave(1, 2);
    expect(w.wolves).toBeCloseTo(4 * 1.3 * 0.6);
    expect(w.need).toBe(Math.floor(w.total - 100) + 1);
    expect(w.time).toBe(120);
    expect(wave(1, 3).time).toBe(300);
    expect(wave(1, 2)).toEqual(wave(4, 2));
    // 2:00 plus 3:00 shared by the survivors; fray 2 always gets 2:00.
    expect(wave(4, 3, 1).time).toBe(120 + 135);
    expect(wave(4, 2, 3).time).toBe(120);
  });

  it.each([
    { crew: 4, fray: 2, wolves: 3.12, need: 525, shown: [3, 4] },
    { crew: 5, fray: 2, wolves: 3.9, need: 681, shown: [4] },
    { crew: 6, fray: 2, wolves: 4.68, need: 837, shown: [4, 5] },
    { crew: 7, fray: 2, wolves: 5.148, need: 930, shown: [5] },
    { crew: 8, fray: 2, wolves: 5.616, need: 1024, shown: [5, 6] },
    { crew: 12, fray: 2, wolves: 7.488, need: 1398, shown: [7, 8] },
    { crew: 7, fray: 6, wolves: 24.505338, need: 4802, shown: [24, 25] },
  ])('sizes fray $fray for $crew pirates', ({ crew, fray, wolves, need, shown }) => {
    const w = wave(crew, fray);
    expect(w.wolves).toBeCloseTo(wolves);
    expect(w.total).toBeCloseTo(wolves * 200);
    expect(w.need).toBe(need);
    expect(w.shown).toEqual(shown);
  });

  it('uses the scaled wave for targets while time still follows the actual crew', () => {
    expect(wave(7, 2).need).toBe(930);
    expect(wave(7, 2, 3, 2).need).toBe(530);
    expect(wave(7, 2, 3).time).toBe(120);
    expect(wave(7, 3).time).toBe(300);
    expect(wave(7, 3, 2).time).toBeCloseTo(120 + 180 * 5 / 7);
  });

  it('finds the three fastest lines, fastest first', () => {
    const lines = plan(wave(4, 2).need, DEFAULTS);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.pts).toBeGreaterThanOrEqual(wave(4, 2).need);
    expect(lines.map((l) => l.t)).toEqual([...lines.map((l) => l.t)].sort((a, b) => a - b));
  });

  it('scores a Booch-donkey off a Booch board, adding the Booch time', () => {
    const [line] = plan(600, { ...DEFAULTS, triple: -1, single: -1 });
    expect(line.steps).toEqual([
      { what: 'Booch', move: 'Booch', t: 9, pts: 0 },
      { what: 'Donkey', move: 'Donkey', t: 60, pts: 625 },
    ]);
  });

  it('names lines the way Gizmo names its strategies', () => {
    const [line] = plan(1000, { ...DEFAULTS, donkey: -1, single: -1 });
    expect(lineName(line)).toMatch(/^(Booch, )?\d Triples?$/);
  });

  it('clears with singles alone', () => {
    const singles: Times = { booch: 9, single: 12, cascade: 20, double: -1, triple: -1, bingo: -1, donkey: -1, vegas: -1 };
    for (let fray = 2; fray <= 4; fray++) {
      const w = wave(4, fray);
      const [line] = plan(w.need, singles);
      expect(line.t).toBeLessThanOrEqual(w.time);
      expect(line.steps.every((s) => ['Single', 'Cascade single', 'Booch'].includes(s.move))).toBe(true);
      expect(line.steps.slice(0, -1).some((s) => s.move === 'Single')).toBe(false);
    }
  });

  it('finds the most points in the time when a wave cannot be cleared', () => {
    const slow: Times = { booch: -1, single: -1, cascade: 100, double: -1, triple: -1, bingo: -1, donkey: -1, vegas: -1 };
    const line = mostWithin(300, slow)!;
    expect(line.steps.map((s) => s.t)).toEqual([100, 200, 300]);
    expect(line.pts).toBe(71 + 125 + 125);
    expect(mostWithin(50, slow)).toBeNull();
    // A finishing single can end the time, but nothing comes after it.
    expect(mostWithin(300, { ...slow, cascade: -1, single: 100 })?.pts).toBe(71);
    expect(mostWithin(120, { ...slow, single: 20 })!.steps.map((s) => s.t)).toEqual([100, 120]);
  });

  it('leaves out a line that only adds a Booch to a faster one', () => {
    const singles: Times = { booch: 9, single: 12, cascade: 25, double: -1, triple: -1, bingo: -1, donkey: -1, vegas: -1 };
    const names = plan(wave(4, 3).need, singles).map(lineName);
    const scoring = names.map((name) => name.replace(/^Booch, /, ''));
    expect(new Set(scoring).size).toBe(names.length);
  });

  it('counts a cascade single and a finishing single as the same clear', () => {
    const times: Times = { ...DEFAULTS, cascade: 25, triple: -1 };
    const lines = plan(wave(4, 3).need, times);
    const singlesAndDonkeys = lines.filter((l) => l.steps.every((s) => ['Donkey', 'Single', 'Cascade single', 'Booch'].includes(s.move)));
    const keys = singlesAndDonkeys.map((l) => l.steps.filter((s) => s.move !== 'Booch').map((s) => (s.move === 'Cascade single' ? 'Single' : s.move)).sort().join());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('has nothing to offer when no move is timed', () => {
    expect(plan(1000, { booch: -1, single: -1, cascade: -1, double: -1, triple: -1, bingo: -1, donkey: -1, vegas: -1 })).toEqual([]);
  });

  it('reduces the target for enemies left, allowing faster lines to remove extra wolves', () => {
    const w = wave(5, 2, 0, 1);
    expect(w.need).toBe(wave(5, 2).need - 200);
    const [line] = plan(w.need, { ...DEFAULTS, triple: -1, single: -1, donkey: -1, vegas: 20 });
    expect(line.pts).toBe(750);
    expect(Math.round(Math.max(0, w.total - line.pts) / 200)).toBe(0);
    expect(line.t).toBe(29);
  });

  it('requires no moves when the wave is already below the target', () => {
    const w = wave(4, 2, 0, 4);
    const [line] = plan(w.need, DEFAULTS);
    expect(line.t).toBe(0);
    expect(line.steps).toEqual([]);
    expect(lineName(line)).toBe('No Dnav needed');
  });

  it('uses starting then consecutive timings for direct Donkey–Single', () => {
    const times: Times = { booch: -1, single: -1, cascade: -1, double: -1, triple: -1, bingo: -1, donkey: 20, vegas: -1,
      consecutive: { single: 7, donkey: -1 } };
    const [line] = plan(500, times);
    expect(line.steps.map(({ move, t, pts }) => ({ move, t, pts }))).toEqual([
      { move: 'Donkey', t: 20, pts: 355 },
      { move: 'Single', t: 27, pts: 528 },
    ]);
    expect(mostWithin(27, times)).toEqual(line);
  });

  it.each([['bingo', 284], ['donkey', 355], ['vegas', 426]] as const)('allows a direct %s without a Booch', (id, pts) => {
    const times: Times = { booch: -1, single: -1, cascade: -1, double: -1, triple: -1, bingo: -1, donkey: -1, vegas: -1, [id]: 10 };
    const [line] = plan(pts, times);
    expect(line.t).toBe(10);
    expect(line.pts).toBe(pts);
    expect(line.steps).toHaveLength(1);
  });

  it('uses the faster dirty-board Booch and returns to starting timings afterwards', () => {
    const times: Times = { booch: 9, single: -1, cascade: -1, double: -1, triple: 10, bingo: -1, donkey: -1, vegas: -1,
      consecutive: { booch: 2, triple: -1 } };
    const [line] = plan(500, times);
    expect(line.steps.map(({ move, t, pts }) => ({ move, t, pts }))).toEqual([
      { move: 'Triple', t: 10, pts: 213 },
      { move: 'Booch', t: 12, pts: 213 },
      { move: 'Triple', t: 22, pts: 588 },
    ]);
    expect(mostWithin(22, times)).toEqual(line);
  });

  it('can finish at session start or immediately after a Booch with the shared single timing', () => {
    const times: Times = { booch: 9, single: -1, cascade: -1, double: -1, triple: -1, bingo: -1, donkey: -1, vegas: -1,
      consecutive: { single: 1 } };
    expect(plan(50, times)[0].steps).toEqual([{ what: 'Single', move: 'Single', t: 1, pts: 71 }]);
    const [line] = plan(100, times);
    expect(line.steps).toEqual([
      { what: 'Booch', move: 'Booch', t: 9, pts: 0 },
      { what: 'Single', move: 'Single', t: 10, pts: 125 },
    ]);
    expect(mostWithin(10, times)).toEqual(line);
    expect(plan(100, times, 3, { boochNeedsScore: true })).toEqual([]);
  });

  it('does not use consecutive-only clears on the starting board', () => {
    const times: Times = { booch: 9, single: -1, cascade: -1, double: -1, triple: -1, bingo: -1, donkey: -1, vegas: -1,
      consecutive: { triple: 1 } };
    expect(plan(200, times)).toEqual([]);
    expect(mostWithin(300, times)).toBeNull();
  });
});


describe('Booch board setting', () => {
  const options = { boochNeedsScore: true };

  it('keeps the opening board at 1-2-1 until a scoring clear, in both searches', () => {
    const times: Times = { ...DEFAULTS, triple: -1, single: -1 };
    expect(plan(600, times, 1)[0].steps.map(s => s.move)).toEqual(['Booch', 'Donkey']);
    const [line] = plan(600, times, 1, options);
    expect(line.steps.map(({ move, pts }) => ({ move, pts }))).toEqual([
      { move: 'Donkey', pts: 355 }, { move: 'Donkey', pts: 1220 },
    ]);
    expect(mostWithin(60, times, options)?.pts).toBe(355);
    expect(mostWithin(60, times)?.pts).toBe(625);
  });

  it('still allows a Booch to give 3-2-1 after a scoring clear', () => {
    const times: Times = { ...DEFAULTS, single: -1, donkey: -1, triple: 10,
      consecutive: { booch: 2, triple: -1 } };
    const [line] = plan(500, times, 1, options);
    expect(line.steps.map(({ move, t, pts }) => ({ move, t, pts }))).toEqual([
      { move: 'Triple', t: 10, pts: 213 },
      { move: 'Booch', t: 12, pts: 213 },
      { move: 'Triple', t: 22, pts: 588 },
    ]);
    expect(mostWithin(22, times, options)).toEqual(line);
  });

  it('also unlocks the Booch board after a cascade single', () => {
    const times: Times = { ...DEFAULTS, booch: 2, single: -1, cascade: 1, triple: -1, donkey: 10,
      consecutive: { cascade: -1, donkey: 100 } };
    const [line] = plan(600, times, 1, options);
    expect(line.steps.map(s => s.move)).toEqual(['Cascade single', 'Booch', 'Donkey']);
    expect(line.pts).toBe(71 + 625);
    expect(mostWithin(13, times, options)).toEqual(line);
  });
});

describe('finishing singles', () => {
  it.each([50, 100, 200, 600, 1000])('omits slower cascade finishes from alternatives for %i points', (need) => {
    const times: Times = { ...DEFAULTS, booch: 2, single: 5, cascade: 20,
      consecutive: { booch: 1, single: 3, cascade: 25 } };
    const lines = plan(need, times);
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line.steps.at(-1)?.move).not.toBe('Cascade single');
    }
  });

  it('retains cascade singles in the middle and replaces the final one with a faster single', () => {
    const times: Times = { ...DEFAULTS, booch: -1, cascade: 20, single: 5, triple: -1, donkey: -1 };
    const [line] = plan(300, times);
    expect(line.steps.map(s => s.move)).toEqual(['Cascade single', 'Cascade single', 'Single']);
    expect(line.t).toBe(45);
    expect(mostWithin(60, times)).toEqual(line);
  });

  it('keeps a cascade finish when faster, or when a finishing single is unavailable', () => {
    const times: Times = { ...DEFAULTS, booch: -1, cascade: 5, single: 20, triple: -1, donkey: -1 };
    expect(plan(200, times)[0].steps.at(-1)?.move).toBe('Cascade single');
    expect(plan(200, { ...times, single: -1 })[0].steps.at(-1)?.move).toBe('Cascade single');
    expect(plan(50, { ...times, single: 1 })[0].steps.map(s => s.move)).toEqual(['Single']);
  });
});
