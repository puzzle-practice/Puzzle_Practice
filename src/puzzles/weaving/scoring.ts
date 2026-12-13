import type { Group } from './logic';

/** Unbeweavable doubles this clear step when all four colours clear together. */
export function unbeweavable(groups: readonly Group[]): boolean {
  return new Set(groups.map(group => group.colour)).size === 4;
}

/** One point per thread, with the chain, simultaneous-group and Unbeweavable multipliers.
 * Sparkly threads' additional value is unverified and is not included.
 */
export function clearPoints(groups: readonly Group[], chain: number): number {
  const threads = groups.reduce((sum, group) => sum + group.cells.length, 0);
  return threads * chain * (1 + groups.length) / 2 * (unbeweavable(groups) ? 2 : 1);
}
