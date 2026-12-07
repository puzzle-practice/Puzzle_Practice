/** Keeps the last result visible until the first drop on the next board. */
export class BoardTimer {
  private started: number | null = null;
  private result = 0;
  private ready = true;

  constructor(private readonly now = Date.now) {}

  get ms(): number { return this.started === null ? this.result : this.now() - this.started; }

  arm(): void {
    this.finish();
    this.ready = true;
  }

  drop(): void {
    if (!this.ready) return;
    this.started = this.now();
    this.ready = false;
  }

  finish(): void {
    this.result = this.ms;
    this.started = null;
    this.ready = false;
  }

  clear(): void {
    this.started = null;
    this.result = 0;
    this.ready = true;
  }
}
