import { expect, it } from 'vitest';
import { GRAPH_POINTS_KEPT, endSession, graphStats, loadModeStats, noteAttempt, recentStats, statsOf, type ModeStats } from './practice-stats';

it('adds failed attempt time and ten seconds of booch time to the following solve', () => {
  let stats: ModeStats = { current: null, history: [] };
  stats = noteAttempt(stats, 1, false, 20000);
  stats = noteAttempt(stats, 2, true, 30000);
  expect(graphStats(stats, 'attempts', 1)[0].totalMs).toBe(60000);
  expect(statsOf([stats.current!]).totalMs).toBe(60000);
  expect(recentStats(stats, 10).totalMs).toBe(60000);
  stats = noteAttempt(stats, 3, true, 25000);
  expect(graphStats(stats, 'attempts', 1)[0].totalMs).toBe(25000);
});

it('updates saved graph totals from the old booch estimate without losing long failure runs', () => {
  let stats: ModeStats = { current: null, history: [] };
  for (let i = 0; i < 100; i++) stats = noteAttempt(stats, i, false, 2000);
  stats = noteAttempt(stats, 100, true, 30000);
  stats.graphAttempts = stats.graphAttempts!.map(({ precedingFails, precedingFailMs, ...a }) => a.passed
    ? { ...a, timeToPassMs: a.ms + precedingFailMs! + precedingFails! * 4500 } : a);
  expect(stats.graphAttempts.at(-1)!.timeToPassMs).toBe(680000);
  const loaded = loadModeStats(stats);
  expect(graphStats(loaded, 'attempts', 1)[0].totalMs).toBe(1230000);
  expect(graphStats(loadModeStats(loaded), 'attempts', 1)[0].totalMs).toBe(1230000);
  expect(stats.graphAttempts.at(-1)!.timeToPassMs).toBe(680000);
});

it('switches graph history between sessions and individual attempts including consecutive failures', () => {
  let stats: ModeStats = { current: null, history: [] };
  stats = noteAttempt(stats, 1, false, 1000);
  stats = noteAttempt(stats, 2, false, 2000);
  stats = noteAttempt(stats, 3, true, 3000);
  stats = endSession(stats);
  stats = noteAttempt(stats, 4, true, 4000);
  const attempts = graphStats(stats, 'attempts', 3);
  expect(attempts.map((s) => [s.failRate, s.completionMs, s.totalMs])).toEqual([
    [1, null, null], [0, 3000, 26000], [0, 4000, 4000],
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
  expect(graphStats(stats, 'attempts', 1)[0].totalMs).toBe(2020400);
});

it('preserves successful history around grouped failures without inventing their individual durations', () => {
  const stats = loadModeStats({ current: null, history: [], recent: [
    { passed: true, ms: 1000 }, { passed: false, ms: 3000, count: 2 },
    { passed: false, ms: 2000 }, { passed: true, ms: 4000 },
  ] });
  expect(stats.graphAttempts).toEqual([
    { passed: true, ms: 1000, precedingFails: 0, precedingFailMs: 0 },
    { passed: false, ms: 0, unknownDuration: true }, { passed: false, ms: 0, unknownDuration: true },
    { passed: false, ms: 2000 }, { passed: true, ms: 4000, precedingFails: 3, precedingFailMs: 5000 },
  ]);
  expect(graphStats(stats, 'attempts', 10).map((s) => s.completionMs)).toEqual([1000, null, null, null, 4000]);
  expect(graphStats(stats, 'attempts', 10)[1].failAvgMs).toBeNull();
});

it('restores slow solves discarded by an earlier graph migration in both time graphs', () => {
  const stats = loadModeStats({ current: null, history: [], recent: [
    { passed: true, ms: 300000 }, { passed: false, ms: 30000, count: 2 }, { passed: true, ms: 20000 },
  ], graphAttempts: [{ passed: true, ms: 20000, precedingFails: 2, precedingFailMs: 30000 }] });
  const points = graphStats(stats, 'attempts', 10);
  expect(points.map((s) => s.completionMs)).toEqual([300000, null, null, 20000]);
  expect(points.map((s) => s.totalMs)).toEqual([300000, null, null, 70000]);
  expect(graphStats(loadModeStats(stats), 'attempts', 10)).toEqual(points);
  expect(graphStats(noteAttempt(stats, 1, true, 500000), 'attempts', 10).at(-1)!.completionMs).toBe(500000);
});
