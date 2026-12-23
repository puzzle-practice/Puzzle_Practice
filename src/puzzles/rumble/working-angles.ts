import { VIEW_H, VIEW_W, type Board, type Point } from './board';
import { mouseDirs } from './aim';

/** The Aim trainer's mouse-position beam: direct, one bounce, then longer banks. */
export const WORKING_ROUTE_RGB = [[120, 255, 120], [255, 220, 60], [255, 140, 40]];

/** Mark the firing mouse position without adding a target or landing ring. */
export function drawShotMouse(ctx: CanvasRenderingContext2D, { x, y }: Point): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y);
  ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7);
  ctx.strokeStyle = '#111'; ctx.lineWidth = 4; ctx.stroke();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

export function workingAngleRegion(board: Board, hand: number, routes: ReadonlyMap<number, number>): Int8Array {
  const dirs = mouseDirs(board, hand);
  const region = new Int8Array(VIEW_W * VIEW_H).fill(-1);
  for (let i = 0; i < dirs.length; i++) region[i] = routes.get(dirs[i]) ?? -1;
  return region;
}

/** Shared by Aim trainer and the gap drill; only real mouse positions that work are painted. */
export function workingAngleImage(board: Board, hand: number, routes: ReadonlyMap<number, number>, canvas = document.createElement('canvas')): HTMLCanvasElement {
  const region = workingAngleRegion(board, hand, routes);
  canvas.width = VIEW_W; canvas.height = VIEW_H;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(VIEW_W, VIEW_H);
  const at = (x: number, y: number) => x < 0 || y < 0 || x >= VIEW_W || y >= VIEW_H ? -2 : region[y * VIEW_W + x];
  for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < VIEW_W; x++) {
    const r = region[y * VIEW_W + x];
    if (r < 0) continue;
    let edge = false;
    for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2 && !edge; dx++) {
      const n = at(x + dx, y + dy);
      if (n !== r && n !== -2) edge = true;
    }
    const [red, green, blue] = WORKING_ROUTE_RGB[r], o = 4 * (y * VIEW_W + x);
    image.data[o] = red; image.data[o + 1] = green; image.data[o + 2] = blue;
    image.data[o + 3] = edge ? 235 : 70;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
