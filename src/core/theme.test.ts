import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import html from '../../index.html?raw';
import { exportAll, importAll } from './storage';

let values: Map<string, string>;
let media: EventTarget & { matches: boolean };
let root: { dataset: { theme?: string }; style: { colorScheme?: string } };
let theme: typeof import('./theme');
let stop = () => {};
const changed = () => window.dispatchEvent(new Event('puzzle-practice-data-changed'));
const systemDark = (dark: boolean) => { media.matches = dark; media.dispatchEvent(new Event('change')); };

beforeEach(async () => {
  vi.resetModules();
  values = new Map();
  media = Object.assign(new EventTarget(), { matches: false });
  root = { dataset: {}, style: {} };
  const matchMedia = vi.fn(() => media);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size; },
  });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia }));
  vi.stubGlobal('document', { documentElement: root });
  theme = await import('./theme');
});

afterEach(() => { stop(); vi.unstubAllGlobals(); });

describe('site colour preference', () => {
  it('defaults to the browser preference and follows changes in either direction', () => {
    stop = theme.initializeTheme();
    expect(theme.getThemePreference()).toBe('system');
    expect(root.dataset.theme).toBe('light');
    systemDark(true);
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    systemDark(false);
    expect(root.dataset.theme).toBe('light');
  });

  it('keeps explicit choices through browser changes and resumes System immediately', () => {
    stop = theme.initializeTheme();
    theme.setThemePreference('dark');
    systemDark(false);
    expect(root.dataset.theme).toBe('dark');
    expect(JSON.parse(values.get(theme.THEME_STORAGE_KEY)!)).toBe('dark');
    theme.setThemePreference('light');
    systemDark(true);
    expect(root.dataset.theme).toBe('light');
    theme.setThemePreference('system');
    expect(root.dataset.theme).toBe('dark');
  });

  it('restores a saved choice on a fresh page', () => {
    values.set(theme.THEME_STORAGE_KEY, '"dark"');
    stop = theme.initializeTheme();
    expect(root.dataset.theme).toBe('dark');
    expect(theme.getThemePreference()).toBe('dark');
  });

  it('includes the preference in settings backups and applies a restored choice', () => {
    stop = theme.initializeTheme();
    theme.setThemePreference('dark');
    const backup = exportAll();
    theme.setThemePreference('light');
    importAll(backup);
    expect(root.dataset.theme).toBe('dark');
    expect(theme.getThemePreference()).toBe('dark');
  });

  it('updates from another tab and returns to System when saved data is cleared', () => {
    stop = theme.initializeTheme();
    const storageEvent = (key: string | null) => window.dispatchEvent(Object.assign(new Event('storage'), { key }));
    values.set(theme.THEME_STORAGE_KEY, '"dark"');
    storageEvent(theme.THEME_STORAGE_KEY);
    expect(root.dataset.theme).toBe('dark');
    values.clear();
    storageEvent(null);
    expect(theme.getThemePreference()).toBe('system');
    expect(root.dataset.theme).toBe('light');
  });

  it('keeps a session choice when storage is blocked, even after other settings change', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    stop = theme.initializeTheme();
    theme.setThemePreference('dark');
    changed();
    systemDark(false);
    expect(root.dataset.theme).toBe('dark');
    expect(theme.getThemePreference()).toBe('dark');
  });

  it('unsubscribes preference controls and page listeners', () => {
    stop = theme.initializeTheme();
    const listener = vi.fn();
    const unsubscribe = theme.subscribeTheme(listener);
    theme.setThemePreference('dark');
    expect(listener).toHaveBeenCalled();
    unsubscribe();
    listener.mockClear();
    theme.setThemePreference('system');
    expect(listener).not.toHaveBeenCalled();
    stop();
    systemDark(true);
    expect(root.dataset.theme).toBe('light');
  });

  it.each(['"light"', '"dark"', '"system"', '"unknown"', '{broken', 'null'])('matches the pre-paint theme for stored value %s', (raw) => {
    values.set(theme.THEME_STORAGE_KEY, raw);
    systemDark(true);
    const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
    new Function('localStorage', 'matchMedia', 'document', script)(localStorage, window.matchMedia, document);
    const firstPaint = root.dataset.theme;
    stop = theme.initializeTheme();
    expect(root.dataset.theme).toBe(firstPaint);
    expect(theme.getThemePreference()).toBe(raw === '"light"' ? 'light' : raw === '"dark"' ? 'dark' : 'system');
  });
});
