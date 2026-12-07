import { expect, it, vi } from 'vitest';
import { DrillAttempt } from './attempt';

it('records a started attempt once and keeps retries independent', () => {
  let now = 0;
  const record = vi.fn();
  const attempt = new DrillAttempt(record, () => now);
  attempt.abandon();
  expect(record).not.toHaveBeenCalled();
  attempt.move();
  now = 250;
  attempt.submitPending = true;
  attempt.abandon();
  attempt.abandon();
  attempt.finish(true);
  expect(record.mock.calls).toEqual([[false, 250]]);
  expect(attempt.failed).toBe(true);
  expect(attempt.submitPending).toBe(false);
  attempt.reset();
  expect(attempt.stopped).toBe(false);
  expect(attempt.moves).toBe(0);
  attempt.move();
  now = 600;
  attempt.finish(true, 1000);
  attempt.abandon();
  expect(record.mock.calls).toEqual([[false, 250], [true, 350]]);
  expect(attempt.nextAt).toBe(1000);
  expect(attempt.failed).toBe(false);
});
