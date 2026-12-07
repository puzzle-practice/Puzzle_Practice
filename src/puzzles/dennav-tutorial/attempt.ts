/** State shared by setup drills. Ending or abandoning an attempt records it once. */
export class DrillAttempt {
  moves = 0;
  private firstMove: number | null = null;
  private phase: 'building' | 'passed' | 'failed' = 'building';
  submitPending = false;
  nextAt = 0;

  constructor(private readonly record: (passed: boolean, ms: number) => void, private readonly now = Date.now) {}

  get stopped(): boolean { return this.phase !== 'building'; }
  get failed(): boolean { return this.phase === 'failed'; }

  reset(): void {
    this.moves = 0; this.firstMove = null; this.phase = 'building';
    this.submitPending = false; this.nextAt = 0;
  }

  move(): void {
    this.firstMove ??= this.now();
    this.moves++;
  }

  finish(passed: boolean, nextAt = 0): void {
    if (this.stopped) return;
    this.phase = passed ? 'passed' : 'failed';
    this.submitPending = false; this.nextAt = nextAt;
    this.record(passed, this.firstMove === null ? 0 : this.now() - this.firstMove);
  }

  abandon(): void {
    if (this.moves) this.finish(false);
  }
}
