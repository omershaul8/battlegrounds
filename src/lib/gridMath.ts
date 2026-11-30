import type { Point, View } from '../types';

export const MIN_SCALE = 0.05;
export const MAX_SCALE = 20;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function screenToImage(p: Point, view: View): Point {
  return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale };
}

export function imageToScreen(p: Point, view: View): Point {
  return { x: p.x * view.scale + view.x, y: p.y * view.scale + view.y };
}

/** Zoom by `factor`, keeping the image point under `anchor` (screen coords) fixed. */
export function zoomAt(view: View, anchor: Point, factor: number): View {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  const k = scale / view.scale;
  return {
    scale,
    x: anchor.x - (anchor.x - view.x) * k,
    y: anchor.y - (anchor.y - view.y) * k,
  };
}

/** View that fits and centers an image inside a viewport. */
export function fitView(
  imgW: number,
  imgH: number,
  vpW: number,
  vpH: number,
  padding = 16,
): View {
  const scale = clamp(
    Math.min((vpW - padding * 2) / imgW, (vpH - padding * 2) / imgH),
    MIN_SCALE,
    MAX_SCALE,
  );
  return { scale, x: (vpW - imgW * scale) / 2, y: (vpH - imgH * scale) / 2 };
}

/** Cell size from two image-space points that are `squares` grid squares apart (axis-aligned or diagonal-measured along the longer axis). */
export function cellSizeFromPoints(a: Point, b: Point, squares: number): number {
  if (squares <= 0) throw new Error('squares must be positive');
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  return Math.max(dx, dy) / squares;
}

/** Offset (0..cellSize) so that grid lines pass through `p`. */
export function offsetThroughPoint(p: Point, cellSize: number): Point {
  const mod = (n: number) => ((n % cellSize) + cellSize) % cellSize;
  return { x: mod(p.x), y: mod(p.y) };
}

/** Positions of grid lines along one axis within [0, length]. */
export function gridLines(length: number, cellSize: number, offset: number): number[] {
  if (cellSize <= 0) return [];
  const start = ((offset % cellSize) + cellSize) % cellSize;
  const out: number[] = [];
  for (let v = start; v <= length + 1e-6; v += cellSize) out.push(v);
  return out;
}
