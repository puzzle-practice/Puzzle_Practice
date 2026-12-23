import { Random } from '../../core/random';
import { Board, DIR_PREC, H, type Point, type Shot } from './board';
import { FLIGHT_SPEED } from './fighter';
import { ball, dark, EMPTY } from './pieces';
import { GapReview } from './gap-review';
import { AimStats } from './aim-stats';

export interface GapRoute { lo: number; hi: number }
export interface GapFlight { shot: Shot; start: number; end: number; times: number[]; angle: number }
interface GapTest { bottomWidth: 9 | 10; hand: number; gap: Point }
export const GAP_HOLD_MS = 750;
export const GAP_FIRE_MS = 2000;

/** Geometry only: keep the full safe board intact, so each shot can be compared with the next. */
export class GapDemo {
  readonly stats = new AimStats();
  readonly board: Board;
  bottomWidth: 9 | 10 = 10;
  gap: Point = { x: 1, y: H - 2 };
  hand = 0;
  angle = 90 * DIR_PREC;
  rumless = false;
  warning = false;
  offset = 0;
  angles: number[][] = [[], []];
  routes: GapRoute[] = [];
  flight: GapFlight | null = null;
  landed: Shot | null = null;
  autoAt: number | null = null;
  advanceAt: number | null = null;
  mouse: Point | null = null;
  shotMouse: Point | null = null;
  result: 'hit' | 'miss' | null = null;
  randomOrder = false;
  replayMisses = true;
  private randomTests: GapTest[] = [];
  private randomKey = '';
  private randomHistory: GapTest[] = [];
  private randomCursor = 0;
  private review = new GapReview();
  private missedTests = new Set<string>();
  readonly piece = ball(0);

  constructor() {
    const rng = new Random(1);
    this.board = new Board(rng, rng, [rng, rng], { startRows: 0 });
    this.rebuild();
  }

  rebuild(): void {
    this.stats.suspend();
    this.missedTests.clear();
    this.flight = this.landed = null;
    this.autoAt = null;
    this.advanceAt = null;
    this.board.topLarge = this.bottomWidth === 10 ? 1 : 0;
    this.gap = { x: Math.max(0, Math.min(this.board.width(this.gap.y) - 1, this.gap.x)), y: this.gap.y };
    this.board.cells.fill(EMPTY);
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < this.board.width(y); x++) {
      if (x !== this.gap.x || y !== this.gap.y) this.board.set({ x, y }, dark(ball((x + y) % 5)));
    }
    this.angles = this.board.origins.map((_, hand) => {
      const [lo, hi] = this.board.ranges[hand], works: number[] = [];
      for (let angle = lo; angle <= hi; angle++) if (this.hits(this.shot(hand, angle))) works.push(angle);
      return works;
    });
    this.chooseHand(this.hand);
  }

  chooseHand(hand: number): void {
    this.hand = hand;
    this.routes = [];
    for (const angle of this.angles[hand]) {
      const last = this.routes.at(-1);
      if (last && last.hi + 1 === angle) last.hi = angle;
      else this.routes.push({ lo: angle, hi: angle });
    }
    const widest = this.routes.reduce<GapRoute | null>((best, route) => !best || route.hi - route.lo > best.hi - best.lo ? route : best, null);
    this.setAngle(widest ? Math.floor((widest.lo + widest.hi) / 2) : 90 * DIR_PREC, false);
  }

  setAngle(angle: number, resetTiming = true): void {
    if (resetTiming) this.stats.suspend();
    const [lo, hi] = this.board.ranges[this.hand];
    this.angle = Math.max(lo, Math.min(hi, Math.round(angle)));
    this.flight = this.landed = null;
    this.autoAt = null;
    this.advanceAt = null;
    this.shotMouse = null;
    this.result = null;
  }

  get canFire(): boolean { return !this.flight && this.result === null; }

  retry(): void {
    if (this.result === 'miss') this.setAngle(this.angle);
  }

  setRandomOrder(on: boolean): void {
    this.randomOrder = on;
    this.randomKey = '';
  }

  setReplayMisses(on: boolean, now: number): void {
    this.replayMisses = on;
    if (this.result === 'miss') this.advanceAt = on ? null : now + GAP_HOLD_MS;
  }

  private testKey(test: GapTest = this): string {
    return `${this.rumless}:${test.bottomWidth}:${test.hand}:${test.gap.x}:${test.gap.y}`;
  }

  private finish(hit: boolean, now: number): void {
    this.result = hit ? 'hit' : 'miss';
    this.stats.land(hit);
    const key = this.testKey();
    this.review.record(key, hit, this.missedTests.has(key));
    if (!hit) this.missedTests.add(key);
    this.advanceAt = hit || !this.replayMisses ? now + GAP_HOLD_MS : null;
  }

  /** Mouse aiming never restarts a pending automatic shot or interrupts a landing. */
  aimAt(x: number, y: number): void {
    this.mouse = { x, y };
    this.aim(this.board.mouseDir(this.hand, x, y));
  }

  aim(angle: number): void {
    if (!this.canFire) return;
    const [lo, hi] = this.board.ranges[this.hand];
    this.angle = Math.max(lo, Math.min(hi, Math.round(angle)));
  }

  playableAngles(hand = this.hand): number[] {
    if (!this.rumless) return this.angles[hand];
    const [lo, hi] = this.board.ranges[hand], good = new Set(this.angles[hand]);
    return this.angles[hand].filter(aim => Array.from({ length: 11 }, (_, i) => Math.max(lo, Math.min(hi, aim + i - 5))).every(a => good.has(a)));
  }

  /** Walk every reachable bottom-row shot, both hands, then the other row parity. */
  nextShot(by = 1): void {
    if (this.randomOrder) {
      const key = String(this.rumless);
      if (this.randomKey !== key) {
        const candidate = new GapDemo(), seen = new Set<string>();
        candidate.rumless = this.rumless;
        this.randomTests = [];
        for (let i = 0; i < 40; i++) {
          const id = `${candidate.bottomWidth}:${candidate.hand}:${candidate.gap.x}`;
          if (seen.has(id)) break;
          seen.add(id);
          if (candidate.playableAngles().length) this.randomTests.push({ bottomWidth: candidate.bottomWidth, hand: candidate.hand, gap: { ...candidate.gap } });
          candidate.nextShot();
        }
        this.randomKey = key;
        this.randomHistory = [];
      }
      if (!this.randomHistory.length || this.testKey(this.randomHistory[this.randomCursor]) !== this.testKey()) {
        this.randomHistory = [{ bottomWidth: this.bottomWidth, hand: this.hand, gap: { ...this.gap } }];
        this.randomCursor = 0;
      }
      if (by < 0) this.randomCursor = Math.max(0, this.randomCursor - 1);
      else if (this.randomCursor < this.randomHistory.length - 1) this.randomCursor++;
      else {
        const next = this.review.next(this.randomTests.map(test => this.testKey(test)), this.testKey());
        const test = this.randomTests.find(test => this.testKey(test) === next);
        if (test) { this.randomHistory.push(test); this.randomCursor++; }
      }
      const test = this.randomHistory[this.randomCursor];
      if (test) {
        this.bottomWidth = test.bottomWidth; this.hand = test.hand;
        this.selectGap(test.gap);
      }
      return;
    }
    let x = this.gap.x, hand = this.hand, width = this.bottomWidth;
    for (let i = 0; i < 40; i++) {
      x += by;
      if (x >= width) { x = 0; hand++; }
      if (x < 0) { x = width - 1; hand--; }
      if (hand > 1) { hand = 0; width = width === 9 ? 10 : 9; x = 0; }
      if (hand < 0) { hand = 1; width = width === 9 ? 10 : 9; x = width - 1; }
      this.bottomWidth = width;
      this.hand = hand;
      this.selectGap({ x, y: H - 2 });
      if (this.playableAngles(hand).length) return;
    }
  }

  selectGap(gap: Point): void {
    if (gap.y < 0 || gap.y >= H - 1) return;
    this.gap = { x: gap.x, y: gap.y };
    this.rebuild();
  }

  stepGap(by: number): void {
    const width = this.board.width(this.gap.y);
    this.selectGap({ x: (this.gap.x + by + width) % width, y: this.gap.y });
  }

  shot(hand = this.hand, angle = this.actualAngle): Shot | null {
    return this.board.shoot(this.board.path(hand, angle));
  }

  get actualAngle(): number {
    const [lo, hi] = this.board.ranges[this.hand];
    return Math.max(lo, Math.min(hi, this.angle + (this.rumless ? this.offset : 0)));
  }

  hits(shot: Shot | null): boolean {
    return !!shot && shot.rest.x === this.gap.x && shot.rest.y === this.gap.y;
  }

  get outcomes(): number {
    if (!this.rumless) return this.hits(this.shot()) ? 1 : 0;
    const [lo, hi] = this.board.ranges[this.hand], good = new Set(this.angles[this.hand]);
    return Array.from({ length: 11 }, (_, i) => Math.max(lo, Math.min(hi, this.angle + i - 5))).filter(a => good.has(a)).length;
  }

  fire(now: number): void {
    if (!this.canFire) return;
    this.stats.fire(now);
    this.shotMouse = this.mouse ? { ...this.mouse } : null;
    this.autoAt = null;
    this.advanceAt = null;
    this.landed = null;
    const shot = this.shot();
    if (!shot) { this.flight = null; this.finish(false, now); return; }
    let end = now;
    const times = shot.flight.slice(1).map((p, i) => (end += Math.hypot(p.x - shot.flight[i].x, p.y - shot.flight[i].y) / FLIGHT_SPEED));
    this.flight = { shot, start: now, end, times, angle: this.actualAngle };
  }

  setTimed(on: boolean, now: number): void {
    this.warning = on;
    this.autoAt = on && this.canFire ? now + GAP_FIRE_MS : null;
    if (this.canFire) this.stats.ready(now);
  }

  update(now: number): void {
    if (this.canFire) this.stats.ready(now);
    if (this.autoAt !== null && now >= this.autoAt) this.fire(this.autoAt);
    if (this.flight && now >= this.flight.end) {
      this.landed = this.flight.shot;
      this.finish(this.hits(this.landed), this.flight.end);
      this.flight = null;
    }
    if (this.advanceAt !== null && now >= this.advanceAt) this.nextShot();
    if (this.canFire) this.stats.ready(now);
    if (this.warning && this.canFire && this.autoAt === null) this.autoAt = now + GAP_FIRE_MS;
  }

  position(now: number): Point | null {
    const flight = this.flight;
    if (!flight) return null;
    let start = flight.start;
    for (let i = 1; i < flight.shot.flight.length; i++) {
      const end = flight.times[i - 1];
      if (now <= end) {
        const t = Math.max(0, Math.min(1, (now - start) / (end - start)));
        const a = flight.shot.flight[i - 1], b = flight.shot.flight[i];
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
      start = end;
    }
    return null;
  }
}
