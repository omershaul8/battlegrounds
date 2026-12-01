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

/** Reveal (or cover) squares. Returns the same object when nothing changes. */
export function paintFog(fog: FogState, cells: Cell[], reveal: boolean): FogState {
  const set = new Set(fog.revealed);
  let changed = false;
  for (const c of cells) {
    const k = cellKey(c);
    if (reveal && !set.has(k)) {
      set.add(k);
      changed = true;
    } else if (!reveal && set.has(k)) {
      set.delete(k);
      changed = true;
    }
  }
  return changed ? { ...fog, revealed: [...set] } : fog;
}

export function revealAll(fog: FogState, imageW: number, imageH: number, g: GridConfig): FogState {
  const b = mapCellBounds(imageW, imageH, g);
  return { ...fog, revealed: cellsInRect({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }).map(cellKey) };
}

export function coverAll(fog: FogState): FogState {
  return { ...fog, revealed: [] };
}

/** True when fog is on and none of the token's squares are revealed. */
export function tokenUnderFog(t: Token, fog: FogState | undefined, revealed?: Set<string>): boolean {
  if (!fog?.enabled) return false;
  const set = revealed ?? new Set(fog.revealed);
  return !tokenCells(t).some((c) => set.has(cellKey(c)));
}
