import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPuzzleSize, migrateDisplayPreferences, setPuzzleSize, setUpscaledPieces, subscribeDisplay, upscaledPieces } from './display-preferences';
import { Store } from './storage';

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value) });
});

describe('global display preferences', () => {
  it('starts with upscaled artwork fitted to the window when no choice has been saved', () => {
    migrateDisplayPreferences();
    expect(upscaledPieces()).toBe(true);
    expect(getPuzzleSize()).toBe('fit');
  });

  it('preserves explicit original-art and original-size choices after reopening settings', () => {
    setUpscaledPieces(false); setPuzzleSize('current');
    migrateDisplayPreferences();
    expect(upscaledPieces()).toBe(false);
    expect(getPuzzleSize()).toBe('current');
  });

  it('preserves original-art and original-size choices from the earlier SF trial', () => {
    const sf = new Store('swordfight');
    sf.set('upscaledPieces', false); sf.set('puzzleSize', 'current');
    migrateDisplayPreferences();
    expect(upscaledPieces()).toBe(false);
    expect(getPuzzleSize()).toBe('current');
  });

  it('migrates trial choices once and preserves later global choices', () => {
    const sf = new Store('swordfight');
    sf.set('upscaledPieces', true); sf.set('puzzleSize', '1.5');
    migrateDisplayPreferences();
    expect(upscaledPieces()).toBe(true); expect(getPuzzleSize()).toBe('1.5');
    setUpscaledPieces(false); setPuzzleSize('fit');
    migrateDisplayPreferences();
    expect(upscaledPieces()).toBe(false); expect(getPuzzleSize()).toBe('fit');
  });

  it('publishes display changes independently of puzzle settings and removes old listeners', () => {
    const sf = new Store('swordfight'); sf.set('settings', { seed: 123 });
    const listener = vi.fn(), unsubscribe = subscribeDisplay(listener);
    setUpscaledPieces(true); setPuzzleSize('2');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(sf.get('settings', {})).toEqual({ seed: 123 });
    unsubscribe(); setPuzzleSize('1');
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
