import type { Cell, RulerRule } from '../types';

/** Squares stepped through going from a to b (diagonals first), excluding a, including b. */
export function stepPath(a: Cell, b: Cell): Cell[] {
  const out: Cell[] = [];
  let x = a.x;
  let y = a.y;
  while (x !== b.x || y !== b.y) {
    x += Math.sign(b.x - x);
    y += Math.sign(b.y - y);
    out.push({ x, y });
  }
  return out;
}

/**
 * Like stepPath, but takes at most `maxDiagonals` diagonal steps (null = no limit).
 * The rest of the way is walked straight, first along x then along y (an L shape).
 */
export function stepPathLimited(a: Cell, b: Cell, maxDiagonals: number | null): Cell[] {
  if (maxDiagonals === null) return stepPath(a, b);
  const out: Cell[] = [];
  let x = a.x;
  let y = a.y;
  let left = Math.max(0, maxDiagonals);
  while (left > 0 && x !== b.x && y !== b.y) {
    x += Math.sign(b.x - x);
    y += Math.sign(b.y - y);
    out.push({ x, y });
    left--;
  }
  while (x !== b.x) {
    x += Math.sign(b.x - x);
    out.push({ x, y });
  }
  while (y !== b.y) {
    y += Math.sign(b.y - y);
    out.push({ x, y });
  }
  return out;
}

/** Number of diagonal steps in a path of adjacent squares. */
export function countDiagonals(path: Cell[]): number {
  let n = 0;
  for (let i = 1; i < path.length; i++) {
    if (path[i].x !== path[i - 1].x && path[i].y !== path[i - 1].y) n++;
  }
  return n;
}

/**
 * Grid distance in feet. 5-5-5: every diagonal costs 5 ft. 5-10-5: every second diagonal costs 10 ft.
 * With `maxDiagonals`, diagonals beyond the limit are walked as two straight steps.
 */
export function gridDistanceFt(a: Cell, b: Cell, rule: RulerRule, maxDiagonals: number | null = null): number {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const possible = Math.min(dx, dy);
  const diag = maxDiagonals === null ? possible : Math.min(possible, Math.max(0, maxDiagonals));
  const straight = Math.max(dx, dy) - possible + 2 * (possible - diag);
  if (rule === '5-5-5') return (diag + straight) * 5;
  return (straight + diag + Math.floor(diag / 2)) * 5;
}

/** Feet travelled along a path of squares. Non-adjacent hops are filled in with stepPath. */
export function pathDistanceFt(path: Cell[], rule: RulerRule): number {
  let ft = 0;
  let diagonals = 0;
  for (let i = 1; i < path.length; i++) {
    let prev = path[i - 1];
    for (const c of stepPath(prev, path[i])) {
      const isDiag = c.x !== prev.x && c.y !== prev.y;
      if (!isDiag) ft += 5;
      else {
        diagonals++;
        ft += rule === '5-10-5' && diagonals % 2 === 0 ? 10 : 5;
      }
      prev = c;
    }
  }
  return ft;
}
