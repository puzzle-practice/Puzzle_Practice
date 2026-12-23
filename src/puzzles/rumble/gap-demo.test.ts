import { describe, expect, it, vi } from 'vitest';
import { GAP_FIRE_MS, GAP_HOLD_MS, GapDemo } from './gap-demo';
import { H } from './board';
import { GapReview } from './gap-review';

describe('single-gap demo', () => {
  it.each([9, 10] as const)('reproduces the native reachable columns on the %i-wide last safe row', width => {
    const demo = new GapDemo(); demo.bottomWidth = width;
    const hands: number[][] = [[], []];
    for (let x = 0; x < width; x++) {
      demo.selectGap({ x, y: H - 2 });
      for (let hand = 0; hand < 2; hand++) if (demo.angles[hand].length) hands[hand].push(x + 1);
    }
    expect(hands).toEqual(width === 9 ? [[1, 2, 3], [7, 8, 9]] : [[1, 2, 3], [7, 8, 9, 10]]);
  });

  it('keeps manual and automatic warning shots identical, without altering the board', () => {
    const demo = new GapDemo(), cells = [...demo.board.cells];
    demo.fire(0);
    const manual = structuredClone(demo.flight!.shot);
    demo.setAngle(demo.angle); demo.setTimed(true, 1000);
    demo.update(2999);
    expect(demo.flight).toBeNull();
    demo.update(3000);
    expect(demo.flight!.shot).toEqual(manual);
    expect(demo.flight!.start).toBe(3000);
    demo.update(demo.flight!.end);
    expect(demo.landed).toEqual(manual);
    expect(demo.board.cells).toEqual(cells);
    demo.update(demo.advanceAt!);
    expect(demo.gap).toEqual({ x: 2, y: H - 2 });
  });

  it('retains disjoint angle windows, including the one-degree right-hand shot', () => {
    const demo = new GapDemo();
    demo.selectGap({ x: 6, y: H - 2 }); demo.chooseHand(1);
    expect(demo.routes).toEqual([{ lo: 298, hi: 300 }]);
    demo.rumless = true;
    expect(demo.outcomes).toBe(3);
    demo.selectGap({ x: 1, y: H - 2 }); demo.chooseHand(0);
    expect(demo.routes).toEqual([{ lo: 170, hi: 192 }, { lo: 195, hi: 195 }, { lo: 297, hi: 297 }]);
    expect(demo.outcomes).toBe(11);
  });

  it('shows blocked upper gaps and clamps the column when the row width changes', () => {
    const demo = new GapDemo();
    demo.selectGap({ x: 9, y: 5 });
    expect(demo.angles).toEqual([[], []]);
    demo.bottomWidth = 9; demo.rebuild();
    expect(demo.gap.x).toBeLessThan(demo.board.width(demo.gap.y));
    demo.selectGap({ x: 0, y: H - 2 }); demo.stepGap(-1);
    expect(demo.gap.x).toBe(8);
  });

  it('holds the landed shot briefly, ignores repeat fire, and then advances once', () => {
    const demo = new GapDemo(), start = { ...demo.gap };
    demo.fire(0);
    const end = demo.flight!.end;
    demo.update(end);
    expect(demo.advanceAt).toBe(end + GAP_HOLD_MS);
    expect(demo.canFire).toBe(false);
    demo.fire(end + 50);
    expect(demo.landed).not.toBeNull();
    demo.update(end + GAP_HOLD_MS - 1);
    expect(demo.gap).toEqual(start);
    demo.update(end + GAP_HOLD_MS);
    expect(demo.gap).toEqual({ x: 2, y: H - 2 });
    expect(demo.canFire).toBe(true);
    demo.update(100_000);
    expect(demo.gap).toEqual({ x: 2, y: H - 2 });
  });

  it('cycles every reachable shot across both hands and both row layouts', () => {
    const demo = new GapDemo(), shots = new Set<string>();
    for (let i = 0; i < 13; i++) {
      expect(demo.playableAngles().length).toBeGreaterThan(0);
      shots.add(`${demo.bottomWidth}:${demo.hand}:${demo.gap.x}`);
      demo.nextShot();
    }
    expect(shots.size).toBe(13);
    expect([...shots].some(s => s.startsWith('9:0:'))).toBe(true);
    expect([...shots].some(s => s.startsWith('9:1:'))).toBe(true);
    expect([...shots].some(s => s.startsWith('10:0:'))).toBe(true);
    expect([...shots].some(s => s.startsWith('10:1:'))).toBe(true);
    expect(demo.gap).toEqual({ x: 1, y: H - 2 });
  });

  it('preserves the auto-fire deadline while aiming with the mouse', () => {
    const demo = new GapDemo();
    demo.setTimed(true, 1000);
    demo.aimAt(41, 100);
    expect(demo.angle).toBe(demo.board.mouseDir(demo.hand, 41, 100));
    expect(demo.autoAt).toBe(3000);
    demo.update(3000);
    expect(demo.flight!.start).toBe(3000);
  });

  it.each([false, true])('holds a miss and its mouse position until retrying the same test (automatic: %s)', automatic => {
    const demo = new GapDemo();
    if (automatic) demo.setTimed(true, 0);
    demo.aimAt(240, 100);
    expect(demo.hits(demo.shot())).toBe(false);
    const mouse = demo.mouse!;
    if (automatic) demo.update(2000);
    else demo.fire(2000);
    expect(demo.shotMouse).toEqual({ x: 240, y: 100 });
    mouse.x = 30;
    demo.aimAt(50, 200);
    expect(demo.shotMouse).toEqual({ x: 240, y: 100 });
    demo.update(demo.flight!.end);
    expect(demo.shotMouse).toEqual({ x: 240, y: 100 });
    expect(demo.result).toBe('miss');
    expect(demo.advanceAt).toBeNull();
    demo.update(100_000);
    expect(demo.gap).toEqual({ x: 1, y: H - 2 });
    expect(demo.canFire).toBe(false);
    demo.retry();
    expect(demo.canFire).toBe(true);
    expect(demo.gap).toEqual({ x: 1, y: H - 2 });
    expect(demo.shotMouse).toBeNull();
  });

  it.each([false, true])('revises reachable tests without immediate repeats and allows going back (rumless: %s)', rumless => {
    const demo = new GapDemo(); demo.rumless = rumless; demo.setRandomOrder(true);
    const key = () => `${demo.bottomWidth}:${demo.hand}:${demo.gap.x}`;
    const recent: string[] = [];
    for (let i = 0; i < 40; i++) {
      expect(demo.playableAngles().length).toBeGreaterThan(0);
      expect(recent.slice(-2)).not.toContain(key());
      recent.push(key());
      const previous = key();
      demo.nextShot();
      const next = key();
      demo.nextShot(-1); expect(key()).toBe(previous);
      demo.nextShot(); expect(key()).toBe(next);
    }
  });

  it('records a miss once at landing, preserves its priority through retry, then records a later clean hit', () => {
    const record = vi.spyOn(GapReview.prototype, 'record');
    try {
      const demo = new GapDemo();
      demo.aimAt(240, 100); demo.fire(0); demo.update(demo.flight!.end);
      const key = 'false:10:0:1:19';
      expect(record.mock.calls).toEqual([[key, false, false]]);
      demo.update(100_000);
      expect(record).toHaveBeenCalledTimes(1);
      demo.retry(); demo.aim(demo.angles[0][0]); demo.fire(100_000); demo.update(demo.flight!.end);
      expect(record.mock.calls.at(-1)).toEqual([key, true, true]);
      demo.selectGap({ x: 1, y: H - 2 });
      demo.fire(200_000); demo.update(demo.flight!.end);
      expect(record.mock.calls.at(-1)).toEqual([key, true, false]);
    } finally { record.mockRestore(); }
  });

  it('fires after two seconds and gives each new test its own two-second timer', () => {
    const demo = new GapDemo();
    demo.setTimed(true, 100);
    demo.update(100 + GAP_FIRE_MS - 1);
    expect(demo.flight).toBeNull();
    demo.update(100 + GAP_FIRE_MS);
    expect(demo.flight!.start).toBe(2100);
    demo.update(demo.flight!.end);
    const advance = demo.advanceAt!;
    demo.update(advance);
    expect(demo.gap.x).toBe(2);
    expect(demo.autoAt).toBe(advance + GAP_FIRE_MS);
    demo.update(advance + GAP_FIRE_MS - 1);
    expect(demo.flight).toBeNull();
    demo.update(advance + GAP_FIRE_MS);
    expect(demo.flight!.start).toBe(advance + GAP_FIRE_MS);
  });

  it('holds timer misses until retry, then restarts the timer; switching off cancels it', () => {
    const demo = new GapDemo();
    demo.setTimed(true, 0); demo.aimAt(240, 100);
    demo.update(GAP_FIRE_MS); demo.update(demo.flight!.end);
    demo.update(100_000);
    expect(demo.result).toBe('miss');
    expect(demo.autoAt).toBeNull();
    demo.retry(); demo.update(100_100);
    expect(demo.autoAt).toBe(102_100);
    demo.setTimed(false, 100_200); demo.update(200_000);
    expect(demo.autoAt).toBeNull();
    expect(demo.flight).toBeNull();
    expect(demo.canFire).toBe(true);
  });

  it('tracks accuracy across retries and times the next attempt only after dismissing feedback', () => {
    const demo = new GapDemo();
    demo.update(100); demo.aimAt(240, 100); demo.fire(900);
    expect(demo.stats.accuracy).toBeNull();
    demo.update(demo.flight!.end);
    expect(demo.stats.accuracy).toBe(0);
    expect(demo.stats.averageMs).toBe(800);
    demo.update(30_000); demo.retry(); demo.update(30_000);
    demo.aim(demo.angles[0][0]); demo.fire(31_200); demo.update(demo.flight!.end);
    expect(demo.stats.accuracy).toBe(50);
    expect(demo.stats.averageMs).toBe(1000);
    expect(demo.stats.completed).toBe(2);
    demo.update(demo.advanceAt!);
    expect(demo.stats.completed).toBe(2);
  });

  it('can advance missed shots instead of repeating them, including changing the option during feedback', () => {
    const demo = new GapDemo();
    demo.setReplayMisses(false, 0); demo.aimAt(240, 100); demo.fire(0);
    const end = demo.flight!.end;
    demo.update(end);
    expect(demo.advanceAt).toBe(end + GAP_HOLD_MS);
    demo.setReplayMisses(true, end);
    demo.update(10_000);
    expect(demo.gap.x).toBe(1);
    expect(demo.advanceAt).toBeNull();
    demo.setReplayMisses(false, 10_000);
    demo.update(10_000 + GAP_HOLD_MS);
    expect(demo.gap.x).toBe(2);
    expect(demo.stats.completed).toBe(1);
  });
});
