import type { Cell, Ruler, RulerRule, Template, TemplateKind, Token } from '../types';
import { gridDistanceFt } from './distance';
import { heightDiffLabel, straightLineFt, tokenDistanceFt, tokenGap, tokenZ, type ElevationMap } from './elevation';
import { cellsInTemplate } from './templates';
import { newToken, tokensInCells } from './scenario';
import { squareRuler } from './rulerLabel';

/**
 * Remote play: what a player measures on their screen (and may show everyone). Squares and token-to-token are rulers;
 * an area is a spell shape they're planning (never put on the DM's map); a range is a ring around one of their tokens.
 */
export type PlayerMeasure =
  | { ruler: Ruler }
  | { area: AreaShape }
  | { range: { tokenId: string; ft: number } };

export interface AreaShape {
  kind: TemplateKind;
  origin: { x: number; y: number };
  sizeFt: number;
  angle: number;
}

export const AREA_KINDS: TemplateKind[] = ['circle', 'cone', 'line', 'cube'];

/** An area shape as a template (for drawing and for the squares it covers). */
export function areaTemplate(a: AreaShape, color: string): Template {
  return { id: 'measure', kind: a.kind, origin: a.origin, sizeFt: a.sizeFt, angle: a.angle, color };
}

export const areaLabel = (a: AreaShape) => `${a.sizeFt} ft ${a.kind}`;

/** Creatures (of those given) in the area's squares. */
export function areaCaught(a: AreaShape, tokens: Token[]): Token[] {
  return tokensInCells(tokens, cellsInTemplate(areaTemplate(a, '')));
}

/** Squares within `ft` of the token's edge, by the grid rule (as a creature would count reach or range). */
export function rangeCells(t: Pick<Token, 'x' | 'y' | 'size'>, ft: number, rule: RulerRule): Set<string> {
  const out = new Set<string>();
  const r = Math.floor(ft / 5);
  const foot: Cell[] = [];
  for (let dy = 0; dy < t.size; dy++) for (let dx = 0; dx < t.size; dx++) foot.push({ x: t.x + dx, y: t.y + dy });
  for (let y = t.y - r; y < t.y + t.size + r; y++) {
    for (let x = t.x - r; x < t.x + t.size + r; x++) {
      const c = { x, y };
      let best = Infinity;
      for (const f of foot) best = Math.min(best, gridDistanceFt(f, c, rule));
      if (best <= ft) out.add(`${x},${y}`);
    }
  }
  return out;
}

/**
 * The token-to-token label (distance with sizes and heights, the height difference, the true straight line when it
 * differs). `b` missing = a Medium-sized spot on the ground at the ruler's end. Cover is not part of it (DM only).
 */
export function tokenRulerLabel(ruler: Ruler, tokens: Token[], elev: ElevationMap, rule: RulerRule): string | null {
  const a = tokens.find((t) => t.id === ruler.from);
  if (!a) return null;
  const b = (ruler.to && tokens.find((t) => t.id === ruler.to)) || newToken({ name: '', color: '', size: 1, x: ruler.b.x, y: ruler.b.y });
  const ft = tokenDistanceFt(a, b, elev, rule);
  const diff = heightDiffLabel(tokenZ(elev, a), tokenZ(elev, b));
  const straight = straightLineFt(tokenGap(a, b, elev));
  return [`${ft} ft`, diff, straight !== null && straight !== ft ? `straight line ${straight} ft` : ''].filter(Boolean).join(' · ');
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const cell = (v: unknown): Cell | null => {
  const c = v as Cell;
  if (!c || typeof c !== 'object') return null;
  const x = num(c.x, -10_000, 10_000);
  const y = num(c.y, -10_000, 10_000);
  return x === null || y === null ? null : { x: Math.round(x), y: Math.round(y) };
};

/**
 * The DM's check of a measurement a player shows everyone: known shapes, sane numbers, token ids that exist, a range
 * only around one of the player's own tokens (`own`). Null = ignore it.
 */
export function cleanMeasure(raw: unknown, tokenIds: Set<string>, own: Set<string>): PlayerMeasure | null {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object') return null;
  if (m.ruler) {
    const r = m.ruler as Ruler;
    const a = cell(r.a);
    const b = cell(r.b);
    if (!a || !b) return null;
    const from = typeof r.from === 'string' && tokenIds.has(r.from) ? r.from : undefined;
    const to = from && typeof r.to === 'string' && tokenIds.has(r.to) ? r.to : undefined;
    const label = typeof r.label === 'string' ? r.label.slice(0, 60) : undefined;
    return { ruler: { a, b, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(label ? { label } : {}) } };
  }
  if (m.area) {
    const s = m.area as AreaShape;
    const o = s && typeof s === 'object' ? s.origin : null;
    const ox = num(o?.x, -10_000, 10_000);
    const oy = num(o?.y, -10_000, 10_000);
    const size = num(s?.sizeFt, 5, 500);
    const angle = num(s?.angle, -720, 720);
    if (!AREA_KINDS.includes(s?.kind) || ox === null || oy === null || size === null || angle === null) return null;
    return { area: { kind: s.kind, origin: { x: Math.round(ox * 2) / 2, y: Math.round(oy * 2) / 2 }, sizeFt: Math.round(size), angle } };
  }
  if (m.range) {
    const r = m.range as { tokenId: string; ft: number };
    const ft = num(r?.ft, 5, 1000);
    if (typeof r?.tokenId !== 'string' || !own.has(r.tokenId) || ft === null) return null;
    return { range: { tokenId: r.tokenId, ft: Math.round(ft) } };
  }
  return null;
}

/** A measurement ready to draw: whose, in which colour, its label, and (areas and ranges) the squares it covers. */
export interface ShownMeasure {
  by: string;
  color: string;
  measure: PlayerMeasure;
  label: string;
  cells?: string[];
}

/** What a screen knows to label a measurement (the DM's scenario, or a player's scene). */
export interface MeasureWorld {
  tokens: Token[];
  elevation?: ElevationMap;
  templates: Template[];
  rulerRule: RulerRule;
  diagonalLimit: number | null;
  climbCost?: boolean;
}

/** Prepares a measurement for drawing on this screen; null when it can't be shown here (e.g. its token isn't seen). */
export function shownMeasure(by: string, color: string, measure: PlayerMeasure, w: MeasureWorld): ShownMeasure | null {
  if ('ruler' in measure) {
    const r = measure.ruler;
    if (r.from) {
      const label = tokenRulerLabel(r, w.tokens, w.elevation, w.rulerRule);
      return label === null ? null : { by, color, measure: { ruler: { ...r, label } }, label };
    }
    const ruler = squareRuler(r, w);
    return { by, color, measure: { ruler }, label: ruler.label ?? `${gridDistanceFt(r.a, r.b, w.rulerRule, w.diagonalLimit)} ft` };
  }
  if ('area' in measure) {
    const cells = cellsInTemplate(areaTemplate(measure.area, color)).map((c) => `${c.x},${c.y}`);
    return { by, color, measure, label: areaLabel(measure.area), cells };
  }
  const t = w.tokens.find((x) => x.id === measure.range.tokenId);
  if (!t) return null;
  return { by, color, measure, label: `${measure.range.ft} ft`, cells: [...rangeCells(t, measure.range.ft, w.rulerRule)] };
}
