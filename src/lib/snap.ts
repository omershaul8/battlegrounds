import type { Cell, GridConfig, Point } from '../types';

/** Image pixels -> grid units (1 unit = one 5 ft square). */
export function imageToGrid(p: Point, g: GridConfig): Point {
  return { x: (p.x - g.offsetX) / g.cellSize, y: (p.y - g.offsetY) / g.cellSize };
}

export function gridToImage(p: Point, g: GridConfig): Point {
  return { x: p.x * g.cellSize + g.offsetX, y: p.y * g.cellSize + g.offsetY };
}

export function cellAt(p: Point): Cell {
  return { x: Math.floor(p.x), y: Math.floor(p.y) };
}

/** Snap to the nearest grid intersection, edge midpoint or square center. */
export function snapHalf(p: Point): Point {
  return { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 };
}

/** Top-left square for a token of `size` centered as close as possible to `p`. */
export function tokenTopLeftAt(p: Point, size: number): Cell {
  return { x: Math.round(p.x - size / 2), y: Math.round(p.y - size / 2) };
}

export function snapAngle(deg: number, step: number): number {
  const a = Math.round(deg / step) * step;
  return ((a % 360) + 360) % 360;
}
