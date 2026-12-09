import { Random } from '../../core/random';
import { EMPTY } from '../navigation/logic';
import { TOP, act, freeEntry, gameAt, generate, outcome, positionOf, type Example } from './engine';
import type { Lesson } from './lessons';

/** Keep the existing practice modes and their saved stats attached to the same kind of board. */
export function practiceModes(topic: string) {
  return {
    fresh: topic === 'donkey' || topic === 'vegas' ? 'donkey' : 'practise',
    continued: topic === 'vertical-triple' ? 'aftertriple' : topic === 'cascade-single' ? 'cascade-practice' : 'continued',
  } as const;
}

export interface ContinuedDeal { example: Example; seed: number }

/** Replay the clear itself so the leftover stars, wild charge and both random streams survive. */
export function continuedGame(deal: ContinuedDeal) {
  const game = gameAt(deal.example.position, deal.seed);
  act(game, deal.example.action);
  game.entry = freeEntry(positionOf(game)).entry;
  return game;
}

/** A completed example of this strategy supplies the first continued board. */
export function dealContinued(rng: Random, lesson: Lesson): ContinuedDeal {
  for (let tries = 0; tries < 200; tries++) {
    const base = lesson.moments[rng.integer(0, lesson.moments.length - 1)];
    const example = generate(base, lesson.accepts, rng, lesson.keep, 12);
    const seed = rng.integer(1, 0x7fffffff);
    const game = gameAt(example.position, seed);
    const result = outcome(act(game, example.action), positionOf(game));
    if (!lesson.accepts(result) || game.unsettled || game.finished) continue;
    if (!game.board.cells.some((c) => c !== EMPTY) || !game.targets.some((t) => !t.wild)) continue;
    // Ring 3 drills need an uncharged ring 3 target to build their clear around.
    if (['top-double', 'top-triple', 'drop-in-vertical'].includes(lesson.id)
      && !game.targets.some((t) => t.ring === TOP && !t.wild)) continue;
    return { example, seed };
  }
  throw new Error(`No continued ${lesson.title.toLowerCase()} board found`);
}
