import { drawImage } from '../../core/artwork';
import type { Images } from '../../core/assets';
import { H, W } from './logic';
import { moonCharge, type Moon, type MoonBlast } from './werewolf';

const CELL = 45;
const SIZE = 180;
interface Seen { moon: Moon; born: number; phaseAt: number; chargeAt: number }
interface Effect { moon: Moon; blast: MoonBlast | null; start: number }

export class HaulMoonView {
  private readonly seen = new Map<number, Seen>();
  private effects: Effect[] = [];
  private readonly white: HTMLCanvasElement;

  constructor(private readonly images: Images) {
    this.white = document.createElement('canvas');
    this.white.width = this.white.height = CELL;
    const ctx = this.white.getContext('2d')!;
    drawImage(ctx, images.get('piece0'), 0, 0, CELL, CELL, 0, 0, CELL, CELL);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, CELL, CELL);
  }

  reset(): void { this.seen.clear(); this.effects = []; }
  fire(moon: Moon, blast: MoonBlast, now: number): void {
    this.seen.delete(moon.id);
    this.effects.push({ moon: { ...moon }, blast, start: now });
  }

  draw(ctx: CanvasRenderingContext2D, moons: readonly Moon[], now: number): void {
    const frame = (name: string, n: number, moon: Moon, alpha = 1) => {
      ctx.globalAlpha = alpha;
      drawImage(ctx, this.images.get(name), n * SIZE, 0, SIZE, SIZE,
        (moon.x - 1) * CELL, (H - moon.y - 3) * CELL, SIZE, SIZE);
      ctx.globalAlpha = 1;
    };
    const phase = (m: Moon) => Math.max(0, Math.min(3, 4 - m.phase));
    const pulse = (age: number) => 1 - 0.4 * Math.max(0, Math.min(1, (age - 250) / 250));
    for (const [id, seen] of this.seen) if (!moons.some((m) => m.id === id)) {
      this.effects.push({ moon: seen.moon, blast: null, start: now });
      this.seen.delete(id);
    }
    for (const moon of moons) {
      let seen = this.seen.get(moon.id);
      if (!seen) { seen = { moon: { ...moon }, born: now, phaseAt: now + 500, chargeAt: now }; this.seen.set(moon.id, seen); }
      if (seen.moon.phase !== moon.phase) seen.phaseAt = now;
      if (moonCharge(seen.moon) !== moonCharge(moon)) seen.chargeAt = now;
      seen.moon = { ...moon };
      const age = now - seen.born;
      if (age < 500) frame('moon_appear', Math.min(5, Math.floor(age * 6 / 500)), moon);
      else {
        frame('moon_phase', phase(moon), moon, pulse(now - seen.phaseAt));
        const charge = moonCharge(moon);
        if (charge) frame('moon_counter', Math.min(3, charge) - 1, moon, pulse(Math.min(now - seen.phaseAt, now - seen.chargeAt)));
      }
    }
    this.effects = this.effects.filter((effect) => {
      const age = now - effect.start, blast = effect.blast;
      if (!blast) {
        if (age >= 400) return false;
        frame('moon_phase', phase(effect.moon), effect.moon, 0.6 * (1 - age / 400));
        return true;
      }
      const lastHit = Math.max(1, ...blast.cells.values());
      if (age >= 350 + Math.max(500, (lastHit - 1) * 40 + 370)) return false;
      if (age < 350) {
        frame('moon_phase', phase(effect.moon), effect.moon, 0.6);
        frame('moon_counter', 2, effect.moon);
        return true;
      }
      const t = age - 350, travel = (lastHit - 1) * 40;
      if (t < 500) frame('moon_clear', Math.min(6, Math.floor(t * 7 / 500)), effect.moon);
      if (t <= travel) frame('moon_counter', 2, effect.moon);
      const alpha = t <= travel ? 1 : Math.max(0, 1 - (t - travel) / 300);
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const ray of blast.rays) {
        ctx.beginPath(); ctx.moveTo(ray[0] * CELL / 2, H * CELL - ray[1] * CELL / 2);
        let remaining = 1 + t / 40;
        for (let i = 2; i + 1 < ray.length && remaining > 0; i += 2) {
          const dx = ray[i] - ray[i - 2], dy = ray[i + 1] - ray[i - 1];
          const length = Math.max(Math.abs(dx), Math.abs(dy)) / 2;
          const fraction = Math.min(1, remaining / length);
          ctx.lineTo((ray[i - 2] + dx * fraction) * CELL / 2, H * CELL - (ray[i - 1] + dy * fraction) * CELL / 2);
          remaining -= length;
        }
        ctx.strokeStyle = `rgba(150,215,255,${90 / 255 * alpha})`; ctx.lineWidth = CELL * 0.4; ctx.stroke();
        ctx.strokeStyle = `rgba(240,250,255,${230 / 255 * alpha})`; ctx.lineWidth = CELL * 0.12; ctx.stroke();
      }
      for (const [key, distance] of blast.cells) {
        const hitAge = age - 350 - (distance - 1) * 40;
        if (hitAge < 0 || hitAge >= 370) continue;
        const x = Math.floor(key / 100), y = key % 100;
        if (x < 0 || x >= W) continue;
        ctx.globalAlpha = hitAge <= 120 ? 1 : 1 - (hitAge - 120) / 250;
        drawImage(ctx, this.white, x * CELL, (H - 1 - y) * CELL);
      }
      ctx.restore();
      return true;
    });
  }
}
