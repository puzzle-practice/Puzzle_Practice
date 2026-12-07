import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadFont } from './fonts';

afterEach(() => vi.unstubAllGlobals());

describe('font loading', () => {
  it('retries after a failed download instead of caching the rejection', async () => {
    const add = vi.fn();
    const download = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ family: 'Retry font' });
    vi.stubGlobal('document', { fonts: { add } });
    vi.stubGlobal('FontFace', class { load = download; });
    await expect(loadFont('Retry font', '/font.ttf')).rejects.toThrow('offline');
    await expect(loadFont('Retry font', '/font.ttf')).resolves.toBeUndefined();
    expect(download).toHaveBeenCalledTimes(2);
    expect(add).toHaveBeenCalledOnce();
  });

  it('shares pending and successful downloads between puzzles', async () => {
    const download = vi.fn().mockResolvedValue({ family: 'Shared font' });
    vi.stubGlobal('document', { fonts: { add: vi.fn() } });
    vi.stubGlobal('FontFace', class { load = download; });
    const pending = loadFont('Shared font', '/font.ttf');
    expect(loadFont('Shared font', '/font.ttf')).toBe(pending);
    await pending;
    expect(loadFont('Shared font', '/font.ttf')).toBe(pending);
    expect(download).toHaveBeenCalledOnce();
  });
});
