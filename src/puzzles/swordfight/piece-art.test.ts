import { describe, expect, it, vi } from 'vitest';
import type { Images } from '../../core/assets';
import { PieceArt } from './piece-art';

describe('SF piece art', () => {
  const setup = () => {
    const original = { get: (name: string) => `original:${name}` } as unknown as Images;
    const upscaled = { get: (name: string) => `upscaled:${name}` } as unknown as Images;
    const art = new PieceArt(original);
    const ctx = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
    return { art, ctx, upscaled };
  };

  it('uses original art until the optional images finish loading', () => {
    const { art, ctx } = setup();
    art.enabled = true;
    art.draw(ctx, ['piece_swords_blue', 10], 12, 34);
    expect(ctx.drawImage).toHaveBeenCalledWith('original:piece_swords_blue', 270, 0, 27, 40, 12, 34, 27, 40);
  });

  it('doubles source rectangles without changing the board coordinates, including shatter halves and miniatures', () => {
    const { art, ctx, upscaled } = setup();
    art.upscaled = upscaled;
    art.enabled = true;
    art.draw(ctx, ['piece_swords_strike', 43], 143, 62);
    expect(ctx.drawImage).toHaveBeenLastCalledWith('upscaled:piece_swords_strike', 2322, 0, 54, 80, 143, 62, 27, 40);
    art.draw(ctx, ['piece_swords_red', 10], 5, 6, 27, 40, [13.5, 20, 13.5, 20]);
    expect(ctx.drawImage).toHaveBeenLastCalledWith('upscaled:piece_swords_red', 567, 40, 27, 40, 5, 6, 13.5, 20);
    art.draw(ctx, ['piece_swords_strike_sm', 43], 1, 2, 4, 4);
    expect(ctx.drawImage).toHaveBeenLastCalledWith('upscaled:piece_swords_strike_sm', 344, 0, 8, 8, 1, 2, 4, 4);
    art.enabled = false;
    art.draw(ctx, ['piece_swords_red', 0], 0, 0);
    expect(ctx.drawImage).toHaveBeenLastCalledWith('original:piece_swords_red', 0, 0, 27, 40, 0, 0, 27, 40);
  });
});
