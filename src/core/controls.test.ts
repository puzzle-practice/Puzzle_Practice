import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('saved keybinds', () => {
  it('persists an unset key through reload, disables its default and aliases, and restores them on reset', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    let controls = await import('./controls');
    expect(controls.keyFor('test', 'swap', 'Space')).toBe('space');
    expect(controls.keyMatches('Enter', 'test', 'swap', 'Space', ['Enter'])).toBe(true);
    expect(controls.setKey('test', 'swap', '   ')).toBe(true);
    vi.resetModules();
    controls = await import('./controls');
    expect(controls.keyFor('test', 'swap', 'Space')).toBe('');
    for (const key of ['Space', 'Enter', '']) {
      expect(controls.keyMatches(key, 'test', 'swap', 'Space', ['Enter'])).toBe(false);
    }
    controls.resetKeys('test');
    expect(controls.keyFor('test', 'swap', 'Space')).toBe('space');
    expect(controls.keyMatches('Enter', 'test', 'swap', 'Space', ['Enter'])).toBe(true);
  });

  it('matches a customized key without retaining the default aliases', async () => {
    const { setKey, keyFor, keyMatches } = await import('./controls');
    setKey('test', 'swap', ' LEFT ');
    expect(keyFor('test', 'swap', 'Space')).toBe('arrowleft');
    expect(keyMatches('ArrowLeft', 'test', 'swap', 'Space', ['Enter'])).toBe(true);
    expect(keyMatches('Enter', 'test', 'swap', 'Space', ['Enter'])).toBe(false);
  });
});
