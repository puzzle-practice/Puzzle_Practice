import { describe, expect, it } from 'vitest';
import { arrivals } from './chat';
import { parseExpeditionLog } from './records';
import { debugLog } from './debug-log';
import { BARON_CHALLENGE, BARON_FINAL_HOWL, baronRates, parseBaronBouts } from './baron-rates';

const log = (messages: string[], dated = true) => [
  ...(dated ? ['====== 2027/01/02 ======'] : []),
  ...messages.map((message, i) => `[20:00:${String(i).padStart(2, '0')}] ${message}`),
].join('\n');

describe('Cursed Isles fray details', () => {
  const messages = [arrivals.cursedIsles,
    'Aster has taken control of a zombie.',
    "Aster's Thrall is eliminated!",
    "Aster's Thrall was defeated and shambles off into the ocean.",
    'Brewed Homunculus is eliminated!', 'Brewed Homunculus is eliminated!',
    'Vicious Cultist is eliminated!', 'Birch is eliminated!',
    "Game over. Winners: Aster, Birch, Aster's Thrall.",
    'Enlightened One is eliminated!', 'Servile Zombie is eliminated!',
    'Game over. Winners: Aster, Birch.',
    'Roused Homunculus is eliminated!',
    "Birch's Thrall was defeated and shambles off into the ocean.",
    'Aster is eliminated!', 'Birch is eliminated!',
    'Game over. Winners: Roused Homunculus, Roused Homunculus, Vicious Cultist.',
    'The islanders reclaimed 2 cursed chests!', 'Ye have taken aboard 1 cursed chest!',
    'The booty has been divided!',
  ];

  it('counts homunculi with repeated names and keeps thrall losses separate from pirates', () => {
    const [run] = parseExpeditionLog(log(messages));
    expect(run.players).toEqual(['Aster', 'Birch']);
    expect(run.frays[0]).toMatchObject({
      kind: 'Swordfight', homunculi: 2, enemies: 3, survivors: 1, deaths: ['Birch'],
      thrallDeaths: [{ name: "Aster's Thrall", at: Date.UTC(2027, 0, 2, 20, 0, 2), clock: 72_002_000 }],
    });
    expect(run.frays[1]).toMatchObject({ kind: 'Rumble', survivors: 2 });
    expect(run.frays[1].homunculi).toBeUndefined();
    expect(run.frays[1].thrallDeaths).toBeUndefined();
    expect(run.frays[2]).toMatchObject({
      kind: 'Swordfight', homunculi: 2, enemies: 3, survivors: 0,
      thrallDeaths: [{ name: "Birch's Thrall", at: Date.UTC(2027, 0, 2, 20, 0, 13) }],
    });
    expect(run.loot).toEqual([1, 0, 0]);
    expect(run.fraysWon).toBe(2);
  });

  it('reports zero homunculi for an observed cultist fight and leaves an unknown fight unknown', () => {
    const [run] = parseExpeditionLog(log([arrivals.cursedIsles,
      'Vicious Cultist is eliminated!', 'Game over. Winner: Aster.',
      'Game over. Winner: Aster.', 'Ye returned to the ship.',
    ]));
    expect(run.frays[0]).toMatchObject({ kind: 'Swordfight', homunculi: 0 });
    expect(run.frays[1].kind).toBeUndefined();
    expect(run.frays[1].homunculi).toBeUndefined();
    expect(run.frays[1].enemies).toBeUndefined();
  });

  it.each([[2, 2], [4, 4], [0, 2]])('records %i homunculi and %i cultists for proportional comparisons', (homs, cultists) => {
    const [run] = parseExpeditionLog(log([arrivals.cursedIsles,
      ...Array.from({ length: homs }, () => 'Brewed Homunculus is eliminated!'),
      ...Array.from({ length: cultists }, () => 'Vicious Cultist is eliminated!'),
      'Game over. Winner: Aster.', 'Ye returned to the ship.',
    ]));
    expect(run.frays[0]).toMatchObject({ homunculi: homs, enemies: homs + cultists });
  });

  it('uses the entire losing enemy roster without counting eliminated NPCs twice', () => {
    const [run] = parseExpeditionLog(log([arrivals.cursedIsles,
      'Brewed Homunculus is eliminated!', 'Vicious Cultist is eliminated!', 'Aster is eliminated!',
      'Game over. Winners: Brewed Homunculus, Brewed Homunculus, Vicious Cultist, Vicious Cultist.',
      'The booty has been divided!',
    ]));
    expect(run.frays[0]).toMatchObject({ result: 'Lost', homunculi: 2, enemies: 4 });
  });

  it('keeps undated thrall death times and preserves details through a filtered log export', () => {
    const text = log(messages, false);
    const [run] = parseExpeditionLog(text);
    expect(run.frays[0].thrallDeaths?.[0]).toEqual({ name: "Aster's Thrall", at: null, clock: 72_002_000 });
    expect(parseExpeditionLog(debugLog(text, 'cursedIsles'))[0].frays).toEqual(run.frays);
  });

  it('does not add CI enemy details to Vampire Lairs', () => {
    const [run] = parseExpeditionLog(log([arrivals.vampireLairs,
      'Immortal Westenra is eliminated!', 'Game over. Winner: Aster.', 'Ye have taken aboard 1 blood box!',
    ]));
    expect(run.frays[0].kind).toBeUndefined();
    expect(run.frays[0].homunculi).toBeUndefined();
    expect(run.frays[0].thrallDeaths).toBeUndefined();
  });

  it('uses the crew who fought each CI fray after a pirate leaves', () => {
    const [run] = parseExpeditionLog(log([arrivals.cursedIsles,
      'Game over. Winners: Aster, Birch.',
      'Game over. Winner: Aster.', 'Ye returned to the ship.',
    ]));
    expect(run.crewSize).toBe(2);
    expect(run.frays[1]).toMatchObject({ survivors: 1, crew: ['Aster'] });
  });

  it('carries earlier thrall losses forward and separates them from this fray\'s losses', () => {
    const winners = "Game over. Winners: Aster, Birch, Cedar, Aster's Thrall, Birch's Thrall, Cedar's Thrall.";
    const text = log([arrivals.cursedIsles, winners,
      "Aster's Thrall is eliminated!", "Aster's Thrall was defeated and shambles off into the ocean.", winners,
      "Game over. Winners: Aster, Birch, Cedar, Birch's Thrall, Cedar's Thrall.",
      "Birch's Thrall was defeated and shambles off into the ocean.",
      "Game over. Winners: Aster, Birch, Cedar, Birch's Thrall, Cedar's Thrall.",
      "Cedar's Thrall is eliminated!", 'Game over. Winner: Vicious Cultist.',
      'The booty has been divided!',
    ]);
    const [run] = parseExpeditionLog(text);
    expect(run.frays.map(fray => fray.thralls)).toEqual([
      { total: 3, alive: 3, died: 0 },
      { total: 3, alive: 2, died: 1 },
      { total: 3, alive: 2, died: 0 },
      { total: 3, alive: 1, died: 1 },
      { total: 3, alive: 0, died: 1 },
    ]);
    expect(parseExpeditionLog(debugLog(text, 'cursedIsles'))[0].frays).toEqual(run.frays);
  });

  it('only revives a lost thrall when the log explicitly reports recruiting it again', () => {
    const [run] = parseExpeditionLog(log([arrivals.cursedIsles,
      "Aster's Thrall is eliminated!", "Game over. Winners: Aster, Aster's Thrall.",
      'Aster has taken control of a zombie.', "Game over. Winners: Aster, Aster's Thrall.",
      'Ye returned to the ship.',
    ]));
    expect(run.frays.map(fray => fray.thralls)).toEqual([
      { total: 1, alive: 0, died: 1 }, { total: 1, alive: 1, died: 0 },
    ]);
  });
});

describe('unnamed first Baron champion', () => {
  it.each([
    ['Game over. Winner: Grizzled Baron.', 'Lost'],
    ["Grrr! A lucky blow, nothin' more! Send me yer next champion!", 'Won'],
    ["Bah! I tire o' this one. Who's next?", 'Survived'],
  ])('keeps an unnamed solo outcome: %s', (message, result) => {
    expect(parseBaronBouts([BARON_CHALLENGE, message,
      'The Grizzled Baron sends ye on yer way. Every chest be yers!',
    ].map(message => ({ message, at: null })), 1)).toEqual([{ pirate: null, phase: 6, result }]);
  });

  it('infers the first champion from the remaining crew member and preserves the phases', () => {
    const text = log([arrivals.woodhallow,
      "We've reached their lair! Almost done!", 'Get ready!',
      'Game over. Winners: Aster, Birch.', "2 o' 2 still standin'! Plunder the lair!",
      'The lair be plundered! The night be yers!', BARON_CHALLENGE,
      'Game over. Winner: Grizzled Baron.', "Bah! I tire o' this one. Who's next?",
      `Grizzled Baron says, "Birch! Step up an' face me!"`,
      'Game over. Winner: Grizzled Baron.', 'The Grizzled Baron has beaten Birch!',
      'The Grizzled Baron sends ye on yer way. Every chest be yers!',
      'Ye have taken aboard 3 dire chests!', 'The booty has been divided!',
    ]);
    const [run] = parseExpeditionLog(text);
    expect(run.baronBouts).toEqual([
      { pirate: 'Aster', phase: 5, result: 'Survived' },
      { pirate: 'Birch', phase: 6, result: 'Lost' },
    ]);
    expect(baronRates([run])).toMatchObject([
      { pirate: 'Aster', bouts: 1, won: 0, survived: 1, lost: 0, rate: 1 },
      { pirate: 'Birch', bouts: 1, won: 0, survived: 0, lost: 1, rate: 0 },
    ]);
    expect(run.frays).toHaveLength(1);
    expect(parseExpeditionLog(debugLog(text, 'woodhallow'))[0].baronBouts).toEqual(run.baronBouts);
  });

  it('knows a solo champion and recognises the final howl as an outlast', () => {
    const text = log([arrivals.woodhallow,
      "We've reached their lair! Almost done!", 'Get ready!',
      'Game over. Winner: Jice.', "1 o' 1 still standin'! Plunder the lair!",
      BARON_CHALLENGE, 'Grizzled Baron says, "ARRROOOOOOOOOOOOO!"', BARON_FINAL_HOWL,
      'Ye have taken aboard 3 dire chests!', 'The booty has been divided!',
    ]);
    const [run] = parseExpeditionLog(text);
    expect(run.baronBouts).toEqual([{ pirate: 'Jice', phase: 6, result: 'Survived' }]);
    expect(parseExpeditionLog(debugLog(text, 'woodhallow'))[0].baronBouts).toEqual(run.baronBouts);
  });

  it.each([false, true])('recognises Hexhunter\'s final outlast after the final call (game-over line: %s)', withGameOver => {
    const bouts = parseBaronBouts([BARON_CHALLENGE,
      ...['Aster', 'Birch', 'Cedar', 'Dahlia', 'Elm'].flatMap(name => [
        `${name}! Step up an' face me!`, "Bah! I tire o' this one. Who's next?",
      ]),
      "Hexhunter! Step up an' face me!", ...(withGameOver ? ['Game over. Winner: Grizzled Baron.'] : []),
      'Grizzled Baron says, "ARRROOOOOOOOOOOOO!"', BARON_FINAL_HOWL,
    ].map(message => ({ message, at: null })), 7);
    expect(bouts.at(-1)).toEqual({ pirate: 'Hexhunter', phase: 6, result: 'Survived' });
  });

  it('keeps an explicit final defeat as a loss when followed by the final howl', () => {
    const bouts = parseBaronBouts([BARON_CHALLENGE,
      "Hexhunter! Step up an' face me!", 'The Grizzled Baron has beaten Hexhunter!', BARON_FINAL_HOWL,
    ].map(message => ({ message, at: null })), 1, ['Hexhunter']);
    expect(bouts).toEqual([{ pirate: 'Hexhunter', phase: 6, result: 'Lost' }]);
  });

  it('does not guess a first champion when the roster or remaining bouts leave a choice', () => {
    const events = [BARON_CHALLENGE, "Bah! I tire o' this one. Who's next?", "Birch! Step up an' face me!"].map(message => ({ message, at: null }));
    expect(parseBaronBouts(events, 3, ['Aster', 'Birch', 'Cedar'])[0].pirate).toBeNull();
    expect(parseBaronBouts(events, 2, [])[0].pirate).toBeNull();
  });
});
