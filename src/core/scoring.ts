import type { GameRecord } from './storage';

/** Difficulty numbers are zero based; the first star is one tenth at a ten-star maximum. */
export function difficultyFactor(difficulty: number, maxDifficulty = 9): number {
  return (difficulty + 1) / (maxDifficulty + 1);
}

export function pointsPerMove(points: number, moves: number): number {
  return moves > 0 ? points / moves : 0;
}

export function pointsPerMinute(points: number, elapsedMs: number): number {
  return elapsedMs > 0 ? points * 60000 / elapsedMs : 0;
}

/** Only an ended, shortened puzzle is projected to its full piece/group quota. */
export function completionScore(points: number, played: number, limit: number, ended: boolean): number {
  return ended && played > 0 && played < limit ? points / played * limit : points;
}

/** Keep saved totals in their original units, apart from newly calculated scores. */
export const scoringKey = (key: string): string => `${key}:scoring:2`;

/** Recalculate old scores when their saved counts suffice, leaving the stored game/report intact. */
export function scoreHistory(games: readonly GameRecord[], convert: (game: GameRecord) => number): GameRecord[] {
  return games.map(game => game.scoreVersion === 2 ? game : { ...game, score: convert(game) });
}
