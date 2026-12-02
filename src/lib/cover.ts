import type { Point, Token, Wall } from '../types';
import { creatureHeight, tokenZ, type ElevationMap } from './elevation';
import { blocksSight, isLowWall, wallTopAt } from './walls';

export type Cover = 'none' | 'half' | 'three-quarters' | 'total';

export const COVER_LABEL: Record<Cover, string> = {
  none: 'no cover',
  half: 'half cover (+2 AC)',
  'three-quarters': '¾ cover (+5 AC)',
  total: 'total cover',
};

const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

/**
 * Does the line p1→p2 pass through wall q1–q2? Lines that only start or end on the wall don't count, and
 * neither do lines running along it, so creatures standing right against a wall aren't covered by it.
 */
function passesT(p1: Point, p2: Point, q1: Point, q2: Point): number | null {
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
  return t > 1e-6 && t < 1 - 1e-6 && u >= -eps && u <= 1 + eps ? t : null;
}

const corners = (x: number, y: number): Point[] => [
  { x, y },
  { x: x + 1, y },
  { x, y: y + 1 },
  { x: x + 1, y: y + 1 },
];

/**
 * Cover the target has against the attacker from walls, using the DMG grid method: pick the attacker's
 * best corner, trace lines to the four corners of one of the target's squares; 1–2 blocked = half,
 * 3 = three-quarters, 4 from every corner = total. With heights, the lines run between the tops of the two
 * creatures; a low wall that hides only the lower part of the target (the lines between their middles are
 * blocked, the ones between their tops aren't) gives half cover, as the PHB says of low walls.
 * Creatures in the way don't count.
 */
export function coverFromWalls(attacker: Token, target: Token, walls: Wall[] | undefined, elev: ElevationMap): Cover {
  const ws = (walls ?? []).filter(blocksSight);
  if (!ws.length) return 'none';
  const za = tokenZ(elev, attacker);
  const zt = tokenZ(elev, target);
  const ha = creatureHeight(attacker.size);
  const ht = creatureHeight(target.size);
  const blocked = (a: Point, b: Point, fromZ: number, toZ: number) =>
    ws.some((w) => {
      const t = passesT(a, b, w.a, w.b);
      if (t === null) return false;
      if (!isLowWall(w)) return true;
      return fromZ + (toZ - fromZ) * t <= wallTopAt(w, elev, a, b, t) + 1e-9;
    });
  const RANK: Cover[] = ['none', 'half', 'three-quarters', 'total'];
  let best = 3;
  for (let ay = attacker.y; ay < attacker.y + attacker.size; ay++) {
    for (let ax = attacker.x; ax < attacker.x + attacker.size; ax++) {
      for (const from of corners(ax, ay)) {
        for (let ty = target.y; ty < target.y + target.size; ty++) {
          for (let tx = target.x; tx < target.x + target.size; tx++) {
            const cs = corners(tx, ty);
            const top = cs.filter((to) => blocked(from, to, za + ha, zt + ht)).length;
            let level = top >= 4 ? 3 : top === 3 ? 2 : top >= 1 ? 1 : 0;
            if (level === 0 && cs.some((to) => blocked(from, to, za + ha / 2, zt + ht / 2))) level = 1;
            if (level < best) best = level;
            if (best === 0) return 'none';
          }
        }
      }
    }
  }
  return RANK[best];
}
