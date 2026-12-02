import type { TokenCondition } from '../types';
import { CONDITIONS, type ConditionDef } from './conditionIcons';
import { uid } from './scenario';

export { CONDITIONS };
export type { ConditionDef };

export const EXHAUSTION_ID = 'exhaustion';
export const EXHAUSTION_MAX = 6;
export const CUSTOM_PREFIX = 'custom:';
export const CUSTOM_COLORS = ['#f43f5e', '#f59e0b', '#10b981', '#0ea5e9', '#8b5cf6', '#64748b'];

const byId = new Map(CONDITIONS.map((c) => [c.id, c]));

export interface ConditionView {
  /** Name with level, e.g. "Exhaustion 3". */
  label: string;
  color: string;
  /** Icon path (512 viewBox); absent for custom conditions. */
  path?: string;
  /** Text drawn instead of an icon: the exhaustion level or a custom condition's initial. */
  text?: string;
}

export function isCustom(c: TokenCondition): boolean {
  return c.id.startsWith(CUSTOM_PREFIX);
}

const roundsText = (c: TokenCondition) => (c.rounds !== undefined ? ` · ${c.rounds} ${c.rounds === 1 ? 'rd' : 'rds'}` : '');

/** Like describeBase, with the remaining rounds in the label ("Poisoned · 2 rds"). */
export function describe(c: TokenCondition): ConditionView {
  const v = describeBase(c);
  return c.rounds !== undefined ? { ...v, label: v.label + roundsText(c) } : v;
}

export function describeBase(c: TokenCondition): ConditionView {
  if (isCustom(c)) {
    const name = c.name?.trim() || 'Custom';
    return { label: name, color: c.color || CUSTOM_COLORS[0], text: name[0].toUpperCase() };
  }
  const def = byId.get(c.id);
  if (!def) return { label: c.id, color: '#64748b', text: '?' };
  if (def.id === EXHAUSTION_ID) {
    const level = clampLevel(c.level);
    return { label: `${def.name} ${level}`, color: def.color, text: String(level) };
  }
  return { label: def.name, color: def.color, path: def.path };
}

function clampLevel(n: number | undefined): number {
  return Math.min(EXHAUSTION_MAX, Math.max(1, Math.round(n ?? 1)));
}

export function hasCondition(list: TokenCondition[] | undefined, id: string): boolean {
  return !!list?.some((c) => c.id === id);
}

/** Add a catalog condition, or remove it if present. Exhaustion starts at level 1. */
export function toggleCondition(list: TokenCondition[] | undefined, id: string): TokenCondition[] {
  const cur = list ?? [];
  if (hasCondition(cur, id)) return cur.filter((c) => c.id !== id);
  return [...cur, id === EXHAUSTION_ID ? { id, level: 1 } : { id }];
}

export function removeCondition(list: TokenCondition[] | undefined, id: string): TokenCondition[] {
  return (list ?? []).filter((c) => c.id !== id);
}

/** Set the exhaustion level; 0 or less removes it. */
export function setExhaustion(list: TokenCondition[] | undefined, level: number): TokenCondition[] {
  const cur = list ?? [];
  if (level <= 0) return removeCondition(cur, EXHAUSTION_ID);
  const next = { id: EXHAUSTION_ID, level: clampLevel(level) };
  return hasCondition(cur, EXHAUSTION_ID) ? cur.map((c) => (c.id === EXHAUSTION_ID ? next : c)) : [...cur, next];
}

export function exhaustionLevel(list: TokenCondition[] | undefined): number {
  const c = list?.find((x) => x.id === EXHAUSTION_ID);
  return c ? clampLevel(c.level) : 0;
}

/** Add a custom condition. A name that already exists (any case) is not added twice. */
export function addCustomCondition(list: TokenCondition[] | undefined, name: string, color: string): TokenCondition[] {
  const cur = list ?? [];
  const clean = name.trim().slice(0, 30);
  if (!clean) return cur;
  if (cur.some((c) => describeBase(c).label.toLowerCase() === clean.toLowerCase())) return cur;
  return [...cur, { id: `${CUSTOM_PREFIX}${uid()}`, name: clean, color }];
}

/** Set how many rounds a condition lasts (undefined = until removed). */
export function setRounds(list: TokenCondition[] | undefined, id: string, rounds: number | undefined): TokenCondition[] {
  return (list ?? []).map((c) => {
    if (c.id !== id) return c;
    const { rounds: _old, ...rest } = c;
    return rounds !== undefined && rounds > 0 ? { ...rest, rounds: Math.floor(rounds) } : rest;
  });
}
