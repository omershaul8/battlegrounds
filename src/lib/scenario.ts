import { DEFAULT_DIAGONAL_LIMIT, type Cell, type GridConfig, type Scenario, type Template, type Token, type TokenSize } from '../types';
import { countDiagonals, stepPathLimited } from './distance';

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
 * `canStep` (e.g. from movementBlocker) can forbid a step; a blocked diagonal is tried as two straight
 * steps, and otherwise the token stops at the last square it could reach.
 */
export function moveToken(
  t: Token,
  x: number,
  y: number,
  diagonalLimit: number | null = null,
  canStep?: (from: Cell, to: Cell) => boolean,
): Token {
  if (x === t.x && y === t.y) return t;
  let trail = t.trail.length ? [...t.trail] : [{ x: t.x, y: t.y }];
  const left = diagonalLimit === null ? null : Math.max(0, diagonalLimit - countDiagonals(trail));
  let at: Cell = { x: t.x, y: t.y };
  const visit = (c: Cell) => {
    const i = trail.findIndex((p) => p.x === c.x && p.y === c.y);
    if (i >= 0) trail = trail.slice(0, i + 1);
    else trail.push(c);
    at = c;
  };
  for (const c of stepPathLimited(at, { x, y }, left)) {
    if (!canStep || canStep(at, c)) {
      visit(c);
      continue;
    }
    // A blocked diagonal may still be walked around a corner, as two straight steps.
    const diagonal = c.x !== at.x && c.y !== at.y;
    const around = diagonal
      ? [{ x: c.x, y: at.y }, { x: at.x, y: c.y }].find((m) => canStep(at, m) && canStep(m, c))
      : undefined;
    if (!around) break;
    visit(around);
    visit(c);
  }
  if (at.x === t.x && at.y === t.y && trail.length === t.trail.length) return t;
  return { ...t, x: at.x, y: at.y, trail };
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

export const SIZE_NAMES: Record<TokenSize, string> = {
  1: 'Medium or smaller',
  2: 'Large',
  3: 'Huge',
  4: 'Gargantuan',
};

export const TEMPLATE_NAMES: Record<Template['kind'], string> = {
  circle: 'Sphere / circle (radius)',
  cone: 'Cone (length)',
  line: 'Line (length, 5 ft wide)',
  cube: 'Cube (side)',
};
