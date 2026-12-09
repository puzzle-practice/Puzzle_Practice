import { describe, expect, it } from 'vitest';
import { Random } from '../../core/random';
import { EMPTY } from '../navigation/logic';
import { INNER, TOP, act, gameAt, outcome, positionCode, positionOf } from './engine';
import { TOPICS } from './lessons';
import { continuedGame, dealContinued, practiceModes } from './practice';

describe('fresh and continued practice', () => {
  it.each(TOPICS)('$id has separate fresh and continued practice modes for its stats', (lesson) => {
    const modes = practiceModes(lesson.id);
    expect(modes.fresh).not.toBe(modes.continued);
  });

  it.each(TOPICS)('$id continues a real clear with stars and wild targets intact', (lesson) => {
    const positions = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const deal = dealContinued(new Random(seed), lesson);
      const before = gameAt(deal.example.position, deal.seed);
      const result = outcome(act(before, deal.example.action), positionOf(before));
      expect(lesson.accepts(result)).toBe(true);

      const game = continuedGame(deal);
      expect(game.board.cells).toEqual(result.after.cells);
      expect(game.targets).toEqual(result.after.targets);
      expect(game.board.cells.some((c) => c !== EMPTY)).toBe(true);
      expect(game.targets.filter((t) => t.ring === INNER).every((t) => t.wild)).toBe(true);
      expect(game.targets.some((t) => !t.wild)).toBe(true);
      expect(game.unsettled).toBe(false);
      expect(game.board.get(game.entry.octant, 0)).toBe(EMPTY);
      if (['top-double', 'top-triple', 'drop-in-vertical'].includes(lesson.id)) {
        expect(game.targets.some((t) => t.ring === TOP && !t.wild)).toBe(true);
      }

      // Retrying must reproduce the next stars as well as the visible board.
      const retry = continuedGame(deal);
      expect(positionOf(retry)).toEqual(positionOf(game));
      for (let i = 0; i < 20; i++) expect(retry.board.nextEntry()).toEqual(game.board.nextEntry());
      positions.add(positionCode(positionOf(game)));
    }
    expect(positions.size).toBeGreaterThan(1);
  });
});
