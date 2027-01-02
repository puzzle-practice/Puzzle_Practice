import { describe, expect, it } from 'vitest';
import { mergeBaronSources, parseBaronJsonl, parseVoyageFile } from './baron-import';
import { BARON_CHALLENGE, baronPhaseTotals, baronRates, baronRateValue } from './baron-rates';
import { arrivals } from './chat';
import { inDateRange } from './death-rates';
import { parseExpeditionLog, type Run } from './records';

const challenge = Date.UTC(2026, 11, 31, 20);
const epoch = new Date(2026, 11, 31, 20).getTime();
const row = (changes = {}) => ({
  baron_started: epoch, number: 1, pirate: 'Aster', started: epoch + 4_000,
  ended: epoch + 94_000, seconds: 90, crew_size: 2, difficulty: 5,
  outcome: 'won', start_source: 'estimated', observer: 'Birch', ocean: 'Emerald', vessel_id: 123,
  ...changes,
});
const jsonl = (...rows: object[]) => parseBaronJsonl(rows.map(row => JSON.stringify(row)).join('\r\n'));
function chatLog(): Run[] {
  return parseExpeditionLog([
    '====== 2026/12/31 ======',
    `[19:50:00] ${arrivals.woodhallow}`,
    '[19:51:00] Game over. Winners: Aster, Birch.',
    "[19:51:01] 2 o' 2 still standin'! To yer stations!",
    `[20:00:00] Grizzled Baron says, "${BARON_CHALLENGE}"`,
    '[20:01:34] Bah! I tire o\' this one. Who\'s next?',
    '[20:02:00] Grizzled Baron says, "Birch! Step up an\' face me!"',
    '[20:03:00] The Grizzled Baron has beaten Birch!',
    '[20:03:01] The Grizzled Baron sends ye on yer way. Every chest be yers!',
    '[20:03:02] Ye have taken aboard 10 dire chests!',
  ].join('\n'), { ocean: 'emerald' });
}

describe('optional Baron JSONL imports', () => {
  it('reads the supplied schema, BOM, blank lines, case-insensitive oceans and all outcomes', () => {
    const bouts = parseBaronJsonl(`\uFEFF\n${JSON.stringify(row())}\n\n${JSON.stringify(row({ number: 2, difficulty: 6, outcome: 'unknown', pirate: '' }))}\n`);
    expect(bouts).toEqual([
      { pirate: 'Aster', phase: 5, result: 'Win', baronStartedAt: challenge, ocean: 'emerald', number: 1, vesselId: 123 },
      { pirate: null, phase: 6, result: null, baronStartedAt: challenge, ocean: 'emerald', number: 2, vesselId: 123 },
    ]);
    expect(jsonl(row({ outcome: 'lost' }), row({ outcome: 'survived' })).map(bout => bout.result)).toEqual(['Lost', 'Survived']);
    expect(parseBaronJsonl(' \r\n')).toEqual([]);
  });

  it.each([
    { difficulty: 7 }, { difficulty: null }, { baron_started: '1798717355000' }, { baron_started: 9e15 },
    { number: 0 }, { number: 1.5 }, { outcome: 'victory' }, { ocean: '' }, { pirate: 'Aster, Birch' }, { vessel_id: -1 },
  ])('reports invalid records by line without partially importing: %j', changes => {
    expect(() => parseBaronJsonl(`${JSON.stringify(row())}\n\n${JSON.stringify(row(changes))}`)).toThrow('Invalid Baron JSONL on line 3.');
  });

  it('rejects malformed or unrelated JSON instead of silently reporting no voyages', () => {
    for (const text of ['{', 'null', '[]', '{}', '{"records":[]}']) expect(() => parseBaronJsonl(text)).toThrow('line 1');
  });

  it('keeps chatlogs as the default file format and never turns bout imports into voyages', async () => {
    const imported = await parseVoyageFile(new File([JSON.stringify(row())], 'baron_bouts_Aster.JSONL'));
    expect(imported.runs).toEqual([]);
    expect(imported.bouts).toHaveLength(1);
    const logs = chatLog();
    const file = new File([logs[0].source!.text], 'Aster_emerald.txt');
    const parsed = await parseVoyageFile(file);
    expect(parsed.bouts).toEqual([]);
    expect(parsed.runs[0].baronStartedAt).toBe(challenge);
    expect(parsed.runs[0].loot).toEqual([10, 0, 0]);
    expect(baronRates(mergeBaronSources([parsed.runs], []))).toEqual(baronRates(parsed.runs));
  });
});

describe('overlapping Baron sources', () => {
  it('counts each phase once across chatlogs, backups and observers, retaining the detailed chat result', () => {
    const logs = chatLog();
    const before = structuredClone(logs);
    const imported = jsonl(row(), row({ number: 2, difficulty: 6, pirate: 'Birch', outcome: 'lost' }));
    const merged = mergeBaronSources([logs, structuredClone(logs)], [imported, imported]);
    expect(merged).toHaveLength(1);
    expect(merged[0].baronBouts).toEqual([
      { pirate: 'Aster', phase: 5, result: 'Survived' }, { pirate: 'Birch', phase: 6, result: 'Lost' },
    ]);
    expect(baronRates(merged)).toEqual(baronRates(logs));
    expect(baronPhaseTotals(merged).reduce((sum, total) => sum + total.bouts, 0)).toBe(2);
    expect(logs).toEqual(before);
  });

  it('uses the export to resolve uncertain outcomes and missing or incorrect champion names', () => {
    const [run] = chatLog();
    run.baronBouts = [{ pirate: null, phase: 5, result: null }, { pirate: 'Wrong', phase: 6, result: 'Lost' }];
    const imported = jsonl(row(), row({ number: 2, difficulty: 6, pirate: 'Birch' }));
    const merged = mergeBaronSources([[run]], [imported]);
    expect(baronRates(merged).map(rate => [rate.pirate, rate.bouts, rate.rate])).toEqual([['Aster', 1, 1], ['Birch', 1, 1]]);
    // Generic JSONL wins must not inflate the debug-only "Defeated Baron" count.
    const rate = baronRates(merged)[0];
    expect(rate.won).toBe(0);
    expect(baronRateValue(rate, 'wins')).toBe(1);
  });

  it('does not let unknown exports erase known chat or export outcomes, in either import order', () => {
    const known = jsonl(row());
    const unknown = jsonl(row({ outcome: 'unknown', pirate: '' }));
    expect(baronRates(mergeBaronSources([], [known, unknown]))).toEqual(baronRates(mergeBaronSources([], [unknown, known])));
    expect(baronRates(mergeBaronSources([chatLog()], [unknown]))).toEqual(baronRates(chatLog()));
  });

  it('keeps other voyages, oceans and known vessels separate despite matching pirates and phases', () => {
    const imported = jsonl(row(), row({ baron_started: epoch + 4 * 60_000, outcome: 'lost' }), row({ ocean: 'Ice' }), row({ vessel_id: 456 }));
    const merged = mergeBaronSources([], [imported]);
    expect(merged).toHaveLength(4);
    const emerald = baronRates(merged.filter(run => run.ocean === 'emerald'))[0];
    expect(emerald).toMatchObject({ bouts: 3, lost: 1, rate: 2 / 3 });
    expect(baronRates(merged.filter(run => run.ocean === 'ice'))[0].bouts).toBe(1);
  });

  it('fills gaps from other chatlogs before voyage deduplication, without JSONL', () => {
    const logs = chatLog();
    const partial = structuredClone(logs);
    partial[0].baronBouts![0].pirate = null;
    partial[0].baronBouts![1].result = null;
    expect(baronRates(mergeBaronSources([partial, logs], []))).toEqual(baronRates(logs));
  });

  it('uses the bout number to fill unknown chat phases and allows small observer timestamp differences', () => {
    const [run] = chatLog();
    run.baronBouts = [{ pirate: 'Aster', phase: null, result: 'Survived' }];
    const merged = mergeBaronSources([[run]], [jsonl(row({ baron_started: epoch + 1_000 }))]);
    expect(merged).toHaveLength(1);
    expect(baronRates(merged)[0]).toMatchObject({ bouts: 1, survived: 1, rate: 1 });
    expect(merged[0].baronBouts?.[0].phase).toBe(5);
  });

  it('supports JSONL alone, unresolved and unnamed bouts, date filters, phase filters and chronological streaks', () => {
    const merged = mergeBaronSources([], [jsonl(
      row({ baron_started: epoch + 2 * 86_400_000, pirate: 'aster' }),
      row({ baron_started: epoch + 86_400_000, outcome: 'lost' }), row(),
      row({ number: 2, difficulty: 6, pirate: '', outcome: 'won' }),
      row({ baron_started: epoch + 3 * 86_400_000, outcome: 'unknown' }),
    )]);
    const [rate] = baronRates(merged, 5);
    expect(rate).toMatchObject({ bouts: 3, lost: 1, streak: 1, rate: 2 / 3 });
    expect(baronPhaseTotals(merged)[5]).toMatchObject({ bouts: 1, wins: 1, unattributed: 1 });
    expect(baronRates(merged, 6)).toEqual([]);
    const filtered = merged.filter(run => inDateRange(run, '2027-01-01', '2027-01-01'));
    expect(baronRates(filtered)[0]).toMatchObject({ bouts: 1, lost: 1, streak: 0 });
  });
});
