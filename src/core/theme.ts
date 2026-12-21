import { Store } from './storage';

export type ThemePreference = 'system' | 'light' | 'dark';
export const THEME_STORAGE_KEY = 'puzzle-practice:global:theme';
const store = new Store('global');
const listeners = new Set<() => void>();
let preference: ThemePreference = 'system';
let savedPreference: ThemePreference = 'system';
let apply = () => {};

export function themePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

const read = () => themePreference(store.get<unknown>('theme', 'system'));
export const getThemePreference = (): ThemePreference => preference;

export function setThemePreference(value: ThemePreference): void {
  preference = themePreference(value);
  store.set('theme', preference);
  savedPreference = read();
  apply();
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Keep the page, native controls and other open tabs in step with the chosen theme. */
export function initializeTheme(): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  preference = savedPreference = read();
  apply = () => {
    const theme = preference === 'system' ? media.matches ? 'dark' : 'light' : preference;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    listeners.forEach(listener => listener());
  };
  const refresh = () => {
    const next = read();
    // Preserve a session-only choice when storage is blocked or full.
    if (next === savedPreference) return;
    preference = savedPreference = next;
    apply();
  };
  const storageChanged = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) refresh();
  };
  media.addEventListener('change', apply);
  window.addEventListener('storage', storageChanged);
  window.addEventListener('puzzle-practice-data-changed', refresh);
  apply();
  return () => {
    media.removeEventListener('change', apply);
    window.removeEventListener('storage', storageChanged);
    window.removeEventListener('puzzle-practice-data-changed', refresh);
    apply = () => {};
  };
}
