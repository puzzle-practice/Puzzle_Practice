import { describe, expect, it } from 'vitest';
import { Random } from '../../core/random';
import { LESSONS, VEGAS_AS_PLAYED, noStrayStacks, twoColoursUnderTop } from './lessons';
import { EMPTY } from '../navigation/logic';
import { dealtConstellation, generate, innerFromBag, play, readPosition, settled } from './engine';

describe('Dennav tutorial lessons', () => {
  it('Ring 3 double boards, given and generated, have no pair stacked in rings 1 and 2 unless both are targets of its colour', () => {
    const lesson = LESSONS.find((l) => l.id === 'top-double')!;
    const rng = new Random(3);
    for (const m of lesson.moments) {
      expect(noStrayStacks(m.position) && twoColoursUnderTop(m.position), m.label).toBe(true);
      for (let i = 0; i < 5; i++) {
        const p = generate(m, lesson.accepts, rng, lesson.keep).position;
        expect(noStrayStacks(p) && twoColoursUnderTop(p), m.label).toBe(true);
      }
    }
    const cells = Array<number>(32).fill(EMPTY);
    cells[3 * 8 + 2] = 1; cells[2 * 8 + 2] = 1;
    const target = (ring: number) => ({ ring, octant: 2, colour: 1, wild: false });
    expect(noStrayStacks({ cells, targets: [], entry: { octant: 0, colour: 0 } })).toBe(false);
    expect(noStrayStacks({ cells, targets: [target(3), target(2)], entry: { octant: 0, colour: 0 } })).toBe(true);
    // Under a ring 3 target at octant 2: ring 2 octants 1, 2 and 3.
    const top = [{ ring: 1, octant: 2, colour: 0, wild: false }];
    cells[2 * 8 + 1] = 0; cells[2 * 8 + 3] = 4;
    expect(twoColoursUnderTop({ cells, targets: top, entry: { octant: 0, colour: 0 } })).toBe(false);
    cells[2 * 8 + 3] = 0;
    expect(twoColoursUnderTop({ cells, targets: top, entry: { octant: 0, colour: 0 } })).toBe(true);
  });

  it.each(LESSONS.map((l) => [l.id, l] as const))('%s: every board sets off its strategy', (_id, lesson) => {
    for (const m of lesson.moments) {
      expect(settled(m.position), m.label).toBe(true);
      expect(lesson.accepts(play(m.position, m.action)), m.label).toBe(true);
      for (const other of LESSONS) if (other !== lesson && other.id !== 'donkey' && other.id !== 'vegas' && lesson.id !== 'donkey' && lesson.id !== 'vegas') {
        expect(other.accepts(play(m.position, m.action)), `${m.label} is also ${other.id}`).toBe(false);
      }
    }
  });

  it('donkey boards lay ring 1 out from one bag: three pairs, then the two leftover colours together', () => {
    const donkey = LESSONS.find((l) => l.id === 'donkey')!;
    const rng = new Random(3);
    for (const m of donkey.moments) {
      expect(innerFromBag(m.position), m.label).toBe(true);
      expect(dealtConstellation(m.position), `${m.label} has 3/2/1 targets`).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      const { position } = generate(donkey.moments[0], donkey.accepts, rng, donkey.keep);
      expect(innerFromBag(position)).toBe(true);
      expect(dealtConstellation(position)).toBe(true);
    }
    // One colour split round another, as the old example had it, is not a bag layout.
    expect(innerFromBag(readPosition('N4:4.1.1...124002334240230400141122:374,232,242,104:20'))).toBe(false);
  });

  it('charts the session 3 board as played a link early, as a donkey', () => {
    expect(play(VEGAS_AS_PLAYED.position, VEGAS_AS_PLAYED.action).charted).toBe(5);
  });

  it.each(LESSONS.map((l) => [l.id, l] as const))('%s: generated examples still work', (_id, lesson) => {
    const rng = new Random(7);
    for (let i = 0; i < 6; i++) {
      const seed = lesson.moments[i % lesson.moments.length];
      const example = generate(seed, lesson.accepts, rng);
      expect(settled(example.position)).toBe(true);
      expect(lesson.accepts(play(example.position, example.action))).toBe(true);
    }
  });
});

describe('horizontal wild coverage', async () => {
  const { bestHorizontals, wildedBy } = await import('./engine');
  it('scores where the horizontal goes like the board in the screenshot', () => {
    // Ring 1 targets north, north-east and south-east; ring 2 targets north and west; ring 3 north.
    const t = (ring: number, octant: number) => ({ ring, octant, colour: 0, wild: false });
    const targets = [t(3, 2), t(3, 1), t(3, 7), t(2, 2), t(2, 4), t(1, 2)];
    // East, north-east, north: both ring 1 targets in it, the south-east one beside it, and ring 2 north above it.
    expect(wildedBy(targets, [24, 25, 26])).toHaveLength(4);
    // Under the west ring 2 target, reaching the north ring 1 target, does as well.
    expect(wildedBy(targets, [26, 27, 28])).toHaveLength(4);
    expect(bestHorizontals(targets)).toEqual({ wild: 4, starts: [0, 2] });
  });
});
