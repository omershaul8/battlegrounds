import type { Cell, FogState, Point, Scenario, Token, Wall } from '../types';
import { blocksSight, segmentsIntersect } from './walls';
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

/** Squares of distance (feet) from the nearest square of a token's footprint to `c`. */
function feetFromFootprint(t: Token, c: Cell, rule: Scenario['rulerRule']): number {
  const dx = Math.max(0, t.x - c.x, c.x - (t.x + t.size - 1));
  const dy = Math.max(0, t.y - c.y, c.y - (t.y + t.size - 1));
  const diag = Math.min(dx, dy);
  const straight = Math.max(dx, dy) - diag;
  return rule === '5-10-5' ? (straight + diag + Math.floor(diag / 2)) * 5 : (straight + diag) * 5;
}

const INSET = 0.35;
const SAMPLES: Point[] = [
  { x: 0.5, y: 0.5 },
  { x: 0.5 - INSET, y: 0.5 - INSET },
  { x: 0.5 + INSET, y: 0.5 - INSET },
  { x: 0.5 - INSET, y: 0.5 + INSET },
  { x: 0.5 + INSET, y: 0.5 + INSET },
];

interface Seg {
  a: Point;
  b: Point;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function toSegs(walls: Wall[] | undefined): Seg[] {
  return (walls ?? []).filter(blocksSight).map((w) => ({
    a: w.a,
    b: w.b,
    minX: Math.min(w.a.x, w.b.x),
    maxX: Math.max(w.a.x, w.b.x),
    minY: Math.min(w.a.y, w.b.y),
    maxY: Math.max(w.a.y, w.b.y),
  }));
}

function clear(from: Point, to: Point, segs: Seg[]): boolean {
  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  const minY = Math.min(from.y, to.y);
  const maxY = Math.max(from.y, to.y);
  for (const s of segs) {
    if (s.maxX < minX || s.minX > maxX || s.maxY < minY || s.minY > maxY) continue;
    if (segmentsIntersect(from, to, s.a, s.b)) return false;
  }
  return true;
}

/**
 * Squares any vision token can see right now. A square counts as seen when its centre or one of
 * four points near its corners has a clear line from the token's centre (walls and closed doors block).
 */
export function visibleCells(s: Pick<Scenario, 'tokens' | 'walls' | 'rulerRule'>, bounds: CellBounds): Set<string> {
  const out = new Set<string>();
  const segs = toSegs(s.walls);
  for (const t of visionTokens(s.tokens)) {
    const eye = { x: t.x + t.size / 2, y: t.y + t.size / 2 };
    const range = t.vision?.rangeFt ?? null;
    // Only walls that could be crossed by a sight line from this token matter.
    const reach = range === null ? Infinity : range / 5 + t.size + 1;
    const near = segs.filter((g) => g.maxX >= eye.x - reach && g.minX <= eye.x + reach && g.maxY >= eye.y - reach && g.minY <= eye.y + reach);
    for (let y = bounds.y0; y <= bounds.y1; y++) {
      for (let x = bounds.x0; x <= bounds.x1; x++) {
        const k = cellKey({ x, y });
        if (out.has(k)) continue;
        if (x >= t.x && x < t.x + t.size && y >= t.y && y < t.y + t.size) {
          out.add(k);
          continue;
        }
        if (range !== null && feetFromFootprint(t, { x, y }, s.rulerRule) > range) continue;
        if (SAMPLES.some((p) => clear(eye, { x: x + p.x, y: y + p.y }, near))) out.add(k);
      }
    }
  }
  return out;
}

/**
 * Fog as drawn and sent to players: `revealed` becomes everything visible now (seen by tokens or
 * revealed by the DM) and `explored` everything seen before.
 */
export function effectiveFog(fog: FogState, visible: Set<string> | null): FogState {
  if (!fog.enabled || !fog.vision || !visible) return fog;
  const now = new Set(fog.revealed);
  visible.forEach((k) => now.add(k));
  return { enabled: true, vision: true, revealed: [...now], explored: fog.explored ?? [] };
}

/** Add newly seen squares to `explored`. Returns the same object when nothing is new. */
export function exploreFog(fog: FogState, visible: Set<string>): FogState {
  const explored = new Set(fog.explored ?? []);
  const before = explored.size;
  visible.forEach((k) => explored.add(k));
  return explored.size === before ? fog : { ...fog, explored: [...explored] };
}
