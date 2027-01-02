import { winners, type ChatEvent } from './chat';
import type { Run } from './records';

export const BARON_PHASES = [1, 2, 3, 4, 5, 6] as const;
export interface BaronBout {
  /** Null when the log records a bout without identifying its champion. */
  pirate: string | null;
  phase: number | null;
  /** Win is a JSONL success whose defeat/survival breakdown was not recorded. */
  result: 'Won' | 'Survived' | 'Win' | 'Lost' | null;
}

/** Baron-only sources never enter voyage records, loot totals or death rates. */
export type BaronEncounter = Pick<Run, 'expedition' | 'ocean' | 'startedAt' | 'baronStartedAt' | 'baronBouts'>;

/** Baron dialogue can appear as a server message or as speech by the Baron. */
export function baronMessage(message: string): string {
  return /^(?:The )?Grizzled Baron (?:says|shouts), "(.*)"$/.exec(message)?.[1] ?? message;
}

export const BARON_HOWL = 'ARRROOOOOOOOOOOOO!';
export const BARON_CHALLENGE = "You've bested my pack. Now I will face your champion!";
export const BARON_FINAL_HOWL = "The Baron's howl shakes the island to its roots! Ye flee to the ship while ye still can.";
export const BARON_END = new Set([
  BARON_FINAL_HOWL,
  'The Grizzled Baron sends ye on yer way. Every chest be yers!',
]);

/** Keep a slot for an unnamed champion so subsequent calls retain their real phases. */
export function parseBaronBouts(events: Iterable<ChatEvent>, crewSize: number | null, crew: readonly string[] = []): BaronBout[] {
  const bouts: BaronBout[] = [];
  let active = false;
  let current: BaronBout | undefined;
  let confirmedLoss = false;
  const firstPhase = crewSize === null ? null : Math.max(1, 7 - crewSize);
  const start = (pirate: string | null) => {
    confirmedLoss = false;
    const phase = firstPhase === null ? null : firstPhase + bouts.length;
    current = phase === null || phase <= 6 ? { pirate, phase, result: null } : undefined;
    if (current) bouts.push(current);
  };
  for (const event of events) {
    const message = baronMessage(event.message);
    if (message === BARON_CHALLENGE) active = true;
    if (!active) continue;
    const champion = /^([\w'-]+)! Step up an' face me!$/.exec(message)?.[1];
    const beaten = /^The Grizzled Baron has beaten ([\w'-]+)!$/.exec(message)?.[1];
    const rallied = message === "Grrr! A lucky blow, nothin' more! Send me yer next champion!";
    const tired = message === "Bah! I tire o' this one. Who's next?";
    const winner = winners.exec(message)?.[1];
    const finalHowl = message === BARON_HOWL || message === BARON_FINAL_HOWL;
    if (champion) start(champion);
    else {
      if (!current && (beaten || rallied || tired || winner || (bouts.length === 0 && firstPhase === 6 && finalHowl))) {
        start(beaten ?? (winner && winner !== 'Grizzled Baron' && !winner.includes(',') ? winner : null));
      }
      if (current) {
        if (beaten && (!current.pirate || beaten.toLowerCase() === current.pirate.toLowerCase())) {
          current.pirate ??= beaten;
          current.result = 'Lost';
          confirmedLoss = true;
        } else if (rallied) current.result = 'Won';
        else if (tired) current.result = 'Survived';
        else if (current.result === null && winner === 'Grizzled Baron') current.result = 'Lost';
        else if (current.result === null && winner && (!current.pirate || winner.toLowerCase() === current.pirate.toLowerCase())) {
          if (!winner.includes(',')) {
            current.pirate ??= winner;
            current.result = 'Won';
          }
        }
        // The sixth full bout ends with the howl, without the usual "Who's next?" line.
        if (finalHowl && current.phase === 6 && !confirmedLoss && current.result !== 'Won') current.result = 'Survived';
      }
    }
    if (BARON_END.has(message) || message.endsWith('calls the crew back to the ship. Every chest be yers!')) break;
  }
  // Each pirate is called only once. Infer an unnamed champion only when one crew member remains.
  const unnamed = bouts.filter(bout => bout.pirate === null);
  const named = new Set(bouts.flatMap(bout => bout.pirate ? [bout.pirate.toLowerCase()] : []));
  const remaining = [...new Map(crew.map(name => [name.toLowerCase(), name])).values()].filter(name => !named.has(name.toLowerCase()));
  if (crewSize === crew.length && unnamed.length === 1 && remaining.length === 1) unnamed[0].pirate = remaining[0];
  return bouts;
}

export interface BaronPhaseRate {
  bouts: number;
  wins: number;
  streak: number;
  rate: number;
}

export interface BaronRate {
  pirate: string;
  bouts: number;
  won: number;
  survived: number;
  unspecifiedWins?: number;
  lost: number;
  /** Consecutive completed wins since the latest loss in the included logs. */
  streak: number;
  rate: number;
  phases: BaronPhaseRate[];
}
export type BaronRateColumn = Exclude<keyof BaronRate, 'phases' | 'unspecifiedWins'> | 'wins' | `phase${1 | 2 | 3 | 4 | 5 | 6}` | `phase${1 | 2 | 3 | 4 | 5 | 6}Streak`;

export function baronRateValue(rate: BaronRate, key: BaronRateColumn): string | number | null {
  if (key === 'wins') return rate.won + rate.survived + (rate.unspecifiedWins ?? 0);
  const phaseKey = /^phase([1-6])(Streak)?$/.exec(key);
  if (phaseKey) {
    const phase = rate.phases[Number(phaseKey[1]) - 1];
    return phase.bouts ? (phaseKey[2] ? phase.streak : phase.rate) : null;
  }
  return rate[key as Exclude<keyof BaronRate, 'phases' | 'unspecifiedWins'>];
}

/** Beating the Baron or holding him off for the full bout counts as a win. */
export function baronRates(runs: Iterable<BaronEncounter>, phase: number | null = null): BaronRate[] {
  const rates = new Map<string, BaronRate>();
  const chronological = [...runs].sort((a, b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity));
  for (const run of chronological) {
    if (run.expedition !== 'woodhallow') continue;
    for (const bout of run.baronBouts ?? []) {
      if (bout.pirate === null || bout.result === null || bout.phase === null || (phase !== null && bout.phase !== phase)) continue;
      const key = bout.pirate.toLowerCase();
      const rate = rates.get(key) ?? { pirate: bout.pirate, bouts: 0, won: 0, survived: 0, lost: 0, streak: 0, rate: 0, phases: BARON_PHASES.map(() => ({ bouts: 0, wins: 0, streak: 0, rate: 0 })) };
      const phaseRate = rate.phases[bout.phase - 1];
      if (!phaseRate) continue;
      phaseRate.bouts++;
      const won = bout.result !== 'Lost';
      phaseRate.streak = won ? phaseRate.streak + 1 : 0;
      rate.streak = won ? rate.streak + 1 : 0;
      if (bout.result !== 'Lost') phaseRate.wins++;
      phaseRate.rate = phaseRate.wins / phaseRate.bouts;
      rate.bouts++;
      if (bout.result === 'Won') rate.won++;
      else if (bout.result === 'Survived') rate.survived++;
      else if (bout.result === 'Win') rate.unspecifiedWins = (rate.unspecifiedWins ?? 0) + 1;
      else rate.lost++;
      rate.rate = (rate.bouts - rate.lost) / rate.bouts;
      rates.set(key, rate);
    }
  }
  return sortBaronRates([...rates.values()], 'bouts', true);
}

export interface BaronPhaseTotal {
  phase: number;
  unattributed: number;
  bouts: number;
  wins: number;
  lost: number;
  rate: number | null;
}

/** Overall totals include known outcomes even when the champion was not named. */
export function baronPhaseTotals(runs: Iterable<BaronEncounter>): BaronPhaseTotal[] {
  const totals: BaronPhaseTotal[] = BARON_PHASES.map(phase => ({ phase, bouts: 0, wins: 0, lost: 0, unattributed: 0, rate: null }));
  for (const run of runs) {
    if (run.expedition !== 'woodhallow') continue;
    for (const bout of run.baronBouts ?? []) {
      if (bout.result === null || bout.phase === null) continue;
      const total = totals[bout.phase - 1];
      if (!total) continue;
      total.bouts++;
      if (bout.result === 'Lost') total.lost++;
      else total.wins++;
      if (bout.pirate === null) total.unattributed++;
    }
  }
  return totals.map(total => ({ ...total, rate: total.bouts ? total.wins / total.bouts : null }));
}

export function sortBaronRates(rates: readonly BaronRate[], key: BaronRateColumn, descending: boolean): BaronRate[] {
  return [...rates].sort((a, b) => {
    const av = baronRateValue(a, key);
    const bv = baronRateValue(b, key);
    if (av === null || bv === null) return Number(av === null) - Number(bv === null) || b.bouts - a.bouts || a.pirate.localeCompare(b.pirate);
    const order = typeof av === 'string' ? av.localeCompare(String(bv)) : av - Number(bv);
    return (descending ? -order : order) || b.bouts - a.bouts || a.pirate.localeCompare(b.pirate);
  });
}
