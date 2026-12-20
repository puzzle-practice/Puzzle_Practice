import { describe, expect, it } from 'vitest';
import { arrivals, type ChatEvent } from './chat';
import { BARON_CHALLENGE, baronRates, baronPhaseTotals, baronRateValue, parseBaronBouts, sortBaronRates } from './baron-rates';
import { deathRates } from './death-rates';
import { parseExpeditionLog } from './records';
import { debugLog } from './debug-log';

const events = (...messages: string[]): ChatEvent[] => messages.map(message => ({ message, at: null }));
const call = (name: string) => `Grizzled Baron says, "${name}! Step up an' face me!"`;
const rally = "Grizzled Baron says, \"Grrr! A lucky blow, nothin' more! Send me yer next champion!\"";
const tired = "Bah! I tire o' this one. Who's next?";
const end = 'The Grizzled Baron sends ye on yer way. Every chest be yers!';

describe('Baron phases', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 12])('starts a crew of %i at max(1, 7 - crew size)', size => {
    const bouts = parseBaronBouts(events(BARON_CHALLENGE, ...Array.from({ length: Math.min(size, 6) }, (_, i) => [call(`Pirate${i}`), tired]).flat()), size);
    expect(bouts.map(bout => bout.phase)).toEqual(Array.from({ length: Math.min(size, 6) }, (_, i) => Math.max(1, 7 - size) + i));
    expect(bouts.at(-1)?.phase).toBe(6);
  });

  it('keeps defeats, full bouts and losses separate without counting outcomes twice', () => {
    expect(parseBaronBouts(events(BARON_CHALLENGE,
      call('Aster'), 'Game over. Winner: Aster.', rally,
      call('Birch'), 'Game over. Winner: Grizzled Baron.', tired,
      call('Cedar'), 'Game over. Winner: Grizzled Baron.', 'The Grizzled Baron has beaten Cedar!', end,
    ), 4)).toEqual([
      { pirate: 'Aster', phase: 3, result: 'Won' },
      { pirate: 'Birch', phase: 4, result: 'Survived' },
      { pirate: 'Cedar', phase: 5, result: 'Lost' },
    ]);
  });

  it('leaves missing outcomes unresolved and does not invent phase seven', () => {
    const bouts = parseBaronBouts(events(BARON_CHALLENGE, call('Aster'), call('Birch'), tired, call('Cedar'), tired), 2);
    expect(bouts).toEqual([{ pirate: 'Aster', phase: 5, result: null }, { pirate: 'Birch', phase: 6, result: 'Survived' }]);
    expect(parseBaronBouts(events(call('Aster'), tired), 6)).toEqual([]);
  });
});

function voyage() {
  const messages = [arrivals.woodhallow,
    "We've reached their lair! Almost done!", 'Get ready!',
    'Game over. Winners: Aster, Birch, Cedar, Dahlia.', "4 o' 4 still standin'! Plunder the lair!",
    'The lair be plundered! The night be yers!', BARON_CHALLENGE,
    call('Aster'), rally, call('Birch'), tired,
    call('Cedar'), 'The Grizzled Baron has beaten Cedar!', end,
    'Ye have taken aboard 10 dire chests!', 'The booty has been divided!',
  ];
  // Each bout lasts several minutes: keep reading beyond the ordinary two-minute end window.
  return parseExpeditionLog(['====== 2026/12/19 ======', ...messages.map((message, i) => {
    const seconds = i * 10 + (i >= 9 ? 180 : 0) + (i >= 11 ? 180 : 0);
    return `[20:${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}] ${message}`;
  })].join('\n'))[0];
}

describe('Baron rates in voyage logs', () => {
  it('reads bouts through payout without changing pack frays, loot, crew or result', () => {
    const run = voyage();
    expect(run).toMatchObject({ crewSize: 4, result: 'Won', loot: [10, 0, 0], fraysWon: 6 });
    expect(run.frays).toHaveLength(1);
    expect(run.baronBouts?.map(bout => bout.phase)).toEqual([3, 4, 5]);
    expect(run.source?.text).toContain(end);
    expect(deathRates([run], 'woodhallow').map(rate => rate.frays)).toEqual([1, 1, 1, 1]);
  });

  it('counts completed bouts for the champion only, combines name casing and filters phases', () => {
    const run = voyage();
    run.baronBouts!.push({ pirate: 'aster', phase: 6, result: 'Lost' }, { pirate: 'Dahlia', phase: 6, result: null });
    const rates = baronRates([run]);
    expect(rates.find(rate => rate.pirate === 'Aster')).toMatchObject({ pirate: 'Aster', bouts: 2, won: 1, survived: 0, lost: 1, rate: 0.5 });
    expect(rates.find(rate => rate.pirate === 'Birch')?.rate).toBe(1);
    expect(rates.some(rate => rate.pirate === 'Dahlia')).toBe(false);
    expect(baronRates([run], 4).map(rate => rate.pirate)).toEqual(['Birch']);
    expect(sortBaronRates(rates, 'rate', true).map(rate => rate.pirate)).toEqual(['Birch', 'Aster', 'Cedar']);
    expect(sortBaronRates(rates, 'pirate', false).map(rate => rate.pirate)).toEqual(['Aster', 'Birch', 'Cedar']);
    expect(baronRates([{ ...run, expedition: 'vampireLairs' }])).toEqual([]);
  });

  it('retains Baron events in filtered exports so reloading preserves the rates', () => {
    const run = voyage();
    const filtered = debugLog(run.source!.text, 'woodhallow');
    expect(baronRates(parseExpeditionLog(filtered))).toEqual(baronRates([run]));
  });
});


describe('six full Baron bouts', () => {
  const crew = ['Aster', 'Birch', 'Cedar', 'Dahlia', 'Elm', 'Fern'];
  const fullNight = [
    arrivals.woodhallow,
    ...Array.from({ length: 6 }, (_, i) => [
      i === 5 ? "We've reached their lair! Almost done!" : 'Wolf-kin approach!',
      'Get ready!', `Game over. Winners: ${crew.join(', ')}.`,
      `6 o' 6 still standin'! ${i === 5 ? 'Plunder the lair!' : 'To yer stations!'}`,
    ]).flat(),
    `Grizzled Baron says, "${BARON_CHALLENGE}"`,
    // The first champion is not named in the log; the completed bout still occupies phase 1.
    tired,
    call('Aster'), tired, call('Birch'), tired,
    call('Cedar'), 'Game over. Winner: Cedar.', tired,
    call('Dahlia'), tired, call('Elm'),
    'Grizzled Baron says, "ARRROOOOOOOOOOOOO!"',
    "The Baron's howl shakes the island to its roots! Ye flee to the ship while ye still can.",
    "Trot back to yer vessel to lick yer wounds n' count yer wolfish winnings.",
    'Ye have taken aboard 675 wolf boxes!', 'Ye have taken aboard 358 lunar lockers!', 'Ye have taken aboard 227 dire chests!',
  ];

  it('retains the final voyage, infers the unique unnamed champion and counts the sixth-bout howl', () => {
    const text = ['====== 2026/12/19 ======', ...fullNight.map((message, i) => `[21:${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}] ${message}`)].join('\n');
    const runs = parseExpeditionLog(text);
    expect(runs).toHaveLength(1);
    const [run] = runs;
    expect(run).toMatchObject({ crewSize: 6, result: 'Won', fraysWon: 6, loot: [227, 358, 675] });
    expect(run.baronBouts).toEqual(['Fern', 'Aster', 'Birch', 'Cedar', 'Dahlia', 'Elm'].map((pirate, i) => ({ pirate, phase: i + 1, result: 'Survived' })));
    const rates = baronRates(runs);
    expect(rates).toHaveLength(6);
    expect(rates.every(rate => rate.bouts === 1 && rate.rate === 1)).toBe(true);
    expect(rates.find(rate => rate.pirate === 'Elm')?.phases[5]).toEqual({ bouts: 1, wins: 1, streak: 1, rate: 1 });
    expect(baronRates(parseExpeditionLog(debugLog(text, 'woodhallow')))).toEqual(rates);
  });

  it('does not guess an unnamed champion when several crew members remain', () => {
    expect(parseBaronBouts(events(BARON_CHALLENGE, tired, call('Aster'), tired), 7, [...crew, 'Gorse'])).toEqual([
      { pirate: null, phase: 1, result: 'Survived' },
      { pirate: 'Aster', phase: 2, result: 'Survived' },
    ]);
  });

  it('does not turn a lost sixth bout into a win on a later howl', () => {
    expect(parseBaronBouts(events(BARON_CHALLENGE, call('Aster'), 'The Grizzled Baron has beaten Aster!', 'ARRROOOOOOOOOOOOO!'), 1)[0].result).toBe('Lost');
  });

  it('shows percentages per phase, leaves unplayed phases blank and sorts missing values last', () => {
    const run = voyage();
    run.baronBouts!.push({ pirate: 'Aster', phase: 3, result: 'Lost' }, { pirate: 'Birch', phase: 3, result: 'Lost' });
    const rates = baronRates([run]);
    const aster = rates.find(rate => rate.pirate === 'Aster')!;
    expect(aster.phases[2]).toEqual({ bouts: 2, wins: 1, streak: 0, rate: 0.5 });
    expect(baronRateValue(aster, 'phase3')).toBe(0.5);
    expect(baronRateValue(aster, 'phase1')).toBeNull();
    expect(sortBaronRates(rates, 'phase3', true).map(rate => rate.pirate)).toEqual(['Aster', 'Birch', 'Cedar']);
    expect(sortBaronRates(rates, 'phase3', false).map(rate => rate.pirate)).toEqual(['Birch', 'Aster', 'Cedar']);
  });
});


describe('wins since last loss', () => {
  const run = (day: number, phase: number, result: 'Won' | 'Survived' | 'Lost' | null, pirate = 'Aster') => ({
    ...voyage(), startedAt: Date.UTC(2026, 11, day), baronBouts: [{ pirate, phase, result }],
  });
  const history = [run(1, 1, 'Won'), run(2, 2, 'Lost'), run(3, 1, 'Survived'), run(4, 2, 'Won'), run(5, 1, 'Won'), run(6, 2, null)];

  it('tracks chronological overall wins and independent phase streaks across input order and name casing', () => {
    const [rate] = baronRates([...history].reverse().map((voyage, i) => ({ ...voyage, baronBouts: voyage.baronBouts.map(bout => ({ ...bout, pirate: i % 2 ? 'aster' : 'Aster' })) })));
    expect(rate.streak).toBe(3);
    expect(rate.phases[0].streak).toBe(3);
    expect(rate.phases[1].streak).toBe(1);
    expect(baronRateValue(rate, 'phase1Streak')).toBe(3);
    expect(baronRateValue(rate, 'phase3Streak')).toBeNull();
    expect(baronRateValue(rate, 'streak')).toBe(3);
    expect(baronRates(history, 1)[0].streak).toBe(3);
    expect(baronRates(history, 2)[0].streak).toBe(1);
  });

  it('resets overall and only the lost phase, ignoring unresolved bouts', () => {
    const [rate] = baronRates([...history, run(7, 1, 'Lost'), run(8, 1, null)]);
    expect(rate.streak).toBe(0);
    expect(rate.phases[0].streak).toBe(0);
    expect(rate.phases[1].streak).toBe(1);
  });

  it('uses only the included date range and sorts streaks with unplayed phases last', () => {
    const rates = baronRates([...history.filter(voyage => voyage.startedAt >= Date.UTC(2026, 11, 4)), run(9, 1, 'Survived', 'Birch'), run(10, 2, 'Lost', 'Cedar')]);
    expect(rates.find(rate => rate.pirate === 'Aster')?.streak).toBe(2);
    expect(sortBaronRates(rates, 'streak', true).map(rate => rate.pirate)).toEqual(['Aster', 'Birch', 'Cedar']);
    expect(sortBaronRates(rates, 'phase1Streak', false).map(rate => rate.pirate)).toEqual(['Aster', 'Birch', 'Cedar']);
  });
});


describe('overall Baron wins by phase', () => {
  it('pools wins and losses across pirates without averaging their percentages', () => {
    const run = voyage();
    run.baronBouts!.push({ pirate: 'Aster', phase: 3, result: 'Lost' }, { pirate: 'Birch', phase: 3, result: 'Lost' });
    const totals = baronPhaseTotals([run]);
    expect(totals[2]).toEqual({ phase: 3, bouts: 3, wins: 1, lost: 2, unattributed: 0, rate: 1 / 3 });
    expect(totals[3]).toEqual({ phase: 4, bouts: 1, wins: 1, lost: 0, unattributed: 0, rate: 1 });
    expect(totals[4]).toEqual({ phase: 5, bouts: 1, wins: 0, lost: 1, unattributed: 0, rate: 0 });
    expect(totals[0]).toEqual({ phase: 1, bouts: 0, wins: 0, lost: 0, unattributed: 0, rate: null });
    expect(totals.reduce((sum, total) => sum + total.bouts, 0)).toBe(5);
  });

  it('keeps six empty phases and excludes unresolved bouts through the existing rates', () => {
    expect(baronPhaseTotals([])).toHaveLength(6);
    expect(baronPhaseTotals([]).every(total => total.rate === null && total.bouts === 0)).toBe(true);
    const run = voyage();
    run.baronBouts = [{ pirate: 'Aster', phase: 6, result: null }];
    expect(baronPhaseTotals([run])).toEqual(baronPhaseTotals([]));
  });
});


it('counts unnamed first-bout wins in overall totals without assigning them to a pirate', () => {
  const run = voyage();
  run.crewSize = 7;
  run.baronBouts = parseBaronBouts(events(BARON_CHALLENGE, tired, call('Aster'), 'The Grizzled Baron has beaten Aster!'), 7, ['Aster', 'Birch', 'Cedar', 'Dahlia', 'Elm', 'Fern', 'Gorse']);
  expect(run.baronBouts[0]).toEqual({ pirate: null, phase: 1, result: 'Survived' });
  expect(baronPhaseTotals([run])[0]).toEqual({ phase: 1, bouts: 1, wins: 1, lost: 0, unattributed: 1, rate: 1 });
  expect(baronRates([run])).toHaveLength(1);
  expect(baronRates([run])[0]).toMatchObject({ pirate: 'Aster', bouts: 1, lost: 1, rate: 0 });
});

it('counts unnamed losses and honors smaller crews without inventing a phase-one bout', () => {
  const run = voyage();
  run.baronBouts = parseBaronBouts(events(BARON_CHALLENGE, 'Game over. Winner: Grizzled Baron.'), 4);
  expect(baronPhaseTotals([run])[0].bouts).toBe(0);
  expect(baronPhaseTotals([run])[2]).toEqual({ phase: 3, bouts: 1, wins: 0, lost: 1, unattributed: 1, rate: 0 });
  expect(baronRates([run])).toEqual([]);
});
