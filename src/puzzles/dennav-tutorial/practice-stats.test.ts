import { expect, it } from 'vitest';
import { GRAPH_POINTS_KEPT, endSession, graphStats, loadModeStats, noteAttempt, type ModeStats } from './practice-stats';

it('switches graph history between sessions and individual attempts including consecutive failures', () => {
  let stats: ModeStats = { current: null, history: [] };
  stats = noteAttempt(stats, 1, false, 1000);
  stats = noteAttempt(stats, 2, false, 2000);
  stats = noteAttempt(stats, 3, true, 3000);
  stats = endSession(stats);
  stats = noteAttempt(stats, 4, true, 4000);
  const attempts = graphStats(stats, 'attempts', 3);
  expect(attempts.map((s) => [s.failRate, s.completionMs, s.totalMs])).toEqual([
    [1, null, null], [0, 3000, 15000], [0, 4000, 4000],
  ]);
  expect(graphStats(stats, 'sessions', 1).map((s) => s.completionMs)).toEqual([4000]);
  expect(graphStats(stats, 'sessions', 2).map((s) => s.attempts)).toEqual([3, 1]);
  expect(graphStats(loadModeStats(stats), 'attempts', 3)).toEqual(attempts);
});

it('bounds exact attempt storage while preserving rolling success totals', () => {
  let stats: ModeStats = { current: null, history: [] };
  for (let i = 0; i < 200; i++) stats = noteAttempt(stats, i, false, i);
  stats = noteAttempt(stats, 201, true, 500);
  expect(stats.graphAttempts).toHaveLength(GRAPH_POINTS_KEPT);
  expect(graphStats(stats, 'attempts', 10)).toHaveLength(10);
  expect(stats.recent).toEqual([{ passed: false, ms: 19900, count: 200 }, { passed: true, ms: 500 }]);
  expect(graphStats(stats, 'attempts', 1)[0].totalMs).toBe(920400);
});

it('migrates only exact historical attempts without inventing durations for grouped failures', () => {
  const stats = loadModeStats({ current: null, history: [], recent: [
    { passed: true, ms: 1000 }, { passed: false, ms: 3000, count: 2 },
    { passed: false, ms: 2000 }, { passed: true, ms: 4000 },
  ] });
  expect(stats.graphAttempts).toEqual([{ passed: false, ms: 2000 }, { passed: true, ms: 4000, timeToPassMs: 22500 }]);
});
