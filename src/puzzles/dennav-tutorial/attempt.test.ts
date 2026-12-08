import { expect, it, vi } from 'vitest';
import { DrillAttempt } from './attempt';

it('records a started attempt once and keeps retries independent', () => {
  const record = vi.fn();
  const attempt = new DrillAttempt(record);
  attempt.abandon();
  expect(record).not.toHaveBeenCalled();
  attempt.move();
  attempt.submitPending = true;
  attempt.abandon();
  attempt.abandon();
  attempt.finish(true);
  expect(record.mock.calls).toEqual([[false]]);
  expect(attempt.failed).toBe(true);
  expect(attempt.submitPending).toBe(false);
  attempt.reset();
  expect(attempt.stopped).toBe(false);
  expect(attempt.moves).toBe(0);
  attempt.move();
  attempt.finish(true, 1000);
  attempt.abandon();
  expect(record.mock.calls).toEqual([[false], [true]]);
  expect(attempt.nextAt).toBe(1000);
  expect(attempt.failed).toBe(false);
});
