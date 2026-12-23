import { expect, it } from 'vitest';
import { AimStats, aimStatsRows } from './aim-stats';

it('measures only aiming intervals and keeps unresolved shots out of accuracy', () => {
  const stats = new AimStats();
  expect(aimStatsRows(stats)).toEqual([['Accuracy', '—'], ['Avg. time to shoot', '—'], ['Hits', '0/0']]);
  stats.ready(100); stats.ready(500); stats.fire(900);
  expect(stats.averageMs).toBe(800);
  expect(stats.accuracy).toBeNull();
  stats.land(true);
  // Flight and feedback review can take arbitrarily long without counting as aim time.
  stats.ready(20_000); stats.fire(21_200); stats.land(false);
  expect(stats.averageMs).toBe(1000);
  expect(stats.accuracy).toBe(50);
  stats.ready(30_000); stats.suspend(); stats.ready(70_000); stats.fire(71_000);
  expect(stats.averageMs).toBe(1000);
  expect(stats.accuracy).toBe(50);
  stats.land(true);
  expect(aimStatsRows(stats)).toEqual([['Accuracy', '67%'], ['Avg. time to shoot', '1.00s'], ['Hits', '2/3']]);
});

it('clears only this session and ignores a pre-reset shot that lands afterwards', () => {
  const stats = new AimStats();
  stats.ready(100); stats.fire(900); stats.land(true);
  stats.ready(1000); stats.fire(1500);
  stats.reset();
  stats.land(false);
  expect(stats.shots).toBe(0);
  expect(stats.completed).toBe(0);
  expect(stats.accuracy).toBeNull();
  expect(stats.averageMs).toBeNull();
  stats.ready(2000); stats.fire(2600); stats.land(true);
  expect(stats.averageMs).toBe(600);
  expect(stats.accuracy).toBe(100);
  stats.reset(3000); stats.fire(3500); stats.land(false);
  expect(stats.averageMs).toBe(500);
  expect(stats.accuracy).toBe(0);
});
