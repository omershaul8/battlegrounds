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

/** Straight-line grid distance in feet. 5-5-5: every diagonal costs 5 ft. 5-10-5: every second diagonal costs 10 ft. */
export function gridDistanceFt(a: Cell, b: Cell, rule: RulerRule): number {
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const diag = Math.min(dx, dy);
  const straight = Math.max(dx, dy) - diag;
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
