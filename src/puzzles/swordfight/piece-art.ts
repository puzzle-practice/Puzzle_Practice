import type { Images } from '../../core/assets';
import { COL_PX, ROW_PX } from './fighter';

/** Source pixels are independent of the board's logical 27×40 cells. */
export class PieceArt {
  upscaled: Images | null = null;
  enabled = false;

  constructor(private readonly original: Images) {}

  get scale(): 1 | 2 { return this.enabled && this.upscaled ? 2 : 1; }

  draw(ctx: CanvasRenderingContext2D, tile: readonly [string, number], x: number, y: number,
    width = COL_PX, height = ROW_PX, area: readonly [number, number, number, number] = [0, 0, width, height]): void {
    const scale = this.scale;
    const image = (scale === 2 ? this.upscaled! : this.original).get(tile[0]);
    const [sx, sy, sw, sh] = area;
    ctx.drawImage(image, (tile[1] * width + sx) * scale, sy * scale, sw * scale, sh * scale,
      x, y, sw, sh);
  }
}
