// A puzzle's past games on the panel's History tab: how many were played with the current
// settings, and either the most recent games or the highest scores. Games come from Store.history / Store.addHistory.
// A game saved with a duty report (its `duty` field) has a button that shows the report again.
import { decodeReport, showsDutyReport, type DutyReport } from './duty/report';
import { recentAverages, sessionAverages } from './duty/desk';
import type { Panel, RowAction } from './panel';
import { removeGame, Store, type GameRecord } from './storage';
import { deleteReplay } from './data-backups';

export interface HistoryColumn {
  label: string;
  value: (game: GameRecord) => string;
}

const reports = new WeakMap<GameRecord, DutyReport | null>();
/** A game's saved duty report, decoded once. */
function reportOf(game: GameRecord | undefined): DutyReport | null {
  if (!game) return null;
  if (!reports.has(game)) {
    const report = decodeReport(game.duty);
    reports.set(game, report && showsDutyReport(report) ? report : null);
  }
  return reports.get(game)!;
}

/** How many games the table lists in either view. */
const SHOWN = 10;
const HISTORY_VIEWS = [
  { value: 'recent', label: '10 most recent' },
  { value: 'highest', label: '10 highest scores' },
] as const;
type HistoryView = typeof HISTORY_VIEWS[number]['value'];
const views = new WeakMap<Panel, { value: HistoryView }>();

function when(at: number): string {
  const date = new Date(at);
  const today = new Date();
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return time;
  // The day keeps to one line, so a narrow table wraps the time under it and the day stays whole.
  const day = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }).replace(/ /g, '\u00a0');
  return `${day} ${time}`;
}

/**
 * Adds a card to the History tab. `games` returns the history for the settings in use (or null when the
 * current mode keeps none, which hides the card).
 */
export function historyGroup(
  panel: Panel,
  games: () => readonly GameRecord[] | null,
  columns: readonly HistoryColumn[],
  title = 'Past games',
  replayAction?: { available: (game: GameRecord) => boolean; play: (game: GameRecord) => void },
  showReports = true,
): void {
  const preferences = new Store('global');
  let selection = views.get(panel);
  if (!selection) {
    selection = { value: preferences.get<string>('historyView', 'recent') === 'highest' ? 'highest' : 'recent' };
    views.set(panel, selection);
  }
  const selected = selection;
  const hidden = () => games() === null;
  const view = () => selected.value;
  const shownGames = () => {
    const all = games() ?? [];
    return view() === 'highest'
      ? [...all].sort((a, b) => b.score - a.score || b.at - a.at).slice(0, SHOWN)
      : all.slice(-SHOWN).reverse();
  };
  // Every puzzle's past games go in the History card (the title is kept for older callers).
  void title;
  panel
    .historySection('games', { hidden })
    .select('Show', HISTORY_VIEWS, view, (value) => {
      selected.value = value;
      preferences.set('historyView', value);
    }, { keepsSession: true })
    .note(() => {
      const n = games()?.length ?? 0;
      return n ? `${n} game${n === 1 ? '' : 's'} with these settings` : 'No games yet with these settings';
    })
    .stats(
      ['', ...columns.map((c) => c.label)],
      () => shownGames().map((game) => [when(game.at), ...columns.map((c) => c.value(game))]),
      {},
      [
        ...(showReports ? [{
          label: '📜',
          title: 'Show this game’s duty report',
          onClick: (index: number) => {
            const report = reportOf(shownGames()[index]);
            const game = shownGames()[index];
            // Its session's games: the browser session it was played in (older games have none).
            const session = (games() ?? []).filter((g) => g === game || (game.session !== undefined && g.session === game.session));
            const options = {
              scoreLabel: report?.score.label,
              lowerIsBetter: report?.puzzle === 'forage' && report.score.label === 'Moves',
            };
            // The ten sessions up to and including this one.
            const all = games() ?? [];
            const upTo = all.slice(0, all.indexOf(game) + 1);
            if (report) panel.showReport(report, () => sessionAverages(session, options), () => recentAverages(upTo, options));
          },
          disabled: (index: number) => !reportOf(shownGames()[index]),
        }] : []),
        {
          label: '🗑',
          title: 'Delete this game: it leaves the history, its stats and its replay',
          onClick: (index: number) => {
            const game = shownGames()[index];
            if (!game || !window.confirm(`Delete the game from ${when(game.at)}? Its replay and its place in the stats go too. This can't be undone.`)) return;
            const replay = removeGame(game);
            if (replay) void deleteReplay(replay).catch(() => {});
          },
        },
        ...(replayAction ? [{
          label: '▶',
          title: 'Play this game replay',
          onClick: (index: number) => { const game = shownGames()[index]; if (game) replayAction.play(game); },
          disabled: (index: number) => { const game = shownGames()[index]; return !game || !replayAction.available(game); },
        }] : []),
      ] satisfies RowAction[],
    );
}
