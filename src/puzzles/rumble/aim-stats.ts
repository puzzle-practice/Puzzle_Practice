/** Decision time excludes flights, landing holds and inactive practice. */
export class AimStats {
  shots = 0;
  completed = 0;
  hits = 0;
  aimMs = 0;
  private readyAt: number | null = null;
  private pending = false;

  /** Keep existing replay fingerprints stable; pending only guards a reset during a flight. */
  toJSON(): object { const { pending, ...state } = this; return state; }

  reset(now?: number): void {
    this.shots = this.completed = this.hits = this.aimMs = 0;
    this.readyAt = now ?? null;
    this.pending = false;
  }

  ready(now: number): void { this.readyAt ??= now; }
  suspend(): void { this.readyAt = null; }

  fire(now: number): void {
    this.aimMs += this.readyAt === null ? 0 : Math.max(0, now - this.readyAt);
    this.shots++;
    this.pending = true;
    this.readyAt = null;
  }

  land(hit: boolean): void {
    if (!this.pending) return;
    this.pending = false;
    this.completed++;
    if (hit) this.hits++;
  }

  get accuracy(): number | null { return this.completed ? 100 * this.hits / this.completed : null; }
  get averageMs(): number | null { return this.shots ? this.aimMs / this.shots : null; }
}

export function aimStatsRows(stats: AimStats): string[][] {
  return [
    ['Accuracy', stats.accuracy === null ? '—' : `${Math.round(stats.accuracy)}%`],
    ['Avg. time to shoot', stats.averageMs === null ? '—' : `${(stats.averageMs / 1000).toFixed(2)}s`],
    ['Hits', `${stats.hits}/${stats.completed}`],
  ];
}
