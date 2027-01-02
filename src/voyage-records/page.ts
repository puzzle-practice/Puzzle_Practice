// The Voyage Records page: pick chatlogs, see personal bests by voyage type and crew size.
// Logs are read in the browser and never leave it. They stay loaded until the page is reloaded.
import { ICONS, type Icon } from '../core/duty/icons';
import batIcon from './media/bat.png?url';
import cursedChartIcon from './media/cursed_chart.png?url';
import serpentIcon from './media/serpent.png?url';
import squirrelIcon from './media/squirrel.png?url';
import vampireReliquaryIcon from './media/vampire_reliquary.png?url';
import wayfinderIcon from './media/wolf_skull_wayfinder.png?url';
import { recordsSwitch } from './switch';
import { againstRecords, claimedRecords, exportRecords, recordsMessage, standingFor, type AgainstRecord, type Standing } from './known-records';
import { ignoredRun, runId, withoutIgnoredRuns, type IgnoredRun } from './run-preferences';
import { debugExport, DEBUG_LOG_INCLUDES } from './debug-log';
import { BARON_PHASES, baronRates, baronPhaseTotals, baronRateValue, sortBaronRates, type BaronEncounter, type BaronRateColumn } from './baron-rates';
import { mergeBaronSources, parseVoyageFile, type ImportedBaronBout } from './baron-import';
import {
  deathRateMinimumCrew,
  DEATH_RATE_VOYAGES,
  pirateDeathRatesByFray,
  pirateFrayDeathRateValue,
  sortPirateFrayDeathRates,
  type PirateFrayDeathRateColumn,
  deathRateSummary,
  inDateRange,
  sortDeathRates,
  voyageDay,
  type DeathRate,
  type DeathRateColumn,
} from './death-rates';
import {
  askToReadLog,
  canReadLog,
  canRememberLogs,
  loadIgnored,
  loadIgnoredRuns,
  loadDebugMode,
  pickLogHandles,
  saveIgnored,
  saveIgnoredRuns,
  saveDebugMode,
  saveLogHandles,
  savedLogHandles,
  type LogHandle,
} from './saved';
import {
  byName,
  cleanIgnoreList,
  expeditions,
  expectedFamiliars,
  mergeRuns,
  personalBests,
  recordsByCrewSize,
  topChestShare,
  withoutIgnored,
  type CrewRecord,
  type ExpeditionId,
  type NewBest,
  type Run,
} from './records';

interface LoadedLog {
  id: string;
  name: string;
  runs: Run[];
  bouts: ImportedBaronBout[];
  error: string | null;
  /** Only logs chosen with the browser's file picker can be reopened on the next visit. */
  handle?: LogHandle;
}

interface LogSource {
  file: File;
  handle?: LogHandle;
}

/** Tier 3 to tier 1, as in Run.loot. */
export const CHEST_ICONS: Record<ExpeditionId, [string, string, string]> = {
  woodhallow: ['werewolf-chest-large', 'werewolf-chest-medium', 'werewolf-chest-small'],
  cursedIsles: ['ci-cursed-chest', 'ci-fetish-jar', 'ci-bone-box'],
  vampireLairs: ['vampirate-chest-large', 'vampirate-chest-medium', 'vampirate-chest-small'],
};
/** The familiar each voyage's tier 3 chests can hold. */
export const FAMILIARS: Record<ExpeditionId, { name: string; icon: string }> = {
  woodhallow: { name: 'squirrels', icon: squirrelIcon },
  cursedIsles: { name: 'serpents', icon: serpentIcon },
  vampireLairs: { name: 'bats', icon: batIcon },
};
/** The item that leads a crew to each voyage. */
export const VOYAGE_ITEMS: Record<ExpeditionId, string> = {
  woodhallow: wayfinderIcon,
  cursedIsles: cursedChartIcon,
  vampireLairs: vampireReliquaryIcon,
};
const EXPEDITION_IDS = Object.keys(expeditions) as ExpeditionId[];
const SHEET_WIDTH = 36;
const SHEET_HEIGHT = 12;
const VOYAGES_PER_PAGE = 20;
/** Pirates on each page of the death-rate table. */
const DEATH_RATES_PER_PAGE = 50;

// Chatlog times are the ones written in the log, stored as if UTC, so they are shown back as UTC.
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const count = new Intl.NumberFormat();
const shareFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const familiarFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 });
const averagePercentFormat = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
/** The fewest frays a pirate can need before their death rate is listed. */
const DEATH_MINIMUMS = [1, 10, 25, 50];

const state = {
  logs: [] as LoadedLog[],
  reading: 0,
  expedition: null as ExpeditionId | null,
  ocean: null as string | null,
  openCrew: null as number | null,
  sort: 'newest' as 'newest' | 'score',
  voyagePage: 0,
  /** True on the death rates page (#/death-rates), which covers Woodhallow, Vampire Lairs and Cursed Isles. */
  deathsView: false,
  baronView: false,
  baronPhase: null as number | null,
  baronSort: { key: 'bouts' as BaronRateColumn, descending: true },
  deathSort: { key: 'frays' as DeathRateColumn, descending: true },
  deathBreakdown: 'pirate' as 'pirate' | 'fray',
  deathFraySort: { key: 'frays' as PirateFrayDeathRateColumn, descending: true },
  deathMinimum: 1,
  /** Death rates only count voyages from this log date to this one (YYYY-MM-DD); empty is open. */
  deathFrom: '',
  deathTo: '',
  deathPage: 0,
  ignored: loadIgnored(),
  ignoredRuns: loadIgnoredRuns(),
  debug: loadDebugMode(),
  notice: null as { message: string; undoId?: string } | null,
  ignoreOpen: false,
  /** Saved logs the browser needs a click to reopen. */
  pendingLogs: [] as LogHandle[],
  restored: false,
};
let renderPage = () => {};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string | null)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child !== null));
  return node;
}

function button(label: string | Node, className: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function plural(amount: number, one: string, many = `${one}s`): string {
  return `${count.format(amount)} ${amount === 1 ? one : many}`;
}

export function chestIcon(name: string, title: string, scale = 2): HTMLElement {
  const icon: Icon = ICONS[name];
  const [x, y, w, h] = icon.area;
  const node = el('span', 'vr-chest');
  node.title = title;
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', title);
  node.style.width = `${w * scale}px`;
  node.style.height = `${h * scale}px`;
  node.style.backgroundImage = `url("${icon.url}")`;
  node.style.backgroundSize = `${SHEET_WIDTH * scale}px ${SHEET_HEIGHT * scale}px`;
  node.style.backgroundPosition = `${-x * scale}px ${-y * scale}px`;
  return node;
}

function formatDate(run: Run, withTime = false): string {
  if (run.startedAt === null) return 'Undated';
  return (withTime ? dateTimeFormat : dateFormat).format(run.startedAt);
}

function oceanKey(run: Run): string {
  return run.ocean ?? '';
}

function oceanName(key: string): string {
  return key ? `${key[0].toUpperCase()}${key.slice(1)}` : 'Unknown ocean';
}

function mostCommon<T>(values: T[]): T | null {
  const tally = new Map<T, number>();
  for (const value of values) tally.set(value, (tally.get(value) ?? 0) + 1);
  return [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

async function addFiles(sources: LogSource[]): Promise<void> {
  const fresh = sources.filter(({ file }) => !state.logs.some((log) => log.id === fileId(file)));
  if (!fresh.length) return;
  state.reading += fresh.length;
  renderPage();
  const loaded = await Promise.all(fresh.map(async ({ file, handle }): Promise<LoadedLog> => {
    const id = fileId(file);
    try {
      return { id, name: file.name, ...await parseVoyageFile(file), error: null, handle };
    } catch (error) {
      const unreadable = error instanceof Error && error.message.includes('ocean')
        ? 'This log mixes oceans, so it was skipped.'
        : error instanceof Error && error.message.startsWith('Invalid Baron JSONL') ? error.message
        : "This file couldn't be read.";
      return { id, name: file.name, runs: [], bouts: [], error: unreadable, handle };
    }
  }));
  state.reading -= fresh.length;
  state.logs.push(...loaded.filter((log) => !state.logs.some((other) => other.id === log.id)));
  if (state.deathsView && !state.logs.some(log => log.runs.length) && state.logs.some(log => log.bouts.length)) state.baronView = true;
  state.expedition = null;
  state.ocean = null;
  state.openCrew = null;
  state.voyagePage = 0;
  state.deathPage = 0;
  rememberLogs();
  renderPage();
}

function rememberLogs(): void {
  const handles = state.logs.flatMap((log) => (log.handle ? [log.handle] : []));
  void saveLogHandles([...handles, ...state.pendingLogs]);
}

/** A saved log that has since been moved or deleted drops out of the list. */
async function addHandles(handles: LogHandle[]): Promise<void> {
  const sources = await Promise.all(handles.map(async (handle): Promise<LogSource | null> => {
    try {
      return { file: await handle.getFile(), handle };
    } catch {
      return null;
    }
  }));
  await addFiles(sources.filter((source) => source !== null));
  rememberLogs();
}

async function restoreLogs(): Promise<void> {
  if (state.restored) return;
  state.restored = true;
  const handles = await savedLogHandles();
  const readable = await Promise.all(handles.map(canReadLog));
  state.pendingLogs = handles.filter((_, index) => !readable[index]);
  await addHandles(handles.filter((_, index) => readable[index]));
  renderPage();
}

async function reopenLogs(): Promise<void> {
  const waiting = state.pendingLogs;
  state.pendingLogs = [];
  const allowed: LogHandle[] = [];
  for (const handle of waiting) {
    if (await askToReadLog(handle)) allowed.push(handle);
    else state.pendingLogs.push(handle);
  }
  await addHandles(allowed);
  renderPage();
}

function forgetPendingLogs(): void {
  state.pendingLogs = [];
  rememberLogs();
  renderPage();
}

function chooseLogs(input: HTMLInputElement): void {
  if (canRememberLogs()) void pickLogHandles().then(addHandles);
  else input.click();
}

function fileId(file: File): string {
  return JSON.stringify([file.name, file.size, file.lastModified]);
}

function chatlogInput(): HTMLInputElement {
  const input = el('input');
  input.type = 'file';
  input.multiple = true;
  input.hidden = true;
  input.setAttribute('aria-label', 'Puzzle Pirates chatlogs');
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    void addFiles(files.map((file) => ({ file })));
  });
  return input;
}

function acceptDrops(target: HTMLElement): void {
  target.addEventListener('dragover', (event) => {
    event.preventDefault();
    target.classList.add('is-over');
  });
  target.addEventListener('dragleave', () => target.classList.remove('is-over'));
  target.addEventListener('drop', (event) => {
    event.preventDefault();
    target.classList.remove('is-over');
    void addFiles([...(event.dataTransfer?.files ?? [])].map((file) => ({ file })));
  });
}

/** Before any logs are loaded. */
function loadSection(): HTMLElement {
  const input = chatlogInput();
  const saved = state.pendingLogs.length;
  const zone = el(
    'section',
    'vr-drop',
    el('div', 'vr-drop-chests', ...EXPEDITION_IDS.map((id) => chestIcon(CHEST_ICONS[id][0], expeditions[id].chests[0], 3))),
    el('h2', '', 'Add one or more chatlogs to see your records'),
    el(
      'div',
      'vr-drop-buttons',
      saved ? button(reopenLabel(), 'panel-button is-primary vr-choose', () => void reopenLogs()) : null,
      button('Choose chatlogs', `panel-button${saved ? '' : ' is-primary'} vr-choose`, () => chooseLogs(input)),
      saved ? button('Forget them', 'panel-button vr-choose', forgetPendingLogs) : null,
    ),
    input,
  );
  acceptDrops(zone);
  return zone;
}

/** Once logs are loaded, adding more and the list of logs sit in the page's title bar. */
function toolbarContents(): (HTMLElement | null)[] {
  const input = chatlogInput();
  return [
    button('Add chatlogs', 'panel-button is-primary vr-choose', () => chooseLogs(input)),
    input,
    fileList(),
    state.pendingLogs.length ? button(reopenLabel(), 'panel-button vr-choose', () => void reopenLogs()) : null,
    ignorePanel(),
    ...runTools(),
  ];
}

function runTools(): HTMLElement[] {
  const debug = button(`Debug mode: ${state.debug ? 'on' : 'off'}`, `vr-pill${state.debug ? ' is-active' : ''}`, () => {
    state.debug = !state.debug;
    saveDebugMode(state.debug);
    renderPage();
  });
  debug.setAttribute('aria-pressed', String(state.debug));
  debug.title = 'Show chatlog export tools for individual voyages';
  return [
    debug,
    ...(state.ignoredRuns.length ? [button(`Ignored runs (${state.ignoredRuns.length})`, 'vr-pill', showIgnoredRuns)] : []),
  ];
}

function showDialog(title: string, className: string, ...body: HTMLElement[]): HTMLDialogElement {
  const dialog = el('dialog', `vr-send ${className}`, el('h2', '', title), ...body);
  dialog.setAttribute('aria-label', title);
  dialog.dataset.voyageDialog = '';
  dialog.append(el('div', 'vr-send-buttons', button('Close', 'panel-button', () => dialog.close())));
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function restoreRun(id: string): void {
  state.ignoredRuns = state.ignoredRuns.filter((run) => run.id !== id);
  const saved = saveIgnoredRuns(state.ignoredRuns);
  state.notice = { message: saved ? 'Run restored to your history and records.' : 'Run restored for this visit. Browser storage is unavailable.' };
  state.voyagePage = 0;
  state.deathPage = 0;
  renderPage();
}

function ignoreRun(run: Run): void {
  const entry = ignoredRun(run);
  if (!state.ignoredRuns.some((other) => other.id === entry.id)) state.ignoredRuns.push(entry);
  const saved = saveIgnoredRuns(state.ignoredRuns);
  state.notice = { message: saved ? 'Run ignored. Hidden from your history and records; still included in totals.' : 'Run ignored for this visit; still included in totals. Browser storage is unavailable.', undoId: entry.id };
  state.openCrew = null;
  state.voyagePage = 0;
  state.deathPage = 0;
  document.querySelectorAll<HTMLDialogElement>('dialog[data-voyage-dialog]').forEach((dialog) => dialog.close());
  renderPage();
}

function notice(): HTMLElement | null {
  if (!state.notice) return null;
  const { message, undoId } = state.notice;
  const node = el('div', 'vr-run-notice', el('span', '', message),
    undoId ? button('Undo', 'vr-pill', () => restoreRun(undoId)) : null,
    button('Dismiss', 'vr-expand', () => { state.notice = null; renderPage(); }));
  node.setAttribute('role', 'status');
  return node;
}

function ignoredLabel(run: IgnoredRun): string {
  const date = run.startedAt === null ? 'Undated' : dateTimeFormat.format(run.startedAt);
  return `${expeditions[run.expedition]?.name ?? run.expedition} · ${oceanName(run.ocean ?? '')} · ${date} · ${run.crewSize ?? '?'} pirates`;
}

function showIgnoredRuns(): void {
  const list = el('div', 'vr-ignored-runs');
  const renderList = () => list.replaceChildren(...state.ignoredRuns.map((run) => {
    const original = state.logs.flatMap((log) => log.runs).find((item) => runId(item) === run.id);
    return el('div', 'vr-ignored-run', el('span', '', ignoredLabel(run)), el('div', 'vr-run-actions',
      state.debug && original ? button('Export voyage log', 'vr-expand', () => showDebugLog(original)) : null,
      button('Restore run', 'vr-pill', () => { restoreRun(run.id); renderList(); }),
    ));
  }), ...(state.ignoredRuns.length ? [] : [el('p', '', 'No ignored runs.')]));
  renderList();
  showDialog('Ignored runs', '', el('p', '', 'These voyages still count toward totals, but are hidden from your history, records and record exports. Restore a run to include it again.'), list);
}

function downloadText(text: string, name: string, type = 'text/plain'): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function showDebugLog(run: Run): void {
  const source = run.source;
  if (!source) {
    showDialog('Voyage debug log', '', el('p', '', 'Reload the original chatlog to export the lines for this voyage.'));
    return;
  }
  const log = state.logs.find((item) => item.runs.includes(run));
  const filtered = debugExport(run);
  const text = el('textarea', 'vr-send-message vr-debug-text');
  text.value = filtered;
  text.readOnly = true;
  text.rows = 16;
  text.setAttribute('aria-label', 'Voyage diagnostics and filtered events');
  const stamp = run.startedAt === null ? 'undated' : new Date(run.startedAt).toISOString().slice(0, 19).replaceAll(':', '-');
  const copy = button('Copy log lines', 'panel-button', () => {
    const fallback = () => { text.focus(); text.select(); if (!document.execCommand('copy')) throw new Error('Copy failed'); };
    const copied = navigator.clipboard ? navigator.clipboard.writeText(filtered).catch(fallback) : Promise.resolve().then(fallback);
    void copied.then(() => { copy.textContent = 'Copied'; }).catch(() => { copy.textContent = 'Select and copy the text below'; text.select(); });
  });
  showDialog('Voyage debug log', 'vr-debug-dialog',
    el('p', '', `${expeditions[run.expedition].name} · ${formatDate(run, true)} · ${oceanName(run.ocean ?? '')}`),
    el('p', 'vr-debug-source', `${log?.name ?? 'Chatlog'} · filtered from lines ${source.firstLine}–${source.lastLine}`),
    el('p', '', 'The summary shows the current calculations, run length and diagnostic checks. The event log includes pirate and enemy eliminations. Pirate and NPC names, dates and times remain. Review this preview before sharing.'),
    el('details', 'vr-debug-includes', el('summary', '', 'Included event types'), el('ul', '', ...DEBUG_LOG_INCLUDES.map((type) => el('li', '', type)))),
    el('div', 'vr-send-buttons', button('Download voyage log', 'panel-button is-primary', () => downloadText(filtered, `voyage-debug_${run.ocean ?? 'unknown'}_${run.expedition}-${stamp}.txt`)), copy),
    text,
  );
}

function runActions(run: Run): HTMLElement {
  return el('div', 'vr-run-actions',
    state.debug ? button('Export voyage log', 'vr-expand', () => showDebugLog(run)) : null,
    button('Ignore run', 'vr-expand', () => ignoreRun(run)),
  );
}

function showRun(run: Run): void {
  showDialog('Voyage details', '', runCard(expeditions[run.expedition].name, run));
}

function reopenLabel(): string {
  return `Reopen ${plural(state.pendingLogs.length, 'saved chatlog')}`;
}

function setIgnored(names: string[]): void {
  state.ignored = cleanIgnoreList(names);
  saveIgnored(state.ignored);
  state.openCrew = null;
  state.voyagePage = 0;
  state.deathPage = 0;
  renderPage();
}

/** Tucked behind a small toggle at the end of the title bar, as it is rarely needed. */
function ignorePanel(): HTMLElement {
  const input = el('input', 'vr-ignore-input');
  input.placeholder = 'Pirate name';
  input.setAttribute('aria-label', 'Pirate to ignore');
  const add = el('button', 'panel-button vr-choose', 'Ignore');
  add.type = 'submit';
  const form = el('form', 'vr-ignore-form', input, add);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    setIgnored([...state.ignored, ...input.value.split(/[\s,]+/)]);
    document.querySelector<HTMLInputElement>('.vr-ignore-input')?.focus();
  });
  const names = state.ignored.map((name) => {
    const remove = button('×', 'vr-file-remove', () => setIgnored(state.ignored.filter((other) => other !== name)));
    remove.setAttribute('aria-label', `Stop ignoring ${name}`);
    return el('li', 'vr-file', el('span', 'vr-file-name', name), remove);
  });
  const merged = mergeRuns(state.logs.map((log) => log.runs));
  const hidden = merged.length - withoutIgnored(merged, state.ignored).length;
  const details = el(
    'details',
    'vr-ignore',
    el('summary', '', state.ignored.length ? `Ignore list (${state.ignored.length})` : 'Ignore list'),
    el(
      'div',
      'vr-ignore-panel',
      form,
      names.length ? el('ul', 'vr-files', ...names) : null,
      hidden ? el('p', 'vr-ignore-note', `${plural(hidden, 'voyage')} left out of records`) : null,
    ),
  );
  details.open = state.ignoreOpen;
  details.addEventListener('toggle', () => {
    state.ignoreOpen = details.open;
  });
  return details;
}

function fileList(): HTMLElement | null {
  if (!state.logs.length && !state.reading) return null;
  const rows = state.logs.map((log) => {
    const remove = button('×', 'vr-file-remove', () => {
      state.logs = state.logs.filter((other) => other !== log);
      state.openCrew = null;
      state.voyagePage = 0;
      state.deathPage = 0;
      rememberLogs();
      renderPage();
    });
    remove.setAttribute('aria-label', `Remove ${log.name}`);
    remove.title = 'Remove';
    return el(
      'li',
      `vr-file${log.error ? ' is-error' : ''}`,
      el('span', 'vr-file-name', log.name),
      el('span', 'vr-file-note', log.error ?? (log.bouts.length ? plural(log.bouts.length, 'Baron bout') : log.runs.length ? plural(log.runs.length, 'voyage') : 'No voyages found')),
      remove,
    );
  });
  const reading = state.reading ? el('li', 'vr-file is-reading', `Reading ${plural(state.reading, 'file')}…`) : null;
  return el('ul', 'vr-files', ...rows, reading);
}

function voyagePicker(runs: Run[], selected: ExpeditionId): HTMLElement {
  const tabs = (state.deathsView ? DEATH_RATE_VOYAGES : EXPEDITION_IDS).map((id) => {
    const amount = runs.filter((run) => run.expedition === id).length;
    const tab = button(
      el(
        'span',
        'vr-tab-inner',
        chestIcon(CHEST_ICONS[id][0], ''),
        el('span', 'vr-tab-text', el('strong', '', expeditions[id].name), el('small', '', plural(amount, 'voyage'))),
      ),
      `vr-tab${id === selected && !state.baronView ? ' is-active' : ''}`,
      () => {
        state.baronView = false;
        state.expedition = id;
        state.ocean = null;
        state.openCrew = null;
        state.voyagePage = 0;
        state.deathPage = 0;
        renderPage();
      },
    );
    tab.setAttribute('aria-pressed', String(id === selected && !state.baronView));
    return tab;
  });
  if (state.deathsView) {
    const tab = button('Baron win %', `vr-tab${state.baronView ? ' is-active' : ''}`, () => {
      state.baronView = true;
      state.expedition = 'woodhallow';
      state.ocean = null;
      state.deathPage = 0;
      renderPage();
    });
    tab.setAttribute('aria-pressed', String(state.baronView));
    tabs.push(tab);
  }
  return el('nav', state.deathsView ? 'vr-tabs vr-death-tabs' : 'vr-tabs', ...tabs);
}

function oceanPicker(oceans: string[], selected: string): HTMLElement | null {
  if (oceans.length < 2) return null;
  return el('div', 'vr-pills', ...oceans.map((ocean) => {
    const pill = button(oceanName(ocean), `vr-pill${ocean === selected ? ' is-active' : ''}`, () => {
      state.ocean = ocean;
      state.openCrew = null;
      state.voyagePage = 0;
      state.deathPage = 0;
      renderPage();
    });
    pill.setAttribute('aria-pressed', String(ocean === selected));
    return pill;
  }));
}

export function itemImage(url: string): HTMLElement {
  const image = el('img', 'vr-familiar');
  image.src = url;
  image.alt = '';
  return image;
}

export function tile(label: string, value: string, icon: HTMLElement | null = null): HTMLElement {
  return el(
    'div',
    'vr-tile',
    el('span', 'vr-tile-label', label),
    el('strong', 'vr-tile-value', icon, value),
  );
}

function totalsTile(runs: Run[], id: ExpeditionId): HTMLElement {
  const { chests } = expeditions[id];
  const totals = chests.map((_, tier) => runs.reduce((sum, run) => sum + run.loot[tier], 0));
  return el(
    'div',
    'vr-tile vr-tile-totals',
    el('span', 'vr-tile-label', 'Total chests'),
    el('strong', 'vr-tile-value', ...totals.map((total, tier) =>
      el('span', 'vr-tile-total', chestIcon(CHEST_ICONS[id][tier], chests[tier]), count.format(total)))),
  );
}

function summaryTiles(runs: Run[], id: ExpeditionId): HTMLElement {
  const topChest = expeditions[id].chests[0];
  const share = topChestShare(runs);
  return el(
    'div',
    'vr-tiles',
    totalsTile(runs, id),
    tile(`${topChest} share`, shareFormat.format(share), chestIcon(CHEST_ICONS[id][0], topChest)),
    tile(`Expected ${FAMILIARS[id].name}`, familiarFormat.format(expectedFamiliars(share)), itemImage(FAMILIARS[id].icon)),
    tile('Voyages', count.format(runs.length), itemImage(VOYAGE_ITEMS[id])),
  );
}

function lootRow(run: Run): HTMLElement {
  const { chests } = expeditions[run.expedition];
  return el('span', 'vr-loot', ...run.loot.map((amount, tier) =>
    el(
      'span',
      'vr-loot-item',
      chestIcon(CHEST_ICONS[run.expedition][tier], chests[tier], 1.5),
      count.format(amount),
    )));
}

function resultBadge(run: Run): HTMLElement {
  const tone = run.result === 'Won' ? ' is-good' : run.result === 'Lost' ? ' is-bad' : '';
  return el('span', `vr-result${tone}`, run.result ?? 'Unknown');
}

function fraysWon(run: Run): string {
  return run.expedition === 'woodhallow' ? `${run.fraysWon} of 6` : String(run.fraysWon);
}

function fraysRow(run: Run): HTMLElement | null {
  if (!run.frays.length) return null;
  return el('ol', 'vr-frays', ...run.frays.map((fray) => {
    const tone = fray.result === 'Won' ? ' is-good' : fray.result === 'Lost' ? ' is-bad' : '';
    const crewSize = fray.crew?.length ?? run.crewSize;
    const standing = fray.survivors === null ? 'Survivors unknown'
      : crewSize ? `${fray.survivors} / ${crewSize} ${crewSize === 1 ? 'pirate' : 'pirates'} standing` : `${plural(fray.survivors, 'pirate')} standing`;
    const pip = el('span', `vr-fray${tone}`, String(fray.number));
    if (crewSize && fray.survivors !== null) {
      pip.classList.add('has-survivors');
      pip.style.setProperty('--vr-standing', `${Math.max(0, Math.min(1, fray.survivors / crewSize)) * 100}%`);
    }
    pip.setAttribute('aria-label', `Fray ${fray.number}: ${fray.result ?? 'unknown'}, ${standing}`);
    let homunculi: HTMLElement | null = null;
    if (fray.homunculi !== undefined) {
      homunculi = el('span', 'vr-homunculus-box', 'H');
      const total = fray.enemies;
      const fixed = Math.min(2, total ?? 0);
      if (total && fray.homunculi <= total - fixed) {
        homunculi.style.setProperty('--vr-hom-fixed', `${fixed / total * 100}%`);
        homunculi.style.setProperty('--vr-hom-filled', `${(fixed + fray.homunculi) / total * 100}%`);
        homunculi.title = `Homunculi: ${fray.homunculi} / ${total} enemies (${Math.round(fray.homunculi / total * 100)}%).`;
      } else {
        homunculi.classList.add('is-incomplete');
        homunculi.title = `Homunculi: ${fray.homunculi}; full enemy team not in the log.`;
      }
      homunculi.setAttribute('aria-label', homunculi.title);
    }
    let thralls: HTMLElement | null = null;
    if (fray.thralls?.total) {
      const { total, alive, died } = fray.thralls;
      thralls = el('span', 'vr-thrall-box', 'T');
      thralls.style.setProperty('--vr-thralls-alive', `${alive / total * 100}%`);
      thralls.style.setProperty('--vr-thralls-before', `${(alive + died) / total * 100}%`);
      thralls.title = `Thralls: ${alive} / ${total} alive; ${died} died this fray`;
      thralls.setAttribute('aria-label', thralls.title);
    }
    return el('li', 'vr-fray-row', el('span', 'vr-fray-boxes', pip, thralls, homunculi), el('div', 'vr-fray-info',
      el('span', '', fray.result ?? 'Unknown'),
      fray.result !== 'Lost' && fray.deaths.length ? el('span', 'vr-fray-losses', `Died: ${byName(fray.deaths).join(', ')}`) : null,
    ));
  }));
}

function baronDetails(run: Run): HTMLElement | null {
  const bouts = run.baronBouts;
  if (!bouts?.length) return null;
  const wins = bouts.filter(bout => bout.result === 'Won' || bout.result === 'Survived').length;
  const completed = bouts.filter(bout => bout.result !== null).length;
  return el('section', 'vr-baron-details',
    el('h5', '', `Baron · ${plural(wins, 'win')} / ${plural(completed, 'completed bout')}`),
    el('ul', 'vr-baron-bouts', ...bouts.map(bout => el('li', '',
      el('span', 'vr-baron-phase', bout.phase === null ? 'Phase unknown' : `Phase ${bout.phase}`),
      el('span', '', bout.pirate ?? '--'),
      el('span', `vr-result${bout.result === 'Lost' ? ' is-bad' : bout.result ? ' is-good' : ''}`,
        bout.result === 'Won' ? 'Defeated Baron' : bout.result === 'Survived' ? 'Lasted full bout' : bout.result ?? 'Unfinished'),
    ))),
  );
}

function runCard(title: string, run: Run): HTMLElement {
  return el(
    'article',
    'vr-run',
    el('header', 'vr-run-head', el('h4', '', title), resultBadge(run)),
    el('p', 'vr-run-date', `${formatDate(run, true)} · ${count.format(run.score)} points · ${fraysWon(run)} frays won`),
    lootRow(run),
    run.players.length
      ? el('ul', 'vr-crew', ...run.players.map((name) => el('li', '', name)))
      : null,
    fraysRow(run),
    baronDetails(run),
    runActions(run),
  );
}

function recordCards(record: CrewRecord): HTMLElement {
  const topChest = expeditions[record.expedition].chests[0].toLowerCase();
  const { maxChests, maxScore } = record;
  return el(
    'div',
    'vr-runs',
    ...(maxChests === maxScore
      ? [runCard(`Best score and most ${topChest}s`, maxScore)]
      : [runCard('Best score', maxScore), runCard(`Most ${topChest}s`, maxChests)]),
  );
}

function namesCell(run: Run, label: string): HTMLElement {
  const cell = el('td', 'vr-names', byName(run.players).join(', ') || 'Names not in the log');
  cell.dataset.label = label;
  return cell;
}

function recordsTable(records: CrewRecord[], id: ExpeditionId): HTMLElement {
  const topChest = expeditions[id].chests[0];
  const head = el(
    'tr',
    '',
    el('th', '', 'Crew size'),
    el('th', 'vr-num', 'Voyages'),
    el('th', 'vr-num', `Most ${topChest.toLowerCase()}s`),
    el('th', 'vr-names-col', 'Pirates'),
    el('th', 'vr-num', 'Best score'),
    el('th', 'vr-names-col', 'Pirates'),
    el('th', 'vr-action'),
  );
  const body = el('tbody');
  for (const record of records) {
    const open = state.openCrew === record.crewSize;
    const toggle = () => {
      state.openCrew = open ? null : record.crewSize;
      renderPage();
    };
    const expand = button(open ? 'Hide' : 'Details', 'vr-expand', toggle);
    expand.setAttribute('aria-expanded', String(open));
    expand.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} details for a crew of ${record.crewSize}`);
    const sameVoyage = record.maxChests === record.maxScore;
    const chestsLabel = `Most ${topChest.toLowerCase()}s`;
    const chestStanding = standingFor(record.maxChests, 'chests');
    const scoreStanding = standingFor(record.maxScore, 'score');
    const row = el(
      'tr',
      `vr-row${open ? ' is-open' : ''}`,
      el('td', 'vr-crew-size', String(record.crewSize)),
      el('td', 'vr-num', count.format(record.runs)),
      el(
        'td',
        `vr-num ${standingClass(chestStanding)}`,
        el('strong', 'vr-chest-value', chestIcon(CHEST_ICONS[id][0], topChest, 1.5), count.format(record.maxChests.loot[0])),
        standingBadge(chestStanding),
        el('small', '', formatDate(record.maxChests)),
      ),
      withStanding(namesCell(record.maxChests, sameVoyage ? `Best score and ${chestsLabel.toLowerCase()}` : chestsLabel), sameVoyage ? chestStanding ?? scoreStanding : chestStanding),
      el(
        'td',
        `vr-num ${standingClass(scoreStanding)}`,
        el('span', 'vr-score-value', lootRow(record.maxScore), el('strong', '', count.format(record.maxScore.score))),
        standingBadge(scoreStanding),
        el('small', '', formatDate(record.maxScore)),
      ),
      sameVoyage ? el('td', 'vr-names is-same', 'Same voyage') : withStanding(namesCell(record.maxScore, 'Best score'), scoreStanding),
      el('td', 'vr-action', expand),
    );
    row.addEventListener('click', (event) => {
      if (event.target !== expand) toggle();
    });
    body.append(row);
    if (open) {
      const cell = el('td', '', recordCards(record));
      cell.colSpan = 7;
      body.append(el('tr', 'vr-detail', cell));
    }
  }
  return el('div', 'vr-table-wrap', el('table', 'vr-table vr-records', el('thead', '', head), body));
}

/** In Records by crew size, a best that ties the global record is yellow, one that beats it red. */
function standingClass(standing: Standing | null): string {
  return standing === 'beat' ? 'beats-record' : standing === 'tie' ? 'ties-record' : '';
}

/** A "New record" badge on a best that beats the global record. A tie shows only in yellow. */
function standingBadge(standing: Standing | null): HTMLElement | null {
  if (standing !== 'beat') return null;
  const badge = el('span', 'vr-record-badge is-beat', 'New record');
  badge.title = 'Beats the global record for this crew size';
  return badge;
}

function withStanding(cell: HTMLElement, standing: Standing | null): HTMLElement {
  const name = standingClass(standing);
  if (name) cell.classList.add(name);
  return cell;
}

/** Red beats a standing shipwide record, yellow ties one. */
function recordClass(against: AgainstRecord | undefined): string {
  if (!against) return '';
  return against.score === 'beat' || against.chests === 'beat' ? 'beats-record' : 'ties-record';
}

function newBestMarks(run: Run, best: NewBest | undefined): HTMLElement | null {
  if (!best) return null;
  const topChest = expeditions[run.expedition].chests[0];
  const star = el('span', 'vr-star', '★');
  star.title = 'New best score';
  star.setAttribute('role', 'img');
  star.setAttribute('aria-label', star.title);
  return el(
    'span',
    'vr-marks',
    best.score ? star : null,
    best.chests ? chestIcon(CHEST_ICONS[run.expedition][0], `New most ${topChest.toLowerCase()}s`, 1.5) : null,
  );
}

function allVoyages(runs: Run[], bests: Map<Run, NewBest>, records: Map<Run, AgainstRecord>): HTMLElement {
  const sorted = [...runs].sort(state.sort === 'score'
    ? (a, b) => b.score - a.score
    : (a, b) => (b.startedAt ?? -Infinity) - (a.startedAt ?? -Infinity));
  const sortPill = (sort: typeof state.sort, label: string) => {
    const pill = button(label, `vr-pill${state.sort === sort ? ' is-active' : ''}`, () => {
      state.sort = sort;
      state.voyagePage = 0;
      state.deathPage = 0;
      renderPage();
    });
    pill.setAttribute('aria-pressed', String(state.sort === sort));
    return pill;
  };
  const pages = Math.ceil(sorted.length / VOYAGES_PER_PAGE);
  const page = Math.max(0, Math.min(state.voyagePage, pages - 1));
  const first = page * VOYAGES_PER_PAGE;
  const shown = sorted.slice(first, first + VOYAGES_PER_PAGE);
  const turnPage = (label: string, target: number) => {
    const turn = button(label, 'vr-pill', () => {
      state.voyagePage = target;
      renderPage();
    });
    turn.disabled = target < 0 || target >= pages;
    return turn;
  };
  const pager = pages > 1
    ? el(
        'div',
        'vr-pager',
        turnPage('Previous', page - 1),
        el('span', 'vr-page-label', `${count.format(first + 1)}–${count.format(first + shown.length)} of ${count.format(sorted.length)}`),
        turnPage('Next', page + 1),
      )
    : null;
  const rows = shown.map((run) => el(
    'tr',
    recordClass(records.get(run)),
    el('td', 'vr-date', formatDate(run), newBestMarks(run, bests.get(run))),
    el('td', 'vr-num', run.crewSize === null ? '?' : String(run.crewSize)),
    el('td', 'vr-loot-cell', lootRow(run)),
    el('td', 'vr-num', count.format(run.score)),
    el('td', 'vr-num vr-wide-only', fraysWon(run)),
    el('td', 'vr-num', resultBadge(run)),
    namesCell(run, 'Pirates'),
    el('td', 'vr-run-actions-cell', el('div', 'vr-run-actions', button('Details', 'vr-expand', () => showRun(run)), ...runActions(run).children)),
  ));
  return el(
    'section',
    'vr-section',
    el(
      'header',
      'vr-section-head',
      el('h3', '', 'Every voyage'),
      el('div', 'vr-section-tools', el('div', 'vr-pills', sortPill('newest', 'Newest'), sortPill('score', 'Best score')), pager),
    ),
    el(
      'div',
      'vr-table-wrap',
      el(
        'table',
        'vr-table vr-all',
        el(
          'thead',
          '',
          el(
            'tr',
            '',
            el('th', '', 'Date'),
            el('th', 'vr-num', 'Crew'),
            el('th', 'vr-loot-col', 'Chests aboard'),
            el('th', 'vr-num', 'Score'),
            el('th', 'vr-num vr-wide-only', 'Frays won'),
            el('th', 'vr-num', 'Result'),
            el('th', 'vr-names-col', 'Pirates'),
            el('th', 'vr-run-actions-heading', 'Voyage actions'),
          ),
        ),
        el('tbody', '', ...rows),
      ),
    ),
  );
}

/** The death-rate table's columns, each of which sorts the table when its header is clicked. */
function deathColumns(id: ExpeditionId): { key: DeathRateColumn; label: string; numeric: boolean }[] {
  return [
    { key: 'pirate', label: 'Pirate', numeric: false },
    { key: 'voyages', label: id === 'woodhallow' ? 'Dens' : id === 'vampireLairs' ? 'Lairs' : 'Isles', numeric: true },
    { key: 'frays', label: 'Frays', numeric: true },
    { key: 'died', label: 'Died in (frays)', numeric: true },
    { key: 'rate', label: 'Death rate (per fray)', numeric: true },
  ];
}

function pill(label: string, active: boolean, onClick: () => void): HTMLButtonElement {
  const node = button(label, `vr-pill${active ? ' is-active' : ''}`, onClick);
  node.setAttribute('aria-pressed', String(active));
  return node;
}

function rateBar(rate: DeathRate): HTMLElement {
  const bar = el('span', 'vr-death-bar', el('span', 'vr-death-fill'));
  (bar.firstElementChild as HTMLElement).style.width = `${(rate.rate * 100).toFixed(1)}%`;
  bar.setAttribute('aria-hidden', 'true');
  return bar;
}

/** How often each pirate falls per fray, with the crew-size rule for that voyage type. */
function deathRatesSection(allRuns: Run[], id: ExpeditionId): HTMLElement {
  const voyage = id === 'woodhallow' ? 'den' : id === 'vampireLairs' ? 'lair' : 'isle';
  const runs = allRuns.filter((run) => inDateRange(run, state.deathFrom, state.deathTo));
  const all = pirateDeathRatesByFray(runs, id);
  const minimumCrew = deathRateMinimumCrew(id);
  const crewRequirement = id === 'cursedIsles' ? '' : ` with ${minimumCrew} or more pirates`;
  const counted = runs.filter((run) => run.crewSize !== null && run.crewSize >= minimumCrew).length;
  const days = allRuns.map(voyageDay).filter((day): day is string => day !== null).sort();
  const redraw = (change: () => void) => () => {
    change();
    renderPage();
  };
  const dateInput = (label: string, value: string, set: (day: string) => void) => {
    const input = el('input', 'vr-date');
    input.type = 'date';
    input.value = value;
    if (days.length) {
      input.min = days[0];
      input.max = days[days.length - 1];
    }
    input.addEventListener('change', redraw(() => { set(input.value); state.deathPage = 0; }));
    return el('label', 'vr-date-field', label, input);
  };
  const listed = sortDeathRates(
    all.filter((rate) => rate.frays >= state.deathMinimum),
    state.deathSort.key,
    state.deathSort.descending,
  );
  const averages = deathRateSummary(listed);
  const overallAverage = tile('Overall death rate', averages.overall === null ? '—' : averagePercentFormat.format(averages.overall));
  overallAverage.append(el('small', 'vr-tile-note', `${count.format(averages.died)} deaths / ${count.format(averages.frays)} pirate-frays`));
  const perPirateAverage = tile('Average per pirate', averages.perPirate === null ? '—' : averagePercentFormat.format(averages.perPirate));
  perPirateAverage.append(el('small', 'vr-tile-note', `${plural(averages.pirates, 'pirate')} · equal weight`));
  const pages = Math.max(1, Math.ceil(listed.length / DEATH_RATES_PER_PAGE));
  const page = Math.min(state.deathPage, pages - 1);
  const first = page * DEATH_RATES_PER_PAGE;
  const shown = listed.slice(first, first + DEATH_RATES_PER_PAGE);
  const turnPage = (label: string, target: number) => {
    const turn = button(label, 'vr-pill', redraw(() => { state.deathPage = target; }));
    turn.disabled = target < 0 || target >= pages;
    return turn;
  };
  const pager = pages > 1
    ? el(
        'div',
        'vr-pager',
        turnPage('Previous', page - 1),
        el('span', 'vr-page-label', `${count.format(first + 1)}–${count.format(first + shown.length)} of ${count.format(listed.length)}`),
        turnPage('Next', page + 1),
      )
    : null;
  const header = (column: ReturnType<typeof deathColumns>[number]) => {
    const sorted = state.deathSort.key === column.key;
    const { descending } = state.deathSort;
    const arrow = sorted ? (descending ? ' ▼' : ' ▲') : '';
    const sort = button(`${column.label}${arrow}`, `vr-sort${sorted ? ' is-active' : ''}`, redraw(() => {
      // A second click on the same column flips it; a new column starts names A–Z and numbers high first.
      state.deathSort = { key: column.key, descending: sorted ? !descending : column.numeric };
      state.deathPage = 0;
    }));
    sort.title = `Sort by ${column.label.toLowerCase()}`;
    const cell = el('th', column.numeric ? 'vr-num' : '', sort);
    cell.setAttribute('aria-sort', sorted ? (descending ? 'descending' : 'ascending') : 'none');
    return cell;
  };
  const dateRange = el(
    'div',
    'vr-date-range',
    dateInput('From', state.deathFrom, (day) => { state.deathFrom = day; }),
    dateInput('To', state.deathTo, (day) => { state.deathTo = day; }),
    state.deathFrom || state.deathTo
      ? button('Clear dates', 'vr-pill', redraw(() => { state.deathFrom = ''; state.deathTo = ''; state.deathPage = 0; }))
      : null,
  );
  const minimumPills = el(
    'div',
    'vr-pills',
    ...DEATH_MINIMUMS.map((minimum) => pill(
      minimum === 1 ? 'Any' : `${minimum}+ frays`,
      state.deathMinimum === minimum,
      redraw(() => { state.deathMinimum = minimum; state.deathPage = 0; }),
    )),
  );
  const rows = shown.map((rate) => el(
    'tr',
    '',
    el('td', 'vr-death-name', rate.pirate),
    el('td', 'vr-num', count.format(rate.voyages)),
    el('td', 'vr-num', count.format(rate.frays)),
    el('td', 'vr-num', count.format(rate.died)),
    el('td', 'vr-num vr-death-rate', el('strong', '', percentFormat.format(rate.rate)), rateBar(rate)),
  ));
  const views = el('div', 'vr-pills',
    pill('By pirate', state.deathBreakdown === 'pirate', redraw(() => { state.deathBreakdown = 'pirate'; state.deathPage = 0; })),
    pill('By fray', state.deathBreakdown === 'fray', redraw(() => { state.deathBreakdown = 'fray'; state.deathPage = 0; })),
  );
  const frayNumbers = id === 'woodhallow' ? [2, 3, 4, 5, 6]
    : [...new Set(all.flatMap(rate => Object.keys(rate.byFray).map(Number)))].sort((a, b) => a - b);
  const selectedFray = /^fray(\d+)$/.exec(state.deathFraySort.key);
  const fraySortKey = selectedFray && !frayNumbers.includes(Number(selectedFray[1])) ? 'frays' : state.deathFraySort.key;
  const byFray = sortPirateFrayDeathRates(
    all.filter(rate => rate.frays >= state.deathMinimum), fraySortKey, state.deathFraySort.descending,
  );
  const frayColumns: { key: PirateFrayDeathRateColumn; label: string; numeric: boolean }[] = [
    ...deathColumns(id),
    ...frayNumbers.map(fray => ({ key: `fray${fray}` as PirateFrayDeathRateColumn, label: `Fray ${fray}`, numeric: true })),
  ];
  const frayTable = byFray.length ? el('div', 'vr-table-wrap', el('table', 'vr-table vr-death-table vr-personal-fray-table',
    el('thead', '', el('tr', '', ...frayColumns.map(column => {
      const sorted = fraySortKey === column.key;
      const descending = state.deathFraySort.descending;
      const sort = button(`${column.label}${sorted ? descending ? ' ▼' : ' ▲' : ''}`, `vr-sort${sorted ? ' is-active' : ''}`, redraw(() => {
        state.deathFraySort = { key: column.key, descending: sorted ? !descending : column.numeric };
        state.deathPage = 0;
      }));
      const cell = el('th', column.numeric ? 'vr-num' : '', sort);
      cell.scope = 'col';
      cell.setAttribute('aria-sort', sorted ? descending ? 'descending' : 'ascending' : 'none');
      return cell;
    }))),
    el('tbody', '', ...byFray.slice(first, first + DEATH_RATES_PER_PAGE).map(rate => el('tr', '', ...frayColumns.map(column => {
      const value = pirateFrayDeathRateValue(rate, column.key);
      const fray = /^fray(\d+)$/.exec(column.key);
      const cell = el('td', column.key === 'pirate' ? 'vr-death-name' : 'vr-num',
        value === null ? '—' : typeof value === 'string' ? value : column.key === 'rate' || fray ? averagePercentFormat.format(value) : count.format(value),
      );
      if (fray && value !== null) {
        const totals = rate.byFray[Number(fray[1])];
        cell.title = `${totals.died} / ${totals.frays} deaths`;
      }
      return cell;
    })))),
  )) : el('p', 'vr-notes', 'No pirates have counted frays for these filters.');
  const dayName = (day: string) => dateFormat.format(Date.parse(`${day}T12:00:00Z`));
  const range = state.deathFrom && state.deathTo
    ? ` between ${dayName(state.deathFrom)} and ${dayName(state.deathTo)}`
    : state.deathFrom ? ` from ${dayName(state.deathFrom)} on` : state.deathTo ? ` up to ${dayName(state.deathTo)}` : '';
  const rule = id === 'woodhallow'
    ? 'After the first fray, wins count for everyone. A loss counts as one fray and one death for each pirate eliminated within two minutes of its start.'
    : id === 'vampireLairs' ? 'Every fray counts, and wins count for everyone who fought. A loss counts as one fray and one death for each pirate eliminated within one minute of the fray\'s first elimination.'
      : 'Only won frays count, for everyone who fought them.';
  const note = `From ${plural(counted, voyage)}${range}${crewRequirement ? `${crewRequirement} aboard` : ''}. ${rule}`;
  return el(
    'section',
    'vr-section vr-deaths',
    el(
      'header',
      'vr-section-head',
      el('h3', '', 'Death rates'),
      el('div', 'vr-section-tools', dateRange, minimumPills, pager),
    ),
    views,
    el('div', 'vr-rate-averages', overallAverage, perPirateAverage),
    state.deathBreakdown === 'fray' ? frayTable : rows.length
      ? el(
          'div',
          'vr-table-wrap',
          el(
            'table',
            'vr-table vr-death-table',
            el('thead', '', el('tr', '', ...deathColumns(id).map(header))),
            el('tbody', '', ...rows),
          ),
        )
      : el('p', 'vr-notes', all.length
        ? 'No pirate has fought that many frays yet.'
        : state.deathFrom || state.deathTo
          ? `No ${voyage}s${crewRequirement} between those dates.`
          : id === 'cursedIsles' ? 'No isles with known pirate names in these logs.' : `No ${voyage}s${crewRequirement} and known names in these logs.`),
    el('p', 'vr-notes', note),
  );
}

function baronRatesSection(allRuns: BaronEncounter[]): HTMLElement {
  const runs = allRuns.filter(run => inDateRange(run, state.deathFrom, state.deathTo));
  const all = baronRates(runs, state.baronPhase);
  const phaseTotals = baronPhaseTotals(runs).filter(total => state.baronPhase === null || total.phase === state.baronPhase);
  const bouts = phaseTotals.reduce((sum, total) => sum + total.bouts, 0);
  const wins = phaseTotals.reduce((sum, total) => sum + total.wins, 0);
  const unattributed = phaseTotals.reduce((sum, total) => sum + total.unattributed, 0);
  const overallRows = state.baronPhase === null
    ? [{ phase: null, bouts, wins, lost: bouts - wins, unattributed, rate: bouts ? wins / bouts : null }, ...phaseTotals]
    : phaseTotals;
  const overallTable = el('table', 'vr-table vr-baron-overall',
    el('caption', '', 'Overall by phase'),
    el('thead', '', el('tr', '', ...['Phase', 'Bouts', 'W', 'L', 'W%'].map((label, index) => {
      const cell = el('th', index ? 'vr-num' : '', label);
      cell.scope = 'col';
      return cell;
    }))),
    el('tbody', '', ...overallRows.map(total => {
      const name = el('th', '', total.phase === null ? 'All phases' : `Phase ${total.phase}`);
      name.scope = 'row';
      return el('tr', '', name,
        el('td', 'vr-num', count.format(total.bouts)), el('td', 'vr-num', count.format(total.wins)),
        el('td', 'vr-num', count.format(total.lost)), el('td', 'vr-num', total.rate === null ? '—' : averagePercentFormat.format(total.rate)),
      );
    })),
  );
  const sortKey = !state.debug && state.baronSort.key === 'won' ? 'wins' : state.baronSort.key;
  const listed = sortBaronRates(all.filter(rate => rate.bouts >= state.deathMinimum), sortKey, state.baronSort.descending);
  const pages = Math.max(1, Math.ceil(listed.length / DEATH_RATES_PER_PAGE));
  const page = Math.min(state.deathPage, pages - 1);
  const shown = listed.slice(page * DEATH_RATES_PER_PAGE, (page + 1) * DEATH_RATES_PER_PAGE);
  const redraw = (change: () => void) => () => { change(); state.deathPage = 0; renderPage(); };
  const dateInput = (label: string, value: string, set: (day: string) => void) => {
    const input = el('input', 'vr-date');
    input.type = 'date';
    input.value = value;
    input.addEventListener('change', redraw(() => set(input.value)));
    return el('label', 'vr-date-field', label, input);
  };
  const dates = el('div', 'vr-date-range',
    dateInput('From', state.deathFrom, day => { state.deathFrom = day; }),
    dateInput('To', state.deathTo, day => { state.deathTo = day; }),
    state.deathFrom || state.deathTo ? button('Clear dates', 'vr-pill', redraw(() => { state.deathFrom = ''; state.deathTo = ''; })) : null,
  );
  const phases = el('div', 'vr-pills',
    pill('All phases', state.baronPhase === null, redraw(() => { state.baronPhase = null; state.baronSort = { key: 'bouts', descending: true }; })),
    ...BARON_PHASES.map(phase => pill(`Phase ${phase}`, state.baronPhase === phase, redraw(() => { state.baronPhase = phase; state.baronSort = { key: 'bouts', descending: true }; }))),
  );
  const minimums = el('div', 'vr-pills', ...DEATH_MINIMUMS.map(minimum => pill(
    minimum === 1 ? 'Any' : `${minimum}+ bouts`, state.deathMinimum === minimum,
    redraw(() => { state.deathMinimum = minimum; }),
  )));
  type Column = { key: BaronRateColumn; label: string; title?: string; percentage?: boolean; phase?: number };
  const overallColumns: Column[] = [
    { key: 'pirate', label: 'Pirate' }, { key: 'rate', label: 'W%', title: 'Win percentage', percentage: true }, { key: 'bouts', label: 'Bouts' },
    ...(state.debug ? [{ key: 'won' as const, label: 'Defeated Baron' }] : []), { key: 'wins', label: 'W', title: 'Wins' },
    { key: 'lost', label: 'L', title: 'Losses' }, { key: 'streak', label: 'Streak', title: 'Wins since last loss' },
  ];
  const visiblePhases = state.baronPhase === null ? BARON_PHASES : [];
  const phaseColumns: Column[] = visiblePhases.flatMap(phase => [
    { key: `phase${phase}` as BaronRateColumn, label: 'W%', title: 'Win percentage', percentage: true, phase },
    { key: `phase${phase}Streak` as BaronRateColumn, label: 'Streak', title: 'Wins since last loss', phase },
  ]);
  const columns = [...overallColumns, ...phaseColumns];
  const header = (column: Column) => {
    const sorted = sortKey === column.key;
    const descending = state.baronSort.descending;
    const sort = button(`${column.label}${sorted ? descending ? ' ▼' : ' ▲' : ''}`, `vr-sort${sorted ? ' is-active' : ''}`, redraw(() => {
      state.baronSort = { key: column.key, descending: sorted ? !descending : column.key !== 'pirate' };
    }));
    sort.title = column.title ?? column.label;
    if (column.phase) sort.setAttribute('aria-label', `Phase ${column.phase} ${column.label}${sorted ? descending ? ' ▼' : ' ▲' : ''}`);
    const cell = el('th', column.key === 'pirate' ? '' : `vr-num${column.phase && column.percentage ? ' vr-phase-start' : ''}`, sort);
    cell.scope = 'col';
    cell.setAttribute('aria-sort', sorted ? descending ? 'descending' : 'ascending' : 'none');
    return cell;
  };
  const overallHeaders = overallColumns.map(column => {
    const cell = header(column);
    cell.rowSpan = phaseColumns.length ? 2 : 1;
    return cell;
  });
  const phaseHeaders = visiblePhases.map(phase => {
    const cell = el('th', 'vr-num vr-phase-start', `Phase ${phase}`);
    cell.colSpan = 2;
    cell.scope = 'colgroup';
    return cell;
  });
  const turn = (label: string, target: number) => {
    const node = button(label, 'vr-pill', () => { state.deathPage = target; renderPage(); });
    node.disabled = target < 0 || target >= pages;
    return node;
  };
  return el('section', 'vr-section vr-baron',
    el('header', 'vr-section-head', el('h3', '', 'Baron win %'), el('div', 'vr-section-tools', dates, minimums)),
    phases,
    el('div', 'vr-table-wrap', overallTable),
    unattributed ? el('p', 'vr-notes', `${plural(unattributed, 'bout')} without a named pirate included in overall totals.`) : null,
    shown.length ? el('div', 'vr-table-wrap', el('table', 'vr-table vr-death-table vr-baron-pirates',
      el('caption', '', 'By pirate'),
      el('thead', '', el('tr', '', ...overallHeaders, ...phaseHeaders), phaseColumns.length ? el('tr', '', ...phaseColumns.map(header)) : null),
      el('tbody', '', ...shown.map(rate => el('tr', '',
        ...columns.map(column => {
          const value = baronRateValue(rate, column.key);
          const cell = el('td', column.key === 'pirate' ? 'vr-death-name' : `vr-num${column.phase && column.percentage ? ' vr-phase-start' : ''}`,
            value === null ? '—' : typeof value === 'string' ? value : column.percentage ? percentFormat.format(value) : count.format(value),
          );
          if (column.phase) {
            const phase = rate.phases[column.phase - 1];
            cell.title = `${phase.wins} / ${phase.bouts} wins`;
          }
          return cell;
        }),
      ))),
    )) : el('p', 'vr-notes', all.length ? 'No pirate has fought that many bouts yet.' : 'No completed Baron bouts with a known phase in these logs for these filters.'),
    pages > 1 ? el('div', 'vr-pager', turn('Previous', page - 1), el('span', 'vr-page-label', `${page + 1} / ${pages}`), turn('Next', page + 1)) : null,
    el('p', 'vr-notes', 'Wins include defeating the Baron or lasting the full bout. Unfinished bouts are excluded. Six phases; crews below six start at phase 7 minus crew size.'),
  );
}

/** A file of the player's records, with everything needed to add them to the global table. */
function downloadRecords(exported: ReturnType<typeof exportRecords>): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' }));
  link.download = `voyage-records-${exported.exported.slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** "picture, image or video", in a colour of its own so players don't miss that proof is wanted. */
function mediaWords(): HTMLElement {
  return el('span', 'vr-media-words', 'picture, image or video');
}

/**
 * Beaten a global record? The popup says to contact Jice and gives a message to copy, which holds
 * everything needed to add the record. With nothing to send, it says so and still offers the full file.
 */
const JICE_DISCORD = 'https://discord.com/users/272275489840693249';

function sendRecords(runs: Run[]): void {
  const eligible = withoutIgnored(withoutIgnoredRuns(runs, state.ignoredRuns), state.ignored);
  const exported = exportRecords(eligible, state.logs.map((log) => log.name));
  const claimed = claimedRecords(exported);
  const close = button('Close', 'panel-button', () => dialog.close());
  const download = button('Download all my records', 'panel-button', () => downloadRecords(exported));
  let body: HTMLElement[];
  if (claimed.length) {
    const message = recordsMessage(exported);
    const text = el('textarea', 'vr-send-message');
    text.value = message;
    text.readOnly = true;
    text.rows = Math.min(12, message.split('\n').length + 1);
    const copyMessage = (done: () => void) => {
      const fallback = () => {
        text.select();
        document.execCommand('copy');
      };
      const copied = navigator.clipboard ? navigator.clipboard.writeText(message).catch(fallback) : Promise.resolve(fallback());
      void copied.then(done);
    };
    const discord = button('Copy and open Discord', 'panel-button is-primary', () => {
      // Discord can't prefill a DM, so copy the message and open Jice's profile, where Message is one click away.
      window.open(JICE_DISCORD, '_blank', 'noopener');
      copyMessage(() => { discord.textContent = 'Copied, now paste it in a DM'; });
    });
    const copy = button('Copy message', 'panel-button', () => copyMessage(() => { copy.textContent = 'Copied'; }));
    body = [
      el('h2', '', `You've beaten ${plural(claimed.length, 'global record')}!`),
      el('p', '', 'Contact Jice in game or on Discord to get it added to the Global records, and send this message. ',
        el('strong', '', 'Please send a ', mediaWords(), ' of each record too'),
        ', numbered to match the list, so it can go up on the Global records page next to yours. Copy and open Discord copies the message and opens Jice\'s profile: click Message, then paste.'),
      text,
      el('div', 'vr-send-runs', ...eligible.filter((run) => claimed.some((record) =>
        record.voyage === run.expedition && record.ocean === run.ocean && record.crewSize === run.crewSize &&
        record.time === (run.startedAt === null ? null : new Date(run.startedAt).toISOString().slice(0, 19)) &&
        record.loot.every((amount, index) => amount === run.loot[index])
      )).map((run) => el('div', 'vr-review-run', el('span', '', `${expeditions[run.expedition].name} · ${formatDate(run, true)} · ${run.crewSize} pirates`), runActions(run)))),
      el('div', 'vr-send-buttons', discord, copy, download, close),
    ];
  } else {
    body = [
      el('h2', '', 'No new records yet'),
      el('p', '', 'Beat a global record and you can send it to Jice from here, along with a ', mediaWords(), ' of it.'),
      el('div', 'vr-send-buttons', download, close),
    ];
  }
  const dialog = el('dialog', 'vr-send', ...body);
  dialog.dataset.voyageDialog = '';
  dialog.setAttribute('aria-label', claimed.length ? 'Send new records' : 'Export records');
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector<HTMLButtonElement>('.is-primary')?.focus();
  const message = dialog.querySelector('textarea');
  if (message) message.scrollTop = 0;
}

/** Highlighted, with a count, when this voyage's bests beat a global record. Ties are already on the table. */
function sendButton(scoped: Run[], runs: Run[]): HTMLElement {
  const exported = exportRecords(withoutIgnored(withoutIgnoredRuns(scoped, state.ignoredRuns), state.ignored), []);
  const claimed = claimedRecords(exported).length;
  return button(claimed ? `Send ${plural(claimed, 'new record')}` : 'Export records', `vr-pill${claimed ? ' vr-send-pill' : ''}`, () => sendRecords(runs));
}

function resultsSection(): HTMLElement {
  const parsed = state.logs.flatMap((log) => log.runs);
  const runs = mergeRuns(state.logs.map((log) => log.runs));
  const baron = mergeBaronSources(state.logs.map(log => log.runs), state.logs.map(log => log.bouts));
  if (!runs.length && !(state.deathsView && baron.length)) {
    return el(
      'div',
      'vr-results',
      notice(),
      state.logs.length && !state.reading
        ? el('p', 'vr-empty', 'No voyages found yet. Records come from Woodhallow, Cursed Isles and Vampire Lairs voyages in your logs.')
        : null,
      baron.length ? Object.assign(el('a', 'vr-pill', 'View Baron win %'), { href: '#/death-rates' }) : null,
    );
  }

  const choices = state.deathsView ? DEATH_RATE_VOYAGES : EXPEDITION_IDS;
  const id = state.baronView ? 'woodhallow' : state.expedition && choices.includes(state.expedition)
    ? state.expedition
    : mostCommon(runs.map((run) => run.expedition).filter((kind) => choices.includes(kind))) ?? choices[0];
  const voyageRuns = runs.filter((run) => run.expedition === id);
  const oceanSources = state.baronView ? baron : voyageRuns;
  const oceans = [...new Set(oceanSources.map(run => run.ocean ?? ''))].sort();
  const ocean = state.ocean !== null && oceans.includes(state.ocean)
    ? state.ocean
    : mostCommon(oceanSources.map(run => run.ocean ?? '')) ?? '';
  const scoped = voyageRuns.filter((run) => oceanKey(run) === ocean);
  // Individually ignored runs count toward totals, but are hidden from history and records.
  const visible = withoutIgnoredRuns(scoped, state.ignoredRuns);
  const counted = withoutIgnored(visible, state.ignored);
  const records = recordsByCrewSize(counted);
  const noCrew = visible.filter((run) => run.crewSize === null).length;
  const repeated = parsed.length - runs.length;

  const notes = [
    ...(visible.length < scoped.length ? [`${plural(scoped.length - visible.length, 'ignored voyage')} included in totals, hidden from history and records.`] : []),
    ...(repeated ? [`${plural(repeated, 'voyage')} seen in more than one log ${repeated === 1 ? 'was' : 'were'} counted once.`] : []),
    ...(noCrew ? [`${plural(noCrew, 'voyage')} without a known crew size ${noCrew === 1 ? 'is' : 'are'} left out of the table.`] : []),
  ];

  const empty = el('p', 'vr-empty', `No ${expeditions[id].name} voyages in these logs. If you've sailed one, add the log from the folder the game saves to now, as older logs may stop before it.`);
  if (state.deathsView) {
    return el(
      'div',
      'vr-results',
      notice(),
      el('div', 'vr-pickers', voyagePicker(runs, id), oceanPicker(oceans, ocean)),
      state.baronView ? baronRatesSection(baron.filter(run => (run.ocean ?? '') === ocean)) : scoped.length ? deathRatesSection(scoped, id) : empty,
    );
  }

  return el(
    'div',
    'vr-results',
    notice(),
    el('div', 'vr-pickers', voyagePicker(runs, id), oceanPicker(oceans, ocean)),
    ...(scoped.length
      ? [
          summaryTiles(scoped, id),
          el(
            'section',
            'vr-section',
            el('header', 'vr-section-head', el('h3', '', 'Records by crew size'), sendButton(scoped, runs)),
            records.length ? recordsTable(records, id) : null,
            notes.length ? el('p', 'vr-notes', notes.join(' ')) : null,
          ),
          allVoyages(visible, personalBests(counted), againstRecords(counted)),
        ]
      : [empty]),
  );
}

/**
 * The Voyage Records page. The death rates view (#/death-rates) is the same page showing only death
 * rates; nothing links to it, and it asks search engines not to index it.
 */
export function showVoyageRecords(app: HTMLElement, view: 'records' | 'deaths' = 'records'): void {
  state.deathsView = view === 'deaths';
  if (!state.deathsView) state.baronView = false;
  else if (!state.logs.some(log => log.runs.length) && state.logs.some(log => log.bouts.length)) state.baronView = true;
  document.title = state.deathsView ? 'Death rates · Puzzle Practice' : 'My records · Voyage Records · Puzzle Practice';
  setNoIndex(state.deathsView);
  const content = el('main', 'vr');
  const toolbar = el('div', 'vr-toolbar');
  acceptDrops(toolbar);
  renderPage = () => {
    if (!content.isConnected) return;
    const loaded = state.logs.length > 0 || state.reading > 0;
    toolbar.replaceChildren(...(loaded ? toolbarContents() : runTools()).filter((node) => node !== null));
    content.replaceChildren(loaded ? resultsSection() : loadSection());
  };
  void restoreLogs();
  const back = el('a', 'back', '← All puzzles');
  back.href = '#/';
  app.replaceChildren(
    state.deathsView
      ? el('header', 'bar', back, el('h1', '', 'Death rates'), toolbar)
      : el('header', 'bar', back, el('h1', '', 'Voyage Records'), recordsSwitch('mine'), toolbar),
    content,
    el('footer', 'about', el('p', 'credits', 'Based on Puzzle Pirates, created by Three Rings Design and now operated by Grey Havens.')),
  );
  renderPage();
}

/** Keeps search engines from indexing the page while it shows. */
export function setNoIndex(hidden: boolean): void {
  const existing = document.head.querySelector<HTMLMetaElement>('meta[name="robots"][data-hidden-page]');
  if (!hidden) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const meta = document.createElement('meta');
  meta.name = 'robots';
  meta.content = 'noindex, nofollow';
  meta.dataset.hiddenPage = '';
  document.head.append(meta);
}
