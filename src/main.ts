// The shell: a landing page listing every puzzle, and a page per puzzle.
// Routing uses the URL hash (#/forage) so it works on GitHub Pages without game rewrites.
import './style.css';
import { runPuzzle, type RunningPuzzle } from './core/host';
import { puzzles } from './core/registry';
import { clearLoadRecovery, reloadUpdatedPage } from './core/load-recovery';
import { setNoIndex, showVoyageRecords } from './voyage-records/page';
import { showShipwideRecords } from './voyage-records/shipwide-page';
import { showDnavPlanner } from './dnav-planner/page';
import {
  chooseBackupFolder,
  clearSavedDataCategory,
  exportCompleteBackup,
  exportScoreHistory,
  getDataBackupStatus,
  getSavedDataSummary,
  initializeDataBackups,
  loadFromBackupFolder,
  importCompleteBackup,
  saveToBackupFolder,
  subscribeDataBackupStatus,
  type SavedDataSummary,
} from './core/data-backups';
import { confirmSavedDataDeletion } from './core/data-clear-dialog';
import type { SavedDataCategory } from './core/storage';
import { getThemePreference, initializeTheme, setThemePreference, subscribeTheme, type ThemePreference } from './core/theme';

const app = document.querySelector<HTMLDivElement>('#app')!;
initializeTheme();
const themeSelect: HTMLSelectElement = el('select', { id: 'site-theme', className: 'panel-select' },
  el('option', { value: 'system' }, 'System default'),
  el('option', { value: 'light' }, 'Light'),
  el('option', { value: 'dark' }, 'Dark'),
);
const themeControl = el('label', { className: 'site-theme', htmlFor: 'site-theme' }, 'Theme', themeSelect);
themeSelect.value = getThemePreference();
themeSelect.addEventListener('change', () => setThemePreference(themeSelect.value as ThemePreference));
subscribeTheme(() => { themeSelect.value = getThemePreference(); });
let running: RunningPuzzle | null = null;
let loading: AbortController | null = null;
let navigation = 0;
let unsubscribeBackupStatus = () => {};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function showLanding(): void {
  unsubscribeBackupStatus();
  document.title = 'Puzzle Practice';
  const cards = puzzles.filter(({ meta }) => !meta.hidden).map(({ id, meta }) =>
    el(
      'a',
      { className: 'card', href: `#/${id}` },
      ...(meta.thumbnail ? [el('img', { src: meta.thumbnail, alt: '', className: 'thumb' })] : []),
      el('h2', {}, meta.title),
    ),
  );
  app.replaceChildren(
    el('header', { className: 'site' }, el('h1', {}, 'Puzzle Practice')),
    el('main', { className: 'grid' }, ...cards),
    el(
      'a',
      { className: 'records-link', href: '#/voyage-records' },
      el('strong', {}, 'Voyage Records'),
      el('span', {}, 'Your personal bests and the global records for Woodhallow, Cursed Isles and Vampire Lairs'),
      el('span', { className: 'records-link-arrow' }, '→'),
    ),
    el(
      'a',
      { className: 'records-link', href: '#/dnav-planner' },
      el('strong', {}, 'Solo Dnav Planner'),
      el('span', {}, 'The fastest lines to clear each Woodhallow werewolf wave on your own'),
      el('span', { className: 'records-link-arrow' }, '→'),
    ),
    backupFooter(),
  );
}

/** Global score, replay, and settings backups are managed from the landing page. */
function backupFooter(): HTMLElement {
  const button = (label: string, onClick: () => void) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'panel-button';
    node.textContent = label;
    node.addEventListener('click', onClick);
    return node;
  };
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    try {
      const json = await chosen.text();
      const count = await importCompleteBackup(json);
      window.alert(`Merged ${count} saved item${count === 1 ? '' : 's'}.`);
    } catch {
      window.alert("That file isn't a Puzzle Practice backup.");
    }
  });
  const save = button('Back up', () => void (async () => {
    try {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([await exportCompleteBackup()], { type: 'application/json' }));
      link.download = `puzzle-practice-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch { window.alert('The complete backup could not be exported. Check browser storage and folder access.'); }
  })());
  const restore = button('Restore backup file', () => file.click());
  const scores = button('Export scores', () => void (async () => {
    try {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([await exportScoreHistory()], { type: 'application/json' }));
      link.download = `puzzle-practice-scores-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch { window.alert('Scores could not be exported. Check browser storage and folder access.'); }
  })());
  const chooseFolder = button('Choose PC folder', () => void chooseBackupFolder());
  const loadFolder = button('Load from folder', () => void loadFromBackupFolder());
  const saveFolder = button('Save to folder', () => void saveToBackupFolder());
  const categories: { value: SavedDataCategory; label: string; action: string; kept: string }[] = [
    { value: 'replays', label: 'Replays only', action: 'Delete replays', kept: 'Scores, settings and your pirate profile are kept.' },
    { value: 'scores', label: 'Score history only', action: 'Delete score history', kept: 'Replays, settings and your pirate profile are kept.' },
    { value: 'settings', label: 'Settings and profile only', action: 'Reset settings and profile', kept: 'Replays and score history are kept.' },
    { value: 'all', label: 'Everything', action: 'Clear all saved data', kept: '' },
  ];
  const categorySelect = document.createElement('select');
  categorySelect.className = 'panel-select';
  categorySelect.setAttribute('aria-label', 'Saved data to delete');
  for (const category of categories) categorySelect.append(el('option', { value: category.value }, category.label));
  const clearData = button(categories[0].action, () => void (async () => {
    const selected = categories.find((category) => category.value === categorySelect.value)!;
    let summary: SavedDataSummary | null = null;
    try {
      summary = await getSavedDataSummary(selected.value);
    } catch { /* Unreadable storage can still be cleared, with unavailable counts shown. */ }
    if (!clearData.isConnected || !(await confirmSavedDataDeletion({ ...selected, category: selected.value, summary }))) return;
    try {
      await clearSavedDataCategory(selected.value);
      window.location.reload();
    } catch {
      window.alert('Some saved data could not be cleared. Check browser storage access and try again.');
    }
  })());
  categorySelect.addEventListener('change', () => {
    clearData.textContent = categories.find((category) => category.value === categorySelect.value)!.action;
  });
  clearData.classList.add('clear-data-button');
  const folderButtons = document.createElement('div');
  folderButtons.className = 'panel-buttons';
  folderButtons.append(chooseFolder, loadFolder, saveFolder);
  const fileButtons = document.createElement('div');
  fileButtons.className = 'panel-buttons';
  fileButtons.append(save, restore, scores, file);
  const statusLine = el('p', { className: 'backup-status', role: 'status' });
  statusLine.setAttribute('aria-live', 'polite');
  const syncButtons = () => {
    const status = getDataBackupStatus();
    statusLine.textContent = status.message;
    chooseFolder.disabled = !status.folderSupported || status.busy;
    chooseFolder.textContent = status.folderSupported
      ? status.folderSelected ? 'Choose another folder' : 'Choose PC folder'
      : 'Folder backup unavailable';
    loadFolder.hidden = !status.folderSelected || !status.folderBackupFound;
    saveFolder.hidden = !status.folderSelected;
    loadFolder.disabled = status.busy;
    saveFolder.disabled = status.busy;
    for (const node of [save, restore, scores, clearData]) node.disabled = status.busy;
    categorySelect.disabled = status.busy;
  };
  unsubscribeBackupStatus = subscribeDataBackupStatus(syncButtons);
  syncButtons();
  const footer = document.createElement('footer');
  footer.className = 'about backup';
  footer.append(
    statusLine,
    folderButtons,
    fileButtons,
    el('div', { className: 'panel-buttons clear-data' }, categorySelect, clearData),
  );
  return footer;
}

async function showPuzzle(id: string): Promise<void> {
  const entry = puzzles.find((p) => p.id === id);
  if (!entry) {
    location.hash = '#/';
    return;
  }
  const ticket = ++navigation;
  loading?.abort();
  const controller = new AbortController();
  loading = controller;
  const { meta } = entry;
  document.title = `${meta.title} · Puzzle Practice`;
  const canvas = el('canvas', { className: 'game', tabIndex: 0 });
  canvas.style.aspectRatio = `${meta.width ?? 800} / ${meta.height ?? 600}`;
  const status = el('p', { className: 'status' }, 'Loading…');
  const panel = el('aside', { className: 'panel' });
  app.replaceChildren(
    el('header', { className: 'bar' }, el('a', { href: '#/', className: 'back' }, '← All puzzles'), el('h1', {}, meta.title)),
    el(
      'main',
      { className: 'play' },
      el('div', { className: 'stage' }, canvas, status),
      panel,
    ),
    el(
      'footer',
      { className: 'about' },
      el('p', { className: 'credits' }, 'Based on Puzzle Pirates, created by Three Rings Design and now operated by Grey Havens.'),
      el('p', { className: 'credits' }, id === 'blacksmithing' ? 'Adaption by Jice, inspired by Jazz.' : 'Adaptation by Jice.'),
    ),
  );
  try {
    const factory = await entry.load();
    if (ticket !== navigation) return;
    const started = await runPuzzle(canvas, panel, id, meta, factory, controller.signal);
    if (ticket !== navigation) {
      started.stop();
      return;
    }
    running = started;
    clearLoadRecovery();
    status.remove();
    canvas.focus();
  } catch (error) {
    if (ticket !== navigation) return;
    if (await reloadUpdatedPage(controller.signal)) return;
    if (ticket !== navigation) return;
    console.error(`Failed to load puzzle ${id}`, error);
    status.replaceChildren(
      'This puzzle could not load. ',
      el('button', { type: 'button', className: 'panel-button', textContent: 'Retry', onclick: () => void showPuzzle(id) }),
    );
  } finally {
    if (loading === controller) loading = null;
  }
}

function route(): void {
  unsubscribeBackupStatus();
  loading?.abort();
  loading = null;
  running?.stop();
  running = null;
  navigation++;
  const id = location.hash.replace(/^#\/?/, '');
  setNoIndex(false);
  if (id === 'voyage-records') showVoyageRecords(app);
  // Only reached by its address; nothing on the site links here.
  else if (id === 'death-rates') showVoyageRecords(app, 'deaths');
  else if (id === 'records') showShipwideRecords(app);
  else if (id === 'dnav-planner') showDnavPlanner(app);
  else if (id) void showPuzzle(id);
  else showLanding();
  app.querySelector('header')?.append(themeControl);
}

let dataReady = false;
/**
 * Shows the page once saved data has been restored, or after a short wait if restoring stalls
 * (another tab holding the backup lock, or a stuck browser store), so the site never stays blank.
 */
function ready(): void {
  if (dataReady) return;
  dataReady = true;
  route();
}
window.addEventListener('hashchange', () => { if (dataReady) route(); });
window.setTimeout(ready, 2000);
void initializeDataBackups().finally(ready);
