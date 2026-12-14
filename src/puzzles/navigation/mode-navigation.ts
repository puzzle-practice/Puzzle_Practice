import type { Panel } from '../../core/panel';

type ModePage = 'navigation' | 'dennav-tutorial';
let settingsFor: ModePage | null = null;

// These modes use separate pages, but changing Mode should keep the settings panel open.
export function changeModePage(page: ModePage): void {
  settingsFor = page;
  location.hash = `#/${page}`;
}

export function restoreModeSettings(panel: Panel, page: ModePage): void {
  if (settingsFor !== page) return;
  settingsFor = null;
  panel.show('Settings');
}

// A different destination cancels a pending mode switch, including during loading.
window.addEventListener('hashchange', () => {
  if (settingsFor && location.hash !== `#/${settingsFor}`) settingsFor = null;
});
