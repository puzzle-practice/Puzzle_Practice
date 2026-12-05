import type { NavigationGame, Scene as NavigationScene } from '../navigation/game';
import { FAST_DROP_MS } from '../navigation/drop-timing';
import { act, type Action, type Position } from './engine';

export interface Scene extends NavigationScene {
  incoming?: Position['entry'];
  entryLanded?: boolean;
}

/** The tutorial holds the incoming star until Drop, then uses Navigation's fast drop timing. */
export function animateAction(game: NavigationGame, action: Action): Scene[] {
  const incoming: Scene | null = action.kind === 'drop'
    ? { ...game.scene(FAST_DROP_MS), incoming: { ...game.entry } }
    : null;
  const list: Scene[] = act(game, action);
  if (!incoming || !list.length) return list;
  list[0].entryLanded = true;
  return [incoming, ...list];
}
