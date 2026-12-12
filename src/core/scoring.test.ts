import { describe, expect, it } from 'vitest';
import { completionScore, difficultyFactor, pointsPerMinute, pointsPerMove, scoreHistory } from './scoring';
import { BilgingGame, DEFAULT_SETTINGS as BILGE } from '../puzzles/bilging/game';
import { RiggingGame, DEFAULT_SETTINGS as RIGGING } from '../puzzles/rigging/game';
import { SailingGame, DEFAULT_SETTINGS as SAILING } from '../puzzles/sailing/game';

describe('puzzle scoring', () => {
  it.each([0, 4, 9])('adjusts bilge, rigs and sails at difficulty %i without changing raw points', difficulty => {
    const games = [new BilgingGame({ ...BILGE, difficulty }, 42),
      new RiggingGame({ ...RIGGING, difficulty }, 42), new SailingGame({ ...SAILING, difficulty }, 42)];
    for (const game of games) {
      expect(game.efficiency).toBe(0);
      game.points = 240; game.moves = 12;
      expect(game.efficiency).toBeCloseTo(20 * (difficulty + 1) / 10);
      expect(game.points).toBe(240);
    }
  });

  it('uses eleven difficulty levels for patching and returns zero before play begins', () => {
    expect(pointsPerMinute(330, 120000) * difficultyFactor(0, 10)).toBe(15);
    expect(pointsPerMinute(330, 120000) * difficultyFactor(10, 10)).toBe(165);
    expect(pointsPerMinute(330, 0)).toBe(0);
    expect(pointsPerMove(0, 0)).toBe(0);
    expect(pointsPerMove(240, 12)).toBe(20);
  });

  it('converts old history once for display, keeping saved data and current scores intact', () => {
    const old = { at: 1, score: 100, points: 100, duty: 'original report' };
    const current = { at: 2, score: 10, points: 100, scoreVersion: 2 };
    const games = scoreHistory([old, current], game => game.score / 10);
    expect(games.map(game => game.score)).toEqual([10, 10]);
    expect(old.score).toBe(100);
    expect(games[0].duty).toBe('original report');
    expect(games[1]).toBe(current);
  });

  it('projects only shortened completed puzzles, using their actual piece or group quota', () => {
    expect(completionScore(110, 11, 20, false)).toBe(110);
    expect(completionScore(110, 11, 20, true)).toBe(200);
    expect(completionScore(240, 20, 20, true)).toBe(240);
    expect(completionScore(260, 21, 20, true)).toBe(260);
    expect(completionScore(0, 0, 20, true)).toBe(0);
    expect(completionScore(120, 10, 25, true)).toBe(300);
    expect(completionScore(120, 10, 5, true)).toBe(120);
  });
});
