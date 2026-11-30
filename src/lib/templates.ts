import type { Cell, Point, Template } from '../types';

const SAMPLES = 8;

export function templateDir(t: Template): Point {
  const r = (t.angle * Math.PI) / 180;
  return { x: Math.cos(r), y: Math.sin(r) };
}

/** Which way a cube extends from its corner origin. */
export function cubeSigns(t: Template): { sx: number; sy: number } {
  const d = templateDir(t);
  return { sx: d.x >= -1e-9 ? 1 : -1, sy: d.y >= -1e-9 ? 1 : -1 };
}

/** Is point q (grid units) inside the template's exact shape? */
export function containsPoint(t: Template, q: Point): boolean {
  const n = t.sizeFt / 5;
  const vx = q.x - t.origin.x;
  const vy = q.y - t.origin.y;
  switch (t.kind) {
    case 'circle':
      return vx * vx + vy * vy <= n * n;
    case 'cube': {
      const { sx, sy } = cubeSigns(t);
      const a = vx * sx;
      const b = vy * sy;
      return a >= 0 && a <= n && b >= 0 && b <= n;
    }
    case 'cone':
    case 'line': {
      const d = templateDir(t);
      const along = vx * d.x + vy * d.y;
      const perp = Math.abs(-vx * d.y + vy * d.x);
      if (along < 0 || along > n) return false;
      // 5e cone: width at distance d equals d. Line: 5 ft wide.
      return t.kind === 'cone' ? perp <= along / 2 : perp <= 0.5;
    }
  }
}

/** Squares affected by a template: those at least half covered by its shape. */
export function cellsInTemplate(t: Template): Cell[] {
  const n = t.sizeFt / 5;
  const o = t.origin;
  const out: Cell[] = [];
  const need = (SAMPLES * SAMPLES) / 2;
  for (let cy = Math.floor(o.y - n) - 1; cy <= Math.ceil(o.y + n); cy++) {
    for (let cx = Math.floor(o.x - n) - 1; cx <= Math.ceil(o.x + n); cx++) {
      let count = 0;
      for (let j = 0; j < SAMPLES; j++) {
        for (let i = 0; i < SAMPLES; i++) {
          if (containsPoint(t, { x: cx + (i + 0.5) / SAMPLES, y: cy + (j + 0.5) / SAMPLES })) count++;
        }
      }
      if (count >= need) out.push({ x: cx, y: cy });
    }
  }
  return out;
}

/** Grid point of the rotate/resize handle. */
export function handlePoint(t: Template): Point {
  const n = t.sizeFt / 5;
  if (t.kind === 'cube') {
    const { sx, sy } = cubeSigns(t);
    return { x: t.origin.x + sx * n, y: t.origin.y + sy * n };
  }
  const d = templateDir(t);
  return { x: t.origin.x + d.x * n, y: t.origin.y + d.y * n };
}
