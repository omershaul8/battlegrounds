import type { Cell, RulerRule, TrailPoint } from '../types';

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

/** Diagonal count carried along a path, so 5-10-5 alternates across hops. */
export interface DiagonalState {
  diagonals: number;
}

/**
 * Feet for one straight move of dx, dy squares across and dz squares up or down.
 * There is no official 3D rule; this extends the grid rule (the common ruling): the move takes as many
 * steps as its longest leg, and steps that change more than one axis count as diagonals
 * (free with 5-5-5, every second one costs 10 ft with 5-10-5).
 */
export function moveCostFt(dx: number, dy: number, dz: number, rule: RulerRule, state: DiagonalState = { diagonals: 0 }): number {
  const legs = [Math.abs(dx), Math.abs(dy), Math.abs(dz)].sort((p, q) => q - p);
  const steps = Math.ceil(legs[0]);
  const multi = Math.ceil(legs[1]);
  let ft = 0;
  for (let i = 0; i < steps; i++) {
    if (i >= multi) ft += 5;
    else {
      state.diagonals++;
      ft += rule === '5-10-5' && state.diagonals % 2 === 0 ? 10 : 5;
    }
  }
  return ft;
}

/**
 * Feet travelled along a path of squares. Non-adjacent hops are filled in with stepPath.
 * Points may carry `z` (absolute height, ft): height changes count as 3D movement.
 * Climbing on foot costs extra (PHB: 1 extra foot per foot climbed): `climb` (ground height walked up or down)
 * and `over` (a low wall climbed, up and down) add that, unless `climbing` is false or `climbFree`
 * (the creature has a climb speed). `difficult` steps (into difficult terrain) cost double.
 */
export function pathDistanceFt(
  path: TrailPoint[],
  rule: RulerRule,
  opts: { climbing?: boolean; climbFree?: boolean } = {},
): number {
  const state: DiagonalState = { diagonals: 0 };
  const charge = opts.climbing !== false && !opts.climbFree;
  let ft = 0;
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const dz = Math.abs((to.z ?? 0) - (from.z ?? 0)) / 5;
    const steps = stepPath(from, to);
    const before = ft;
    if (dz === 0 || steps.length <= 1) {
      // Height change (if any) happens on the single step, or on the spot.
      if (steps.length === 0) ft += moveCostFt(0, 0, dz, rule, state);
      else {
        let prev: Cell = from;
        steps.forEach((c, j) => {
          ft += moveCostFt(c.x - prev.x, c.y - prev.y, j === steps.length - 1 ? dz : 0, rule, state);
          prev = c;
        });
      }
    } else {
      ft += moveCostFt(to.x - from.x, to.y - from.y, dz, rule, state);
    }
    const climbFt = charge ? climbExtraFt(to.climb ?? 0, to.over ?? 0) : 0;
    ft += climbFt;
    // Difficult terrain: every foot costs 1 extra (and climbing in it 2 extra), so the step costs double.
    if (to.difficult) ft += ft - before;
  }
  return ft;
}

/** Extra feet for climbing on one step: the height walked up or down, plus up-and-down over a low wall; rounded up to 5 ft. */
export function climbExtraFt(climb: number, over: number): number {
  const ft = climb + 2 * over;
  return ft > 0 ? Math.ceil(ft / 5) * 5 : 0;
}
