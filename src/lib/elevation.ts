import type { Cell, Point, RulerRule, Token, TokenSize } from '../types';
import { moveCostFt } from './distance';

/** Ground heights in feet, keyed "x,y". Missing squares are at 0. */
export type ElevationMap = Record<string, number> | undefined;

export const groundAt = (elev: ElevationMap, c: Cell): number => elev?.[`${c.x},${c.y}`] ?? 0;

/** The ground a token stands on: the highest square under its footprint. */
export function tokenGround(elev: ElevationMap, t: Pick<Token, 'x' | 'y' | 'size'>): number {
  if (!elev) return 0;
  let best = -Infinity;
  for (let dy = 0; dy < t.size; dy++) for (let dx = 0; dx < t.size; dx++) best = Math.max(best, groundAt(elev, { x: t.x + dx, y: t.y + dy }));
  return best;
}

/** Absolute height of a token's feet: ground + its own elevation. */
export function tokenZ(elev: ElevationMap, t: Pick<Token, 'x' | 'y' | 'size' | 'elevation'>): number {
  return tokenGround(elev, t) + (t.elevation ?? 0);
}

/**
 * How tall a creature is. The rules only give a 2D space; the common ruling treats it as a cube as tall
 * as it is wide (Medium 5 ft, Large 10, Huge 15, Gargantuan 20).
 */
export const creatureHeight = (size: TokenSize | number): number => size * 5;

/** Round to the nearest multiple of 5 ft. */
export const snap5 = (ft: number): number => Math.round(ft / 5) * 5 + 0;

/** Set the ground height of some squares. 0 removes them. Returns the same object when nothing changes. */
export function paintElevation(elev: ElevationMap, cells: Cell[], ft: number): Record<string, number> | undefined {
  let out: Record<string, number> | undefined;
  for (const c of cells) {
    const k = `${c.x},${c.y}`;
    const cur = (out ?? elev)?.[k] ?? 0;
    if (cur === ft) continue;
    if (!out) out = { ...elev };
    if (ft === 0) delete out[k];
    else out[k] = ft;
  }
  if (!out) return elev;
  return Object.keys(out).length ? out : undefined;
}

export interface ElevationRegion {
  ft: number;
  cells: Cell[];
  /** Square to put the label on: the region's top-left square. */
  label: Cell;
}

/** Edges (in grid units) where the ground height changes, for outlining regions. */
export interface HeightEdge {
  a: Point;
  b: Point;
}

/** Connected squares of equal height (4-neighbour), each with a label position. */
export function elevationRegions(elev: ElevationMap): ElevationRegion[] {
  if (!elev) return [];
  const seen = new Set<string>();
  const out: ElevationRegion[] = [];
  for (const [key, ft] of Object.entries(elev)) {
    if (seen.has(key) || !ft) continue;
    const [x0, y0] = key.split(',').map(Number);
    const cells: Cell[] = [];
    const queue: Cell[] = [{ x: x0, y: y0 }];
    seen.add(key);
    while (queue.length) {
      const c = queue.pop()!;
      cells.push(c);
      for (const n of [
        { x: c.x + 1, y: c.y },
        { x: c.x - 1, y: c.y },
        { x: c.x, y: c.y + 1 },
        { x: c.x, y: c.y - 1 },
      ]) {
        const k = `${n.x},${n.y}`;
        if (!seen.has(k) && elev[k] === ft) {
          seen.add(k);
          queue.push(n);
        }
      }
    }
    // Label the top-left square (reading order), where tokens are less likely to sit on it.
    let label = cells[0];
    for (const c of cells) if (c.y < label.y || (c.y === label.y && c.x < label.x)) label = c;
    out.push({ ft, cells, label });
  }
  return out;
}

/** Square sides where the height on the two sides differs. */
export function heightEdges(elev: ElevationMap): HeightEdge[] {
  if (!elev) return [];
  const out: HeightEdge[] = [];
  for (const [key, ft] of Object.entries(elev)) {
    const [x, y] = key.split(',').map(Number);
    const h = (dx: number, dy: number) => elev[`${x + dx},${y + dy}`] ?? 0;
    // Each edge is emitted once: always by the square on its left/top side, or by a raised square whose
    // neighbour is flat ground (which has no entry of its own).
    if (h(1, 0) !== ft) out.push({ a: { x: x + 1, y }, b: { x: x + 1, y: y + 1 } });
    if (h(0, 1) !== ft) out.push({ a: { x, y: y + 1 }, b: { x: x + 1, y: y + 1 } });
    if (h(-1, 0) !== ft && !(`${x - 1},${y}` in elev)) out.push({ a: { x, y }, b: { x, y: y + 1 } });
    if (h(0, -1) !== ft && !(`${x},${y - 1}` in elev)) out.push({ a: { x, y }, b: { x: x + 1, y } });
  }
  return out;
}

/** Vertical 5 ft layers a creature occupies: from its feet up to its height. */
function layers(elev: ElevationMap, t: Token): [number, number] {
  const z = tokenZ(elev, t);
  const lo = Math.floor(z / 5);
  return [lo, lo + Math.max(1, creatureHeight(t.size) / 5) - 1];
}

const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, b0 - a1, a0 - b1);

/**
 * Distance between two creatures in feet, nearest square to nearest square, including height.
 * Adjacent squares are 5 ft apart; a creature hovering just above another's head is also 5 ft away.
 */
export function tokenDistanceFt(a: Token, b: Token, elev: ElevationMap, rule: RulerRule): number {
  const { dx, dy, dz } = tokenGap(a, b, elev);
  return moveCostFt(dx, dy, dz, rule);
}

/** Squares between two creatures across, down and up (nearest square to nearest square, 5 ft layers for height). */
export function tokenGap(a: Token, b: Token, elev: ElevationMap): { dx: number; dy: number; dz: number } {
  const dx = gap(a.x, a.x + a.size - 1, b.x, b.x + b.size - 1);
  const dy = gap(a.y, a.y + a.size - 1, b.y, b.y + b.size - 1);
  const [az0, az1] = layers(elev, a);
  const [bz0, bz1] = layers(elev, b);
  return { dx, dy, dz: gap(az0, az1, bz0, bz1) };
}

/**
 * True straight-line distance in feet for a gap, or null when it is a straight run along one axis (then the
 * grid distance already is the straight line).
 */
export function straightLineFt(g: { dx: number; dy: number; dz: number }): number | null {
  const axes = [g.dx, g.dy, g.dz].filter((n) => n > 0).length;
  if (axes < 2) return null;
  return Math.round(5 * Math.hypot(g.dx, g.dy, g.dz));
}

/** "↑10 ft", "↓5 ft" or "" for the height of b relative to a. */
export function heightDiffLabel(fromZ: number, toZ: number): string {
  const d = toZ - fromZ;
  if (!d) return '';
  return `${d > 0 ? '↑' : '↓'}${Math.abs(d)} ft`;
}
