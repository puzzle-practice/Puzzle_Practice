import { describe, expect, it } from 'vitest';
import { ChestSupply, EMPTY, H, HaulBoard, isChestOrigin, W } from './logic';
import { createHaulBoard, gameMode } from './modes';
import { WerewolfHaulBoard } from './werewolf';
import { stateText } from '../../core/replay';

function quiet(board: HaulBoard, gaps: number[]) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) board.set(x, y, (x + 2 * y) % 4);
  for (const x of gaps) for (let y = 0; y < 2; y++) board.set(x, y, EMPTY);
  return board;
}

describe('Treasure Haul presets', () => {
  it.each([false, true])('spawns Wolves chests wholly within columns 3-6 with moons %s', moons => {
    const origins = new Set<number>();
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
      const b = quiet(createHaulBoard(() => r, 'wolves', moons), [0, 1, 2, 3, 4, 5, 6, 7]);
      origins.add(b.findChestPosition(0));
      b.chestList.push({ value: 0, size: 0 });
      expect(b.step()?.kind).toBe('rise');
      const origin = b.cells.findIndex(isChestOrigin);
      expect([2, 3, 4]).toContain(origin % W);
      expect(b.chestList).toHaveLength(0);
      expect(b instanceof WerewolfHaulBoard).toBe(moons);
    }
    expect([...origins].sort()).toEqual([2, 3, 4]);
  });

  it.each([false, true])('keeps a Wolves chest queued for edge-only and straddling gaps with moons %s', moons => {
    for (const gaps of [[0, 1], [1, 2], [5, 6], [6, 7]]) {
      const b = quiet(createHaulBoard(() => 0, 'wolves', moons), gaps);
      expect(b.findChestPosition(0)).toBe(-1);
      b.chestList.push({ value: 0, size: 0 });
      b.step();
      expect(b.chestList).toHaveLength(1);
      expect(b.cells.some(isChestOrigin)).toBe(false);
      for (const x of [3, 4]) for (let y = 0; y < 2; y++) b.set(x, y, EMPTY);
      b.step();
      expect(b.chestList).toHaveLength(0);
      expect(b.get(3, 1)).toSatisfy(isChestOrigin);
    }
  });

  it('keeps Vampire and Atlantis unrestricted, and preserves old board fingerprints', () => {
    for (const mode of ['chests2', 'chests1']) {
      expect(quiet(createHaulBoard(() => 0, mode, false), [0, 1]).findChestPosition(0)).toBe(0);
      expect(quiet(createHaulBoard(() => 0, mode, false), [6, 7]).findChestPosition(0)).toBe(6);
      expect(stateText(createHaulBoard(() => 0, mode, false))).toBe(stateText(new HaulBoard(() => 0)));
    }
    expect(stateText(createHaulBoard(() => 0, 'chests2', true))).toBe(stateText(new WerewolfHaulBoard(() => 0)));
  });

  it.each(['chests2', 'wolves', 'chests1', '0'])('applies the %s chest limit to waiting supply', mode => {
    const b = quiet(createHaulBoard(() => 0, mode, false), []);
    const limit = gameMode(mode)!.chests;
    const supply = new ChestSupply(1, 0, 'initial', 0);
    supply.addCleared(Array.from({ length: 10 }, () => ({ piece: 0, x: 0, y: 0, delay: 0 })), 0);
    for (let move = 0; move < 5; move++) { supply.beginMove(b, limit, 0); supply.release(b, 0, () => 0); }
    expect(b.chestList).toHaveLength(limit);
  });
});
