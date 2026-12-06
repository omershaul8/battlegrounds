import type { Cell, FogState, LightLevel, Point, Scenario, Token, Wall } from '../types';
import { blocksSight, crossingT, isLowWall, wallTopAt } from './walls';
import { creatureHeight, groundAt, tokenZ, type ElevationMap } from './elevation';
import { cellKey } from './fog';

export interface CellBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Tokens that reveal fog: vision on and not hidden from players. */
export function visionTokens(tokens: Token[]): Token[] {
  return tokens.filter((t) => t.vision?.on && !t.hidden);
}

/**
 * Straight-line distance in squares from the edge of a token's footprint to the centre of square `c`.
 * Comparing it with the sight range gives a round area of vision that grows with the creature's size.
 */
export function squaresFromFootprint(t: Pick<Token, 'x' | 'y' | 'size'>, c: Cell): number {
  const cx = c.x + 0.5;
  const cy = c.y + 0.5;
  const dx = Math.max(0, t.x - cx, cx - (t.x + t.size));
  const dy = Math.max(0, t.y - cy, cy - (t.y + t.size));
  return Math.hypot(dx, dy);
}

const INSET = 0.35;
export const SAMPLES: Point[] = [
  { x: 0.5, y: 0.5 },
  { x: 0.5 - INSET, y: 0.5 - INSET },
  { x: 0.5 + INSET, y: 0.5 - INSET },
  { x: 0.5 - INSET, y: 0.5 + INSET },
  { x: 0.5 + INSET, y: 0.5 + INSET },
];

export interface Seg {
  wall: Wall;
  a: Point;
  b: Point;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function toSegs(walls: Wall[] | undefined): Seg[] {
  return (walls ?? []).filter(blocksSight).map((w) => ({
    wall: w,
    a: w.a,
    b: w.b,
    minX: Math.min(w.a.x, w.b.x),
    maxX: Math.max(w.a.x, w.b.x),
    minY: Math.min(w.a.y, w.b.y),
    maxY: Math.max(w.a.y, w.b.y),
  }));
}

/** Is the sight line from `from` (height fromZ) to `to` (height toZ) clear? Low walls block only below their top. */
export function clearLine(from: Point, fromZ: number, to: Point, toZ: number, segs: Seg[], elev: ElevationMap): boolean {
  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  const minY = Math.min(from.y, to.y);
  const maxY = Math.max(from.y, to.y);
  for (const s of segs) {
    if (s.maxX < minX || s.minX > maxX || s.maxY < minY || s.minY > maxY) continue;
    const t = crossingT(from, to, s.a, s.b);
    if (t === null) continue;
    if (!isLowWall(s.wall)) return false;
    if (fromZ + (toZ - fromZ) * t <= wallTopAt(s.wall, elev, from, to, t) + 1e-9) return false;
  }
  return true;
}

/** Height a square is looked at: where a Medium creature's head would be standing on it. */
export const TARGET_FT = 5;

/** Walls near a point (within `reach` squares), the only ones a line from there can cross. */
export function nearSegs(segs: Seg[], at: Point, reach: number): Seg[] {
  return segs.filter((g) => g.maxX >= at.x - reach && g.minX <= at.x + reach && g.maxY >= at.y - reach && g.minY <= at.y + reach);
}

export interface Visibility {
  /** Squares some party member can see now. */
  visible: Set<string>;
  /** Of those, the ones seen only in dim light (no one sees them clearly). */
  dim: Set<string>;
}

/**
 * Squares any vision token can see right now, and which of them only dimly. A square is in sight when its
 * centre or one of four points near its corners has a clear line from the token's eyes (walls and closed
 * doors block; low walls only when the line passes below their top). Eyes are at the top of the creature
 * (ground + elevation + height); a square is looked at 5 ft above its ground.
 *
 * With light `levels` (from lightLevels; null = daylight everywhere), a square in sight is (PHB, Vision and Light):
 * - seen clearly: within blindsight; bright light; dim light within darkvision; magical or plain darkness
 *   within Devil's Sight / Truesight range (`magicSight`)
 * - seen dimly: dim light without darkvision; darkness within darkvision
 * - not seen: darkness without darkvision; magical darkness without blindsight or magic sight
 */
export function visibility(
  s: Pick<Scenario, 'tokens' | 'walls' | 'elevation'>,
  bounds: CellBounds,
  levels: Map<string, LightLevel> | null = null,
): Visibility {
  const clearly = new Set<string>();
  const dimly = new Set<string>();
  const segs = toSegs(s.walls);
  const elev = s.elevation;
  for (const t of visionTokens(s.tokens)) {
    const eye = { x: t.x + t.size / 2, y: t.y + t.size / 2 };
    const eyeZ = tokenZ(elev, t) + creatureHeight(t.size);
    const range = t.vision?.rangeFt ?? null;
    const dv = t.senses?.darkvision ?? 0;
    const bs = t.senses?.blindsight ?? 0;
    const ms = t.senses?.magicSight ?? 0;
    // Only walls that could be crossed by a sight line from this token matter.
    const near = nearSegs(segs, eye, range === null ? Infinity : range / 5 + t.size + 1);
    for (let y = bounds.y0; y <= bounds.y1; y++) {
      for (let x = bounds.x0; x <= bounds.x1; x++) {
        const k = cellKey({ x, y });
        if (clearly.has(k)) continue;
        if (x >= t.x && x < t.x + t.size && y >= t.y && y < t.y + t.size) {
          clearly.add(k);
          continue;
        }
        const d = squaresFromFootprint(t, { x, y }) * 5;
        if (range !== null && d > range + 1e-9) continue;
        const level = levels?.get(k) ?? 'bright';
        const seen = d <= bs + 1e-9 || d <= ms + 1e-9 ? 'clear'
          : level === 'magic' ? null
          : level === 'bright' ? 'clear'
          : level === 'dim' ? (d <= dv + 1e-9 ? 'clear' : 'dim')
          : d <= dv + 1e-9 ? 'dim' : null;
        if (!seen || (seen === 'dim' && dimly.has(k))) continue;
        const z = groundAt(elev, { x, y }) + TARGET_FT;
        if (!SAMPLES.some((p) => clearLine(eye, eyeZ, { x: x + p.x, y: y + p.y }, z, near, elev))) continue;
        if (seen === 'clear') {
          clearly.add(k);
          dimly.delete(k);
        } else dimly.add(k);
      }
    }
  }
  const visible = new Set(clearly);
  dimly.forEach((k) => visible.add(k));
  return { visible, dim: dimly };
}

/** Squares any vision token can see right now, in daylight (see visibility). */
export function visibleCells(s: Pick<Scenario, 'tokens' | 'walls' | 'elevation'>, bounds: CellBounds): Set<string> {
  return visibility(s, bounds).visible;
}

/**
 * Fog as drawn and sent to players: `revealed` becomes everything visible now (seen by tokens or
 * revealed by the DM) and `explored` everything seen before that is not in darkness (with light `levels`).
 */
export function effectiveFog(fog: FogState, visible: Set<string> | null, levels: Map<string, LightLevel> | null = null): FogState {
  if (!fog.enabled || !fog.vision || !visible) return fog;
  const now = new Set(fog.revealed);
  visible.forEach((k) => now.add(k));
  // Squares in darkness go back to black once no one sees them: nothing there can be made out from memory.
  // They stay in the record, so they show as explored again if they are lit later.
  const explored = levels ? (fog.explored ?? []).filter((k) => {
    const l = levels.get(k);
    return l !== 'dark' && l !== 'magic';
  }) : fog.explored ?? [];
  return { enabled: true, vision: true, revealed: [...now], explored };
}

/** Add newly seen squares to `explored`. Returns the same object when nothing is new. */
export function exploreFog(fog: FogState, visible: Set<string>): FogState {
  const explored = new Set(fog.explored ?? []);
  const before = explored.size;
  visible.forEach((k) => explored.add(k));
  return explored.size === before ? fog : { ...fog, explored: [...explored] };
}
