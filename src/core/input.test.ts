import { afterEach, describe, expect, it, vi } from 'vitest';
import { Input } from './input';
import { Screen } from './screen';

vi.mock('./audio', () => ({ unlockAudio() {} }));
vi.mock('./panel', () => ({ isTyping: () => false }));
afterEach(() => vi.unstubAllGlobals());

describe('timestamped browser input', () => {
  it.each([1, 1.25, 1.5, 2])('keeps recorded pointer coordinates logical when the puzzle is displayed at %s×', scale => {
    const browser = new EventTarget(); vi.stubGlobal('window', browser);
    let cssScale = scale;
    const ctx = { setTransform() {}, imageSmoothingEnabled: false };
    const canvas = Object.assign(new EventTarget(), { width: 0, height: 0, focus() {}, getContext: () => ctx,
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 450 * cssScale, height: 600 * cssScale }) });
    const screen = new Screen(canvas as unknown as HTMLCanvasElement, 450, 600);
    const input = new Input(screen, () => 0);
    screen.setResolution(2);
    canvas.dispatchEvent(Object.assign(new Event('mousedown', { cancelable: true }), {
      button: 0, clientX: 10 + 125.5 * cssScale, clientY: 20 + 225.5 * cssScale,
    }));
    // Change both CSS size and artwork resolution in the middle of a held pointer gesture.
    cssScale = scale === 2 ? 1 : 2;
    screen.setResolution(1);
    browser.dispatchEvent(Object.assign(new Event('mouseup'), {
      button: 0, clientX: 10 + 200.5 * cssScale, clientY: 20 + 300.5 * cssScale,
    }));
    expect(input.drain()).toEqual([
      { type: 'mousedown', button: 1, pos: [125, 225] }, { type: 'mouseup', button: 1, pos: [200, 300] },
    ]);
    expect(input.mouse).toEqual([200, 300]);
    input.dispose();
  });

  it('keeps future keys and pointer positions out of earlier catch-up steps', () => {
    const browser = new EventTarget(); vi.stubGlobal('window', browser);
    const canvas = Object.assign(new EventTarget(), { focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 450, height: 600 }) });
    let now = 0;
    const input = new Input({ canvas, width: 450, height: 600 } as unknown as Screen, () => now);
    const send = (type: string, properties: Record<string, unknown>) => browser.dispatchEvent(Object.assign(new Event(type), properties));
    now = 20; send('mousemove', { clientX: 100, clientY: 200 });
    now = 25; send('keydown', { key: 'ArrowLeft' });
    now = 40; send('mousemove', { clientX: 300, clientY: 400 });
    now = 45; send('keyup', { key: 'ArrowLeft' });
    expect(input.drain(17)).toEqual([]); expect(input.mouse).toEqual([-1, -1]);
    expect(input.drain(33)).toEqual([{ type: 'keydown', key: 'arrowleft' }]); expect(input.mouse).toEqual([100, 200]);
    expect(input.drain(50)).toEqual([{ type: 'keyup', key: 'arrowleft' }]); expect(input.mouse).toEqual([300, 400]);
    input.dispose();
    now = 60; send('keydown', { key: 'ArrowRight' }); expect(input.drain()).toEqual([]);
  });
});

describe('page scrolling', () => {
  it('blocks scroll keys while playing, including held-key repeats, without queueing repeats', () => {
    const browser = new EventTarget(); vi.stubGlobal('window', browser);
    const canvas = Object.assign(new EventTarget(), { focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 450, height: 600 }) });
    const input = new Input({ canvas, width: 450, height: 600 } as unknown as Screen, () => 0);
    const press = (key: string, repeat = false) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key, repeat });
      browser.dispatchEvent(event);
      return event.defaultPrevented;
    };
    for (const key of [' ', 'ArrowDown', 'PageDown', 'PageUp', 'Home', 'End']) expect(press(key)).toBe(true);
    expect(press(' ', true)).toBe(true);
    expect(press('a')).toBe(false);
    expect(input.drain().filter((event) => event.type === 'keydown')).toHaveLength(7);
    input.dispose();
  });

  it('lets input queued during a dropped stall through on the next frame', () => {
    const browser = new EventTarget(); vi.stubGlobal('window', browser);
    const canvas = Object.assign(new EventTarget(), { focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 450, height: 600 }) });
    let now = 0;
    const input = new Input({ canvas, width: 450, height: 600 } as unknown as Screen, () => now);
    const send = (type: string, properties: Record<string, unknown>) => browser.dispatchEvent(Object.assign(new Event(type), properties));
    now = 600_000; send('keydown', { key: 'a' });
    // The clock leaves the stall out and is back at 1 s.
    input.clampTo(1000);
    expect(input.drain(1000)).toEqual([{ type: 'keydown', key: 'a' }]);
    input.dispose();
  });
});


describe('Control painting shortcuts', () => {
  it('records Control and claimed paint keys while preserving other browser shortcuts', () => {
    const browser = new EventTarget(); vi.stubGlobal('window', browser);
    const canvas = Object.assign(new EventTarget(), { focus() {} });
    const input = new Input({ canvas } as unknown as Screen, () => 0);
    const press = (key: string, extra = {}) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ctrlKey: true, ...extra });
      browser.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press('1')).toBe(false);
    expect(input.drain()).toEqual([]);
    input.allowControlKey = key => key === '1';
    expect(press('Control')).toBe(false);
    expect(press('1')).toBe(true);
    expect(press('1', { repeat: true })).toBe(true);
    expect(press('c')).toBe(false);
    expect(press('1', { metaKey: true })).toBe(false);
    expect(press('1', { altKey: true })).toBe(false);
    browser.dispatchEvent(Object.assign(new Event('keyup'), { key: 'Control' }));
    expect(input.drain()).toEqual([
      { type: 'keydown', key: 'control' }, { type: 'keydown', key: '1' }, { type: 'keyup', key: 'control' },
    ]);
    input.dispose();
  });
});
