import { describe, expect, it } from 'vitest';
import { Random } from '../../core/random';
import { AIM_BOARD_SHOTS, AIM_LANDING_MS, AIM_MS, AimTrainer, DIFFICULTIES, MIN_MOUSE_AREA, mouseArea, mouseDirs, routeDifficulty, type AimDifficulty, type AimTarget } from './aim';
import { VIEW_H, VIEW_W, type Board, type Point } from './board';
import { Fighter } from './fighter';
import { Glove } from './gloves';
import { colourOf, isDark } from './pieces';

function trainer(seed = 1, startedAt = 0, difficulty: AimDifficulty = 'Mixed', legacy = false) {
  const fighter = new Fighter(0, {
    board: new Random(seed), alt: new Random(seed + 1), wobble: new Random(seed + 2),
    fists: [new Random(seed + 3), new Random(seed + 4)],
  }, { gloveOf: () => new Glove(0) }, { startRows: 0 }, startedAt);
  return new AimTrainer(fighter, seed, startedAt, undefined, difficulty, false, legacy);
}

/** An aim that lands somewhere other than next to the target. */
function misses(b: Board, fist: number, dir: number, cells: Point[]): boolean {
  const shot = b.shoot(b.path(fist, dir));
  return !!shot && !cells.some(p => b.adjacent(shot.rest, p));
}

/** Every aim in each of a target's routes connects, with that route's number of wall bounces. */
function expectRoutes(b: Board, t: Pick<AimTarget, 'cells' | 'fist' | 'routes' | 'angles'>) {
  for (const route of t.routes) for (let dir = route.lo; dir <= route.hi; dir++) {
    const shot = b.shoot(b.path(t.fist, dir))!;
    expect(t.cells.some(p => b.adjacent(shot.rest, p))).toBe(true);
    expect(shot.flight.length - 2).toBe(route.bounces);
    expect(t.angles).toContain(dir);
  }
}

function shoot(t: AimTrainer, hit: boolean, now: number) {
  const f = t.fighter, fist = t.current.fist;
  const [lo, hi] = f.board.ranges[fist];
  const dir = hit ? t.current.angles[0] : Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
    .find(d => misses(f.board, fist, d, t.current.cells))!;
  f.aim(fist, dir);
  expect(t.fire(fist, now)).toBe(true);
  const end = f.flight!.end;
  t.update(end);
  t.update(end + AIM_LANDING_MS);
  return end + AIM_LANDING_MS + 1;
}

describe('Rumble aim trainer', () => {
  it.each([true, false])('holds a landed ball and its targets for a quarter second (hit: %s)', hit => {
    expect(AIM_LANDING_MS).toBe(250);
    const t = trainer(), f = t.fighter;
    const current = t.current, next = t.next, fist = current.fist;
    const [lo, hi] = f.board.ranges[fist];
    f.aim(fist, hit ? current.angles[0] : Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
      .find(d => misses(f.board, fist, d, current.cells))!);
    t.fire(fist, 0);
    const { end, rest, piece } = f.flight!;
    t.update(end);
    expect(t.landing).toMatchObject({ cell: rest, piece, hit, until: end + AIM_LANDING_MS });
    expect(t.score).toBe(hit ? 1 : 0);
    expect(t.stats.accuracy).toBe(hit ? 100 : 0);
    t.update(end + AIM_LANDING_MS - 1);
    expect(t.current).toBe(current);
    expect(t.next).toBe(next);
    expect(t.fire(fist, end + AIM_LANDING_MS - 1)).toBe(false);
    expect(t.shots).toBe(1);
    t.update(end + AIM_LANDING_MS);
    expect(t.landing).toBeNull();
    expect(t.current).toBe(next);
    expect(f.canFire).toBe(true);
    expect(t.score).toBe(hit ? 1 : 0);
    expect(t.stats.completed).toBe(1);
  });
  it('grades a route by its bounces, window and how far the last bounce is from the target', () => {
    const route = (bounces: number, width: number, distance: number) => routeDifficulty({ bounces, lo: 100, hi: 99 + width, distance });
    // Window widths are in half-degree aim steps.
    expect(route(0, 4, 0)).toBe('Easy');
    expect(route(0, 3, 0)).toBe('Medium');
    expect(route(1, 6, 5)).toBe('Medium');
    expect(route(1, 4, 2)).toBe('Medium');
    expect(route(1, 4, 4)).toBe('Hard');
    expect(route(1, 5, 6.9)).toBe('Hard');
    expect(route(1, 12, 7)).toBe('Very hard');
    expect(route(1, 2, 1)).toBe('Very hard');
    expect(route(2, 20, 2)).toBe('Very hard');
  });

  it('generates reachable targets of every difficulty for both hands, graded by their easiest route', () => {
    const seen = new Map<string, number>();
    for (let seed = 0; seed < 6; seed++) {
      const t = trainer(seed), b = t.fighter.board;
      let now = 0, board = 0;
      for (let shot = 0; shot < AIM_BOARD_SHOTS * 4; shot++) {
        if (t.boardNumber !== board) {
          board = t.boardNumber;
          expect(b.grapesAfter(new Map())).toEqual([]);
          for (const c of t.candidates) {
            expectRoutes(b, c);
            expect(c.routes.reduce((n, r) => n + r.hi - r.lo + 1, 0)).toBe(c.angles.length);
            expect(c.difficulty).toBe(routeDifficulty(c.routes[0]));
            expect(mouseArea(b, c)).toBeGreaterThanOrEqual(MIN_MOUSE_AREA);
            for (const r of c.routes) expect(DIFFICULTIES.indexOf(routeDifficulty(r))).toBeGreaterThanOrEqual(DIFFICULTIES.indexOf(c.difficulty));
            seen.set(`${c.difficulty}, fist ${c.fist}`, (seen.get(`${c.difficulty}, fist ${c.fist}`) ?? 0) + 1);
          }
        }
        now = shoot(t, true, now);
      }
    }
    for (const d of DIFFICULTIES) for (const fist of [0, 1]) expect(seen.get(`${d}, fist ${fist}`) ?? 0, `${d}, fist ${fist}`).toBeGreaterThan(20);
  }, 60000);

  it('aims the trainer\'s mouse map the same way the fighter aims at the mouse', () => {
    const t = trainer(), f = t.fighter, b = f.board;
    for (let y = 0; y < VIEW_H; y += 7) for (let x = 0; x < VIEW_W; x += 5) {
      f.aimAt(x, y);
      for (const fist of [0, 1]) expect(mouseDirs(b, fist)[y * VIEW_W + x]).toBe(f.dir[fist]);
    }
    // Some steep aims beside a fist come from no pixel at all, so the mouse alone can't make them.
    const reached = (fist: number) => new Set(mouseDirs(b, fist));
    expect(reached(0).has(269)).toBe(false);
    expect(reached(1).has(89)).toBe(false);
  });

  it.each(['Mixed', ...DIFFICULTIES] as AimDifficulty[])('every %s target dealt can be hit by aiming with the mouse', difficulty => {
    const pixels = new Random(99);
    for (let seed = 0; seed < 4; seed++) {
      const t = trainer(seed, 0, difficulty), f = t.fighter, b = f.board;
      let now = 0;
      for (let shot = 0; shot < 20; shot++) {
        const target = t.current, dirs = mouseDirs(b, target.fist), angles = new Set(target.angles);
        const spots: number[] = [];
        for (let i = 0; i < dirs.length; i++) if (angles.has(dirs[i])) spots.push(i);
        expect(spots.length).toBeGreaterThanOrEqual(MIN_MOUSE_AREA);
        // A few spots in the area, and the mouse there connects every time.
        for (let k = 0; k < 3; k++) {
          const spot = pixels.choice(spots);
          f.aimAt(spot % VIEW_W, Math.floor(spot / VIEW_W));
          const shot = b.shoot(b.path(target.fist, f.dir[target.fist]))!;
          expect(target.cells.some(p => b.adjacent(shot.rest, p)), `seed ${seed}, shot ${shot}`).toBe(true);
        }
        expect(t.fire(target.fist, now)).toBe(true);
        const end = f.flight!.end;
        t.update(end);
        expect(t.landing?.hit).toBe(true);
        t.update(end + AIM_LANDING_MS);
        now = end + AIM_LANDING_MS + 1;
      }
      expect(t.score).toBe(20);
    }
  }, 60000);

  it('makes a fresh board for every seed and every change', () => {
    const boards = new Set<string>();
    let dealt = 0;
    for (let seed = 0; seed < 8; seed++) {
      const t = trainer(seed);
      let now = 0, board = 0;
      for (let shot = 0; shot < 15; shot++) {
        if (t.boardNumber !== board) { board = t.boardNumber; dealt++; boards.add(t.fighter.board.cells.map(c => c ? 1 : 0).join('')); }
        now = shoot(t, true, now);
      }
    }
    expect(dealt).toBeGreaterThan(30);
    expect(boards.size).toBe(dealt);
  });

  it.each(DIFFICULTIES)('deals only %s targets when that difficulty is chosen', difficulty => {
    for (let seed = 0; seed < 6; seed++) {
      const t = trainer(seed, 0, difficulty);
      let now = 0;
      for (let shot = 0; shot < AIM_BOARD_SHOTS * 3; shot++) {
        expect(t.current.difficulty, `seed ${seed}, shot ${shot}`).toBe(difficulty);
        now = shoot(t, true, now);
      }
      expect(t.boardNumber).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps new targets clear of the last few', () => {
    const t = trainer(7);
    let now = 0, clear = 0;
    const dealt: AimTarget[] = [t.current];
    for (let shot = 0; shot < 40; shot++) {
      now = shoot(t, true, now);
      const earlier = dealt.slice(-3);
      if (!earlier.some(e => e.cells.some(p => t.current.cells.some(q => q.x === p.x && q.y === p.y)))) clear++;
      dealt.push(t.current);
    }
    expect(clear).toBeGreaterThan(30);
  });

  it('deals every difficulty in Mixed', () => {
    const t = trainer(5), seen = new Set<string>();
    let now = 0;
    for (let shot = 0; shot < 40; shot++) { seen.add(t.current.difficulty); now = shoot(t, true, now); }
    expect([...seen].sort()).toEqual([...DIFFICULTIES].sort());
  });

  it('scores one per connection, preserves the preview, and changes the board every few shots', () => {
    const t = trainer(), b = t.fighter.board;
    let occupied = b.cells.map(c => c !== 0);
    let now = 0, changes = 0;
    for (let i = 0; i < 30; i++) {
      const next = structuredClone(t.next), board = t.boardNumber;
      expect(t.current.colour).not.toBe(next.colour);
      expect(t.current.cells.some(p => next.cells.some(q => q.x === p.x && q.y === p.y))).toBe(false);
      now = shoot(t, true, now);
      expect(t.current).toMatchObject({ cells: next.cells, fist: next.fist, colour: next.colour, difficulty: next.difficulty });
      expect(t.score).toBe(i + 1);
      expect(t.lives).toBe(3);
      const after = b.cells.map(c => c !== 0);
      if (t.boardNumber !== board) { changes++; expect(after).not.toEqual(occupied); }
      else expect(after).toEqual(occupied);
      occupied = after;
      expect(colourOf(t.fighter.hand[t.current.fist])).toBe(t.current.colour);
      expect(isDark(t.fighter.hand[1 - t.current.fist])).toBe(true);
    }
    expect(changes).toBeGreaterThanOrEqual(8);
    expect(b.shots).toBe(0);
  });

  it('preserves old replay rules: ignores the disabled hand and three misses end the run', () => {
    const t = trainer(1, 0, 'Mixed', true);
    expect(t.fire(1 - t.current.fist, 0)).toBe(false);
    expect(t.shots).toBe(0);
    let now = 0;
    for (let i = 0; i < 3; i++) now = shoot(t, false, now);
    expect(t.lives).toBe(0);
    expect(t.score).toBe(0);
    expect(t.result).toBe('Out of lives');
    expect(t.fire(t.current.fist, now)).toBe(false);
    t.update(now + 10000);
    expect(t.lives).toBe(0);
  });

  it('changes shapes across seeds without invalidating any previewed shot', () => {
    for (let seed = 0; seed < 12; seed++) {
      const t = trainer(seed), b = t.fighter.board;
      let now = 0;
      for (let shot = 1; shot <= AIM_BOARD_SHOTS * 4; shot++) {
        const next = t.next, board = t.boardNumber;
        const before = b.cells.map(c => c !== 0);
        now = shoot(t, true, now);
        expect(t.current.cells).toEqual(next.cells);
        if (t.boardNumber === board) { expect(t.current).toBe(next); continue; }
        expect(b.cells.map(c => c !== 0)).not.toEqual(before);
        expect(b.grapesAfter(new Map())).toEqual([]);
        // A player could have prepared any valid angle while target 2 was on the old board.
        expectRoutes(b, next);
        expect(t.current.difficulty).toBe(next.difficulty);
      }
      expect(t.boardNumber, `seed ${seed}`).toBeGreaterThanOrEqual(4);
      expect(t.score).toBe(AIM_BOARD_SHOTS * 4);
      expect(t.lives).toBe(3);
    }
  });

  it('preserves old replay deadlines, crediting only flights that landed before two minutes', () => {
    const t = trainer(1, 2000, 'Mixed', true);
    shoot(t, true, 2000);
    t.fighter.aim(t.current.fist, t.current.angles[0]);
    expect(t.fire(t.current.fist, 2000 + AIM_MS - 1)).toBe(true);
    expect(t.fire(t.current.fist, 2000 + AIM_MS - 0.5)).toBe(false);
    // The ball still in the air flies on to where it rests, uncounted, before the board settles.
    t.update(2000 + AIM_MS);
    expect(t.result).toBe('Time up');
    expect(t.fighter.flight).not.toBeNull();
    expect(t.settledAt).toBe(t.fighter.flight!.end);
    t.update(2000 + AIM_MS + 10000);
    expect(t.score).toBe(1);
    expect(t.result).toBe('Time up');
    expect(t.endedAt).toBe(2000 + AIM_MS);
    expect(t.remaining(1e9)).toBe(0);
    expect(t.fighter.flight).toBeNull();

    const delayed = trainer(1, 0, 'Mixed', true);
    delayed.fighter.aim(delayed.current.fist, delayed.current.angles[0]);
    delayed.fire(delayed.current.fist, 0);
    delayed.update(AIM_MS + 5000);
    expect(delayed.score).toBe(1);
    expect(delayed.result).toBe('Time up');
  });

  it('keeps new practice running beyond two minutes and after repeated misses', () => {
    const t = trainer();
    let now = AIM_MS + 1000;
    t.update(now);
    expect(t.result).toBeNull();
    for (let i = 0; i < 6; i++) now = shoot(t, false, now + 800);
    expect(t.result).toBeNull();
    expect(t.stats.completed).toBe(6);
    expect(t.stats.accuracy).toBe(0);
    expect(t.canFire(t.current.fist)).toBe(true);
  });

  it('averages target-ready to firing time, excluding flights and landing pauses', () => {
    const t = trainer(1, 100), f = t.fighter;
    expect(t.fire(1 - t.current.fist, 200)).toBe(false);
    f.aim(t.current.fist, t.current.angles[0]);
    t.fire(t.current.fist, 900);
    expect(t.stats.averageMs).toBe(800);
    expect(t.stats.accuracy).toBeNull();
    const ready = f.flight!.end + AIM_LANDING_MS;
    t.update(ready);
    const fist = t.current.fist, [lo, hi] = f.board.ranges[fist];
    const miss = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).find(dir => misses(f.board, fist, dir, t.current.cells))!;
    f.aim(fist, miss); t.fire(fist, ready + 1200); t.update(f.flight!.end);
    expect(t.stats.averageMs).toBe(1000);
    expect(t.stats.accuracy).toBe(50);
    expect(t.stats.hits).toBe(1);
    expect(t.stats.completed).toBe(2);
    expect(t.stats.shots).toBe(2);
  });

  it.each([false, true])('holds an optional missed-shot replay on the same board and target (Low: %s)', low => {
    const f = new Fighter(0, {
      board: new Random(1), alt: new Random(2), wobble: new Random(3), fists: [new Random(4), new Random(5)],
    }, { gloveOf: () => new Glove(0) }, { startRows: 0, damageLevel: low ? 72 : 0 }, 0);
    const t = new AimTrainer(f, 1, 0, undefined, 'Mixed', low, false, true);
    const current = t.current, next = t.next, cells = [...f.board.cells];
    const fist = current.fist, [lo, hi] = f.board.ranges[fist];
    f.aim(fist, Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).find(dir => misses(f.board, fist, dir, current.cells))!);
    const mouse = { x: 240, y: 100 };
    expect(t.fire(fist, 800, mouse)).toBe(true);
    mouse.x = 50;
    t.update(f.flight!.end + 10_000);
    expect(t.retrying).toBe(true);
    expect(t.shotMouse).toEqual({ x: 240, y: 100 });
    expect(t.current).toBe(current);
    expect(t.next).toBe(next);
    expect(f.board.cells).toEqual(cells);
    expect(t.stats.completed).toBe(1);
    t.update(30_000);
    expect(t.stats.completed).toBe(1);
    expect(t.canFire(fist)).toBe(false);
    expect(t.retry(30_000)).toBe(true);
    expect(t.canFire(fist)).toBe(true);
    expect(t.current).toBe(current);
    expect(t.next).toBe(next);
    expect(f.board.cells).toEqual(cells);
    expect(t.shotMouse).toBeNull();
    f.aim(fist, current.angles[0]); t.fire(fist, 31_200); t.update(f.flight!.end);
    expect(t.stats.accuracy).toBe(50);
    expect(t.stats.averageMs).toBe(1000);
    expect(t.retrying).toBe(false);
    t.update(t.landing!.until);
    expect(t.current).not.toBe(current);
  });

  it('advances a held miss when replay is switched off', () => {
    const t = trainer(); t.replayMisses = true;
    const next = t.next, f = t.fighter, fist = t.current.fist, [lo, hi] = f.board.ranges[fist];
    f.aim(fist, Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).find(dir => misses(f.board, fist, dir, t.current.cells))!);
    t.fire(fist, 100); t.update(f.flight!.end + 1000);
    expect(t.retrying).toBe(true);
    t.replayMisses = false; t.update(30_000);
    expect(t.current).toBe(next);
    expect(t.canFire(next.fist)).toBe(true);
  });

  it('repeats a seed and leaves the final score unchanged when stopped', () => {
    const a = trainer(34), b = trainer(34);
    expect(a.current).toEqual(b.current);
    expect(a.next).toEqual(b.next);
    expect(a.fighter.board.cells).toEqual(b.fighter.board.cells);
    const now = shoot(a, true, 0);
    a.finish('Stopped', now);
    a.update(AIM_MS + 1000);
    expect(a.score).toBe(1);
    expect(a.result).toBe('Stopped');
  });
});
