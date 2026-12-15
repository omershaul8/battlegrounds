import { DEFAULT_DIAGONAL_LIMIT, type Cell, type GridConfig, type Scenario, type Template, type Token, type TokenSize, type TrailPoint } from '../types';
import { countDiagonals, stepPathLimited } from './distance';
import { tokenGround, tokenZ, type ElevationMap } from './elevation';

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function newScenario(mapName: string, blob: Blob, grid: GridConfig): Scenario {
  return {
    name: mapName.replace(/\.[^.]+$/, '') || 'Untitled scenario',
    map: { name: mapName, blob },
    grid,
    tokens: [],
    templates: [],
    rulerRule: '5-5-5',
    diagonalLimit: DEFAULT_DIAGONAL_LIMIT,
    // Fog of war revealing what the party sees is on from the start (it only shows in split screen / remote play).
    fog: { enabled: true, vision: true, revealed: [] },
  };
}

export function newToken(p: { name: string; color: string; size: TokenSize; x: number; y: number; icon?: string }): Token {
  return {
    id: uid(),
    name: p.name,
    label: '',
    color: p.color,
    icon: p.icon,
    size: p.size,
    x: p.x,
    y: p.y,
    start: { x: p.x, y: p.y },
    trail: [{ x: p.x, y: p.y }],
  };
}

/**
 * Move a token, extending its trail square by square. Stepping back onto the trail shortens it.
 * `diagonalLimit` caps diagonal steps over the whole turn (null = no limit); once used up,
 * the token walks around in an L shape.
 * `canStep` (e.g. from stepRule) can forbid a step (false); a number is the feet climbed over a low wall
 * on that step. A blocked diagonal is tried as two straight steps, and otherwise the token stops at the
 * last square it could reach.
 * `zAt` gives the token's absolute height with its top-left on a square; trail points then record it so
 * climbing counts as movement. `isDifficult` marks steps into difficult terrain (they cost double).
 */
export function moveToken(
  t: Token,
  x: number,
  y: number,
  diagonalLimit: number | null = null,
  canStep?: (from: Cell, to: Cell) => boolean | number,
  zAt?: (c: Cell) => number,
  isDifficult?: (c: Cell) => boolean,
): Token {
  if (x === t.x && y === t.y) return t;
  let trail: TrailPoint[] = t.trail.length ? [...t.trail] : [{ x: t.x, y: t.y }];
  if (zAt && trail.some((p) => p.z === undefined)) trail = trail.map((p) => (p.z === undefined ? { ...p, z: zAt(p) } : p));
  const left = diagonalLimit === null ? null : Math.max(0, diagonalLimit - countDiagonals(trail));
  let at: Cell = { x: t.x, y: t.y };
  // On foot, a change of ground height is climbed; a flying creature just moves up or down.
  const walking = !t.elevation;
  const visit = (c: Cell, over: number) => {
    const z = zAt?.(c);
    const i = trail.findIndex((p) => p.x === c.x && p.y === c.y && p.z === z);
    if (i >= 0) trail = trail.slice(0, i + 1);
    else {
      const prevZ = trail[trail.length - 1]?.z;
      const climb = walking && z !== undefined && prevZ !== undefined ? Math.abs(z - prevZ) : 0;
      const difficult = isDifficult?.(c) ?? false;
      trail.push({
        x: c.x,
        y: c.y,
        ...(z !== undefined ? { z } : {}),
        ...(over > 0 ? { over } : {}),
        ...(climb > 0 ? { climb } : {}),
        ...(difficult ? { difficult: true } : {}),
      });
    }
    at = c;
  };
  const check = (from: Cell, to: Cell): number | false => {
    if (!canStep) return 0;
    const r = canStep(from, to);
    return r === true ? 0 : r;
  };
  for (const c of stepPathLimited(at, { x, y }, left)) {
    const r = check(at, c);
    if (r !== false) {
      visit(c, r);
      continue;
    }
    // A blocked diagonal may still be walked around a corner, as two straight steps.
    const diagonal = c.x !== at.x && c.y !== at.y;
    let done = false;
    if (diagonal) {
      for (const m of [{ x: c.x, y: at.y }, { x: at.x, y: c.y }]) {
        const r1 = check(at, m);
        const r2 = r1 === false ? false : check(m, c);
        if (r1 !== false && r2 !== false) {
          visit(m, r1);
          visit(c, r2);
          done = true;
          break;
        }
      }
    }
    if (!done) break;
  }
  if (at.x === t.x && at.y === t.y && trail.length === t.trail.length) return t;
  return { ...t, x: at.x, y: at.y, trail };
}

/** Change a token's own height (flying up or down), recording it on the trail so it counts as movement. */
export function setTokenElevation(t: Token, elevation: number, elev: ElevationMap): Token {
  if ((t.elevation ?? 0) === elevation) return t;
  const zOld = (c: Cell) => tokenZ(elev, { ...t, x: c.x, y: c.y });
  const z = tokenZ(elev, { ...t, elevation });
  let trail: TrailPoint[] = (t.trail.length ? t.trail : [{ x: t.x, y: t.y }]).map((p) => (p.z === undefined ? { ...p, z: zOld(p) } : p));
  const i = trail.findIndex((p) => p.x === t.x && p.y === t.y && p.z === z);
  if (i >= 0) trail = trail.slice(0, i + 1);
  else trail = [...trail, { x: t.x, y: t.y, z }];
  const next: Token = { ...t, trail };
  if (elevation) next.elevation = elevation;
  else delete next.elevation;
  return next;
}

/**
 * zAt for moveToken: the token's absolute height with its top-left on a square.
 * A creature on the ground follows the ground. A flying one (elevation > 0) keeps its absolute height over
 * lower ground and drops, and only rises where the ground is higher than it is.
 */
export const tokenZAt = (elev: ElevationMap, t: Token) => {
  const z0 = tokenZ(elev, t);
  return (c: Cell) => {
    const ground = tokenGround(elev, { size: t.size, x: c.x, y: c.y });
    return t.elevation ? Math.max(ground, z0) : ground;
  };
};

/** After a move: a flying creature's height above the ground is whatever keeps its absolute height. */
export function keepAbsoluteHeight(moved: Token, zAt: (c: Cell) => number, elev: ElevationMap): Token {
  if (!moved.elevation) return moved;
  const e = zAt({ x: moved.x, y: moved.y }) - tokenGround(elev, moved);
  if (e === moved.elevation) return moved;
  const next: Token = { ...moved };
  if (e > 0) next.elevation = e;
  else delete next.elevation;
  return next;
}

export function resetTrail(t: Token): Token {
  return { ...t, start: { x: t.x, y: t.y }, trail: [{ x: t.x, y: t.y }] };
}

export function tokenCells(t: Token): Cell[] {
  const out: Cell[] = [];
  for (let dy = 0; dy < t.size; dy++) for (let dx = 0; dx < t.size; dx++) out.push({ x: t.x + dx, y: t.y + dy });
  return out;
}

export function tokensInCells(tokens: Token[], cells: Cell[]): Token[] {
  const set = new Set(cells.map((c) => `${c.x},${c.y}`));
  return tokens.filter((t) => tokenCells(t).some((c) => set.has(`${c.x},${c.y}`)));
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Find a free top-left square near `c` for a token of `size`. */
export function freeSpotNear(tokens: Token[], c: Cell, size: number): Cell {
  const taken = new Set(tokens.flatMap(tokenCells).map((p) => `${p.x},${p.y}`));
  const fits = (x: number, y: number) => {
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) if (taken.has(`${x + dx},${y + dy}`)) return false;
    return true;
  };
  for (let r = 0; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (fits(c.x + dx, c.y + dy)) return { x: c.x + dx, y: c.y + dy };
      }
    }
  }
  return c;
}

export const TEMPLATE_NAMES: Record<Template['kind'], string> = {
  circle: 'Sphere / circle (radius)',
  cone: 'Cone (length)',
  line: 'Line (length, 5 ft wide)',
  cube: 'Cube (side)',
};
