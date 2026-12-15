import { HaulBoard } from './logic';
import { WerewolfHaulBoard } from './werewolf';

// Keep existing IDs so saved settings, bests and historical replays retain their rules.
export const GAME_MODES = [
  { value: 'chests2', label: 'Vampire', chests: 2, artwork: 'vampirate' },
  { value: 'wolves', label: 'Wolves', chests: 2, artwork: 'werewolf' },
  { value: 'chests1', label: 'Atlantis', chests: 1, artwork: 'haunted' },
  { value: '0', label: 'Expedition', chests: 0, artwork: 'classic' },
] as const;

export const gameMode = (mode: string) => GAME_MODES.find(option => option.value === mode);

// Both squares of a 2x2 chest must fit in columns 3-6 (zero-based [2, 6)).
class WolvesBoard extends HaulBoard {
  override findChestPosition(size: number): number { return super.findChestPosition(size, 2, 6); }
}
class WolvesMoonBoard extends WerewolfHaulBoard {
  override findChestPosition(size: number): number { return super.findChestPosition(size, 2, 6); }
}

export function createHaulBoard(random: () => number, mode: string, moons: boolean): HaulBoard {
  if (mode === 'wolves') return moons ? new WolvesMoonBoard(random) : new WolvesBoard(random);
  return moons ? new WerewolfHaulBoard(random) : new HaulBoard(random);
}
