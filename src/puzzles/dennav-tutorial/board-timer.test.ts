import { expect, it } from 'vitest';
import { BoardTimer } from './board-timer';

it('holds the completed time across new boards until the next drop', () => {
  let now = 0;
  const timer = new BoardTimer(() => now);
  now = 1000;
  expect(timer.ms).toBe(0);
  timer.drop();
  now = 2250;
  timer.drop(); // Subsequent drops do not restart the clock.
  expect(timer.ms).toBe(1250);
  timer.finish();
  now = 9000;
  timer.arm();
  timer.arm(); // Skipping or retrying an untouched board preserves the result too.
  expect(timer.ms).toBe(1250);
  now = 10000;
  timer.drop();
  expect(timer.ms).toBe(0);
  now = 10500;
  expect(timer.ms).toBe(500);
  timer.clear();
  expect(timer.ms).toBe(0);
});
