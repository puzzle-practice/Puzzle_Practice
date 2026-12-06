import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleFactory } from './core/puzzle';

const mocks = vi.hoisted(() => ({ first: vi.fn(), second: vi.fn(), run: vi.fn(), stop: vi.fn(), recover: vi.fn(), recovered: vi.fn() }));
vi.mock('./core/host', () => ({ runPuzzle: mocks.run }));
vi.mock('./core/load-recovery', () => ({ reloadUpdatedPage: mocks.recover, clearLoadRecovery: mocks.recovered }));
vi.mock('./core/registry', () => ({ puzzles: [
  { id: 'first', meta: { title: 'First' }, load: mocks.first },
  { id: 'second', meta: { title: 'Second' }, load: mocks.second },
] }));
vi.mock('./voyage-records/page', () => ({ setNoIndex() {} }));
vi.mock('./voyage-records/shipwide-page', () => ({}));
vi.mock('./dnav-planner/page', () => ({}));
vi.mock('./core/data-clear-dialog', () => ({}));
vi.mock('./core/data-backups', () => ({ initializeDataBackups: async () => {} }));

class Element {
  children: (Element | string)[] = [];
  style = {};
  className = '';
  textContent = '';
  onclick?: () => void;
  constructor(readonly tag: string) {}
  append(...children: (Element | string)[]) { this.children.push(...children); }
  replaceChildren(...children: (Element | string)[]) { this.children = children; }
  remove() {}
  focus() {}
}
let elements: Element[];
let browser: EventTarget;
const factory: PuzzleFactory = () => ({ frame() {} });

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  elements = [];
  browser = Object.assign(new EventTarget(), { setTimeout() {} });
  vi.stubGlobal('window', browser);
  vi.stubGlobal('location', { hash: '#/first' });
  vi.stubGlobal('document', {
    querySelector: () => new Element('app'),
    createElement: (tag: string) => { const element = new Element(tag); elements.push(element); return element; },
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.first.mockResolvedValue(factory);
  mocks.second.mockResolvedValue(factory);
  mocks.run.mockResolvedValue({ stop: mocks.stop });
  mocks.recover.mockResolvedValue(false);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function navigate(id: string) {
  location.hash = `#/${id}`;
  browser.dispatchEvent(new Event('hashchange'));
}

describe('puzzle loading routes', () => {
  it('recovers an old build after its puzzle module fails to download', async () => {
    mocks.first.mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'));
    mocks.recover.mockResolvedValueOnce(true);
    await import('./main');
    await vi.waitFor(() => expect(mocks.recover).toHaveBeenCalledOnce());
    expect(mocks.run).not.toHaveBeenCalled();
    expect(elements.some(node => node.textContent === 'Retry')).toBe(false);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('offers a working retry after setup fails without reloading the page', async () => {
    mocks.run.mockRejectedValueOnce(new Error('font download failed'));
    await import('./main');
    await vi.waitFor(() => expect(elements.some(node => node.textContent === 'Retry')).toBe(true));
    elements.find(node => node.textContent === 'Retry')!.onclick!();
    await vi.waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(2));
    expect(mocks.first).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(mocks.recovered).toHaveBeenCalledOnce());
  });

  it('never starts an obsolete puzzle whose module finishes after navigation', async () => {
    let finish!: (factory: PuzzleFactory) => void;
    mocks.first.mockReturnValueOnce(new Promise<PuzzleFactory>(resolve => { finish = resolve; }));
    await import('./main');
    await vi.waitFor(() => expect(mocks.first).toHaveBeenCalledOnce());
    navigate('second');
    await vi.waitFor(() => expect(mocks.run).toHaveBeenCalledOnce());
    finish(factory);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mocks.run).toHaveBeenCalledOnce();
    expect(mocks.run.mock.calls[0][2]).toBe('second');
  });

  it('aborts pending setup when switching puzzles and ignores its late failure', async () => {
    let fail!: (error: Error) => void;
    mocks.run.mockReturnValueOnce(new Promise<never>((_resolve, reject) => { fail = reject; }));
    await import('./main');
    await vi.waitFor(() => expect(mocks.run).toHaveBeenCalledOnce());
    const signal = mocks.run.mock.calls[0][5] as AbortSignal;
    navigate('second');
    expect(signal.aborted).toBe(true);
    await vi.waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(2));
    fail(new Error('old setup failed'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(console.error).not.toHaveBeenCalled();
    expect(elements.some(node => node.textContent === 'Retry')).toBe(false);
  });
});
