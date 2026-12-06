import type { SavedDataSummary } from './data-backups';
import type { SavedDataCategory } from './storage';

interface DeletionConfirmation {
  action: string;
  category: SavedDataCategory;
  kept: string;
  summary: SavedDataSummary | null;
}

/** A modal keeps the destructive action separate from the data that will be preserved. */
export function confirmSavedDataDeletion({ action, category, kept, summary }: DeletionConfirmation): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'data-clear-dialog';
  dialog.setAttribute('aria-labelledby', 'data-clear-title');
  dialog.setAttribute('aria-describedby', 'data-clear-warning');
  const node = (tag: string, text: string, className = '') => {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const title = node('h2', `${action}?`);
  title.id = 'data-clear-title';
  dialog.append(title, node('p', 'From this browser', 'data-clear-context'));
  dialog.append(node('h3', 'Will be deleted'));
  if (summary) {
    const list = document.createElement('dl');
    const row = (label: string, value: string) => {
      const description = document.createElement('dd');
      description.append(node('strong', value));
      list.append(node('dt', label), description);
    };
    if (category === 'all' || category === 'replays') row('Replays', summary.replays.toLocaleString());
    if (category === 'all' || category === 'scores') row('Saved scores', summary.scores.toLocaleString());
    if (category === 'all' || category === 'settings') row('Settings/profile entries', summary.settings.toLocaleString());
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const unit = summary.bytes ? Math.min(Math.floor(Math.log(summary.bytes) / Math.log(1024)), units.length - 1) : 0;
    const size = (summary.bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: unit ? 1 : 0 });
    row('Estimated total size', `${size} ${units[unit]}`);
    dialog.append(list);
  } else dialog.append(node('p', 'Counts and total size unavailable: some browser data could not be read.'));
  const preserved = node('div', '', 'data-clear-kept');
  preserved.append(node('h3', 'Kept'));
  if (kept) preserved.append(node('p', kept));
  preserved.append(node('p', 'Downloaded backups and PC folder files.'));
  dialog.append(preserved);
  const folder = document.createElement('p');
  folder.append(node('strong', 'Backup folder will be disconnected.'));
  const warning = node('p', '', 'data-clear-warning');
  warning.id = 'data-clear-warning';
  warning.append(node('strong', 'This cannot be undone.'));
  dialog.append(folder, node('p', 'Close other Puzzle Practice tabs first.', 'data-clear-context'), warning);
  const form = document.createElement('form');
  form.method = 'dialog';
  form.className = 'data-clear-actions';
  const cancel = document.createElement('button');
  cancel.className = 'panel-button';
  cancel.textContent = 'Cancel';
  cancel.value = 'cancel';
  cancel.autofocus = true;
  const confirm = document.createElement('button');
  confirm.className = 'panel-button data-clear-confirm';
  confirm.textContent = action;
  confirm.value = 'delete';
  form.append(cancel, confirm);
  dialog.append(form);
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    if (event.shiftKey && document.activeElement === cancel) { event.preventDefault(); confirm.focus(); }
    else if (!event.shiftKey && document.activeElement === confirm) { event.preventDefault(); cancel.focus(); }
  });
  return new Promise((resolve) => {
    const cancelNavigation = () => dialog.close('cancel');
    window.addEventListener('hashchange', cancelNavigation);
    dialog.addEventListener('close', () => {
      window.removeEventListener('hashchange', cancelNavigation);
      dialog.remove();
      resolve(dialog.returnValue === 'delete');
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}
