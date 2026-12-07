// Published two-minute session thresholds, from Asleep through Frenetic:
// https://yppedia.puzzlepirates.com/Cursed_Isles#Foraging
// https://yppedia.puzzlepirates.com/Vampirate_expedition#Scoring
// Above Frenetic are the simulator's optional extended tiers.
export const GAUNTLET_POINT_CUTOFFS = [3, 6, 9, 12, 15, 20, 25, 30, 35, 40] as const;
// YPPedia's haul ranges overlap at 3/5/6/8; use the minimum stated for each tier.
export const LAIR_HAUL_CUTOFFS = [2, 3, 5, 6, 8] as const;

/** Equivalent two-minute total at this session's pace. Callers supply their pause-free clock.
 * Timed sessions can finish settling after the deadline; that adds no time to the denominator.
 * A zero limit means unlimited; early stops use the time actually played.
 */
export function twoMinuteScore(score: number, elapsedMs: number, limitMs = 0): number | null {
  if (!Number.isFinite(score) || !Number.isFinite(elapsedMs) || elapsedMs <= 0) return null;
  const duration = limitMs > 0 ? Math.min(elapsedMs, limitMs) : elapsedMs;
  return score * 120000 / duration;
}
