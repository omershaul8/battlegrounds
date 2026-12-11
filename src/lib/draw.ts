import type { GridConfig, View } from '../types';
import { gridLines } from './gridMath';

/** Size the canvas backing store for the device pixel ratio and return a context in CSS pixels. */
export function prepareCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/**
 * Smaller copies of a map (½, ¼, ⅛ …), made once per picture. Drawing a big map shrunk down is slow every frame (the
 * browser re-samples millions of pixels); drawing the copy closest to the size on screen is quick and looks the same.
 */
const mips = new WeakMap<HTMLImageElement, HTMLCanvasElement[]>();
function mipLevels(image: HTMLImageElement): HTMLCanvasElement[] {
  let levels = mips.get(image);
  if (levels) return levels;
  levels = [];
  let src: CanvasImageSource = image;
  let w = image.naturalWidth;
  let h = image.naturalHeight;
  while (w > 1024 && h > 512 && typeof document !== 'undefined') {
    w = Math.ceil(w / 2);
    h = Math.ceil(h / 2);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) break;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w, h);
    levels.push(c);
    src = c;
  }
  mips.set(image, levels);
  return levels;
}

export function drawMap(ctx: CanvasRenderingContext2D, image: HTMLImageElement, view: View): void {
  const w = image.naturalWidth * view.scale;
  const h = image.naturalHeight * view.scale;
  // Pixels on screen per map pixel (CSS scale × device pixel ratio).
  const k = view.scale * (ctx.getTransform?.().a || 1);
  let src: CanvasImageSource = image;
  if (k < 0.5) {
    const levels = mipLevels(image);
    // The smallest copy still at least as detailed as the screen.
    for (let i = 0, f = 0.5; i < levels.length && f >= k; i++, f /= 2) src = levels[i];
  }
  ctx.imageSmoothingQuality = src === image ? 'high' : 'medium';
  ctx.drawImage(src, view.x, view.y, w, h);
}

export function drawGrid(ctx: CanvasRenderingContext2D, image: HTMLImageElement, view: View, grid: GridConfig): void {
  if (!grid.visible || grid.cellSize <= 1) return;
  const w = image.naturalWidth * view.scale;
  const h = image.naturalHeight * view.scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.x, view.y, w, h);
  ctx.clip();
  ctx.strokeStyle = grid.color;
  ctx.globalAlpha = grid.opacity;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const gx of gridLines(image.naturalWidth, grid.cellSize, grid.offsetX)) {
    const sx = Math.round(gx * view.scale + view.x) + 0.5;
    ctx.moveTo(sx, view.y);
    ctx.lineTo(sx, view.y + h);
  }
  for (const gy of gridLines(image.naturalHeight, grid.cellSize, grid.offsetY)) {
    const sy = Math.round(gy * view.scale + view.y) + 0.5;
    ctx.moveTo(view.x, sy);
    ctx.lineTo(view.x + w, sy);
  }
  ctx.stroke();
  ctx.restore();
}

/** Text with a dark rounded backing, centered on (x, y). */
export function drawTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font = '600 12px system-ui, sans-serif'): void {
  ctx.save();
  ctx.font = font;
  const w = ctx.measureText(text).width + 10;
  const h = 18;
  ctx.fillStyle = 'rgba(12, 14, 20, 0.82)';
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 4);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

/** Black or white, whichever reads better on `hex`. */
export function contrastText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111' : '#fff';
}
