/** Keeps the last result visible until the first rotation or drop on the next board. */
export class BoardTimer {
  private started: number | null = null;
  private result = 0;
  private ready = true;

  constructor(private readonly now = Date.now) {}

  get ms(): number { return this.started === null ? this.result : this.now() - this.started; }

  arm(): void {
    if (this.started !== null) this.finish();
    this.ready = true;
  }

  move(): void {
    if (!this.ready) return;
    this.started = this.now();
    this.ready = false;
  }

  /** Freeze and return the duration used by both the board clock and practice stats. */
  finish(): number {
    this.result = this.ready ? 0 : this.ms;
    this.started = null;
    this.ready = false;
    return this.result;
  }

  clear(): void {
    this.started = null;
    this.result = 0;
    this.ready = true;
  }
}
