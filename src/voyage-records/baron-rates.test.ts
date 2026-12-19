import { describe, expect, it } from 'vitest';
import { arrivals, type ChatEvent } from './chat';
import { BARON_CHALLENGE, baronRates, parseBaronBouts, sortBaronRates } from './baron-rates';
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
    expect(rates.find(rate => rate.pirate === 'Aster')).toEqual({ pirate: 'Aster', bouts: 2, won: 1, survived: 0, lost: 1, rate: 0.5 });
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
