import { describe, expect, it, vi } from 'vitest';
import { combineDnavRecords, crewSizeRows, otherCategories, screenshotsFor, sheetRecords, type SheetRecord } from './shipwide';
import { knownRecords } from './known-records';

// Exercise the table builders with fixed records, independent of future submissions.
vi.mock('./global-records', async (original) => ({
  ...await original<typeof import('./global-records')>(),
  globalRecords: [
    { voyage: 'woodhallow', ocean: 'emerald', category: 'Best score', crewSize: 8, value: 500 },
    { voyage: 'woodhallow', ocean: 'emerald', category: 'Most dire chests', crewSize: 8, value: 100 },
    { voyage: 'woodhallow', ocean: 'emerald', category: 'Best score', crewSize: 3, value: 200 },
    { voyage: 'cursedIsles', ocean: 'emerald', category: 'Most cursed chests', crewSize: 7, value: 40, screenshot: 'voyage-records/screenshots/test.png' },
    { voyage: 'woodhallow', ocean: 'emerald', category: 'Most dire chests in one DR', crewSize: 7, value: 28, pirates: ['A', 'B'], pirateScores: [16, 12] },
    { voyage: 'woodhallow', ocean: 'emerald', category: 'Best forage score in one DR', crewSize: 7, value: 100 },
  ],
}));

describe('shipwide records', () => {
  const chart: SheetRecord = {
    voyage: 'woodhallow', ocean: 'emerald', category: 'Best dnav score in one DR, one pirate',
    value: '34', date: '2026-12-28', pirates: ['Dnavvs'], notes: '1-0-11', screenshot: 'chart.png',
  };
  const raw: SheetRecord = { ...chart, category: 'Best raw dnav score in one DR, one pirate', value: '5432', screenshot: 'raw.png' };

  it('combines matching dnav records for display while retaining both scores and evidence', () => {
    const records = [raw, chart];
    expect(combineDnavRecords(records)).toEqual([{ ...chart, rawDnav: raw }]);
    expect(records).toEqual([raw, chart]);
    expect(chart).not.toHaveProperty('rawDnav');
  });

  it('keeps raw dnav records separate when their report or holder differs or is unknown', () => {
    for (const change of [
      { voyage: 'cursedIsles' as const }, { ocean: 'meridian' }, { crewSize: 2 },
      { date: '2026-12-29' }, { date: undefined }, { pirates: ['Aster'] },
      { pirates: undefined }, { notes: '0-2-10' },
    ]) {
      const other = { ...raw, ...change };
      expect(combineDnavRecords([chart, other])).toEqual([chart, other]);
    }
  });

  it('keeps every category but the den records apart, with values as text', () => {
    expect(sheetRecords.length).toBeGreaterThan(0);
    expect(sheetRecords.every((record) => typeof record.value === 'string')).toBe(true);
    expect(sheetRecords.some((record) => ['Best score', 'Most dire chests', 'Most cursed chests', 'Most immortal chests'].includes(record.category))).toBe(false);
  });

  it("takes a den record's screenshots from the record itself", () => {
    expect(screenshotsFor({ voyage: 'cursedIsles', ocean: 'emerald', crewSize: 7, kind: 'chests' }))
      .toEqual({ screenshot: 'voyage-records/screenshots/test.png' });
    expect(screenshotsFor({ voyage: 'woodhallow', ocean: 'emerald', crewSize: 8, kind: 'score' })).toBeUndefined();
  });

  it('puts best score and most chests for a crew size on one row', () => {
    const rows = crewSizeRows('woodhallow', 'emerald');
    const eight = rows.find((row) => row.crewSize === 8)!;
    const known = (kind: 'score' | 'chests') => knownRecords.find((record) =>
      record.voyage === 'woodhallow' && record.ocean === 'emerald' && record.crewSize === 8 && record.kind === kind)?.value;
    expect(eight.score?.value).toBe(known('score'));
    expect(eight.chests?.value).toBe(known('chests'));
    expect(eight.score!.value).toBeGreaterThan(eight.chests!.value);
    expect(rows.map((row) => row.crewSize)).toEqual([...rows.map((row) => row.crewSize)].sort((a, b) => a - b));
  });

  it('groups other records by category, smallest crew first', () => {
    const records: SheetRecord[] = [
      { voyage: 'vampireLairs', ocean: 'emerald', category: 'Fastest', crewSize: 6, value: '20:00' },
      { voyage: 'vampireLairs', ocean: 'emerald', category: 'Fastest', crewSize: 3, value: '30:00' },
      { voyage: 'cursedIsles', ocean: 'emerald', category: 'Fastest', crewSize: 3, value: '10:00' },
    ];
    const groups = otherCategories('vampireLairs', 'emerald', records);
    expect([...groups.keys()]).toEqual(['Fastest']);
    expect(groups.get('Fastest')!.map((record) => record.crewSize)).toEqual([3, 6]);
  });

  it('splits the Woodhallow duty report records by crew size, so they show as crew table columns', () => {
    const groups = otherCategories('woodhallow', 'emerald');
    for (const category of ['Most dire chests in one DR', 'Best forage score in one DR']) {
      const records = groups.get(category)!;
      expect(records.length).toBeGreaterThan(0);
      expect(records.every((record) => record.crewSize !== undefined)).toBe(true);
      // Records sent in without each forager's share leave pirateScores out.
      for (const record of records) {
        if (record.pirateScores) expect(record.pirateScores.reduce((sum, share) => sum + share, 0)).toBe(Number(record.value));
      }
    }
  });

  it('shows unclaimed TH records without inventing scores, and fills only the submitted slot', () => {
    const category = 'Best score in one TH DR';
    const groups = otherCategories('woodhallow', 'emerald', [{
      voyage: 'woodhallow', ocean: 'emerald', category, crewSize: 4, value: '120', pirates: ['Aster'],
    }]);
    const crew = groups.get(category)!;
    expect(crew.map(({ crewSize }) => crewSize)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(crew.find(({ crewSize }) => crewSize === 4)?.value).toBe('120');
    expect(crew.filter(({ value }) => value === '—')).toHaveLength(11);
    const individual = groups.get(`${category}, one pirate`)!;
    expect(individual).toEqual([{ voyage: 'woodhallow', ocean: 'emerald', category: `${category}, one pirate`, value: '—' }]);
  });
});
