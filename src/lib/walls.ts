import type { Cell, Point, Wall } from '../types';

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
