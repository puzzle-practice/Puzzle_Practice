// Ice 20261211153607: haul/data/{WerewolfHaulBoard,z,m}. Coordinates use y=0 at the bottom.
import { EMPTY, H, HaulBoard, isChest, W, type Cleared, type Step } from './logic';

export interface Moon { id: number; x: number; y: number; phase: number; mask: number }
export interface MoonBlast { cells: Map<number, number>; rays: number[][] }
export const moonCharge = (moon: Moon): number => [0, 1, 2, 3].filter((bit) => moon.mask & (1 << bit)).length;

export class HaulMoons {
  readonly active: Moon[] = [];
  private nextId = 1;
  private cleared = false;
  private cascading = false;
  private firing = false;

  beginMove(): void { this.cascading = false; }
  cascade(): void { this.cascading = true; }
  noteCleared(x: number, y: number): void {
    if (!this.cascading && !this.firing) this.cleared = true;
    for (const moon of this.active) {
      if (x >= moon.x && x <= moon.x + 1 && y >= moon.y && y <= moon.y + 1) {
        moon.mask |= 1 << (x - moon.x + 2 * (y - moon.y));
      }
    }
  }

  spawn(board: HaulBoard): Moon | null {
    const positions: [number, number][] = [];
    for (let x = 0; x < W - 1; x++) for (let y = 0; y < H - 1; y++) {
      let fits = true;
      for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) {
        const cx = x + dx, cy = y + dy;
        if (isChest(board.get(cx, cy)) || this.active.some((m) => cx >= m.x && cx <= m.x + 1 && cy >= m.y && cy <= m.y + 1)) fits = false;
      }
      if (fits) positions.push([x, y]);
    }
    if (!positions.length) return null;
    const [x, y] = positions[board.nextInt(positions.length)];
    const moon = { id: this.nextId++, x, y, phase: 4, mask: 0 };
    this.active.push(moon);
    return moon;
  }

  replenish(board: HaulBoard): void { while (this.active.length < 2 && this.spawn(board)) { /* two moons */ } }

  endMove(board: HaulBoard): Moon[] {
    const expired: Moon[] = [];
    if (this.cleared) for (let i = this.active.length - 1; i >= 0; i--) {
      if (--this.active[i].phase <= 0) expired.unshift(...this.active.splice(i, 1));
    }
    this.cleared = false;
    this.cascading = false;
    this.replenish(board);
    return expired;
  }

  takeCharged(): Moon | null {
    const index = this.active.findIndex((m) => moonCharge(m) >= 3);
    return index < 0 ? null : this.active.splice(index, 1)[0];
  }

  blast(moon: Moon, board: HaulBoard): MoonBlast {
    const cells = new Map<number, number>();
    const rays: number[][] = [];
    const add = (x: number, y: number, distance: number) => {
      if (!isChest(board.get(x, y))) {
        const key = x * 100 + y;
        cells.set(key, Math.min(cells.get(key) ?? Infinity, distance));
      }
    };
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) add(moon.x + dx, moon.y + dy, 1);
    for (const [sx, sy, dx, dy] of [[moon.x, moon.y, -1, -1], [moon.x + 1, moon.y, 1, -1], [moon.x, moon.y + 1, -1, 1], [moon.x + 1, moon.y + 1, 1, 1]]) {
      let x = sx, y = sy, distance = 1;
      const ray = [2 * x + 1, 2 * y + 1];
      while (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) {
        x += dx; y += dy; distance++;
        ray.push(2 * x + 1, 2 * y + 1);
        add(x, y, distance);
      }
      ray.push(2 * x + 1 + dx, 2 * y + 1 + dy);
      rays.push(ray);
    }
    return { cells, rays };
  }

  fire(board: HaulBoard, blast: MoonBlast): Cleared[] {
    this.firing = true;
    const cleared: Cleared[] = [];
    for (const [key, distance] of blast.cells) {
      const x = Math.floor(key / 100), y = key % 100, piece = board.get(x, y);
      if (piece === EMPTY || isChest(piece)) continue;
      // A moon removes gems directly; it does not detonate them.
      cleared.push({ x, y, piece, delay: 350 + (distance - 1) * 40 });
      this.noteCleared(x, y);
      board.set(x, y, EMPTY);
      board.scorer.clear(piece);
    }
    this.firing = false;
    return cleared;
  }
}

export class WerewolfHaulBoard extends HaulBoard {
  readonly moons = new HaulMoons();
  override populate(): void { super.populate(); this.moons.replenish(this); }
  protected override noteMoveStarted(): void { this.moons.beginMove(); }
  protected override noteCascading(): void { this.moons.cascade(); }
  protected override noteCleared(x: number, y: number): void { this.moons.noteCleared(x, y); }
  protected override moveEnded(): void { this.moons.endMove(this); }
  protected override evolveSettled(): Step | null {
    const moon = this.moons.takeCharged();
    if (!moon) return null;
    const blast = this.moons.blast(moon, this);
    const cleared = this.moons.fire(this, blast);
    const points = this.scorer.finish();
    return { kind: 'moon', moon, blast, cleared, points };
  }
}
