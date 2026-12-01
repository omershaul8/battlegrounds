import type { Cell, FogState, GridConfig, Token } from '../types';
import { tokenCells } from './scenario';

export const NO_FOG: FogState = { enabled: false, revealed: [] };

export const cellKey = (c: Cell) => `${c.x},${c.y}`;

/** Squares overlapping the map image, as an inclusive range. */
export function mapCellBounds(imageW: number, imageH: number, g: GridConfig) {
  return {
    x0: Math.floor(-g.offsetX / g.cellSize) + 0, // +0 turns -0 into 0
    y0: Math.floor(-g.offsetY / g.cellSize) + 0,
    x1: Math.ceil((imageW - g.offsetX) / g.cellSize) - 1,
    y1: Math.ceil((imageH - g.offsetY) / g.cellSize) - 1,
  };
}

export function cellsInRect(a: Cell, b: Cell): Cell[] {
  const out: Cell[] = [];
  for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) {
    for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) out.push({ x, y });
  }
  return out;
}

/** Reveal (or cover) squares. Covering also forgets them as explored. Returns the same object when nothing changes. */
export function paintFog(fog: FogState, cells: Cell[], reveal: boolean): FogState {
  const set = new Set(fog.revealed);
  const explored = new Set(fog.explored ?? []);
  let changed = false;
  let exploredChanged = false;
  for (const c of cells) {
    const k = cellKey(c);
    if (reveal && !set.has(k)) {
      set.add(k);
      changed = true;
    } else if (!reveal) {
      if (set.delete(k)) changed = true;
      if (explored.delete(k)) exploredChanged = true;
    }
  }
  if (!changed && !exploredChanged) return fog;
  return { ...fog, revealed: changed ? [...set] : fog.revealed, ...(exploredChanged ? { explored: [...explored] } : {}) };
}

export function revealAll(fog: FogState, imageW: number, imageH: number, g: GridConfig): FogState {
  const b = mapCellBounds(imageW, imageH, g);
  return { ...fog, revealed: cellsInRect({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }).map(cellKey) };
}

export function coverAll(fog: FogState): FogState {
  return { ...fog, revealed: [], ...(fog.explored ? { explored: [] } : {}) };
}

/** True when fog is on and none of the token's squares are revealed. */
export function tokenUnderFog(t: Token, fog: FogState | undefined, revealed?: Set<string>): boolean {
  if (!fog?.enabled) return false;
  const set = revealed ?? new Set(fog.revealed);
  return !tokenCells(t).some((c) => set.has(cellKey(c)));
}

export const BRUSH_SIZES = [1, 3, 5, 9] as const;

/**
 * Squares under a round brush `size` squares across, centred on `c`.
 * Size 1 is a single square; larger sizes take squares whose centre is inside the circle.
 */
export function brushCells(c: Cell, size: number): Cell[] {
  if (size <= 1) return [c];
  const r = size / 2;
  const reach = Math.ceil(r);
  const out: Cell[] = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (dx * dx + dy * dy <= r * r) out.push({ x: c.x + dx, y: c.y + dy });
    }
  }
  return out;
}

/** Brush squares along a stroke from `a` to `b` (inclusive of b, exclusive of a). */
export function brushStroke(path: Cell[], size: number): Cell[] {
  const seen = new Set<string>();
  const out: Cell[] = [];
  for (const p of path) {
    for (const c of brushCells(p, size)) {
      const k = cellKey(c);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(c);
      }
    }
  }
  return out;
}
