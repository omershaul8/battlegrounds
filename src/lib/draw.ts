import type { GridConfig, View } from '../types';
import { gridLines } from './gridMath';

/** Size the canvas backing store for the device pixel ratio and return a context in CSS pixels. */
export function prepareCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  const ctx = c.getContext('2d')!;
  // Setting width/height rebuilds the canvas's drawing surface, which is slow every frame: do it only when the size
  // changed, and otherwise just clear the canvas and its drawing state (reset(), where the browser has it).
  const reset = (ctx as CanvasRenderingContext2D & { reset?: () => void }).reset;
  if (c.width !== pw || c.height !== ph || !reset) {
    c.width = pw;
    c.height = ph;
  } else reset.call(ctx);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Maps are drawn in tiles. A big picture (over ~4000–8000 px a side, depending on the graphics card) can't be held by
 * the GPU in one piece, so the browser redraws all of it slowly on every frame. Instead the picture is cut into
 * TILE × TILE pieces at several detail levels (level n = 1/2ⁿ size); each frame draws only the pieces on screen, from
 * the level that matches the zoom. Pieces are made when first needed and the least recently used are dropped.
 */
const TILE = 1024;
const MAX_TILES = 96; // ≈ 400 MB at most; a screen needs about 6–20
/** Pictures this small are drawn whole (fast enough, and no seams). */
const SMALL = 2048;

interface TileSet {
  tiles: Map<string, HTMLCanvasElement>;
}
const tileSets = new WeakMap<HTMLImageElement, TileSet>();

function tileFor(image: HTMLImageElement, set: TileSet, level: number, i: number, j: number): HTMLCanvasElement | null {
  const key = `${level}:${i}:${j}`;
  const hit = set.tiles.get(key);
  if (hit) {
    set.tiles.delete(key); // most recently used goes last
    set.tiles.set(key, hit);
    return hit;
  }
  const f = 2 ** level; // picture pixels per tile pixel
  const sx = i * TILE * f;
  const sy = j * TILE * f;
  const sw = Math.min(TILE * f, image.naturalWidth - sx);
  const sh = Math.min(TILE * f, image.naturalHeight - sy);
  if (sw <= 0 || sh <= 0) return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(sw / f));
  c.height = Math.max(1, Math.ceil(sh / f));
  const g = c.getContext('2d');
  if (!g) return null;
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, sx, sy, sw, sh, 0, 0, c.width, c.height);
  set.tiles.set(key, c);
  while (set.tiles.size > MAX_TILES) set.tiles.delete(set.tiles.keys().next().value as string);
  return c;
}

export function drawMap(ctx: CanvasRenderingContext2D, image: HTMLImageElement, view: View): void {
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  const dpr = ctx.getTransform?.().a || 1;
  const k = view.scale * dpr; // device pixels per picture pixel
  if ((iw <= SMALL && ih <= SMALL) || typeof document === 'undefined') {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, view.x, view.y, iw * view.scale, ih * view.scale);
    return;
  }
  let set = tileSets.get(image);
  if (!set) tileSets.set(image, (set = { tiles: new Map() }));
  // The coarsest level that still has at least one tile pixel per screen pixel.
  let level = 0;
  while (level < 8 && 2 ** (level + 1) <= 1 / k) level++;
  const span = TILE * 2 ** level; // picture pixels per tile
  // Visible part of the picture.
  const cw = ctx.canvas.width / dpr;
  const ch = ctx.canvas.height / dpr;
  const x0 = Math.max(0, -view.x / view.scale);
  const y0 = Math.max(0, -view.y / view.scale);
  const x1 = Math.min(iw, (cw - view.x) / view.scale);
  const y1 = Math.min(ih, (ch - view.y) / view.scale);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.imageSmoothingQuality = level === 0 && k >= 1 ? 'low' : 'medium';
  for (let j = Math.floor(y0 / span); j * span < y1; j++) {
    for (let i = Math.floor(x0 / span); i * span < x1; i++) {
      const t = tileFor(image, set, level, i, j);
      if (!t) continue;
      // Snap tile edges to device pixels so neighbouring tiles meet without hairline gaps.
      const left = Math.floor((view.x + i * span * view.scale) * dpr) / dpr;
      const top = Math.floor((view.y + j * span * view.scale) * dpr) / dpr;
      const right = Math.ceil((view.x + Math.min(iw, (i + 1) * span) * view.scale) * dpr) / dpr;
      const bottom = Math.ceil((view.y + Math.min(ih, (j + 1) * span) * view.scale) * dpr) / dpr;
      ctx.drawImage(t, left, top, right - left, bottom - top);
    }
  }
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
