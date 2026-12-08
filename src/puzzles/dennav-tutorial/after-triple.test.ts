import { describe, expect, it } from 'vitest';
import { Random } from '../../core/random';
import { EMPTY } from '../navigation/logic';
import { afterTripleGame, canBuildNextTriple, dealAfterTriple, ring4Needed, ringCount } from './after-triple';
import { EXTRA, INNER, TOP, act, dealtConstellation, gameAt, outcome, positionOf, settled } from './engine';
import { LESSONS } from './lessons';

const verticalTriple = LESSONS.find((l) => l.id === 'vertical-triple')!;

describe('room for the next triple', () => {
  const target = (octant: number, wild: boolean) => ({ ring: wild ? INNER : TOP, octant, colour: 0, wild });
  it('requires at least one non-wild target', () => {
    expect(canBuildNextTriple([])).toBe(false);
    expect(canBuildNextTriple([target(0, true), target(3, true)])).toBe(false);
  });
  it.each([1, 2, 6, 7])('allows a target-free column %i steps from the remaining target', (open) => {
    const targets = Array.from({ length: 8 }, (_, o) => target(o, o !== 0)).filter((t) => t.octant !== open);
    expect(canBuildNextTriple(targets)).toBe(true);
  });
  it.each([3, 4, 5])('rejects a free column %i steps away when the nearer columns all have targets', (open) => {
    const targets = Array.from({ length: 8 }, (_, o) => target(o, o !== 0)).filter((t) => t.octant !== open);
    expect(canBuildNextTriple(targets)).toBe(false);
  });
  it('needs only one of several non-wild targets to have room', () => {
    const targets = Array.from({ length: 7 }, (_, o) => target(o, o !== 0 && o !== 3));
    expect(canBuildNextTriple(targets)).toBe(true);
    targets[0].wild = true; // Only the target three columns from the opening remains non-wild.
    expect(canBuildNextTriple(targets)).toBe(false);
  });
});

describe('After a triple boards', () => {
  const deals = Array.from({ length: 60 }, (_, i) => dealAfterTriple(new Random(1000 + i)));

  it.each(deals.map((d, i) => [i, d] as const))('seed %i: a settled 3-2-1 board one turn from a vertical triple', (_i, deal) => {
    const { position, action, seed } = deal;
    expect(settled(position)).toBe(true);
    expect(dealtConstellation(position)).toBe(true);
    expect(action.kind).toBe('rotate');
    const game = gameAt(position, seed);
    expect(game.floating).toBe(false);
    const o = outcome(act(game, action), positionOf(game));
    expect(verticalTriple.accepts(o)).toBe(true);
    expect(o.charted).toBe(3);
    // Nothing else goes off: the vertical, the ring 1 clear, then charting.
    expect(o.links.map((l) => l.kind)).toEqual(['run', 'run', 'target']);
    // The next star waits over an open column.
    expect(o.after.cells[EXTRA * 8 + position.entry.octant]).toBe(EMPTY);
  });

  it.each(deals.map((d, i) => [i, d] as const))('seed %i: the upper rings leave room for the next combo', (_i, deal) => {
    const { position, action, seed, column } = deal;
    const ring3 = ringCount(position.cells, TOP), ring4 = ringCount(position.cells, EXTRA);
    expect(ring3).toBe(deal.ring3);
    expect(ring4).toBe(deal.ring4);
    expect(ring3).toBeGreaterThanOrEqual(4);
    expect(ring3).toBeLessThanOrEqual(6);
    expect(deal.needed).toBeGreaterThanOrEqual(1);
    expect(ring4).toBeGreaterThanOrEqual(deal.needed);
    expect(ring4).toBeLessThanOrEqual(Math.max(deal.needed, 4));
    expect(ring4Needed(position, action, seed, column)?.needed).toBe(deal.needed);
  });

  it('starts with fewer than 13 stars on average after the opening triple', () => {
    const counts = deals.map((d) => d.result.after.cells.filter((c) => c !== EMPTY).length);
    expect(counts.reduce((a, b) => a + b, 0) / counts.length).toBeLessThan(13);
    expect(new Set(counts).size).toBeGreaterThan(3);
    expect(new Set(deals.map((d) => d.ring3)).size).toBe(3);
    expect(new Set(deals.map((d) => d.ring4)).size).toBeGreaterThan(1);
  });
});

describe('continuous triple practice boards', () => {
  it('starts after the triple, with the exact next constellation and wild charge', () => {
    for (let seed = 0; seed < 20; seed++) {
      const deal = dealAfterTriple(new Random(seed));
      const game = afterTripleGame(deal);
      expect(positionOf(game)).toEqual(deal.result.after);
      expect(game.unsettled).toBe(false);
      expect(game.booched).toBe(false);
      expect(game.targets.filter((t) => t.ring === INNER).every((t) => t.wild)).toBe(true);
      expect(canBuildNextTriple(game.targets)).toBe(true);
      // Replaying the setup restores both the board and the stream for Retry board.
      const retry = afterTripleGame(deal);
      expect(positionOf(retry)).toEqual(positionOf(game));
      for (let i = 0; i < 20; i++) expect(retry.board.nextEntry()).toEqual(game.board.nextEntry());
    }
  });

  it('plays on through later clears and constellations on the same board', () => {
    let charted = 0;
    for (let seed = 0; seed < 10; seed++) {
      const game = afterTripleGame(dealAfterTriple(new Random(200 + seed)));
      const rng = new Random(seed);
      let made = 0;
      for (let i = 0; i < 400 && !game.booched; i++) {
        const open = game.board.get(game.entry.octant, 0) === EMPTY;
        const action = open && rng.integer(0, 1) ? { kind: 'drop' as const }
          : { kind: 'rotate' as const, ring: rng.integer(0, 3), clockwise: rng.integer(0, 1) === 1 };
        const scenes = act(game, action);
        if (scenes.length) made++;
        charted += outcome(scenes, positionOf(game)).charted ? 1 : 0;
        if (!game.booched) expect(game.targets.length).toBeGreaterThan(0);
      }
      expect(made).toBeGreaterThan(50);
    }
    expect(charted).toBeGreaterThan(0);
  });
});
