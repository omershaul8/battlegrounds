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

export function drawMap(ctx: CanvasRenderingContext2D, image: HTMLImageElement, view: View): void {
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, view.x, view.y, image.naturalWidth * view.scale, image.naturalHeight * view.scale);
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
