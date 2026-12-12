import { Store } from './storage';

export const PUZZLE_SIZES = [
  { value: 'current', label: 'Default' },
  { value: 'fit', label: 'Fit window' },
  { value: '1', label: '100%' },
  { value: '1.25', label: '125%' },
  { value: '1.5', label: '150%' },
  { value: '2', label: '200%' },
] as const;
export type PuzzleSize = typeof PUZZLE_SIZES[number]['value'];

const preferences = new Store('global');
const listeners = new Set<() => void>();

export function puzzleSize(value: unknown): PuzzleSize {
  return PUZZLE_SIZES.find(option => option.value === value)?.value ?? 'current';
}

/** Carry the local SF trial's choices over once, without replacing global choices. */
export function migrateDisplayPreferences(): void {
  const sf = new Store('swordfight');
  let changed = false;
  for (const key of ['upscaledPieces', 'puzzleSize'] as const) {
    if (preferences.get<unknown>(key, null) !== null) continue;
    const old = sf.get<unknown>(key, null);
    if (old !== null) {
      preferences.set(key, key === 'puzzleSize' ? puzzleSize(old) : old === true);
      changed = true;
    }
  }
  if (changed) listeners.forEach(listener => listener());
}

export const upscaledPieces = (): boolean => preferences.get<unknown>('upscaledPieces', false) === true;
export const getPuzzleSize = (): PuzzleSize => puzzleSize(preferences.get<unknown>('puzzleSize', 'current'));

export function setUpscaledPieces(on: boolean): void {
  preferences.set('upscaledPieces', on);
  listeners.forEach(listener => listener());
}

export function setPuzzleSize(size: PuzzleSize): void {
  preferences.set('puzzleSize', size);
  listeners.forEach(listener => listener());
}

export function subscribeDisplay(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
