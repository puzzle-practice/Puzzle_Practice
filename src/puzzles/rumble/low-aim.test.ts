import { expect, it } from 'vitest';
import { Random } from '../../core/random';
import { Board } from './board';
import { AIM_BOARD_SHOTS, AIM_DIFFICULTIES, AIM_LANDING_MS, LOW_DAMAGE_LEVEL, AimTrainer, gradeTargets, randomLowBoard } from './aim';
import { BLOCKED, EMPTY } from './pieces';
import { Fighter } from './fighter';
import { Glove } from './gloves';

it('generates reachable lower-board targets at every precision grade', () => {
  const rng = new Random(1), board = new Board(rng, rng, [rng, rng], { damageLevel: LOW_DAMAGE_LEVEL, startRows: 0 });
  const counts = new Map<string, number>();
  for (let i = 0; i < 100; i++) {
    randomLowBoard(board, rng);
    expect(board.damage).toBe(12);
    expect(board.cells.slice(0, 120).every(piece => piece === BLOCKED)).toBe(true);
    expect(board.cells.slice(200).every(piece => piece === EMPTY)).toBe(true);
    for (const target of gradeTargets(board)) counts.set(target.difficulty, (counts.get(target.difficulty) ?? 0) + 1);
  }
  expect([...counts.keys()].sort()).toEqual(['Easy', 'Hard', 'Medium', 'Very hard']);
}, 30_000);

it.each(AIM_DIFFICULTIES)('varies Low %s layouts, hands, target heights and aiming angles', difficulty => {
  const seed = 42;
  const fighter = new Fighter(0, {
    board: new Random(seed), alt: new Random(seed + 1), wobble: new Random(seed + 2),
    fists: [new Random(seed + 3), new Random(seed + 4)],
  }, { gloveOf: () => new Glove(0) }, { startRows: 0, damageLevel: LOW_DAMAGE_LEVEL }, 0);
  const trainer = new AimTrainer(fighter, seed, 0, undefined, difficulty, true);
  const layouts = new Set<string>(), hands = new Set<number>(), heights = new Set<number>(), angles = new Set<number>(), positions = new Set<string>();
  let now = 0, changes = 0, previousHand = -1;
  for (let i = 0; i < 16; i++) {
    const target = trainer.current;
    layouts.add(fighter.board.cells.join(','));
    hands.add(target.fist); heights.add(target.cells[0].y);
    positions.add(target.cells.map(p => `${p.x}:${p.y}`).join(','));
    angles.add(Math.floor((target.routes[0].lo + target.routes[0].hi) / 2));
    if (previousHand >= 0 && previousHand !== target.fist) changes++;
    previousHand = target.fist;
    expect(trainer.preview).toBeNull();
    fighter.aim(target.fist, target.angles[0]); trainer.fire(target.fist, now);
    now = fighter.flight!.end + AIM_LANDING_MS; trainer.update(now); now++;
  }
  expect(layouts.size).toBe(16);
  expect(hands.size).toBe(2);
  expect(changes).toBeGreaterThanOrEqual(12);
  expect(heights.size).toBeGreaterThanOrEqual(3);
  expect([...heights].some(y => y < 16)).toBe(true);
  expect(positions.size).toBeGreaterThanOrEqual(8);
  expect(angles.size).toBeGreaterThanOrEqual(8);
}, 30_000);

it.each(AIM_DIFFICULTIES)('keeps Low %s playable across fresh layouts in the lower eight rows', difficulty => {
  for (const seed of [0, 1, 2, 7, 42, 123, 419, 65535]) {
    const fighter = new Fighter(0, {
      board: new Random(seed), alt: new Random(seed + 1), wobble: new Random(seed + 2),
      fists: [new Random(seed + 3), new Random(seed + 4)],
    }, { gloveOf: () => new Glove(0) }, { startRows: 0, damageLevel: LOW_DAMAGE_LEVEL }, 0);
    const trainer = new AimTrainer(fighter, seed, 0, undefined, difficulty, true);
    let now = 0;
    for (let i = 0; i < AIM_BOARD_SHOTS * 3; i++) {
      const target = trainer.current, board = fighter.board;
      expect(board.damage).toBe(12);
      expect(board.cells.slice(0, 120).every(piece => piece === BLOCKED)).toBe(true);
      expect(target.cells.every(p => p.y >= 12 && p.y < 20)).toBe(true);
      if (difficulty !== 'Mixed') expect(target.difficulty).toBe(difficulty);
      for (const angle of target.angles) {
        const shot = board.shoot(board.path(target.fist, angle))!;
        expect(target.cells.some(cell => board.adjacent(shot.rest, cell))).toBe(true);
      }
      fighter.aim(target.fist, target.angles[0]);
      expect(trainer.fire(target.fist, now)).toBe(true);
      now = fighter.flight!.end + AIM_LANDING_MS;
      trainer.update(now);
      now++;
      expect(trainer.score).toBe(i + 1);
    }
    expect(trainer.boardNumber).toBeGreaterThan(1);
  }
}, 30_000);
