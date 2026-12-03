import type { Cell, Scenario, Template, Token } from '../types';
import { cellsInTemplate } from './templates';
import { tokenCells } from './scenario';

/** PHB: a round is about 6 seconds, so 1 minute = 10 rounds (each creature takes one turn per round). */
export const ROUND_SECONDS = 6;
export const ROUNDS_PER_MINUTE = 60 / ROUND_SECONDS;

export function minutesToRounds(min: number): number {
  return Math.max(1, Math.round(min * ROUNDS_PER_MINUTE));
}

/** "10 rounds (1 min)", "3 rounds (18 s)", "1 round (6 s)". */
export function roundsLabel(rounds: number, short = false): string {
  const secs = rounds * ROUND_SECONDS;
  const time = secs >= 60 && secs % 60 === 0 ? `${secs / 60} min` : secs >= 60 ? `${(secs / 60).toFixed(1).replace(/\.0$/, '')} min` : `${secs} s`;
  const r = short ? `${rounds} rd${rounds === 1 ? '' : 's'}` : `${rounds} round${rounds === 1 ? '' : 's'}`;
  return `${r} (${time})`;
}

export const hasEffects = (t: Template): boolean => !!(t.damage || t.movement);

/** Areas (with effects) that cover any square of a creature. */
export function areasAt(templates: Template[], t: Token): Template[] {
  const mine = new Set(tokenCells(t).map((c) => `${c.x},${c.y}`));
  return templates.filter((a) => hasEffects(a) && cellsInTemplate(a).some((c) => mine.has(`${c.x},${c.y}`)));
}

/** Squares covered by difficult-terrain areas, as "x,y" keys. */
export function difficultCells(templates: Template[]): Set<string> {
  const out = new Set<string>();
  for (const a of templates) {
    if (a.movement?.kind !== 'difficult') continue;
    for (const c of cellsInTemplate(a)) out.add(`${c.x},${c.y}`);
  }
  return out;
}

/** Step test for moveToken: does a creature of `size` with its top-left on `c` stand in difficult terrain? */
export function difficultAt(cells: Set<string>, size: number): ((c: Cell) => boolean) | undefined {
  if (!cells.size) return undefined;
  return (c) => {
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) if (cells.has(`${c.x + dx},${c.y + dy}`)) return true;
    return false;
  };
}

/** Count one round off an area's timed effects. Returns null when the area has no effects left. */
function tickArea(a: Template): Template | null {
  let changed = false;
  const next: Template = { ...a };
  for (const key of ['damage', 'movement'] as const) {
    const e = a[key];
    if (!e || e.rounds === undefined) continue;
    changed = true;
    if (e.rounds - 1 <= 0) delete next[key];
    else next[key] = { ...e, rounds: e.rounds - 1 } as never;
  }
  if (!changed) return a;
  return hasEffects(next) ? next : null;
}

/**
 * Durations count down: areas cast by `casterId` (or, with null, areas without a caster) whose countdown
 * happens at `when` (start or end of the turn/round) lose a round. Effects at 0 end; an area whose
 * timed effects have all ended disappears.
 */
export function tickAreas(s: Scenario, casterId: string | null, when: 'start' | 'end'): Scenario {
  let changed = false;
  const templates: Template[] = [];
  for (const a of s.templates) {
    const mine = casterId === null ? !a.caster || !s.tokens.some((t) => t.id === a.caster) : a.caster === casterId;
    if (!mine || (a.tick ?? 'start') !== when || !hasEffects(a)) {
      templates.push(a);
      continue;
    }
    const n = tickArea(a);
    if (n !== a) changed = true;
    if (n) templates.push(n);
  }
  return changed ? { ...s, templates } : s;
}

const MOVE_ICON = { difficult: '⛰', speed: '🐢' };

/** Label lines for the map: the name, then one line per active effect with its time left. */
export function areaLines(a: Template): string[] {
  const time = (r?: number) => (r === undefined ? 'until removed' : roundsLabel(r, true));
  const lines: string[] = [];
  if (a.name?.trim()) lines.push(a.name.trim());
  if (a.damage) lines.push(`⚔ ${a.damage.dice} ${a.damage.type} · ${time(a.damage.rounds)}`);
  if (a.movement) {
    const what = a.movement.kind === 'difficult' ? 'Difficult terrain' : `Speed ${a.movement.note?.trim() || 'reduced'}`;
    lines.push(`${MOVE_ICON[a.movement.kind]} ${what} · ${time(a.movement.rounds)}`);
  }
  return lines;
}

/** One line for small zoom levels: the name (or first effect) and the shortest time left. */
export function areaShortLine(a: Template): string {
  const rounds = [a.damage?.rounds, a.movement?.rounds].filter((r): r is number => r !== undefined);
  const head = a.name?.trim() || (a.damage ? `${a.damage.dice} ${a.damage.type}` : a.movement?.kind === 'difficult' ? 'Difficult terrain' : 'Slowed');
  return rounds.length ? `${head} · ${Math.min(...rounds)} rds` : head;
}

/** "Slow (speed halved), Web (difficult terrain)" for the token card. */
export function effectsSummary(areas: Template[]): string {
  return areas
    .map((a) => {
      const parts: string[] = [];
      if (a.damage) parts.push(`${a.damage.dice} ${a.damage.type}`);
      if (a.movement) parts.push(a.movement.kind === 'difficult' ? 'difficult terrain' : `speed ${a.movement.note?.trim() || 'reduced'}`);
      return `${a.name?.trim() || `${a.sizeFt} ft ${a.kind}`} (${parts.join(', ')})`;
    })
    .join(', ');
}
