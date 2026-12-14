import { afterEach, describe, expect, it, vi } from 'vitest';
import { ControlInput, controlActions, controlKey, fixedKeyMatches, keyMatches, replayControls, resetKeys, setKey } from './controls';

afterEach(() => { resetKeys('control-test'); vi.unstubAllGlobals(); vi.resetModules(); });

describe('named replay controls', () => {
  const bindings = [{ id: 'flip', defaultKey: 'z' }, { id: 'place', defaultKey: 'space' }];

  it('resolves custom keys to actions and plays them independently of later bindings and defaults', () => {
    setKey('control-test', 'flip', 'f');
    const input = new ControlInput();
    const [down, up] = input.resolve([{ type: 'keydown', key: 'f' }, { type: 'keyup', key: 'f' }], 'control-test', bindings);
    expect(down).toEqual({ type: 'keydown', key: controlKey(['flip']) });
    expect(up).toEqual({ type: 'keyup', key: controlKey(['flip']) });
    setKey('control-test', 'flip', 'g');
    setKey('control-test', 'place', 'f');
    expect(keyMatches('key' in down ? down.key : '', 'control-test', 'flip', 'x')).toBe(true);
    expect(keyMatches('key' in down ? down.key : '', 'control-test', 'place', 'f')).toBe(false);
  });

  it('releases the original action if bindings change while its key is held', () => {
    const input = new ControlInput();
    input.resolve([{ type: 'keydown', key: 'z' }], 'control-test', bindings);
    setKey('control-test', 'flip', 'space');
    setKey('control-test', 'place', 'z');
    expect(input.resolve([{ type: 'keyup', key: 'z' }], 'control-test', bindings)).toEqual([{ type: 'keyup', key: controlKey(['flip']) }]);
    expect(input.resolve([{ type: 'keydown', key: 'z' }], 'control-test', bindings)).toEqual([{ type: 'keydown', key: controlKey(['place']) }]);
  });

  it('keeps pointer events and control presses in their original order, omitting unbound keys', () => {
    const input = new ControlInput();
    expect(input.resolve([
      { type: 'mousedown', button: 1, pos: [10, 20] }, { type: 'keydown', key: 'z' },
      { type: 'keydown', key: '?' }, { type: 'mouseup', button: 1, pos: [30, 40] }, { type: 'keyup', key: 'z' },
    ], 'control-test', bindings)).toEqual([
      { type: 'mousedown', button: 1, pos: [10, 20] }, { type: 'keydown', key: controlKey(['flip']) },
      { type: 'mouseup', button: 1, pos: [30, 40] }, { type: 'keyup', key: controlKey(['flip']) },
    ]);
  });

  it('retains context-dependent bindings and keeps fixed aliases distinct from editable controls', () => {
    const input = new ControlInput();
    const controls = replayControls([
      { id: 'paint', defaultKey: '1' }, { id: 'move', defaultKey: 'arrowleft' }, { id: 'place', defaultKey: 'space' },
    ], { place: ['enter'] }, { move: ['1'] });
    const [shared] = input.resolve([{ type: 'keydown', key: '1' }], 'control-test', controls);
    const key = 'key' in shared ? shared.key : '';
    expect(controlActions(key)).toEqual(['paint', 'fixed:move']);
    expect(keyMatches(key, 'control-test', 'paint', '')).toBe(true);
    expect(keyMatches(key, 'control-test', 'move', '')).toBe(false);
    expect(fixedKeyMatches(key, 'move', '1')).toBe(true);
    expect(input.resolve([{ type: 'keydown', key: 'enter' }], 'control-test', controls)).toEqual([{ type: 'keydown', key: controlKey(['place']) }]);
    setKey('control-test', 'place', 'p');
    input.clear();
    expect(input.resolve([{ type: 'keydown', key: 'enter' }], 'control-test', controls)).toEqual([]);
  });
});

describe('saved keybinds', () => {
  it('persists an unset key through reload, disables its default and aliases, and restores them on reset', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    let controls = await import('./controls');
    expect(controls.keyFor('test', 'swap', 'Space')).toBe('space');
    expect(controls.keyMatches('Enter', 'test', 'swap', 'Space', ['Enter'])).toBe(true);
    expect(controls.setKey('test', 'swap', '   ')).toBe(true);
    vi.resetModules();
    controls = await import('./controls');
    expect(controls.keyFor('test', 'swap', 'Space')).toBe('');
    for (const key of ['Space', 'Enter', '']) {
      expect(controls.keyMatches(key, 'test', 'swap', 'Space', ['Enter'])).toBe(false);
    }
    controls.resetKeys('test');
    expect(controls.keyFor('test', 'swap', 'Space')).toBe('space');
    expect(controls.keyMatches('Enter', 'test', 'swap', 'Space', ['Enter'])).toBe(true);
  });

  it('matches a customized key without retaining the default aliases', async () => {
    const { setKey, keyFor, keyMatches } = await import('./controls');
    setKey('test', 'swap', ' LEFT ');
    expect(keyFor('test', 'swap', 'Space')).toBe('arrowleft');
    expect(keyMatches('ArrowLeft', 'test', 'swap', 'Space', ['Enter'])).toBe(true);
    expect(keyMatches('Enter', 'test', 'swap', 'Space', ['Enter'])).toBe(false);
  });
});
