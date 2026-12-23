import { Random } from '../../core/random';
import type { Shaft } from './board';
import { BARON_TYPE, Glove } from './gloves';
import { Match, type MatchEvents, type MatchSettings } from './match';

export const BARON_MS = 90_000;
export const BARON_SHOT_MS = 2000;

export interface BaronSettings {
  damage: number;
  damageVariance: number;
  punchSeconds: number;
  punchVariance: number;
  bruises: number;
  bruiseVariance: number;
  sprinkleSeconds: number;
  sprinkleVariance: number;
}

export const BARON_PRESETS: ReadonlyArray<{ name: string; settings: BaronSettings }> = [
  { name: 'Fight 1', settings: { damage: 18, damageVariance: 0, punchSeconds: 15, punchVariance: 2, bruises: 0, bruiseVariance: 0, sprinkleSeconds: 20, sprinkleVariance: 3 } },
  { name: 'Fight 2', settings: { damage: 24, damageVariance: 0, punchSeconds: 12, punchVariance: 2, bruises: 10, bruiseVariance: 5, sprinkleSeconds: 16, sprinkleVariance: 3 } },
  { name: 'Fight 3', settings: { damage: 30, damageVariance: 0, punchSeconds: 10, punchVariance: 3, bruises: 25, bruiseVariance: 10, sprinkleSeconds: 14, sprinkleVariance: 4 } },
  { name: 'Fight 4', settings: { damage: 36, damageVariance: 0, punchSeconds: 9, punchVariance: 2, bruises: 25, bruiseVariance: 10, sprinkleSeconds: 12, sprinkleVariance: 3 } },
  { name: 'Fight 5', settings: { damage: 48, damageVariance: 0, punchSeconds: 8.5, punchVariance: 2, bruises: 30, bruiseVariance: 10, sprinkleSeconds: 11, sprinkleVariance: 3 } },
  { name: 'Fight 6', settings: { damage: 60, damageVariance: 0, punchSeconds: 8, punchVariance: 2, bruises: 35, bruiseVariance: 5, sprinkleSeconds: 10, sprinkleVariance: 2 } },
];

export const BARON_DEFAULTS: BaronSettings = { ...BARON_PRESETS[1].settings };

export function validBaronSettings(value: unknown): value is BaronSettings {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return Object.keys(BARON_DEFAULTS).every(key => {
    const n = s[key];
    const interval = key === 'punchSeconds' || key === 'sprinkleSeconds';
    const max = key === 'damage' || key === 'damageVariance' ? 100 : key === 'bruises' || key === 'bruiseVariance' ? 50 : 90;
    return typeof n === 'number' && Number.isFinite(n) && n >= (interval ? 1 : 0) && n <= max;
  });
}

/** Uniform ± variation, clipped to the setting's playable range. */
function vary(rng: Random, mean: number, variance: number, min: number, max: number): number {
  const lo = Math.max(min, mean - variance);
  const hi = Math.min(max, mean + variance);
  return lo + rng.random() * (hi - lo);
}

/** Survive the Baron's timed attacks, or overwhelm his fast-clearing board. */
export class BaronSurvival {
  readonly match: Match;
  readonly settings: BaronSettings;
  readonly damage: number;
  result: 'Survived' | 'Baron defeated' | 'Knocked out' | 'Stopped' | null = null;
  endedAt: number | null = null;
  nextPunch: number;
  nextSprinkle: number;
  private readonly rng: Random;
  private id = 0;
  /** Absent on legacy replays, so their state fingerprints remain unchanged. */
  private readonly rulesVersion?: 2 | 3;

  constructor(base: MatchSettings, settings: BaronSettings, seed: number, readonly startedAt: number, private readonly events: MatchEvents = {}, version: 1 | 2 | 3 = 3) {
    this.rulesVersion = version === 1 ? undefined : version;
    this.settings = { ...settings };
    this.rng = new Random(seed ^ 0x4261726f);
    this.damage = Math.round(vary(this.rng, settings.damage, settings.damageVariance, 0, 100));
    const opponent = version >= 3;
    this.match = new Match({ ...base,
      enemyRoster: opponent ? [{ kind: 'Custom', skill: 100, bludgeon: BARON_TYPE }] : [], allyRoster: [], startRows: 3,
      ...(opponent ? {
        ai: { shotMs: 650, variation: 15, targetedSlowdown: 0, aimError: 0, sparks: true, bruiseChance: 0, bruiseShare: 0 },
        rules: { ...base.rules, timeBonus: true, suppression: false, dropOffToAttackers: false, defence: false, side: 'random' },
      } : {}),
      oneFisted: false, werewolf: true, rumless: false, damageLevel: this.damage,
    }, seed, startedAt, opponent ? { ...events, allowSend: from => from === 0 } : events,
    opponent ? index => index === 1 ? { damageLevel: 0 } : {} : undefined);
    if (opponent) this.match.names[1] = 'Baron';
    else this.match.gloves.push(new Glove(BARON_TYPE, 0));
    if (this.rulesVersion) this.match.player.shotLimitMs = BARON_SHOT_MS;
    this.nextPunch = startedAt + this.interval('punch', startedAt);
    this.nextSprinkle = startedAt + this.interval('sprinkle', startedAt);
  }

  private interval(kind: 'punch' | 'sprinkle', at: number): number {
    const progress = Math.max(0, Math.min(1, (at - this.startedAt) / BARON_MS));
    // Both attack streams build steadily: closing intervals are half the opening intervals.
    const scale = this.rulesVersion ? 1.5 - 0.75 * progress : 1;
    const seconds = vary(this.rng, this.settings[`${kind}Seconds`], this.settings[`${kind}Variance`], 1, 90);
    return 1000 * Math.max(1, Math.min(90, seconds * scale));
  }

  remaining(now: number): number {
    return Math.max(0, BARON_MS - ((this.endedAt ?? now) - this.startedAt));
  }

  update(now: number): void {
    if (this.result) return;
    const deadline = this.startedAt + BARON_MS;
    const until = Math.min(now, deadline);
    // Queue every due attack at its original time, including when a frame arrives late.
    while (Math.min(this.nextPunch, this.nextSprinkle) <= until && Math.min(this.nextPunch, this.nextSprinkle) < deadline) {
      const punch = this.nextPunch <= this.nextSprinkle;
      const at = punch ? this.nextPunch : this.nextSprinkle;
      this.match.update(at);
      if (this.checkOut(at)) return;
      const strike: Shaft = { from: 1, id: ++this.id, side: this.rng.integer(0, 1), next: 0,
        width: punch ? 6 : 0, height: punch ? 4 : 0, count: punch ? 0 : 9,
        blacks: punch ? Math.round(24 * vary(this.rng, this.settings.bruises, this.settings.bruiseVariance, 0, 50) / 100) : 0,
      };
      this.match.player.receive(strike, at);
      if (punch) this.nextPunch += this.interval('punch', at);
      else this.nextSprinkle += this.interval('sprinkle', at);
    }
    this.match.update(until);
    if (this.checkOut(until)) return;
    if (now >= deadline) this.finish('Survived', deadline);
  }

  private checkOut(now: number): boolean {
    if (this.match.player.out) {
      this.finish('Knocked out', this.match.endedAt || now);
      return true;
    }
    if (this.rulesVersion === 3 && this.match.fighters[1].out) {
      this.finish('Baron defeated', this.match.endedAt || now);
      return true;
    }
    return false;
  }

  finish(result: NonNullable<BaronSurvival['result']>, now: number): void {
    if (this.result) return;
    this.result = result;
    this.endedAt = now;
    this.match.endedAt = now;
    this.match.player.halted = true;
    if (this.rulesVersion === 3) this.match.fighters[1].halted = true;
    this.match.player.charging = -1;
    this.match.player.chargedHand = false;
    if ((result === 'Survived' || result === 'Baron defeated') && !this.match.result) {
      this.match.result = 'won';
      this.events.sound?.('game_over', 0, now);
    }
  }
}
