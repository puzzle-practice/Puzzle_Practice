import { describe, expect, it, vi } from 'vitest';
import { Screen, toScreen } from './screen';

describe('canvas backing resolution', () => {
  it('keeps logical input and drawing stable at either resolution and avoids clearing unchanged canvases', () => {
    const ctx = { setTransform: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: true };
    const canvas = { width: 0, height: 0, getContext: () => ctx,
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 675, height: 900 }) } as unknown as HTMLCanvasElement;
    const screen = new Screen(canvas, 450, 600);
    expect(toScreen(screen, 235, 320)).toEqual([150, 200]);
    screen.setResolution(2);
    expect([canvas.width, canvas.height]).toEqual([900, 1200]);
    expect(ctx.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
    expect(toScreen(screen, 235, 320)).toEqual([150, 200]);
    screen.setResolution(2);
    expect(ctx.setTransform).toHaveBeenCalledTimes(1);
    screen.setResolution(1);
    expect([canvas.width, canvas.height]).toEqual([450, 600]);
    expect(ctx.setTransform).toHaveBeenLastCalledWith(1, 0, 0, 1, 0, 0);
    expect(ctx.imageSmoothingEnabled).toBe(false);
  });
});
