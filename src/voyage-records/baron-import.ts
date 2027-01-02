import type { BaronBout, BaronEncounter } from './baron-rates';
import { mergeRuns, parseChatlogFile, type Run } from './records';

export interface ImportedBaronBout extends BaronBout {
  baronStartedAt: number;
  ocean: string;
  number: number;
  vesselId: number | null;
}

/** Chatlogs have wall-clock times without a zone. Use the same clock for epoch-based exports. */
function logTime(epoch: number): number {
  const date = new Date(epoch);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
}

/** Read the bout export, not arbitrary voyage-record JSON. Fail with the offending line. */
export function parseBaronJsonl(text: string): ImportedBaronBout[] {
  return text.replace(/^\uFEFF/, '').split(/\r?\n/).flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      const row = JSON.parse(line);
      if (!row || typeof row !== 'object' || Array.isArray(row)
        || !Number.isSafeInteger(row.baron_started) || row.baron_started <= 0 || !Number.isFinite(logTime(row.baron_started))
        || !Number.isInteger(row.number) || row.number < 1 || row.number > 6
        || !Number.isInteger(row.difficulty) || row.difficulty < 1 || row.difficulty > 6
        || typeof row.pirate !== 'string' || (row.pirate.trim() && !/^[\w'-]+$/.test(row.pirate.trim()))
        || typeof row.ocean !== 'string' || !row.ocean.trim()
        || !['won', 'survived', 'lost', 'unknown'].includes(row.outcome)
        || (row.vessel_id != null && (!Number.isSafeInteger(row.vessel_id) || row.vessel_id <= 0))) throw new Error();
      return [{
        pirate: row.pirate.trim() || null,
        phase: row.difficulty,
        result: row.outcome === 'won' ? 'Win' : row.outcome === 'survived' ? 'Survived' : row.outcome === 'lost' ? 'Lost' : null,
        baronStartedAt: logTime(row.baron_started),
        ocean: row.ocean.trim().toLowerCase(),
        number: row.number,
        vesselId: row.vessel_id ?? null,
      }];
    } catch {
      throw new Error(`Invalid Baron JSONL on line ${index + 1}.`);
    }
  });
}

export async function parseVoyageFile(file: File): Promise<{ runs: Run[]; bouts: ImportedBaronBout[] }> {
  if (/\.jsonl$/i.test(file.name)) return { runs: [], bouts: parseBaronJsonl(await file.text()) };
  return { runs: await parseChatlogFile(file), bouts: [] };
}

interface Encounter extends BaronEncounter {
  vesselId: number | null;
  slots: { bout: BaronBout; number: number }[];
}

/** Prefer a completed export outcome, retaining chat-only defeat/survival detail when consistent. */
function combineBout(previous: BaronBout, next: BaronBout, imported: boolean): BaronBout {
  const samePirate = !previous.pirate || !next.pirate || previous.pirate.toLowerCase() === next.pirate.toLowerCase();
  const result = next.result === null ? previous.result
    : next.result === 'Win' && samePirate && (previous.result === 'Won' || previous.result === 'Survived') ? previous.result
    : imported || previous.result === null ? next.result : previous.result;
  return { pirate: (imported ? next.pirate : previous.pirate) ?? previous.pirate ?? next.pirate, phase: next.phase ?? previous.phase, result };
}

/**
 * Match the challenge, ocean and phase, never the champion name or voyage arrival time alone.
 * Every original chatlog participates so a second observer can fill gaps before deduplication.
 * JSONL rows remain separate from voyages: they contribute only to the Baron tables.
 */
export function mergeBaronSources(logs: Run[][], imports: ImportedBaronBout[][]): BaronEncounter[] {
  const encounters: Encounter[] = [];
  const encounterFor = (source: BaronEncounter, vesselId: number | null): Encounter => {
    const matches = source.baronStartedAt == null ? [] : encounters.filter(encounter =>
      encounter.baronStartedAt != null && Math.abs(encounter.baronStartedAt - source.baronStartedAt!) <= 2_000
      && (encounter.ocean === source.ocean || encounter.ocean === null || source.ocean === null)
      && (encounter.vesselId === null || vesselId === null || encounter.vesselId === vesselId));
    if (matches.length === 1) {
      const found = matches[0];
      found.ocean ??= source.ocean;
      found.vesselId ??= vesselId;
      return found;
    }
    const { expedition, ocean, startedAt, baronStartedAt } = source;
    const encounter: Encounter = { expedition, ocean, startedAt, baronStartedAt, vesselId, slots: [] };
    encounters.push(encounter);
    return encounter;
  };
  const add = (encounter: Encounter, bout: BaronBout, number: number, imported: boolean) => {
    const found = encounter.slots.find(slot => slot.bout.phase !== null && bout.phase !== null
      ? slot.bout.phase === bout.phase : slot.number === number);
    if (found) {
      found.bout = combineBout(found.bout, bout, imported);
    } else encounter.slots.push({ bout: { pirate: bout.pirate, phase: bout.phase, result: bout.result }, number });
  };
  // Undated and legacy voyages have no challenge identity; retain the existing voyage merge.
  const legacy = mergeRuns(logs.map(runs => runs.filter(run => run.baronStartedAt == null)));
  const chat = [...logs.flat().filter(run => run.baronStartedAt != null), ...legacy];
  for (const run of chat) {
    if (run.expedition !== 'woodhallow' || !run.baronBouts?.length) continue;
    const encounter = encounterFor(run, null);
    run.baronBouts.forEach((bout, index) => add(encounter, bout, index + 1, false));
  }
  for (const bout of imports.flat()) {
    const encounter = encounterFor({ expedition: 'woodhallow', ocean: bout.ocean, startedAt: bout.baronStartedAt, baronStartedAt: bout.baronStartedAt }, bout.vesselId);
    add(encounter, bout, bout.number, true);
  }
  return encounters.map(({ slots, vesselId: _vesselId, ...encounter }) => ({
    ...encounter, baronBouts: slots.sort((a, b) => (a.bout.phase ?? a.number) - (b.bout.phase ?? b.number)).map(slot => slot.bout),
  }));
}
