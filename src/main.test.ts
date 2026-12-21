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

class Element extends EventTarget {
  children: (Element | string)[] = [];
  style = {};
  dataset: Record<string, string> = {};
  className = '';
  textContent = '';
  value = '';
  onclick?: () => void;
  constructor(readonly tag: string) { super(); }
  append(...children: (Element | string)[]) { this.children.push(...children); }
  replaceChildren(...children: (Element | string)[]) { this.children = children; }
  querySelector(tag: string): Element | null {
    for (const child of this.children) {
      if (!(child instanceof Element)) continue;
      if (child.tag === tag) return child;
      const nested = child.querySelector(tag);
      if (nested) return nested;
    }
    return null;
  }
  remove() {}
  focus() {}
}
let elements: Element[];
let browser: EventTarget;
let root: Element;
let app: Element;
const factory: PuzzleFactory = () => ({ frame() {} });

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  elements = [];
  browser = Object.assign(new EventTarget(), { setTimeout() {},
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  });
  const settings = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => settings.set(key, value) });
  vi.stubGlobal('window', browser);
  vi.stubGlobal('location', { hash: '#/first' });
  root = new Element('html');
  app = new Element('app');
  vi.stubGlobal('document', {
    documentElement: root,
    querySelector: () => app,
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
  it('keeps the chosen theme and its control when switching puzzles without interrupting play to change it', async () => {
    await import('./main');
    await vi.waitFor(() => expect(mocks.run).toHaveBeenCalledOnce());
    const select = app.querySelector('select')!;
    select.value = 'dark';
    select.dispatchEvent(new Event('change'));
    expect(root.dataset.theme).toBe('dark');
    expect(mocks.stop).not.toHaveBeenCalled();
    navigate('second');
    await vi.waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(2));
    expect(app.querySelector('select')).toBe(select);
    expect(select.value).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
  });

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
