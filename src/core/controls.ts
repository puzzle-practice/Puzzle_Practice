import { Store } from './storage';
import type { InputEvent } from './input';

export interface KeyBinding {
  id: string;
  label: string;
  defaultKey: string;
}

export interface ReplayControl extends Pick<KeyBinding, 'id' | 'defaultKey'> {
  /** Alternate defaults, disabled when the player rebinds this control. */
  aliases?: readonly string[];
  /** Additional keys the game accepts even when this control is rebound. */
  fixedKeys?: readonly string[];
}

export function replayControls(bindings: readonly ReplayControl[], aliases: Record<string, readonly string[]> = {},
  fixedKeys: Record<string, readonly string[]> = {}): ReplayControl[] {
  return bindings.map(binding => ({ ...binding, aliases: aliases[binding.id] ?? binding.aliases, fixedKeys: fixedKeys[binding.id] ?? binding.fixedKeys }));
}

// Adapt named controls to the existing puzzle input loops. These tokens never represent a
// physical key; the file codec writes them as control-down/control-up events with action IDs.
const CONTROL_PREFIX = '\u0000controls:';
export function controlKey(actions: readonly string[]): string {
  return CONTROL_PREFIX + JSON.stringify(actions);
}
export function controlActions(key: string): string[] | null {
  if (!key.startsWith(CONTROL_PREFIX)) return null;
  try {
    const actions: unknown = JSON.parse(key.slice(CONTROL_PREFIX.length));
    return Array.isArray(actions) && actions.length > 0 && actions.every(id => typeof id === 'string' && id.length > 0) ? actions : null;
  } catch { return null; }
}

/** A hardwired shortcut, alongside the editable bindings. */
export function fixedKeyMatches(key: string, action: string, ...keys: string[]): boolean {
  const actions = controlActions(key);
  return actions ? actions.includes(action) || actions.includes(`fixed:${action}`) : keys.some(candidate => keyName(key) === keyName(candidate));
}

/** Resolve physical keys once, before recording and simulation, retaining the release of a held control. */
export class ControlInput {
  private held = new Map<string, string>();
  clear(): void { this.held.clear(); }
  resolve(events: InputEvent[], puzzle: string, controls: readonly ReplayControl[]): InputEvent[] {
    return events.flatMap((event): InputEvent[] => {
      if (!('key' in event) || controlActions(event.key)) return [event];
      const physical = keyName(event.key);
      let key = this.held.get(physical);
      if (!key) {
        const actions = controls.flatMap(binding => [
          ...(keyMatches(event.key, puzzle, binding.id, binding.defaultKey, binding.aliases) ? [binding.id] : []),
          ...(binding.fixedKeys?.some(candidate => keyName(candidate) === physical) ? [`fixed:${binding.id}`] : []),
        ]);
        if (!actions.length) return [];
        // One physical key can deliberately serve several controls in different modes. Keep
        // that gesture together, so the puzzle retains its existing context and precedence.
        key = controlKey([...new Set(actions)]);
      }
      if (event.type === 'keydown') this.held.set(physical, key);
      else this.held.delete(physical);
      return [{ ...event, key }];
    });
  }
}

const store = new Store('global');
let bindings = store.get<Record<string, Record<string, string>>>('keyBindings', {});

export function keyName(value: string): string {
  if (value === ' ') return 'space';
  const key = value.trim().toLowerCase().replace(/\s+/g, '');
  if (key === 'spacebar') return 'space';
  if (key === 'esc') return 'escape';
  if (key === 'ctrl') return 'control';
  if (key === 'left') return 'arrowleft';
  if (key === 'right') return 'arrowright';
  if (key === 'up') return 'arrowup';
  if (key === 'down') return 'arrowdown';
  return key;
}

export function keyLabel(value: string): string {
  const key = keyName(value);
  const named: Record<string, string> = {
    arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown',
    space: 'Space', escape: 'Escape', enter: 'Enter', pageup: 'PageUp', pagedown: 'PageDown',
    home: 'Home', end: 'End', clear: 'Clear', tab: 'Tab',
    backspace: 'Backspace', delete: 'Delete', insert: 'Insert',
    shift: 'Shift', capslock: 'CapsLock', numlock: 'NumLock', scrolllock: 'ScrollLock',
    pause: 'Pause', printscreen: 'PrintScreen',
    control: 'Ctrl', alt: 'Alt', meta: 'Cmd',
  };
  return named[key] ?? (key.length === 1 || /^f\d+$/.test(key) ? key.toUpperCase() : value);
}

export function keyFor(puzzle: string, id: string, defaultKey: string): string {
  return keyName(bindings[puzzle]?.[id] ?? defaultKey);
}

export function keyMatches(key: string, puzzle: string, id: string, defaultKey: string, aliases: readonly string[] = []): boolean {
  const actions = controlActions(key);
  if (actions) return actions.includes(id);
  const saved = bindings[puzzle]?.[id];
  return saved !== undefined
    ? !!saved && keyName(key) === keyName(saved)
    : [defaultKey, ...aliases].some((candidate) => !!candidate && keyName(key) === keyName(candidate));
}

export function setKey(puzzle: string, id: string, value: string): boolean {
  const next = { ...bindings, [puzzle]: { ...bindings[puzzle] } };
  // An empty binding disables the shortcut; only Restore defaults removes the override.
  next[puzzle][id] = keyName(value);
  bindings = next;
  return store.set('keyBindings', bindings);
}

export function resetKeys(puzzle: string): void {
  const next = { ...bindings };
  delete next[puzzle];
  bindings = next;
  store.set('keyBindings', bindings);
}
