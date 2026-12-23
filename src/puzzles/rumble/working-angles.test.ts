import { describe, expect, it } from 'vitest';
import { VIEW_H, VIEW_W } from './board';
import { GapDemo } from './gap-demo';
import { workingAngleRegion } from './working-angles';

describe('shared working-angle beam', () => {
  it.each([9, 10] as const)('only paints mouse positions whose shots reach the gap on a %i-wide row', width => {
    const demo = new GapDemo(); demo.bottomWidth = width;
    for (const hand of [0, 1]) {
      demo.selectGap({ x: hand === 0 ? 1 : width - 2, y: 19 }); demo.chooseHand(hand);
      const routes = new Map(demo.playableAngles().map(a => [a, 0]));
      const region = workingAngleRegion(demo.board, hand, routes);
      let painted = 0;
      for (let y = 0; y < VIEW_H; y += 7) for (let x = 0; x < VIEW_W; x += 7) {
        if (region[y * VIEW_W + x] < 0) continue;
        demo.aimAt(x, y);
        expect(demo.hits(demo.shot())).toBe(true);
        painted++;
      }
      expect(painted).toBeGreaterThan(10);
    }
  });

  it('leaves the beam empty when rumless has no guaranteed route', () => {
    const demo = new GapDemo(); demo.rumless = true;
    demo.selectGap({ x: 6, y: 19 }); demo.chooseHand(1);
    expect(demo.playableAngles()).toEqual([]);
    expect(workingAngleRegion(demo.board, 1, new Map()).every(value => value === -1)).toBe(true);
  });
});
