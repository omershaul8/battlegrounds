import type { Cell, Scenario, Token, TokenSize } from '../types';
import { freeSpotNear, newToken } from './scenario';

/** What a token file keeps of a token: who it is and what it can do, not where it stands or what happened to it. */
export type SavedToken = Omit<Token, 'id' | 'x' | 'y' | 'start' | 'trail' | 'elevation' | 'conditions' | 'discovered'>;

export interface TokenFile {
  app: 'battlegrounds';
  kind: 'tokens';
  version: 1;
  tokens: SavedToken[];
}

/** Fields carried in a token file (anything else in a file is ignored). */
const KEEP = [
  'name', 'label', 'color', 'image', 'icon', 'hidden', 'playerName', 'secretConditions', 'initBonus', 'party',
  'vision', 'climbSpeed', 'speed', 'light', 'senses', 'size', 'creatureSize', 'side', 'nimble',
] as const satisfies readonly (keyof SavedToken)[];

export function toSaved(t: Token): SavedToken {
  const out: Record<string, unknown> = {};
  for (const k of KEEP) if (t[k] !== undefined) out[k] = t[k];
  return out as unknown as SavedToken;
}

export function exportTokens(tokens: Token[]): string {
  const file: TokenFile = { app: 'battlegrounds', kind: 'tokens', version: 1, tokens: tokens.map(toSaved) };
  return JSON.stringify(file);
}

export function parseTokens(text: string): SavedToken[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const d = raw as Partial<TokenFile> & { map?: unknown };
  if (!d || d.app !== 'battlegrounds') throw new Error('This is not a Battlegrounds file.');
  if (d.kind !== 'tokens') throw new Error(d.map ? 'This is a scenario file — use Open file… instead.' : 'This is not a token file.');
  if (!Array.isArray(d.tokens)) throw new Error('The token file has no tokens.');
  const out: SavedToken[] = [];
  for (const t of d.tokens as unknown[]) {
    if (!t || typeof t !== 'object') continue;
    const r = t as Record<string, unknown>;
    if (typeof r.name !== 'string' || !r.name.trim()) continue;
    const size = Number(r.size);
    if (![1, 2, 3, 4].includes(size)) continue;
    const kept: Record<string, unknown> = {};
    for (const k of KEEP) if (r[k] !== undefined) kept[k] = r[k];
    kept.size = size as TokenSize;
    if (typeof kept.color !== 'string') kept.color = '#e0a526';
    if (typeof kept.label !== 'string') kept.label = '';
    out.push(kept as unknown as SavedToken);
  }
  if (!out.length) throw new Error('The token file has no usable tokens.');
  return out;
}

const key = (name: string) => name.trim().toLowerCase();

export interface TokenLoadPlan {
  /** Existing tokens (by id) that take the saved token's abilities. */
  updates: { id: string; name: string; saved: SavedToken }[];
  /** Saved tokens added as new tokens. */
  adds: SavedToken[];
}

/** Which saved tokens update a token of the same name (spaces and capitals ignored) and which are new. */
export function planTokenLoad(existing: Token[], saved: SavedToken[]): TokenLoadPlan {
  const byName = new Map<string, Token>();
  for (const t of existing) if (!byName.has(key(t.name))) byName.set(key(t.name), t);
  const used = new Set<string>();
  const plan: TokenLoadPlan = { updates: [], adds: [] };
  for (const s of saved) {
    const t = byName.get(key(s.name));
    if (t && !used.has(t.id)) {
      used.add(t.id);
      plan.updates.push({ id: t.id, name: t.name, saved: s });
    } else plan.adds.push(s);
  }
  return plan;
}

/**
 * Apply a token load. Updated tokens keep their id, place, trail, height, conditions and `discovered`, and take
 * everything else from the file; new tokens are placed on the ground near `centre` without overlapping.
 */
export function applyTokenLoad(s: Scenario, plan: TokenLoadPlan, centre: Cell): Scenario {
  const updates = new Map(plan.updates.map((u) => [u.id, u.saved]));
  let tokens = s.tokens.map((t) => {
    const saved = updates.get(t.id);
    if (!saved) return t;
    const kept: Token = { id: t.id, x: t.x, y: t.y, start: t.start, trail: t.trail, ...(t.elevation ? { elevation: t.elevation } : {}),
      ...(t.conditions ? { conditions: t.conditions } : {}), ...(t.discovered ? { discovered: t.discovered } : {}), ...saved } as Token;
    return kept;
  });
  for (const saved of plan.adds) {
    const spot = freeSpotNear(tokens, centre, saved.size);
    const fresh = newToken({ name: saved.name, color: saved.color, size: saved.size, x: spot.x, y: spot.y });
    tokens = [...tokens, { ...saved, id: fresh.id, x: fresh.x, y: fresh.y, start: fresh.start, trail: fresh.trail }];
  }
  return { ...s, tokens };
}
