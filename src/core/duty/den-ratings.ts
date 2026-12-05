import { rate } from './ratings';

// Provisional Werewolf Isle boundaries inferred from reports, not confirmed game constants.
// Entries are Lethargic through Frenetic; lower scores are Asleep. Do not extrapolate tiers.
const FORAGE_PER_MINUTE = [1.75, 3.5, 5.25, 7, 8.75];
const FORAGE_MINIMUM_TOTALS = [2, 4, 6, 7, 9];
// One normalized unit is a single on a 3/2/1 board (125 raw points).
// These are 0.5-unit steps expressed in raw points; no minimum totals are known.
const NAVIGATION_PER_MINUTE = [62.5, 125, 187.5, 250, 312.5];

/** Actual cumulative station time in seconds, excluding pauses; null means unknown. */
function ratePerMinute(score: number, seconds: number | null | undefined, cutoffs: readonly number[]): number | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || !Number.isFinite(score) || score < 0) return null;
  return rate(score * 60 / seconds, cutoffs, true);
}

/** Wolf Boxes + 2×Lunar Lockers + 3×Dire Chests; both rate and total gates are inclusive. */
export function rateDenForage(crates: readonly number[], seconds: number | null | undefined): number | null {
  const score = crates[0] + 2 * crates[1] + 3 * crates[2];
  const speed = ratePerMinute(score, seconds, FORAGE_PER_MINUTE);
  return speed === null ? null : Math.min(speed, rate(score, FORAGE_MINIMUM_TOTALS, true));
}

/** The simulator already stores raw constellation points: do not multiply the score by 125. */
export function rateDenNavigation(score: number, seconds: number | null | undefined): number | null {
  return ratePerMinute(score, seconds, NAVIGATION_PER_MINUTE);
}
