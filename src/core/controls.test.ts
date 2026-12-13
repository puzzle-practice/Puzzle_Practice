import { afterEach, describe, expect, it } from 'vitest';
import { ControlInput, controlActions, controlKey, fixedKeyMatches, keyMatches, replayControls, resetKeys, setKey } from './controls';

afterEach(() => resetKeys('control-test'));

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
