import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLoadRecovery, reloadUpdatedPage } from './load-recovery';

let next: string | null;
let storage: Map<string, string>;
let controller: AbortController;
const reload = vi.fn();
const download = vi.fn();
const parse = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  next = './assets/index-new.js';
  storage = new Map();
  controller = new AbortController();
  vi.stubGlobal('location', { href: 'https://example.com/practice/#/bilging', reload });
  vi.stubGlobal('document', { querySelector: () => ({ src: 'https://example.com/practice/assets/index-old.js' }) });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  parse.mockImplementation(() => ({ querySelector: () => next ? { getAttribute: () => next } : null }));
  vi.stubGlobal('DOMParser', class { parseFromString = parse; });
  download.mockResolvedValue({ ok: true, url: 'https://example.com/practice/', text: async () => '<html>new build</html>' });
  vi.stubGlobal('fetch', download);
});
afterEach(() => vi.unstubAllGlobals());

describe('old-build recovery', () => {
  it('refreshes once when the latest page points at a different build, retaining the puzzle URL', async () => {
    expect(await reloadUpdatedPage(controller.signal)).toBe(true);
    expect(download.mock.calls[0][0].href).toBe('https://example.com/practice/');
    expect(download.mock.calls[0][1].cache).toBe('no-store');
    expect(parse).toHaveBeenCalledWith('<html>new build</html>', 'text/html');
    expect(reload).toHaveBeenCalledOnce();
    expect(location.href).toBe('https://example.com/practice/#/bilging');
    // This state survives the refresh, including when that new build also fails.
    expect(await reloadUpdatedPage(controller.signal)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
    expect(download).toHaveBeenCalledOnce();
  });

  it('does not refresh when the current build is already the latest', async () => {
    next = './assets/index-old.js';
    expect(await reloadUpdatedPage(controller.signal)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('falls back to Retry when offline', async () => {
    download.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await reloadUpdatedPage(controller.signal)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(storage.size).toBe(0);
  });

  it('does not refresh for an unsuccessful page request or a page without an entry module', async () => {
    download.mockResolvedValueOnce({ ok: false });
    expect(await reloadUpdatedPage(controller.signal)).toBe(false);
    next = null;
    expect(await reloadUpdatedPage(controller.signal)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not refresh after the user has navigated away during the check', async () => {
    download.mockImplementationOnce(async () => {
      controller.abort();
      return { ok: true, url: 'https://example.com/practice/', text: async () => '' };
    });
    expect(await reloadUpdatedPage(controller.signal)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(download.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('does not risk a refresh loop when session storage is unavailable', async () => {
    vi.stubGlobal('sessionStorage', { getItem() { throw new Error('Blocked'); } });
    expect(await reloadUpdatedPage(controller.signal)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    expect(() => clearLoadRecovery()).not.toThrow();
  });

  it('allows recovery from a later deployment after a puzzle successfully starts', async () => {
    expect(await reloadUpdatedPage(controller.signal)).toBe(true);
    clearLoadRecovery();
    expect(await reloadUpdatedPage(controller.signal)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
