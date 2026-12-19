import { winners, type ChatEvent } from './chat';
import type { Run } from './records';

export const BARON_PHASES = [1, 2, 3, 4, 5, 6] as const;
export interface BaronBout {
  pirate: string;
  phase: number | null;
  result: 'Won' | 'Survived' | 'Lost' | null;
}

/** Baron dialogue can appear as a server message or as speech by the Baron. */
export function baronMessage(message: string): string {
  return /^(?:The )?Grizzled Baron (?:says|shouts), "(.*)"$/.exec(message)?.[1] ?? message;
}

export const BARON_CHALLENGE = "You've bested my pack. Now I will face your champion!";
export const BARON_END = new Set([
  "The Baron's howl shakes the island to its roots! Ye flee to the ship while ye still can.",
  'The Grizzled Baron sends ye on yer way. Every chest be yers!',
]);

/** Only observed bouts count; a missing outcome remains unresolved. */
export function parseBaronBouts(events: Iterable<ChatEvent>, crewSize: number | null): BaronBout[] {
  const bouts: BaronBout[] = [];
  let active = false;
  let current: BaronBout | undefined;
  const firstPhase = crewSize === null ? null : Math.max(1, 7 - crewSize);
  for (const event of events) {
    const message = baronMessage(event.message);
    if (message === BARON_CHALLENGE) active = true;
    if (!active) continue;
    const champion = /^([\w'-]+)! Step up an' face me!$/.exec(message)?.[1];
    if (champion) {
      const phase = firstPhase === null ? null : firstPhase + bouts.length;
      current = phase === null || phase <= 6 ? { pirate: champion, phase, result: null } : undefined;
      if (current) bouts.push(current);
    } else if (current) {
      const beaten = /^The Grizzled Baron has beaten ([\w'-]+)!$/.exec(message)?.[1];
      const winner = winners.exec(message)?.[1];
      if (beaten?.toLowerCase() === current.pirate.toLowerCase()) current.result = 'Lost';
      else if (message === "Grrr! A lucky blow, nothin' more! Send me yer next champion!") current.result = 'Won';
      else if (message === "Bah! I tire o' this one. Who's next?") current.result = 'Survived';
      else if (current.result === null && winner === 'Grizzled Baron') current.result = 'Lost';
      else if (current.result === null && winner?.toLowerCase() === current.pirate.toLowerCase()) current.result = 'Won';
    }
    if (BARON_END.has(message) || message.endsWith('calls the crew back to the ship. Every chest be yers!')) break;
  }
  return bouts;
}

export interface BaronRate {
  pirate: string;
  bouts: number;
  won: number;
  survived: number;
  lost: number;
  rate: number;
}
export type BaronRateColumn = keyof BaronRate;

/** Beating the Baron or holding him off for the full bout counts as a win. */
export function baronRates(runs: Iterable<Run>, phase: number | null = null): BaronRate[] {
  const rates = new Map<string, BaronRate>();
  for (const run of runs) {
    if (run.expedition !== 'woodhallow') continue;
    for (const bout of run.baronBouts ?? []) {
      if (bout.result === null || bout.phase === null || (phase !== null && bout.phase !== phase)) continue;
      const key = bout.pirate.toLowerCase();
      const rate = rates.get(key) ?? { pirate: bout.pirate, bouts: 0, won: 0, survived: 0, lost: 0, rate: 0 };
      rate.bouts++;
      if (bout.result === 'Won') rate.won++;
      else if (bout.result === 'Survived') rate.survived++;
      else rate.lost++;
      rate.rate = (rate.won + rate.survived) / rate.bouts;
      rates.set(key, rate);
    }
  }
  return sortBaronRates([...rates.values()], 'bouts', true);
}

export function sortBaronRates(rates: readonly BaronRate[], key: BaronRateColumn, descending: boolean): BaronRate[] {
  return [...rates].sort((a, b) => {
    const order = key === 'pirate' ? a.pirate.localeCompare(b.pirate) : a[key] - b[key];
    return (descending ? -order : order) || b.bouts - a.bouts || a.pirate.localeCompare(b.pirate);
  });
}
