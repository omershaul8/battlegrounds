import type { GridConfig, View } from '../types';
import { gridLines } from './gridMath';
import { perfNote, perfOn, perfTime } from './perf';
import { canvasRatio, ctxOptions } from './lite';

/** Size the canvas backing store for the device pixel ratio and return a context in CSS pixels. */
export function prepareCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = canvasRatio();
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  const ctx = c.getContext('2d', ctxOptions())!;
  // Setting width/height rebuilds the canvas's drawing surface, which is slow every frame: do it only when the size
  // changed, and otherwise just clear the canvas and its drawing state (reset(), where the browser has it).
  const reset = (ctx as CanvasRenderingContext2D & { reset?: () => void }).reset;
  if (c.width !== pw || c.height !== ph || !reset) {
    c.width = pw;
    c.height = ph;
  } else reset.call(ctx);
  // Clear explicitly as well: Safari on iPhone left the previous frames on the canvas (smeared copies of the map on a
  // player's phone), so neither reset() nor resizing can be trusted to clear there.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, pw, ph);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Maps are drawn in tiles. A big picture (over ~4000–8000 px a side, depending on the graphics card) can't be held by
 * the GPU in one piece, so the browser redraws all of it slowly on every frame. Instead the picture is cut into
 * TILE × TILE pieces at several detail levels (level n = 1/2ⁿ size); each frame draws only the pieces on screen, from
 * the level that matches the zoom. The smaller copies the levels are cut from are made in the background, one halving
 * at a time (`createImageBitmap`); until a level is ready the nearest finer one is used, and `onMapReady` listeners
 * redraw when it arrives. Pieces are made when first needed and the least recently used are dropped.
 */
const TILE = 1024;
const MAX_TILES = 96; // ≈ 400 MB at most; a screen needs about 6–20
/** Pictures this small are drawn whole (fast enough, and no seams). */
const SMALL = 2048;

interface TileSet {
  tiles: Map<string, HTMLCanvasElement>;
  /** Picture copies per level: [0] is the picture itself; others appear as they are made. */
  levels: (CanvasImageSource | undefined)[];
  sizes: { w: number; h: number }[];
}
const tileSets = new WeakMap<HTMLImageElement, TileSet>();
/** The file a map picture came from: the first copy is made from it, which browsers can do off the main thread. */
const sources = new WeakMap<HTMLImageElement, Blob>();
export function registerMapFile(image: HTMLImageElement, file: Blob): void {
  sources.set(image, file);
}
const readyListeners = new Set<() => void>();

/** Call `fn` when a smaller copy of a map becomes ready (so the map can be redrawn sharper or faster). */
export function onMapReady(fn: () => void): () => void {
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}

function tileSetFor(image: HTMLImageElement): TileSet {
  let set = tileSets.get(image);
  if (set) return set;
  const sizes = [{ w: image.naturalWidth, h: image.naturalHeight }];
  while (Math.max(sizes[sizes.length - 1].w, sizes[sizes.length - 1].h) > TILE && sizes.length < 9) {
    const last = sizes[sizes.length - 1];
    sizes.push({ w: Math.max(1, Math.ceil(last.w / 2)), h: Math.max(1, Math.ceil(last.h / 2)) });
  }
  set = { tiles: new Map(), levels: [image], sizes };
  tileSets.set(image, set);
  void buildLevels(set, sources.get(image));
  return set;
}

/** Make the smaller copies, each from the one before (quick, and good quality). */
async function buildLevels(set: TileSet, file?: Blob): Promise<void> {
  await new Promise((r) => setTimeout(r, 0)); // not inside the frame being drawn
  for (let n = 1; n < set.sizes.length; n++) {
    const src = n === 1 && file ? file : set.levels[n - 1]!;
    const { w, h } = set.sizes[n];
    let copy: CanvasImageSource;
    const t0 = performance.now();
    try {
      copy = await createImageBitmap(src as ImageBitmapSource, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
    } catch {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', ctxOptions());
      if (!g) return;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src instanceof Blob ? (set.levels[0] as HTMLImageElement) : src, 0, 0, w, h);
      copy = c;
      await new Promise((r) => setTimeout(r, 0)); // let a frame through between levels
    }
    set.levels[n] = copy;
    perfTime(`make copy 1/${2 ** n}`, performance.now() - t0);
    for (const fn of readyListeners) fn();
  }
}

function tileFor(set: TileSet, level: number, i: number, j: number): HTMLCanvasElement | null {
  const key = `${level}:${i}:${j}`;
  const hit = set.tiles.get(key);
  if (hit) {
    set.tiles.delete(key); // most recently used goes last
    set.tiles.set(key, hit);
    return hit;
  }
  const src = set.levels[level];
  if (!src) return null;
  const { w, h } = set.sizes[level];
  const sx = i * TILE;
  const sy = j * TILE;
  const sw = Math.min(TILE, w - sx);
  const sh = Math.min(TILE, h - sy);
  if (sw <= 0 || sh <= 0) return null;
  const t0 = perfOn ? performance.now() : 0;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const g = c.getContext('2d', ctxOptions());
  if (!g) return null;
  g.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  if (perfOn) perfTime(`make tile (level ${level})`, performance.now() - t0);
  set.tiles.set(key, c);
  while (set.tiles.size > MAX_TILES) set.tiles.delete(set.tiles.keys().next().value as string);
  return c;
}

export function drawMap(ctx: CanvasRenderingContext2D, image: HTMLImageElement, view: View): void {
  if (!perfOn) return drawMapNow(ctx, image, view);
  const t = performance.now();
  drawMapNow(ctx, image, view);
  perfTime('map picture draw', performance.now() - t);
  const set = tileSets.get(image);
  perfNote('map tiles cached', set ? `${set.tiles.size} · copies ready ${set.levels.filter(Boolean).length}/${set.sizes.length}` : 'none (small map, drawn whole)');
}

function drawMapNow(ctx: CanvasRenderingContext2D, image: HTMLImageElement, view: View): void {
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  const dpr = ctx.getTransform?.().a || 1;
  const k = view.scale * dpr; // device pixels per picture pixel
  if ((iw <= SMALL && ih <= SMALL) || typeof document === 'undefined') {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, view.x, view.y, iw * view.scale, ih * view.scale);
    return;
  }
  const set = tileSetFor(image);
  // The coarsest level that still has at least one copy pixel per screen pixel…
  let want = 0;
  while (want + 1 < set.sizes.length && 2 ** (want + 1) <= 1 / k) want++;
  // …or the nearest finer one already made.
  let level = want;
  while (level > 0 && !set.levels[level]) level--;
  if (perfOn) perfNote('map detail level', `${level}${level !== want ? ` (making ${want})` : ''} · zoom ${(view.scale * 100).toFixed(0)}%`);
  // Zoomed far out with no small copy yet (the first moment after a big map opens): drawing the whole picture would
  // freeze the page for a second or more, so show a note until the copy is ready (a redraw follows).
  if (level === 0 && want > 1) {
    const w = iw * view.scale;
    const h = ih * view.scale;
    ctx.fillStyle = '#111a2c';
    ctx.fillRect(view.x, view.y, w, h);
    drawTag(ctx, 'Preparing the map…', view.x + w / 2 - 60, view.y + h / 2 - 10);
    return;
  }
  const span = TILE * 2 ** level; // picture pixels per tile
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
      const t = tileFor(set, level, i, j);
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
