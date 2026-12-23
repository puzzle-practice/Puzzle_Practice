import { describe, expect, it } from 'vitest';
import { BARON_DEFAULTS, BARON_MS, BARON_PRESETS, BARON_SHOT_MS, BaronSurvival, validBaronSettings, type BaronSettings } from './baron';
import { BARON_TYPE } from './gloves';
import type { Shaft } from './board';
import { DEFAULT_STYLE } from './npc';
import type { MatchSettings } from './match';
import { colourOf, EMPTY, FURBALL, isBall, isCharged, isDark } from './pieces';

const base: MatchSettings = {
  enemyRoster: [{ kind: 'Brigand', skill: 50, bludgeon: null }], allyRoster: [], ai: { ...DEFAULT_STYLE },
  rules: { timeBonus: true, suppression: true, dropOffToAttackers: true, defence: true, defenceSquares: 90, side: 'random' },
  damageLevel: 0, werewolf: false, oneFisted: true, rumless: true, startRows: 12, bludgeon: [127, 0],
};
const make = (settings: Partial<BaronSettings> = {}, seed = 123, start = 0) => new BaronSurvival(base, { ...BARON_DEFAULTS, ...settings }, seed, start);

function collect(game: BaronSurvival): Array<{ strike: Shaft; at: number }> {
  const attacks: Array<{ strike: Shaft; at: number }> = [];
  game.match.player.sandbox.shotTimer = false;
  if (game.match.fighters[1]) {
    game.match.brains[1] = null;
    game.match.fighters[1].sandbox.shotTimer = false;
  }
  game.match.player.receive = (strike, at) => { attacks.push({ strike, at: at! }); };
  return attacks;
}

describe('Baron survival', () => {
  it('provides six distinct, valid presets and rejects malformed saved settings', () => {
    expect(BARON_PRESETS).toHaveLength(6);
    expect(BARON_PRESETS.map(p => p.name)).toEqual(['Fight 1', 'Fight 2', 'Fight 3', 'Fight 4', 'Fight 5', 'Fight 6']);
    expect(new Set(BARON_PRESETS.map(p => JSON.stringify(p.settings))).size).toBe(6);
    expect(BARON_PRESETS.every(p => validBaronSettings(p.settings))).toBe(true);
    for (const bad of [null, {}, { ...BARON_DEFAULTS, punchSeconds: 0 }, { ...BARON_DEFAULTS, damage: NaN },
      { ...BARON_DEFAULTS, bruises: 51 }, { ...BARON_DEFAULTS, sprinkleVariance: -1 }]) expect(validBaronSettings(bad)).toBe(false);
  });

  it('starts the six fights with exactly 3, 4, 5, 6, 8 and 10 damage rows for every seed', () => {
    for (const seed of [1, 42, 123, 456]) {
      expect(BARON_PRESETS.map(p => new BaronSurvival(base, p.settings, seed, 0).match.player.board.damage))
        .toEqual([3, 4, 5, 6, 8, 10]);
    }
  });

  it('forces furballs, two fists, three starting rows and the incoming Baron glove without altering Fight preferences', () => {
    const before = structuredClone(base);
    const game = make({ damage: 36, damageVariance: 0 });
    const m = game.match;
    expect(m.player.board.werewolf).toBe(true);
    expect(m.player.fists).toBe(2);
    expect(m.player.rumless).toBe(false);
    expect(m.player.board.damage).toBe(6);
    expect(m.settings.startRows).toBe(3);
    expect(m.fighters).toHaveLength(2);
    expect(m.fighters[1].board.damage).toBe(0);
    expect(m.names[1]).toBe('Baron');
    expect(m.gloves[1].type).toBe(BARON_TYPE);
    expect(base).toEqual(before);
  });

  it('queues independent punch and sprinkle intervals, and rolls the selected bruise share', () => {
    const game = make({ punchSeconds: 5, punchVariance: 0, sprinkleSeconds: 7, sprinkleVariance: 0, bruises: 50, bruiseVariance: 0 });
    const attacks = collect(game);
    game.update(21_000);
    expect(attacks.map(a => [a.at, a.strike.height ? 'punch' : 'sprinkle'])).toEqual([
      [7500, 'punch'], [10500, 'sprinkle'], [14687.5, 'punch'], [20387.5, 'sprinkle'],
    ]);
    const punch = attacks[0].strike;
    expect(punch.blacks).toBe(12);
    expect([punch.width, punch.height]).toEqual([6, 4]);
    expect(attacks[1].strike.count).toBe(9);
  });

  it('lands the Baron pattern with bruises and furballs on the real board', () => {
    const game = make({ damage: 0, damageVariance: 0, punchSeconds: 1, punchVariance: 0,
      sprinkleSeconds: 90, sprinkleVariance: 0, bruises: 50, bruiseVariance: 0 });
    game.update(1500);
    const strike = game.match.player.incoming[0];
    expect(strike.from).toBe(1);
    const board = game.match.player.board.clone();
    board.cells.fill(EMPTY);
    board.punch(strike, game.match.gloves[strike.from]);
    expect(board.cells.filter(isDark)).toHaveLength(12);
    expect(board.cells.some(p => isBall(p) && colourOf(p) === FURBALL)).toBe(true);
  });

  it('reproduces damage, timing and bruises from the seed and bounds every variance', () => {
    const settings = { damage: 95, damageVariance: 100, punchSeconds: 2, punchVariance: 90,
      sprinkleSeconds: 80, sprinkleVariance: 90, bruises: 45, bruiseVariance: 50 };
    const a = make(settings), b = make(settings), c = make(settings, 456);
    const first = collect(a), second = collect(b), third = collect(c);
    a.update(BARON_MS); b.update(BARON_MS); c.update(BARON_MS);
    expect(a.damage).toBe(b.damage);
    expect(first).toEqual(second);
    expect(first).not.toEqual(third);
    expect(a.damage).toBeGreaterThanOrEqual(0);
    expect(a.damage).toBeLessThanOrEqual(100);
    for (const kind of [true, false]) {
      let last = 0;
      for (const { at, strike } of first.filter(a => !!a.strike.height === kind)) {
        expect(at - last).toBeGreaterThanOrEqual(1000);
        expect(at - last).toBeLessThanOrEqual(90_000);
        expect(strike.blacks).toBeGreaterThanOrEqual(0);
        expect(strike.blacks).toBeLessThanOrEqual(12);
        last = at;
      }
    }
  });

  it('wins exactly at 90 seconds, caps late updates and freezes the clock and attacks', () => {
    const game = make({ punchSeconds: 30, punchVariance: 0, sprinkleSeconds: 30, sprinkleVariance: 0 }, 123, 4000);
    const attacks = collect(game);
    game.update(93_999);
    expect(game.result).toBeNull();
    expect(game.remaining(93_999)).toBe(1);
    game.update(120_000);
    expect(game.result).toBe('Survived');
    expect(game.endedAt).toBe(94_000);
    expect(game.match.result).toBe('won');
    expect(game.match.player.canFire).toBe(false);
    expect(game.remaining(200_000)).toBe(0);
    expect(attacks.map(a => a.at)).toEqual([49_000, 49_000, 82_750, 82_750]);
    game.update(200_000);
    expect(attacks).toHaveLength(4);
  });

  it('loses on knockout and keeps manual stops separate from success', () => {
    const game = make();
    game.match.player.knockOut(5000);
    game.update(5000);
    expect(game.result).toBe('Knocked out');
    expect(game.match.result).toBe('lost');
    expect(game.remaining(100_000)).toBe(85_000);
    const stopped = make();
    stopped.finish('Stopped', 12_000);
    stopped.update(100_000);
    expect(stopped.result).toBe('Stopped');
    expect(stopped.match.result).toBeNull();
    expect(stopped.remaining(100_000)).toBe(78_000);
  });

  it('ends an overwhelmed board through normal shots and incoming strike animations', () => {
    const game = make({ damage: 100, damageVariance: 0, punchSeconds: 1, punchVariance: 0,
      sprinkleSeconds: 1, sprinkleVariance: 0, bruises: 50, bruiseVariance: 0 });
    for (let now = 0; now <= BARON_MS && !game.result; now += 20) game.update(now);
    expect(game.result).toBe('Knocked out');
    expect(game.endedAt).toBeLessThan(BARON_MS);
    expect(game.match.player.stats.received).toBeGreaterThan(0);
    const stats = { ...game.match.player.stats };
    game.update(BARON_MS * 2);
    expect(game.match.player.stats).toEqual(stats);
  });

  it.each(BARON_PRESETS)('$name ramps both attack streams throughout the fight', ({ settings }) => {
    const game = make({ ...settings, punchVariance: 0, sprinkleVariance: 0 });
    const attacks = collect(game);
    game.update(BARON_MS);
    for (const punch of [true, false]) {
      const times = attacks.filter(a => !!a.strike.height === punch).map(a => a.at);
      expect(times.length).toBeGreaterThan(2);
      let previous = times[0];
      for (let i = 1; i < times.length; i++) {
        const gap = times[i] - times[i - 1];
        expect(gap).toBeLessThan(previous);
        previous = gap;
      }
    }
  });

  it('makes Fight 6 less frequent and less bruised than the original hardest preset', () => {
    const game = make({ ...BARON_PRESETS[5].settings, punchVariance: 0, sprinkleVariance: 0, bruiseVariance: 0 });
    const attacks = collect(game);
    game.update(BARON_MS);
    expect(attacks.filter(a => a.strike.height)).toHaveLength(10);
    expect(attacks.filter(a => !a.strike.height)).toHaveLength(7);
    expect(attacks.filter(a => a.strike.height).every(a => a.strike.blacks < Math.round(24 * 0.45))).toBe(true);
  });

  it('warns after one second and automatically shoots at two seconds', () => {
    const game = make({ punchSeconds: 90, punchVariance: 0, sprinkleSeconds: 90, sprinkleVariance: 0 }, 123, 4000);
    const f = game.match.player;
    expect(f.shotLimit).toBe(BARON_SHOT_MS);
    game.update(4999);
    expect(f.warned).toBe(false);
    game.update(5000);
    expect(f.warned).toBe(true);
    game.update(5999);
    expect(f.flight).toBeNull();
    game.update(6000);
    expect(f.flight?.start).toBe(6000);
  });

  it('does not turn a short hold into a charged shot when a frame arrives past the two-second limit', () => {
    const game = make({ damage: 0, damageVariance: 0, punchSeconds: 90, punchVariance: 0, sprinkleSeconds: 90, sprinkleVariance: 0 });
    const f = game.match.player;
    f.press(0, 1500);
    game.update(2500);
    expect(f.flight?.start).toBe(2000);
    expect(isCharged(f.flight!.piece)).toBe(false);
  });

  it('retains the original timing and five-second shots for legacy Baron replays', () => {
    const game = new BaronSurvival(base, { ...BARON_DEFAULTS, punchSeconds: 5, punchVariance: 0, sprinkleSeconds: 7, sprinkleVariance: 0 }, 123, 0, {}, 1);
    expect(game.match.player.shotLimit).toBe(5000);
    expect(game.match.player.warnAfterMs).toBe(4000);
    const attacks = collect(game);
    game.update(14_000);
    expect(attacks.map(a => a.at)).toEqual([5000, 7000, 10000, 14000]);
  });

  it('keeps the Baron clearing a real board without generating attacks beyond the scheduled pressure', () => {
    const game = make({ damage: 0, damageVariance: 0, punchSeconds: 90, punchVariance: 0, sprinkleSeconds: 90, sprinkleVariance: 0 });
    const m = game.match;
    m.player.sandbox.shotTimer = false;
    for (let now = 0; now <= BARON_MS; now += 20) game.update(now);
    expect(m.fighters[1].stats.shots).toBeGreaterThan(5);
    expect(m.fighters[1].stats.popped).toBeGreaterThan(0);
    expect(m.player.incoming).toHaveLength(0);
    expect(m.player.picked).toHaveLength(0);
    expect(m.player.stats.received).toBe(0);
    expect(m.targets).toEqual([1, 0]);
    expect(m.fighters[1].out).toBe(false);
    expect(game.result).toBe('Survived');
  });

  it('sends player clears to the Baron and allows a knockout victory before 90 seconds', () => {
    const game = make({ damage: 0, damageVariance: 0, punchSeconds: 90, punchVariance: 0, sprinkleSeconds: 90, sprinkleVariance: 0 });
    const m = game.match;
    m.player.sandbox.shotTimer = false;
    // Several large clears can overwhelm even the Baron's fast board.
    for (let i = 0; i < 12; i++) {
      (m as unknown as { send(from: number, sent: object, at: number): void }).send(0,
        { width: 9, height: 8, count: 0, popped: 72, dropped: 0, groups: 9 }, 0);
    }
    expect(m.fighters[1].incoming).toHaveLength(12);
    for (let now = 0; now <= BARON_MS && !game.result; now += 20) game.update(now);
    expect(m.fighters[1].stats.received).toBeGreaterThan(0);
    expect(m.fighters[1].out).toBe(true);
    expect(game.result).toBe('Baron defeated');
    expect(m.result).toBe('won');
    expect(game.endedAt).toBeLessThan(BARON_MS);
    expect(m.player.halted).toBe(true);
    expect(m.fighters[1].halted).toBe(true);
  });

  it('keeps the single-board rules when replaying version 2 fights', () => {
    const game = new BaronSurvival(base, BARON_DEFAULTS, 123, 0, {}, 2);
    expect(game.match.fighters).toHaveLength(1);
    expect(game.match.player.shotLimit).toBe(2000);
    expect(game.nextPunch).toBeGreaterThan(0);
  });
});
