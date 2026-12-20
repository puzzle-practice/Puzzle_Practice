import { describe, expect, it } from 'vitest';
import { arrivals } from './chat';
import { deathRates, pirateDeathRatesByFray, pirateFrayDeathRateValue, sortPirateFrayDeathRates, deathRatesByFray, sortDeathRatesByFray, deathRateSummary, inDateRange, sortDeathRates, type DeathRate } from './death-rates';
import { parseExpeditionLog, type Run } from './records';

/** Lines at the given clock times (HH:MM:SS) on one log day. */
function timed(lines: [string, string][]): string {
  return ["====== 2026/11/1 ======", ...lines.map(([time, message]) => `[${time}] ${message}`)].join("\n");
}

const crew = ["Aster", "Birch", "Cedar", "Dahlia"];
const won = `Game over.  Winners: ${crew.join(", ")}.`;

function rateOf(rates: DeathRate[], pirate: string) {
  const rate = rates.find(entry => entry.pirate === pirate)!;
  return { voyages: rate.voyages, frays: rate.frays, died: rate.died };
}

describe("Woodhallow death rates", () => {
  const den = timed([
    ["20:00:00", arrivals.woodhallow],
    ["20:00:05", "Wolf-kin approach!"],
    ["20:00:10", "Get ready!"],
    ["20:01:00", "Aster is eliminated!"],
    ["20:03:00", won],
    ["20:03:01", "4 o' 4 still standin'! To yer stations!"],
    ["20:05:00", "Beware! More wolven approach!"],
    ["20:05:05", "Get ready!"],
    ["20:06:00", "Birch is eliminated!"],
    ["20:08:00", won],
    ["20:08:01", "3 o' 4 still standin'! To yer stations!"],
    ["20:10:00", "Wolf-kin approach!"],
    ["20:10:05", "Get ready!"],
    // Within two minutes (plus the five second countdown) of the fray starting.
    ["20:12:09", "Cedar is eliminated!"],
    ["20:13:00", "Aster is eliminated!"],
    ["20:13:01", "Birch is eliminated!"],
    ["20:13:02", "Dahlia is eliminated!"],
    ["20:13:03", "Game over.  Winner: Hunting Wolfe."],
    ["20:13:04", "The pack has overrun the crew! Ye flee back to the ship."],
  ]);

  it('keeps each pirate separate with personal percentages per fray', () => {
    const rates = pirateDeathRatesByFray(parseExpeditionLog(den), 'woodhallow');
    const cedar = rates.find(rate => rate.pirate === 'Cedar')!;
    expect(cedar.byFray[1]).toBeUndefined();
    expect(cedar.byFray[2]).toEqual({ frays: 1, died: 0, rate: 0 });
    expect(cedar.byFray[3]).toEqual({ frays: 1, died: 1, rate: 1 });
    expect(rates.find(rate => rate.pirate === 'Aster')?.byFray[3]).toBeUndefined();
    for (const rate of rates) {
      expect(Object.values(rate.byFray).reduce((sum, fray) => sum + fray.frays, 0)).toBe(rate.frays);
      expect(Object.values(rate.byFray).reduce((sum, fray) => sum + fray.died, 0)).toBe(rate.died);
    }
    expect(sortPirateFrayDeathRates(rates, 'fray3', true)[0].pirate).toBe('Cedar');
    expect(sortPirateFrayDeathRates(rates, 'pirate', false)[0].pirate).toBe('Aster');
  });

  it('groups the same counted deaths by fray, excluding the first and retaining early-loss deaths', () => {
    const runs = parseExpeditionLog(den);
    const rows = deathRatesByFray(runs, 'woodhallow');
    expect(rows).toEqual([
      { fray: 2, fights: 1, pirateFrays: 4, died: 1, rate: 0.25 },
      { fray: 3, fights: 1, pirateFrays: 1, died: 1, rate: 1 },
    ]);
    const summary = deathRateSummary(deathRates(runs, 'woodhallow'));
    expect(rows.reduce((sum, row) => sum + row.pirateFrays, 0)).toBe(summary.frays);
    expect(rows.reduce((sum, row) => sum + row.died, 0)).toBe(summary.died);
    expect(deathRatesByFray([{ ...runs[0], crewSize: 3 }], 'woodhallow')).toEqual([]);
    expect(deathRatesByFray([{ ...runs[0], crewSize: null }], 'woodhallow')).toEqual([]);
  });

  it("marks early deaths in a lost fray", () => {
    const [run] = parseExpeditionLog(den);
    expect(run.frays[2]).toMatchObject({ result: "Lost", earlyDeaths: ["Cedar"] });
  });

  it("leaves out the first fray, counts wins for everyone and losses only for early deaths", () => {
    const rates = deathRates(parseExpeditionLog(den), "woodhallow");
    expect(rateOf(rates, "Aster")).toEqual({ voyages: 1, frays: 1, died: 0 });
    expect(rateOf(rates, "Birch")).toEqual({ voyages: 1, frays: 1, died: 1 });
    expect(rateOf(rates, "Cedar")).toEqual({ voyages: 1, frays: 2, died: 1 });
    expect(rateOf(rates, "Dahlia")).toEqual({ voyages: 1, frays: 1, died: 0 });
  });

  it("only counts dens of four or more", () => {
    const [run] = parseExpeditionLog(den);
    expect(deathRates([{ ...run, crewSize: 3 }], "woodhallow")).toEqual([]);
    expect(deathRates([{ ...run, crewSize: null }], "woodhallow")).toEqual([]);
    expect(deathRates([run], "vampireLairs")).toEqual([]);
  });
});

describe("Vampire Lairs death rates", () => {
  const lair = timed([
    ["20:00:00", arrivals.vampireLairs],
    ["20:01:10", "Ageless Drac is eliminated!"],
    ["20:01:30", "Aster is eliminated!"],
    ["20:02:00", won],
    ["20:03:48", "Ye hear the sound of rustling in coffins."],
    ["20:05:00", "Stygian Orlok is eliminated!"],
    ["20:05:20", "Birch is eliminated!"],
    ["20:06:00", "Cedar is eliminated!"],
    // More than a minute after the fray's first elimination.
    ["20:06:30", "Aster is eliminated!"],
    ["20:06:40", "Dahlia is eliminated!"],
    ["20:06:41", "Game over.  Winners: Nocturnal Circe, Revenant Mina."],
  ]);

  it('includes the first fray and counts only early deaths from a lost fray', () => {
    expect(deathRatesByFray(parseExpeditionLog(lair), 'vampireLairs')).toEqual([
      { fray: 1, fights: 1, pirateFrays: 4, died: 1, rate: 0.25 },
      { fray: 2, fights: 1, pirateFrays: 2, died: 2, rate: 1 },
    ]);
  });

  it("times early deaths from a lost fray's first elimination", () => {
    const [run] = parseExpeditionLog(lair);
    expect(run.result).toBe("Lost");
    expect(run.frays.map(fray => fray.earlyDeaths)).toEqual([undefined, ["Birch", "Cedar"]]);
  });

  it("counts the first fray, and losses only for pirates who fell within a minute", () => {
    const rates = deathRates(parseExpeditionLog(lair), "vampireLairs");
    expect(rateOf(rates, "Aster")).toEqual({ voyages: 1, frays: 1, died: 1 });
    expect(rateOf(rates, "Birch")).toEqual({ voyages: 1, frays: 2, died: 1 });
    expect(rateOf(rates, "Cedar")).toEqual({ voyages: 1, frays: 2, died: 1 });
    expect(rateOf(rates, "Dahlia")).toEqual({ voyages: 1, frays: 1, died: 0 });
  });

  it("counts each won fray for the pirates who fought it", () => {
    const [run] = parseExpeditionLog(timed([
      ["20:00:00", arrivals.vampireLairs],
      ["20:02:00", won],
      ["20:03:48", "Ye hear the sound of rustling in coffins."],
      ["20:06:00", `Game over.  Winners: ${[...crew, "Elm"].join(", ")}.`],
      ["20:07:48", "Ye hear the sound of rustling in coffins."],
      ["20:08:00", "Ye have taken aboard 3 blood boxes!"],
      ["20:08:05", "The booty has been divided!"],
    ]));
    expect(run.frays[1].crew).toEqual([...crew, "Elm"]);
    const rates = deathRates([run], "vampireLairs");
    expect(rateOf(rates, "Aster")).toEqual({ voyages: 1, frays: 2, died: 0 });
    expect(rateOf(rates, "Elm")).toEqual({ voyages: 1, frays: 1, died: 0 });
  });
});

describe("sorting and dates", () => {
  const rates: DeathRate[] = [
    { pirate: "Birch", voyages: 2, frays: 10, died: 1, rate: 0.1 },
    { pirate: "Aster", voyages: 3, frays: 20, died: 2, rate: 0.1 },
    { pirate: "Cedar", voyages: 1, frays: 5, died: 5, rate: 1 },
  ];

  it("sorts by any column, ties falling back to most frays then name", () => {
    expect(sortDeathRates(rates, "rate", true).map(rate => rate.pirate)).toEqual(["Cedar", "Aster", "Birch"]);
    expect(sortDeathRates(rates, "rate", false).map(rate => rate.pirate)).toEqual(["Aster", "Birch", "Cedar"]);
    expect(sortDeathRates(rates, "pirate", false).map(rate => rate.pirate)).toEqual(["Aster", "Birch", "Cedar"]);
  });

  it("keeps voyages between two days, both included", () => {
    const on = (day: string) => ({ startedAt: Date.parse(`${day}T20:00:00Z`) }) as Run;
    expect(inDateRange(on("2026-11-01"), "2026-11-01", "2026-11-02")).toBe(true);
    expect(inDateRange(on("2026-11-03"), "2026-11-01", "2026-11-02")).toBe(false);
    expect(inDateRange(on("2026-11-03"), "2026-11-02", "")).toBe(true);
    expect(inDateRange({ startedAt: null } as Run, "", "")).toBe(true);
    expect(inDateRange({ startedAt: null } as Run, "2026-11-01", "")).toBe(false);
  });
});


describe('death rate averages', () => {
  const rates: DeathRate[] = [
    { pirate: 'Aster', voyages: 20, frays: 100, died: 10, rate: 0.1 },
    { pirate: 'Birch', voyages: 1, frays: 2, died: 2, rate: 1 },
  ];

  it('distinguishes pooled deaths per pirate-fray from the equally weighted pirate average', () => {
    const summary = deathRateSummary(rates);
    expect(summary).toMatchObject({ pirates: 2, frays: 102, died: 12 });
    expect(summary.overall).toBeCloseTo(12 / 102);
    expect(summary.perPirate).toBeCloseTo(0.55);
  });

  it('handles no counted frays and respects the supplied pirate cohort', () => {
    expect(deathRateSummary([])).toEqual({ pirates: 0, frays: 0, died: 0, overall: null, perPirate: null });
    expect(deathRateSummary([{ ...rates[0], frays: 0, died: 0, rate: 0 }])).toEqual(deathRateSummary([]));
    expect(deathRateSummary(rates.filter(rate => rate.frays >= 10))).toMatchObject({ pirates: 1, overall: 0.1, perPirate: 0.1 });
  });
});


describe('Cursed Isles death rates and breakdown', () => {
  const messages = [arrivals.cursedIsles, 'Aster is eliminated!',
    `Game over. Winners: ${crew.join(', ')}, Aster's Thrall, Axel Mean.`,
    'Ye have taken aboard 4 cursed chests!', 'Birch is eliminated!',
    `Game over. Winners: ${[...crew, 'Elm'].join(', ')}.`, 'Ye have taken aboard 2 cursed chests!',
    ...[...crew, 'Elm'].map(name => `${name} is eliminated!`),
    'Game over. Winner: Vicious Cultist.', 'The islanders reclaimed 5 cursed chests!',
    'Ye have taken aboard 1 cursed chest!', 'The booty has been divided!',
  ];
  const runs = parseExpeditionLog(timed(messages.map((message, i) => [`20:00:${String(i).padStart(2, '0')}`, message])));

  it("counts won fights only and keeps each fray's actual pirate crew, excluding NPCs and thralls", () => {
    expect(runs[0].frays[1].crew).toEqual([...crew, 'Elm']);
    const rates = deathRates(runs, 'cursedIsles');
    expect(rates.map(rate => rate.pirate).sort()).toEqual([...crew, 'Elm']);
    expect(rates.find(rate => rate.pirate === 'Aster')).toMatchObject({ frays: 2, died: 1, rate: 0.5 });
    expect(rates.find(rate => rate.pirate === 'Elm')).toMatchObject({ frays: 1, died: 0, rate: 0 });
    const byFray = deathRatesByFray(runs, 'cursedIsles');
    expect(byFray).toEqual([
      { fray: 1, fights: 1, pirateFrays: 4, died: 1, rate: 0.25 },
      { fray: 2, fights: 1, pirateFrays: 5, died: 1, rate: 0.2 },
    ]);
    const summary = deathRateSummary(rates);
    expect(summary.frays).toBe(byFray.reduce((sum, row) => sum + row.pirateFrays, 0));
    expect(summary.died).toBe(byFray.reduce((sum, row) => sum + row.died, 0));
  });

  it('keeps CI per-pirate fray rates separate and distinguishes no data from zero deaths', () => {
    function* voyages() { yield* runs; }
    const rates = pirateDeathRatesByFray(voyages(), 'cursedIsles');
    const elm = rates.find(rate => rate.pirate === 'Elm')!;
    expect(pirateFrayDeathRateValue(elm, 'fray1')).toBeNull();
    expect(pirateFrayDeathRateValue(elm, 'fray2')).toBe(0);
    expect(rates.find(rate => rate.pirate === 'Aster')?.byFray[1]).toEqual({ frays: 1, died: 1, rate: 1 });
    expect(rates.every(rate => rate.byFray[3] === undefined)).toBe(true);
    expect(sortPirateFrayDeathRates(rates, 'fray1', true).at(-1)?.pirate).toBe('Elm');
    expect(sortPirateFrayDeathRates(rates, 'fray1', false).at(-1)?.pirate).toBe('Elm');
    expect(sortPirateFrayDeathRates(rates, 'fray2', true)[0].pirate).toBe('Birch');
  });

  it('pools fights, honors the selected pirate cohort case-insensitively and sorts numeric columns', () => {
    expect(deathRatesByFray([...runs, ...runs], 'cursedIsles')[0]).toEqual({ fray: 1, fights: 2, pirateFrays: 8, died: 2, rate: 0.25 });
    expect(deathRatesByFray(runs, 'cursedIsles', new Set(['ASTER', 'Elm']))).toEqual([
      { fray: 1, fights: 1, pirateFrays: 1, died: 1, rate: 1 },
      { fray: 2, fights: 1, pirateFrays: 2, died: 0, rate: 0 },
    ]);
    expect(deathRatesByFray(runs, 'cursedIsles', new Set())).toEqual([]);
    expect(deathRatesByFray(runs, 'woodhallow')).toEqual([]);
    expect(sortDeathRatesByFray(deathRatesByFray(runs, 'cursedIsles'), 'pirateFrays', true).map(row => row.fray)).toEqual([2, 1]);
  });
});


it.each([1, 2, 3])('includes CI crews of %i in both pirate and fray death stats', size => {
  const players = crew.slice(0, size);
  const [run] = parseExpeditionLog(timed([
    ['20:00:00', arrivals.cursedIsles], ['20:00:01', 'Aster is eliminated!'],
    ['20:00:02', `Game over. Winners: ${players.join(', ')}.`],
    ['20:00:03', 'Ye have taken aboard 1 cursed chest!'], ['20:00:04', 'The booty has been divided!'],
  ]));
  expect(run.crewSize).toBe(size);
  expect(deathRates([run], 'cursedIsles')).toHaveLength(size);
  expect(deathRates([run], 'cursedIsles').find(rate => rate.pirate === 'Aster')).toMatchObject({ frays: 1, died: 1, rate: 1 });
  expect(deathRatesByFray([run], 'cursedIsles')).toEqual([{ fray: 1, fights: 1, pirateFrays: size, died: 1, rate: 1 / size }]);
  expect(deathRates([{ ...run, expedition: 'woodhallow' }], 'woodhallow')).toEqual([]);
  expect(deathRates([{ ...run, expedition: 'vampireLairs' }], 'vampireLairs')).toEqual([]);
});
