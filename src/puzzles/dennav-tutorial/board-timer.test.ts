import { expect, it } from 'vitest';
import { BoardTimer } from './board-timer';
import { DrillAttempt } from './attempt';
import { noteAttempt, statsOf, type ModeStats } from './practice-stats';

it('holds the completed time across new boards until the next rotation or drop', () => {
  let now = 0;
  const timer = new BoardTimer(() => now);
  now = 1000;
  expect(timer.ms).toBe(0);
  timer.move();
  now = 2250;
  timer.move(); // Subsequent rotations and drops do not restart the clock.
  expect(timer.ms).toBe(1250);
  timer.finish();
  now = 9000;
  timer.arm();
  timer.arm(); // Skipping or retrying an untouched board preserves the result too.
  expect(timer.ms).toBe(1250);
  now = 10000;
  timer.move();
  expect(timer.ms).toBe(0);
  now = 10500;
  expect(timer.ms).toBe(500);
  timer.clear();
  expect(timer.ms).toBe(0);
});

it('records the frozen board duration from the first rotation or drop on every completion', () => {
  let now = 1000;
  const timer = new BoardTimer(() => now);
  let stats: ModeStats = { current: null, history: [] };
  const attempt = new DrillAttempt((passed) => {
    stats = noteAttempt(stats, now, passed, timer.finish());
  });
  timer.move(); attempt.move(); // The first rotation starts the clock.
  now = 6000;
  timer.move(); attempt.move(); // A later drop does not restart it.
  now = 8257; // Includes the final move playing out, up to the completion callback.
  attempt.finish(true);
  expect(timer.ms).toBe(7257);
  expect(statsOf([stats.current!]).fastestMs).toBe(timer.ms);
  now = 20000;
  expect(timer.finish()).toBe(7257); // Reading or finishing it again cannot add time.

  timer.arm(); attempt.reset(); // Continuous practice carries on after the chart.
  // Ring selection and waiting do not call move(), so the last result stays visible.
  now = 24000;
  expect(timer.ms).toBe(7257);
  now = 25000;
  timer.move(); attempt.move();
  now = 26500;
  attempt.finish(true);
  expect(timer.ms).toBe(1500);
  expect(statsOf([stats.current!])).toMatchObject({ attempts: 2, fastestMs: timer.ms, slowestMs: 7257 });
  expect(stats.recent?.map((a) => a.ms)).toEqual([7257, 1500]);
});

it('does not reuse the previous result for an attempt finished without a rotation or drop', () => {
  let now = 0;
  const timer = new BoardTimer(() => now);
  timer.move();
  now = 1000;
  expect(timer.finish()).toBe(1000);
  timer.arm();
  timer.arm(); // Skipping an untouched board keeps the previous display.
  expect(timer.ms).toBe(1000);
  now = 2000;
  expect(timer.finish()).toBe(0);
  expect(timer.ms).toBe(0);
});
