import type { Cell, Scenario, Template, Token } from '../types';
import { areasAt, difficultAt, difficultCells } from './areaEffects';
import { countDiagonals, climbExtraFt, pathDistanceFt } from './distance';
import { stepRule } from './walls';
import { tokenZAt } from './scenario';
import { combineDifficult, combineSteps, creatureRuleFor } from './creatures';

/**
 * A speed-reduction note applied to a speed: "halved" / "half" → half, "−10 ft" / "-10" → minus,
 * "0" / "zero" / "none" → 0. Anything else (free text) leaves the speed as it is.
 */
export function applySpeedNote(speed: number, note: string | undefined): number {
  const n = (note ?? '').trim().toLowerCase().replace('−', '-');
  if (!n) return speed;
  if (/half|halv/.test(n)) return Math.floor(speed / 2 / 5) * 5;
  if (/^(0|zero|none)\b/.test(n)) return 0;
  const m = /^-\s*(\d+)/.exec(n);
  if (m) return Math.max(0, speed - Number(m[1]));
  return speed;
}

/** Speed after the speed-reduction areas the creature stands in. null when the token has no speed set. */
export function effectiveSpeed(t: Token, templates: Template[]): number | null {
  if (!t.speed) return null;
  let v = t.speed;
  for (const a of areasAt(templates, t)) if (a.movement?.kind === 'speed') v = applySpeedNote(v, a.movement.note);
  return v;
}

/** Feet the creature has moved this turn (same cost rules as its trail label). */
export function movedFt(s: Pick<Scenario, 'rulerRule' | 'climbCost'>, t: Token): number {
  return pathDistanceFt(t.trail, s.rulerRule, { climbing: s.climbCost !== false, climbFree: t.climbSpeed });
}

const NEIGHBOURS: Cell[] = [
  { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
  { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 },
];

/**
 * Squares (top-left positions) the creature can still reach with `budgetFt` of movement, with the cheapest
 * cost to each. Uses the same rules as dragging the token: the diagonal rule and per-turn diagonal limit,
 * walls and doors (low walls climbed or flown over), ground heights and climbing cost, difficult terrain, and other
 * creatures (see creatureRule: passed or blocked, their spaces difficult; squares it may not end on are left out).
 */
export function reachableCells(
  s: Scenario,
  t: Token,
  budgetFt: number,
  /** Squares the map covers (inclusive); the creature's whole footprint must stay inside. */
  bounds?: { x0: number; y0: number; x1: number; y1: number },
  /** Tokens that count as obstacles (default: all the others), e.g. only those the players can see. */
  others?: Token[],
): Map<string, number> {
  const out = new Map<string, number>();
  if (budgetFt < 0) return out;
  const elev = s.elevation;
  const zAt = tokenZAt(elev, t);
  const creatures = creatureRuleFor(s, t, zAt, others);
  const canStep = combineSteps(s.blockMovement !== false ? stepRule(s.walls, t, elev, zAt) : undefined, creatures);
  const isDifficult = combineDifficult(difficultAt(difficultCells(s.templates), t.size), creatures?.isDifficult);
  const walking = !t.elevation;
  const charge = s.climbCost !== false && !t.climbSpeed;
  const limit = s.diagonalLimit;
  const usedDiagonals = countDiagonals(t.trail);
  // Diagonals already taken this turn also decide whether the next one costs 10 ft with 5-10-5.
  const parity0 = usedDiagonals % 2;

  // Dijkstra over (square, diagonals used against the limit, parity of 5-10-5 diagonals).
  interface State { x: number; y: number; d: number; p: number; cost: number }
  const keyOf = (x: number, y: number, d: number, p: number) => `${x},${y},${d},${p}`;
  const best = new Map<string, number>();
  const queue = new MinHeap<State>((a, b) => a.cost - b.cost);
  const start: State[] = [{ x: t.x, y: t.y, d: limit === null ? 0 : Math.min(usedDiagonals, limit), p: s.rulerRule === '5-10-5' ? parity0 : 0, cost: 0 }];
  best.set(keyOf(t.x, t.y, start[0].d, start[0].p), 0);
  queue.push(start[0]);
  while (queue.size) {
    const cur = queue.pop()!;
    if ((best.get(keyOf(cur.x, cur.y, cur.d, cur.p)) ?? Infinity) < cur.cost) continue;
    const ck = `${cur.x},${cur.y}`;
    // Squares it may only pass through (another creature's space) are not offered as places to stop.
    const stop = !creatures || s.endInOccupied || cur.cost === 0 || creatures.canEnd(cur);
    if (stop && (!out.has(ck) || out.get(ck)! > cur.cost)) out.set(ck, cur.cost);
    const from = { x: cur.x, y: cur.y };
    const z0 = zAt(from);
    for (const n of NEIGHBOURS) {
      const diagonal = n.x !== 0 && n.y !== 0;
      if (diagonal && limit !== null && cur.d >= limit) continue;
      const to = { x: cur.x + n.x, y: cur.y + n.y };
      if (bounds && (to.x < bounds.x0 || to.y < bounds.y0 || to.x + t.size - 1 > bounds.x1 || to.y + t.size - 1 > bounds.y1)) continue;
      const over = canStep ? canStep(from, to) : 0;
      if (over === false) continue;
      const dzFt = Math.abs(zAt(to) - z0);
      const dz = dzFt / 5;
      // One step: as many 5 ft moves as its longest leg; moves along two or more axes are diagonals.
      const legs = [1, diagonal ? 1 : 0, dz].sort((a, b) => b - a);
      const steps = Math.ceil(legs[0]);
      const multi = Math.ceil(legs[1]);
      let p = cur.p;
      let ft = 0;
      for (let i = 0; i < steps; i++) {
        if (i >= multi) ft += 5;
        else {
          p = (p + 1) % 2;
          ft += s.rulerRule === '5-10-5' && p === 0 ? 10 : 5;
        }
      }
      if (charge) ft += climbExtraFt(walking ? dzFt : 0, over);
      if (isDifficult?.(to)) ft *= 2;
      const cost = cur.cost + ft;
      if (cost > budgetFt) continue;
      const d = diagonal && limit !== null ? cur.d + 1 : cur.d;
      const pk = s.rulerRule === '5-10-5' ? p : 0;
      const k = keyOf(to.x, to.y, d, pk);
      if ((best.get(k) ?? Infinity) <= cost) continue;
      best.set(k, cost);
      queue.push({ ...to, d, p: pk, cost });
    }
  }
  return out;
}

/** Squares covered by a creature of `size` standing on any of the reachable top-left positions. */
export function reachFootprint(reach: Map<string, number>, size: number): Set<string> {
  const out = new Set<string>();
  for (const k of reach.keys()) {
    const [x, y] = k.split(',').map(Number);
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) out.add(`${x + dx},${y + dy}`);
  }
  return out;
}

/** Binary min-heap (Dijkstra queue). */
class MinHeap<T> {
  private items: T[] = [];
  constructor(private less: (a: T, b: T) => number) {}
  get size() {
    return this.items.length;
  }
  push(v: T) {
    const a = this.items;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.less(a[i], a[p]) >= 0) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.items;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m]) < 0) m = l;
        if (r < a.length && this.less(a[r], a[m]) < 0) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}
