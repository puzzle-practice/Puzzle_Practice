import { describe, expect, it } from 'vitest';
import { EMPTY, HaulBoard, isChest, RUBY } from './logic';
import { HaulMoons, moonCharge, WerewolfHaulBoard, type Moon } from './werewolf';
import beams from './werewolf-beams.json';

function board(): WerewolfHaulBoard {
  const b = new WerewolfHaulBoard(() => 0);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) b.set(x, y, (x + 2 * y) % 4);
  return b;
}
const moon = (x = 2, y = 2): Moon => ({ id: 100, x, y, phase: 4, mask: 0 });

describe('Ice Treasure Haul moons', () => {
  it('matches native beam cells, distances, ordering and rays, including edges and chest blockers', () => {
    for (const fixture of beams) {
      const b = board();
      if (fixture.chest) for (let x = 3; x <= 4; x++) for (let y = 3; y <= 4; y++) b.set(x, y, 100);
      const blast = b.moons.blast(moon(fixture.x, fixture.y), b);
      expect([...blast.cells]).toEqual(fixture.cells);
      expect(blast.rays).toEqual(fixture.rays);
    }
  });

  it('counts distinct cleared positions, including cascades, and fires at three', () => {
    const field = new HaulMoons(), m = moon(); field.active.push(m);
    field.beginMove();
    for (let i = 0; i < 4; i++) field.noteCleared(2, 2);
    expect(moonCharge(m)).toBe(1);
    field.cascade(); field.noteCleared(3, 2);
    expect(field.takeCharged()).toBeNull();
    field.noteCleared(2, 3);
    expect(field.takeCharged()).toBe(m);
  });

  it('ages once per move with an initial clear, ignoring blank swaps and extra cascades', () => {
    const b = board(), m = moon(); b.moons.active.push(m);
    for (let i = 0; i < 4; i++) {
      b.moons.beginMove(); b.moons.endMove(b);
      expect(m.phase).toBe(4 - i);
      b.moons.beginMove(); b.moons.noteCleared(0, 7);
      b.moons.cascade(); b.moons.noteCleared(1, 7); b.moons.noteCleared(2, 7);
      b.moons.endMove(b);
      expect(m.phase).toBe(3 - i);
    }
    expect(b.moons.active).not.toContain(m);
    expect(b.moons.active).toHaveLength(2);
  });

  it('fires only after runs settle, clears gems without detonating them and preserves chests', () => {
    const b = board(), m = moon(2, 2); m.mask = 7; b.moons.active.push(m);
    b.set(1, 1, RUBY); b.placeChest(4, 5, 0);
    b.moved = true;
    const step = b.step();
    expect(step?.kind).toBe('moon');
    if (!step || step.kind !== 'moon') throw new Error('Expected moon');
    expect(step.cleared.find((c) => c.x === 1 && c.y === 1)?.delay).toBe(390);
    expect(b.get(1, 1)).toBe(EMPTY);
    expect(b.get(0, 1)).not.toBe(EMPTY); // A ruby explosion would clear this.
    expect(b.get(2, 2)).toBe(EMPTY);
    expect(isChest(b.get(4, 5))).toBe(true);
    expect(step.points).toBe(step.cleared.length);
    expect(step.cleared.every((c) => !isChest(c.piece))).toBe(true);
  });

  it('moon beams charge another moon without ageing it on their own', () => {
    const b = board(), first = moon(0, 0), second = moon(2, 2);
    b.moons.active.push(second);
    const blast = b.moons.blast(first, b);
    b.moons.fire(b, blast);
    expect(moonCharge(second)).toBe(2);
    b.moons.endMove(b);
    expect(second.phase).toBe(4);
  });

  it('spawns two non-overlapping moons away from chests and retries when space is available', () => {
    const b = board(); b.cells.fill(100);
    b.moons.replenish(b); expect(b.moons.active).toEqual([]);
    for (let x = 0; x < 4; x++) for (let y = 0; y < 2; y++) b.set(x, y, 0);
    b.moons.replenish(b);
    expect(b.moons.active.map((m) => [m.x, m.y])).toEqual([[0, 0], [2, 0]]);
  });

  it('leaves the ordinary board state unchanged for old replay fingerprints', () => {
    expect(Object.keys(new HaulBoard(() => 0))).not.toContain('moons');
  });
});
