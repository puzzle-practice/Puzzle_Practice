// How often each pirate falls per fray, in Woodhallow dens, Vampire Lairs and Cursed Isles. The page that shows
// these is only reached by its own address (#/death-rates), with no links to it.
import type { ExpeditionId, Run } from './records';

/** Woodhallow and Vampire Lairs voyages below this crew size are left out. */
export const DEATH_RATE_MIN_CREW = 4;

/** CI includes every crew size; the other voyage types retain their four-pirate minimum. */
export function deathRateMinimumCrew(expedition: ExpeditionId): number {
  return expedition === 'cursedIsles' ? 1 : DEATH_RATE_MIN_CREW;
}


/** The voyages death rates cover. */
export const DEATH_RATE_VOYAGES: ExpeditionId[] = ['woodhallow', 'vampireLairs', 'cursedIsles'];

export interface DeathRate {
  pirate: string;
  /** Voyages counted for this pirate. */
  voyages: number;
  /** Frays counted for this pirate: won frays they fought, and lost frays they fell early in. */
  frays: number;
  /** Of those frays, how many the pirate was eliminated in. */
  died: number;
  /** Deaths per fray counted. */
  rate: number;
}

function eligibleDeathRun(run: Run, expedition: ExpeditionId): boolean {
  return run.expedition === expedition && run.crewSize !== null && run.crewSize >= deathRateMinimumCrew(expedition);
}

/** Shared contributions keep pirate totals and the fray breakdown on the same counting rules. */
function* countedDeathFrays(run: Run, expedition: ExpeditionId) {
  for (const fray of run.frays) {
    if (fray.result === null || (expedition === 'woodhallow' && fray.number === 1) ||
      (expedition === 'cursedIsles' && fray.result !== 'Won')) continue;
    const fought = new Map((fray.crew ?? run.players).map(name => [name.toLowerCase(), name]));
    const deaths = new Set((fray.result === 'Won' ? fray.deaths : fray.earlyDeaths ?? []).map(name => name.toLowerCase()));
    const counted = new Map([...fought].filter(([key]) => fray.result === 'Won' || deaths.has(key)));
    yield { number: fray.number, fought, deaths, counted };
  }
}

/**
 * Death rates for known crews, using each voyage type's minimum crew size.
 * Won frays count for everyone who fought them. A lost fray counts, as one fray and one death, only
 * for pirates who fell early in it (two minutes in Woodhallow, one in Vampire Lairs), since the whole
 * crew falls by the end of a loss. Woodhallow leaves out each den's first fray; Vampire Lairs count
 * every fray. Cursed Isles count won frays only. Most frays first, then highest rate, then name.
 */
export function deathRates(runs: Iterable<Run>, expedition: ExpeditionId): DeathRate[] {
  const rates = new Map<string, DeathRate>();
  const rateFor = (pirate: string) => {
    const key = pirate.toLowerCase();
    let rate = rates.get(key);
    if (!rate) {
      rate = { pirate, voyages: 0, frays: 0, died: 0, rate: 0 };
      rates.set(key, rate);
    }
    return rate;
  };
  for (const run of runs) {
    if (!eligibleDeathRun(run, expedition)) continue;
    const sailed = new Set<string>();
    for (const { fought, counted, deaths } of countedDeathFrays(run, expedition)) {
      for (const name of fought.values()) sailed.add(name);
      for (const [key, name] of counted) {
        const rate = rateFor(name);
        rate.frays++;
        if (deaths.has(key)) rate.died++;
      }
    }
    for (const pirate of run.players) sailed.add(pirate);
    const counted = new Set<string>();
    for (const pirate of sailed) {
      const key = pirate.toLowerCase();
      if (counted.has(key)) continue;
      counted.add(key);
      rateFor(pirate).voyages++;
    }
  }
  return [...rates.values()]
    .filter(rate => rate.frays > 0)
    .map(rate => ({ ...rate, rate: rate.died / rate.frays }))
    .sort((a, b) => b.frays - a.frays || b.rate - a.rate || a.pirate.localeCompare(b.pirate));
}

export interface PirateFrayDeaths {
  frays: number;
  died: number;
  rate: number;
}

export interface PirateFrayDeathRate extends DeathRate {
  byFray: Record<number, PirateFrayDeaths>;
}
export type PirateFrayDeathRateColumn = DeathRateColumn | `fray${number}`;

/** Each pirate's overall figures and the same counted contributions separated by fray number. */
export function pirateDeathRatesByFray(runs: Iterable<Run>, expedition: ExpeditionId): PirateFrayDeathRate[] {
  const voyages = [...runs];
  const rates = deathRates(voyages, expedition).map(rate => ({ ...rate, byFray: {} as Record<number, PirateFrayDeaths> }));
  const pirates = new Map(rates.map(rate => [rate.pirate.toLowerCase(), rate]));
  for (const run of voyages) {
    if (!eligibleDeathRun(run, expedition)) continue;
    for (const { number, counted, deaths } of countedDeathFrays(run, expedition)) {
      for (const key of counted.keys()) {
        const rate = pirates.get(key)!;
        const fray = rate.byFray[number] ?? { frays: 0, died: 0, rate: 0 };
        fray.frays++;
        if (deaths.has(key)) fray.died++;
        fray.rate = fray.died / fray.frays;
        rate.byFray[number] = fray;
      }
    }
  }
  return rates;
}

export function pirateFrayDeathRateValue(rate: PirateFrayDeathRate, key: PirateFrayDeathRateColumn): string | number | null {
  const fray = /^fray(\d+)$/.exec(key);
  return fray ? rate.byFray[Number(fray[1])]?.rate ?? null : rate[key as DeathRateColumn];
}

export function sortPirateFrayDeathRates(rates: readonly PirateFrayDeathRate[], key: PirateFrayDeathRateColumn, descending: boolean): PirateFrayDeathRate[] {
  return [...rates].sort((a, b) => {
    const av = pirateFrayDeathRateValue(a, key);
    const bv = pirateFrayDeathRateValue(b, key);
    if (av === null || bv === null) return Number(av === null) - Number(bv === null) || b.frays - a.frays || a.pirate.localeCompare(b.pirate);
    const order = typeof av === 'string' ? av.localeCompare(String(bv)) : av - Number(bv);
    return (descending ? -order : order) || b.frays - a.frays || a.pirate.localeCompare(b.pirate);
  });
}

export interface FrayDeathRate {
  fray: number;
  /** Actual fights contributing at least one counted pirate. */
  fights: number;
  pirateFrays: number;
  died: number;
  rate: number;
}
export type FrayDeathRateColumn = keyof FrayDeathRate;

/** Pool the same counted pirate-frays by fray number; optionally restrict to the visible pirate cohort. */
export function deathRatesByFray(runs: Iterable<Run>, expedition: ExpeditionId, pirates?: ReadonlySet<string>): FrayDeathRate[] {
  const groups = new Map<number, FrayDeathRate>();
  const allowed = pirates && new Set([...pirates].map(name => name.toLowerCase()));
  for (const run of runs) {
    if (!eligibleDeathRun(run, expedition)) continue;
    for (const { number, counted, deaths } of countedDeathFrays(run, expedition)) {
      const keys = [...counted.keys()].filter(key => !allowed || allowed.has(key));
      if (!keys.length) continue;
      const rate = groups.get(number) ?? { fray: number, fights: 0, pirateFrays: 0, died: 0, rate: 0 };
      rate.fights++;
      rate.pirateFrays += keys.length;
      rate.died += keys.filter(key => deaths.has(key)).length;
      rate.rate = rate.died / rate.pirateFrays;
      groups.set(number, rate);
    }
  }
  return sortDeathRatesByFray([...groups.values()], 'fray', false);
}

export function sortDeathRatesByFray(rates: readonly FrayDeathRate[], key: FrayDeathRateColumn, descending: boolean): FrayDeathRate[] {
  return [...rates].sort((a, b) => (descending ? b[key] - a[key] : a[key] - b[key]) || a.fray - b.fray);
}

export interface DeathRateSummary {
  pirates: number;
  frays: number;
  died: number;
  overall: number | null;
  perPirate: number | null;
}

/** Pooled deaths per pirate-fray versus the equally weighted mean of individual rates. */
export function deathRateSummary(rates: readonly DeathRate[]): DeathRateSummary {
  const counted = rates.filter(rate => rate.frays > 0);
  const frays = counted.reduce((sum, rate) => sum + rate.frays, 0);
  const died = counted.reduce((sum, rate) => sum + rate.died, 0);
  return {
    pirates: counted.length, frays, died,
    overall: frays ? died / frays : null,
    perPirate: counted.length ? counted.reduce((sum, rate) => sum + rate.died / rate.frays, 0) / counted.length : null,
  };
}

export type DeathRateColumn = 'pirate' | 'voyages' | 'frays' | 'died' | 'rate';

/**
 * Death rates sorted by one column, names A–Z or numbers low first unless descending.
 * Ties fall back to most frays, then name.
 */
export function sortDeathRates(rates: readonly DeathRate[], key: DeathRateColumn, descending: boolean): DeathRate[] {
  return [...rates].sort((a, b) => {
    const order = key === 'pirate' ? a.pirate.localeCompare(b.pirate) : a[key] - b[key];
    return (descending ? -order : order) || b.frays - a.frays || a.pirate.localeCompare(b.pirate);
  });
}

/** The log date of a voyage, YYYY-MM-DD, as the chatlog's day header gives it; null when undated. */
export function voyageDay(run: Pick<Run, 'startedAt'>): string | null {
  return run.startedAt === null ? null : new Date(run.startedAt).toISOString().slice(0, 10);
}

/**
 * Whether a voyage started between two log dates (YYYY-MM-DD), both days included. An empty bound
 * is open. Undated voyages only pass when neither bound is set.
 */
export function inDateRange(run: Pick<Run, 'startedAt'>, from: string, to: string): boolean {
  if (!from && !to) return true;
  const day = voyageDay(run);
  return day !== null && (!from || day >= from) && (!to || day <= to);
}
