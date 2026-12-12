import { subscribeDisplay, upscaledPieces } from './display-preferences';

interface Source { original: HTMLImageElement; url: string; image?: HTMLImageElement; pending?: Promise<void>; failed?: number }
interface Surface { width: number; height: number; scale: number; revision: number; paint?: (ctx: CanvasRenderingContext2D) => void }
const sources = new WeakMap<object, Source>();
const surfaces = new WeakMap<object, Surface>();
let revision = 0;
let loadEpoch = 0;
let enabled = upscaledPieces();
subscribeDisplay(() => {
  if (enabled === upscaledPieces()) return;
  enabled = upscaledPieces();
  revision++;
  loadEpoch++;
});

export const artworkRevision = (): number => revision;
export const artworkScale = (): 1 | 2 => upscaledPieces() ? 2 : 1;
export function artworkSize(image: { width: number; height: number }): [number, number] {
  const surface = surfaces.get(image);
  return surface ? [surface.width, surface.height] : [image.width, image.height];
}

export function registerUpscaled(original: HTMLImageElement, url: string): void {
  sources.set(original, { original, url });
}

function source(image: CanvasImageSource): [CanvasImageSource, number, number, number] {
  const surface = surfaces.get(image);
  if (surface) {
    refreshSurface(image as HTMLCanvasElement, surface);
    return [image, surface.scale, surface.width, surface.height];
  }
  const entry = sources.get(image);
  if (entry && upscaledPieces()) {
    if (entry.image) return [entry.image, 2, entry.original.width, entry.original.height];
    if (!entry.pending && entry.failed !== loadEpoch) {
      const attempt = loadEpoch;
      const hd = new Image();
      hd.src = entry.url;
      entry.pending = hd.decode().then(() => {
        if (hd.naturalWidth !== entry.original.naturalWidth * 2 || hd.naturalHeight !== entry.original.naturalHeight * 2)
          throw new Error('Upscaled image dimensions do not match');
        entry.image = hd;
        revision++;
      }).catch(() => { entry.failed = attempt; }).finally(() => { entry.pending = undefined; });
    }
  }
  const size = image as HTMLImageElement;
  return [image, 1, size.width, size.height];
}

/** drawImage in logical source/destination pixels, for both native images and composed surfaces. */
export function drawImage(ctx: CanvasRenderingContext2D, image: CanvasImageSource, dx: number, dy: number): void;
export function drawImage(ctx: CanvasRenderingContext2D, image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
export function drawImage(ctx: CanvasRenderingContext2D, image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
export function drawImage(ctx: CanvasRenderingContext2D, image: CanvasImageSource, ...args: number[]): void {
  const [actual, scale, width, height] = source(image);
  if (args.length === 2 && scale === 1) ctx.drawImage(actual, args[0], args[1]);
  else if (args.length === 4 && scale === 1) ctx.drawImage(actual, args[0], args[1], args[2], args[3]);
  else if (args.length === 2) ctx.drawImage(actual, 0, 0, width * scale, height * scale, args[0], args[1], width, height);
  else if (args.length === 4) ctx.drawImage(actual, 0, 0, width * scale, height * scale, args[0], args[1], args[2], args[3]);
  else ctx.drawImage(actual, args[0] * scale, args[1] * scale, args[2] * scale, args[3] * scale, args[4], args[5], args[6], args[7]);
}

function refreshSurface(canvas: HTMLCanvasElement, surface: Surface): void {
  if (surface.revision === revision || !surface.paint) return;
  surface.revision = revision;
  surface.scale = artworkScale();
  canvas.width = surface.width * surface.scale;
  canvas.height = surface.height * surface.scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(surface.scale, surface.scale);
  ctx.imageSmoothingEnabled = false;
  surface.paint(ctx);
}

/** Repaintable sprite/icon caches retain logical dimensions and rebuild as optional art arrives. */
export function paintArtwork(canvas: HTMLCanvasElement, width: number, height: number,
  paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const surface: Surface = { width, height, scale: 1, revision: -1, paint };
  surfaces.set(canvas, surface);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  refreshSurface(canvas, surface);
  return canvas;
}

export function artworkCanvas(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  return paintArtwork(document.createElement('canvas'), width, height, paint);
}

/** Icons are DOM nodes, so they need an explicit refresh even when no canvas draws them. */
export function refreshArtworkIcons(root: HTMLElement): void {
  for (const canvas of root.querySelectorAll('canvas')) {
    const surface = surfaces.get(canvas);
    if (surface) refreshSurface(canvas, surface);
  }
}

export class ArtworkCache<K, V> extends Map<K, V> {
  private revision = artworkRevision();
  override get(key: K): V | undefined {
    if (this.revision !== artworkRevision()) { this.clear(); this.revision = artworkRevision(); }
    return super.get(key);
  }
}
