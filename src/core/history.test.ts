import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { historyGroup } from './history';
import type { ControlOptions, Group, Option, Panel, RowAction } from './panel';
import type { GameRecord } from './storage';

function harness(games: () => readonly GameRecord[] | null, panel = {} as Panel) {
  let getView!: () => string;
  let setView!: (value: string) => void;
  let rows!: () => readonly (readonly string[])[];
  let actions!: readonly RowAction[];
  let options!: readonly Option<string>[];
  let controlOptions!: ControlOptions;
  const play = vi.fn();
  const group = {
    select(_label: string, choices: readonly Option<string>[], get: () => string, set: (value: string) => void, opts: ControlOptions) {
      options = choices; getView = get; setView = set; controlOptions = opts; return group;
    },
    note() { return group; },
    stats(_header: unknown, get: typeof rows, _opts: unknown, buttons: readonly RowAction[]) {
      rows = get; actions = buttons; return group;
    },
  };
  panel.historySection = () => group as unknown as Group;
  historyGroup(panel, games, [{ label: 'Score', value: game => String(game.score) }], 'Past games', {
    available: game => game.replayAt !== undefined, play,
  });
  return { panel, play, getView, setView, rows, actions, options, controlOptions };
}

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('history views', () => {
  it('switches freely between the latest ten and the highest ten across the whole history', () => {
    const games = Array.from({ length: 15 }, (_, index) => ({ at: index + 1, score: 15 - index }));
    const original = [...games];
    const history = harness(() => games);
    expect(history.options.map(option => option.label)).toEqual(['10 most recent', '10 highest scores']);
    expect(history.controlOptions.keepsSession).toBe(true);
    expect(history.getView()).toBe('recent');
    expect(history.rows().map(row => row[1])).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    history.setView('highest');
    expect(history.rows().map(row => row[1])).toEqual(['15', '14', '13', '12', '11', '10', '9', '8', '7', '6']);
    history.setView('recent');
    expect(history.rows()[0][1]).toBe('1');
    expect(games).toEqual(original);
  });

  it('breaks tied scores by newest first and keeps replay actions attached to the displayed game', () => {
    const games: GameRecord[] = [{ at: 1, score: 20, replayAt: 1 }, { at: 2, score: 20 }, { at: 3, score: 3, replayAt: 3 }];
    const history = harness(() => games);
    history.setView('highest');
    const replay = history.actions.find(action => action.label === '▶')!;
    expect(replay.disabled!(0)).toBe(true);
    expect(replay.disabled!(1)).toBe(false);
    replay.onClick(1);
    expect(history.play).toHaveBeenLastCalledWith(games[0]);
    history.setView('recent');
    replay.onClick(0);
    expect(history.play).toHaveBeenLastCalledWith(games[2]);
  });

  it('shares and remembers the view across modes and puzzles', () => {
    const first = harness(() => []);
    const secondMode = harness(() => [], first.panel);
    first.setView('highest');
    expect(secondMode.getView()).toBe('highest');
    expect(harness(() => []).getView()).toBe('highest');
    secondMode.setView('recent');
    expect(first.getView()).toBe('recent');
  });

  it('supports empty histories, settings changes and new games while sorted', () => {
    let games: GameRecord[] | null = [];
    const history = harness(() => games);
    history.setView('highest');
    expect(history.rows()).toEqual([]);
    games = [{ at: 1, score: 1 }];
    expect(history.rows()[0][1]).toBe('1');
    games.push({ at: 2, score: 50 });
    expect(history.rows().map(row => row[1])).toEqual(['50', '1']);
    games = null;
    expect(history.rows()).toEqual([]);
  });

  it('still switches views when browser storage is unavailable', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    const history = harness(() => [{ at: 1, score: 10 }, { at: 2, score: 1 }]);
    history.setView('highest');
    expect(history.rows().map(row => row[1])).toEqual(['10', '1']);
    history.setView('recent');
    expect(history.rows().map(row => row[1])).toEqual(['1', '10']);
  });
});
