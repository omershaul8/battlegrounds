import type { Cell, Point, Token, Wall } from '../types';
import { groundAt, tokenZ, type ElevationMap } from './elevation';

/** Snap to grid corners, or to half squares when `fine`. */
export function snapWallPoint(p: Point, fine = false): Point {
  const k = fine ? 2 : 1;
  return { x: Math.round(p.x * k) / k, y: Math.round(p.y * k) / k };
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The wall nearest to `p` within `maxDist` grid units. */
export function wallAt(walls: Wall[] | undefined, p: Point, maxDist: number): Wall | undefined {
  let best: Wall | undefined;
  let bestD = maxDist;
  for (const w of walls ?? []) {
    const d = distToSegment(p, w.a, w.b);
    if (d <= bestD) {
      best = w;
      bestD = d;
    }
  }
  return best;
}

const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

/** Do segments p1–p2 and q1–q2 touch or cross? */
export function segmentsIntersect(p1: Point, p2: Point, q1: Point, q2: Point): boolean {
  const rx = p2.x - p1.x;
  const ry = p2.y - p1.y;
  const sx = q2.x - q1.x;
  const sy = q2.y - q1.y;
  const denom = cross(rx, ry, sx, sy);
  const qpx = q1.x - p1.x;
  const qpy = q1.y - p1.y;
  const eps = 1e-9;
  if (Math.abs(denom) < eps) return false; // parallel: a sight line running along a wall isn't blocked by it
  const t = cross(qpx, qpy, sx, sy) / denom;
  const u = cross(qpx, qpy, rx, ry) / denom;
  return t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps;
}

/**
 * Where segment p1–p2 crosses q1–q2, as a fraction along p1–p2 (0..1), or null when they don't meet.
 * Touching counts; parallel segments never cross.
 */
export function crossingT(p1: Point, p2: Point, q1: Point, q2: Point): number | null {
  const rx = p2.x - p1.x;
  const ry = p2.y - p1.y;
  const sx = q2.x - q1.x;
  const sy = q2.y - q1.y;
  const denom = cross(rx, ry, sx, sy);
  const eps = 1e-9;
  if (Math.abs(denom) < eps) return null;
  const qpx = q1.x - p1.x;
  const qpy = q1.y - p1.y;
  const t = cross(qpx, qpy, sx, sy) / denom;
  const u = cross(qpx, qpy, rx, ry) / denom;
  return t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps ? Math.min(1, Math.max(0, t)) : null;
}

/** A low wall (or door) has a height; a full one blocks at any height. */
export const isLowWall = (w: Wall): boolean => typeof w.height === 'number' && w.height >= 0;

/**
 * Absolute height of a wall's top where line from→to crosses it at fraction t. A wall stands on the higher
 * of the two squares it separates (a parapet sits on the ledge). Full walls are infinitely high.
 */
export function wallTopAt(w: Wall, elev: ElevationMap, from: Point, to: Point, t: number): number {
  if (!isLowWall(w)) return Infinity;
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const d = 0.01 / len;
  const at = (k: number) => ({ x: Math.floor(from.x + (to.x - from.x) * k), y: Math.floor(from.y + (to.y - from.y) * k) });
  const base = Math.max(groundAt(elev, at(Math.max(0, t - d))), groundAt(elev, at(Math.min(1, t + d))));
  return base + (w.height as number);
}

/**
 * Is a sight line from `from` (at height fromZ) to `to` (at toZ) blocked by a wall? Full walls and closed
 * doors always block; low ones only if the line passes at or below their top where it crosses.
 */
export function lineBlocked(from: Point, fromZ: number, to: Point, toZ: number, walls: Wall[], elev: ElevationMap): boolean {
  for (const w of walls) {
    if (!blocksSight(w)) continue;
    const t = crossingT(from, to, w.a, w.b);
    if (t === null) continue;
    if (!isLowWall(w)) return true;
    const z = fromZ + (toZ - fromZ) * t;
    if (z <= wallTopAt(w, elev, from, to, t) + 1e-9) return true;
  }
  return false;
}

/** Walls lower than this above a creature's feet can be climbed over while moving. */
export const STEP_OVER_FT = 5;

/**
 * Step test for moving token `t` with walls of any height. Returns false when blocked, otherwise the feet
 * climbed to get over a low wall (0 when nothing was in the way or the token flies above it).
 * Full walls and closed doors always block; a low wall is crossed freely by a creature at or above its top,
 * and climbed over when its top is at most STEP_OVER_FT above the creature's feet.
 */
export function stepRule(
  walls: Wall[] | undefined,
  t: Pick<Token, 'size' | 'elevation'>,
  elev: ElevationMap,
  /** The creature's absolute height on a square while moving (tokenZAt); default: ground + its elevation. */
  zAt?: (c: Cell) => number,
): ((from: Cell, to: Cell) => number | false) | undefined {
  const blocking = (walls ?? []).filter(blocksSight);
  if (!blocking.length) return undefined;
  return (from, to) => {
    const z = zAt ? zAt(from) : tokenZ(elev, { x: from.x, y: from.y, size: t.size, elevation: t.elevation });
    let over = 0;
    for (let j = 0; j < t.size; j++) {
      for (let i = 0; i < t.size; i++) {
        const a = { x: from.x + i + 0.5, y: from.y + j + 0.5 };
        const b = { x: to.x + i + 0.5, y: to.y + j + 0.5 };
        for (const w of blocking) {
          const k = crossingT(a, b, w.a, w.b);
          if (k === null) continue;
          if (!isLowWall(w)) return false;
          const top = wallTopAt(w, elev, a, b, k);
          if (top <= z) continue;
          if (top - z > STEP_OVER_FT) return false;
          over = Math.max(over, top - z);
        }
      }
    }
    return over;
  };
}

export function blocksSight(w: Wall): boolean {
  return !(w.door && w.open);
}

/**
 * Step test for moving a token of `size` squares: a step is blocked when any square of the
 * footprint would cross a wall or closed door on the way (centre to centre).
 */
export function movementBlocker(walls: Wall[] | undefined, size: number): ((from: Cell, to: Cell) => boolean) | undefined {
  const blocking = (walls ?? []).filter(blocksSight);
  if (!blocking.length) return undefined;
  return (from, to) => {
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const a = { x: from.x + i + 0.5, y: from.y + j + 0.5 };
        const b = { x: to.x + i + 0.5, y: to.y + j + 0.5 };
        if (blocking.some((w) => segmentsIntersect(a, b, w.a, w.b))) return false;
      }
    }
    return true;
  };
}
