import { describe, expect, it } from 'vitest';
import { mergeRecords } from './add-voyage-records.mjs';
import { CATEGORIES, bestReports, gizmoRecords, readRun, toRecord } from './gizmo-den-records.mjs';

const row = (station, pirate, tokens) => ({ station, pirate, score: tokens[0] + 2 * tokens[1] + 3 * tokens[2], tokens });
const report = (started, rows) => JSON.stringify({
  run: 'run_x', pirate: 'Jice', ocean: 'Emerald', started, started_at: new Date(started).toISOString().slice(0, 23), rows,
});

const run = [
  report(Date.UTC(2026, 10, 10, 20), [row('Navigating', 'Cithara', [3, 1, 0]), row('Foraging', 'Jice', [25, 1, 0]), row('Foraging', 'Xioch', [20, 0, 0])]),
  // Cithara navigates and forages in this one: still one pirate on the crew.
  report(Date.UTC(2026, 10, 10, 21), [row('Navigating', 'Cithara', [1, 0, 0]), row('Foraging', 'Cithara', [0, 2, 5]), row('Foraging', 'Jice', [0, 4, 9]), row('Foraging', 'Xioch', [10, 0, 1])]),
  report(Date.UTC(2026, 10, 10, 22), [row('Navigating', 'Cithara', [1, 0, 0])]),
].join('\n');

describe('readRun', () => {
  it('skips reports with an ignored pirate, including navigators', () => {
    const excluded = report(Date.UTC(2026, 10, 18), [row('Navigating', 'zIkAtO', [0, 0, 0]), row('Foraging', 'Jice', [0, 0, 999])]);
    expect(readRun(`${run}\n${excluded}`)).toEqual(readRun(run));
  });

  it('reads each duty report with foraging, counting the crew and the dire chests', () => {
    const reports = readRun(run, 'C:/runs/run_x.jsonl');
    expect(reports).toHaveLength(2);
    expect(reports[0]).toMatchObject({ file: 'run_x.jsonl', ocean: 'emerald', crewSize: 3, chests: 0, score: 47 });
    expect(reports[1]).toMatchObject({ crewSize: 3, chests: 15, score: 19 + 35 + 13 });
  });
});

describe('bestReports and toRecord', () => {
  it('keeps the best report per crew size and kind, each forager with their share', () => {
    const best = bestReports(readRun(run, 'run_x.jsonl')).map(toRecord);
    const chests = best.find((record) => record.category === CATEGORIES.chests);
    expect(chests).toMatchObject({ voyage: 'woodhallow', ocean: 'emerald', crewSize: 3, value: 15, date: '2026-11-10', pirates: ['Jice', 'Cithara', 'Xioch'], pirateScores: [9, 5, 1] });
    expect(best.find((record) => record.category === CATEGORIES.score)).toMatchObject({ value: 67, pirates: ['Jice', 'Cithara', 'Xioch'], pirateScores: [35, 19, 13] });
  });

  it('keeps the earlier report on a tie', () => {
    const tie = [report(2, [row('Foraging', 'Late', [0, 0, 4])]), report(1, [row('Foraging', 'Early', [0, 0, 4])])].join('\n');
    const [chests] = bestReports(readRun(tie)).filter((record) => record.kind === 'chests');
    expect(chests.foragers[0].pirate).toBe('Early');
  });
});

describe("saving through add-records' merge", () => {
  const held = (crewSize, value) => ({ voyage: 'woodhallow', ocean: 'emerald', category: CATEGORIES.chests, crewSize, value, source: 'old' });

  it("beats, adds and keeps like any record sent in, keeping each record's own source", () => {
    const records = [{ voyage: 'woodhallow', ocean: 'emerald', category: 'Most DCs in one forage', value: 23 }, held(3, 10), held(5, 60)];
    const { records: merged, results } = mergeRecords(records, gizmoRecords(readRun(run, 'run_x.jsonl')), null);
    expect(results.map((result) => result.outcome)).toEqual(['beaten', 'added']);
    expect(merged.map((record) => [record.category, record.crewSize ?? null, record.value])).toEqual([
      ['Most DCs in one forage', null, 23],
      [CATEGORIES.chests, 3, 15],
      [CATEGORIES.chests, 5, 60],
      [CATEGORIES.score, 3, 67],
    ]);
    expect(merged[1].source).toBe('Gizmo export run_x.jsonl, duty report from 21:00:00');
    expect(mergeRecords(merged, gizmoRecords(readRun(run)), null).results.map((result) => result.outcome)).toEqual(['kept', 'kept']);
  });
});

describe('Woodhallow Treasure Haul records', () => {
  const thReport = (started, rows, voyage = 'woodhallow') => JSON.stringify({ ...JSON.parse(report(started, rows)), voyage });
  const haul = (pirate, chests, score) => ({ station: 'Treasure Haul', pirate, tokens: [2, 3, chests], score });
  const reports = () => readRun([
    thReport(1, [haul('Aster', 8, 20), haul('Birch', 2, 40)]),
    thReport(2, [haul('Aster', 4, 50), haul('Birch', 3, 30)]),
    thReport(3, [haul('Cedar', 6, 35), haul('Dahlia', 5, 34), row('Navigating', 'Elm', [1, 0, 0])]),
  ].join('\n'), 'run_th.jsonl');

  it('keeps chest and score winners independently, with individuals separate from entry sizes', () => {
    const records = gizmoRecords(reports());
    expect(records.map(({ category, crewSize, value }) => [category, crewSize, value])).toEqual([
      [CATEGORIES.thChests, 2, 10], [CATEGORIES.thChests, 3, 11],
      [CATEGORIES.thScore, 2, 80], [CATEGORIES.thScore, 3, 69],
      [CATEGORIES.thIndividualChests, undefined, 8], [CATEGORIES.thIndividualScore, undefined, 50],
    ]);
    expect(records[2]).toMatchObject({ pirates: ['Aster', 'Birch'], pirateScores: [50, 30] });
    expect(records[4]).toMatchObject({ pirates: ['Aster'], pirateScores: [8] });
    expect(records[5]).not.toHaveProperty('crewSize');
    expect(records[0].source).toContain('run_th.jsonl');
    expect(mergeRecords([], records, null).results.every(({ outcome }) => outcome === 'added')).toBe(true);
    expect(mergeRecords(records, records, null).results.every(({ outcome }) => outcome === 'kept')).toBe(true);
  });

  it('does not confuse TH with foraging or import other voyages or unknown TH reports', () => {
    for (const voyage of ['vampireLairs', 'cursedIsles', null]) {
      expect(readRun(thReport(1, [haul('Aster', 100, 500)], voyage))).toEqual([]);
    }
    expect(readRun(thReport(1, [haul('Zikato', 100, 500)]))).toEqual([]);
    expect(readRun(thReport(1, [{ ...haul('Aster', 1, 5), score: null }]))).toEqual([]);
    expect(gizmoRecords(reports()).some(({ category }) => [CATEGORIES.chests, CATEGORIES.score].includes(category))).toBe(false);
  });

  it('keeps the earliest TH report on a tie and counts a pirate on two stations once', () => {
    const data = readRun([
      thReport(2, [haul('Later', 3, 10)]),
      thReport(1, [haul('Early', 3, 10), row('Navigating', 'early', [1, 0, 0])]),
    ].join('\n'));
    const records = gizmoRecords(data);
    expect(records).toHaveLength(4);
    expect(records.every(({ pirates }) => pirates[0] === 'Early')).toBe(true);
    expect(records.filter(({ crewSize }) => crewSize !== undefined).every(({ crewSize }) => crewSize === 1)).toBe(true);
  });

  it('rejects malformed TH submissions instead of creating additional slots', () => {
    const th = { voyage: 'woodhallow', ocean: 'emerald', category: CATEGORIES.thScore, value: 10 };
    const individual = { ...th, category: CATEGORIES.thIndividualScore, pirates: ['Aster'] };
    const submissions = [th, { ...th, crewSize: 13 }, { ...individual, crewSize: 1 }, { ...individual, pirates: [] }];
    expect(mergeRecords([], submissions, null).results.every(({ outcome }) => outcome === 'skipped')).toBe(true);
  });
});
