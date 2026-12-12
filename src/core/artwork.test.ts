import { beforeEach, describe, expect, it, vi } from 'vitest';
import { artworkCanvas, drawImage, registerUpscaled } from './artwork';
import { setUpscaledPieces } from './display-preferences';

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value) });
  setUpscaledPieces(false);
});

describe('shared artwork drawing', () => {
  it('loads optional art on demand and doubles only source rectangles', async () => {
    const decode = vi.fn(async () => {});
    vi.stubGlobal('Image', class { naturalWidth = 108; naturalHeight = 80; decode = decode; src = ''; });
    const original = { width: 54, height: 40, naturalWidth: 54, naturalHeight: 40 } as HTMLImageElement;
    registerUpscaled(original, 'optional.png');
    const ctx = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
    drawImage(ctx, original, 27, 0, 27, 40, 10, 20, 27, 40);
    expect(decode).not.toHaveBeenCalled();
    setUpscaledPieces(true);
    drawImage(ctx, original, 27, 0, 27, 40, 10, 20, 27, 40);
    await vi.waitFor(() => expect(decode).toHaveBeenCalledTimes(1));
    drawImage(ctx, original, 27, 0, 27, 40, 10, 20, 27, 40);
    expect(ctx.drawImage).toHaveBeenLastCalledWith(expect.objectContaining({ src: 'optional.png' }), 54, 0, 54, 80, 10, 20, 27, 40);
    drawImage(ctx, original, 1, 2);
    expect(ctx.drawImage).toHaveBeenLastCalledWith(expect.anything(), 0, 0, 108, 80, 1, 2, 54, 40);
    setUpscaledPieces(false);
    drawImage(ctx, original, 1, 2, 30, 40);
    expect(ctx.drawImage).toHaveBeenLastCalledWith(original, 0, 0, 54, 40, 1, 2, 30, 40);
  });

  it('rebuilds composed sprites on a mode change and keeps their destination sizes logical', () => {
    const ctx = { scale: vi.fn(), drawImage: vi.fn() };
    vi.stubGlobal('document', { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx }) });
    const paint = vi.fn();
    const surface = artworkCanvas(27, 40, paint);
    expect(surface.width).toBe(27);
    setUpscaledPieces(true);
    drawImage(ctx as unknown as CanvasRenderingContext2D, surface, 3, 4);
    expect(surface.width).toBe(54);
    expect(paint).toHaveBeenCalledTimes(2);
    expect(ctx.drawImage).toHaveBeenLastCalledWith(surface, 0, 0, 54, 80, 3, 4, 27, 40);
  });
});
