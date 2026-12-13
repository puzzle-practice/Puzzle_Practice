import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runPuzzle } from './host';
import { frameRunner } from './realtime';

const mocks = vi.hoisted(() => ({ font: vi.fn(), input: vi.fn(), disposeInput: vi.fn(), disposeDisplay: vi.fn() }));
vi.mock('./fonts', () => ({ loadUiFont: mocks.font }));
vi.mock('./input', () => ({ Input: class {
  constructor() { mocks.input(); }
  dispose = mocks.disposeInput;
  drain() { return []; }
} }));
vi.mock('./panel', () => ({ Panel: class { sync() {} } }));
vi.mock('./screen', () => ({ Screen: class {} }));
vi.mock('./storage', () => ({ Store: class {} }));
vi.mock('./display', () => ({ puzzleDisplay: () => mocks.disposeDisplay }));
vi.mock('./artwork', () => ({ refreshArtworkIcons() {} }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.font.mockResolvedValue(undefined);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

const canvas = {} as HTMLCanvasElement;
const meta = { title: 'Test', description: '' };

describe('puzzle startup', () => {
  it('does not attach game input when the shared font fails', async () => {
    mocks.font.mockRejectedValueOnce(new Error('offline'));
    const factory = vi.fn();
    await expect(runPuzzle(canvas, new EventTarget() as HTMLElement, 'test', meta, factory)).rejects.toThrow('offline');
    expect(mocks.input).not.toHaveBeenCalled();
    expect(factory).not.toHaveBeenCalled();
    expect(frameRunner()).toBeNull();
  });

  it('does not start a puzzle left while its font was loading', async () => {
    const controller = new AbortController();
    const factory = vi.fn();
    const pending = runPuzzle(canvas, new EventTarget() as HTMLElement, 'test', meta, factory, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.input).not.toHaveBeenCalled();
    expect(factory).not.toHaveBeenCalled();
  });

  it('releases input immediately and disposes a late factory after navigation', async () => {
    let finish!: (instance: { frame(): void; dispose(): void }) => void;
    const controller = new AbortController();
    const dispose = vi.fn();
    const factory = vi.fn(() => new Promise<{ frame(): void; dispose(): void }>(resolve => { finish = resolve; }));
    const pending = runPuzzle(canvas, new EventTarget() as HTMLElement, 'test', meta, factory, controller.signal);
    await vi.waitFor(() => expect(factory).toHaveBeenCalledOnce());
    controller.abort();
    expect(mocks.disposeInput).toHaveBeenCalled();
    finish({ frame() {}, dispose });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(dispose).toHaveBeenCalledOnce();
    expect(mocks.disposeDisplay).toHaveBeenCalledOnce();
    expect(frameRunner()).toBeNull();
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('releases input after setup fails and lets the next attempt run', async () => {
    await expect(runPuzzle(canvas, new EventTarget() as HTMLElement, 'test', meta, () => { throw new Error('bad setup'); })).rejects.toThrow('bad setup');
    expect(mocks.disposeInput).toHaveBeenCalledOnce();
    expect(mocks.disposeDisplay).toHaveBeenCalledOnce();
    const stop = vi.fn();
    const running = await runPuzzle(canvas, new EventTarget() as HTMLElement, 'test', meta, () => ({ frame() {}, dispose: stop }));
    expect(frameRunner()).not.toBeNull();
    running.stop();
    expect(frameRunner()).toBeNull();
    expect(stop).toHaveBeenCalledOnce();
    expect(mocks.disposeDisplay).toHaveBeenCalledTimes(2);
  });
});
