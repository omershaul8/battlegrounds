import type { CreatureSize, LightSpec, Scenario, Token, TokenCondition, TokenSide } from '../types';
import { CREATURE_SIZES, SIDE_NAMES, squaresFor } from './creatures';
import { setTokenElevation } from './scenario';
import { moveBlockReason, ownsToken } from './playerMoves';

/**
 * Remote play: a player's own token cards (one per token they control). The player sees the same card as the DM (minus the DM-only "Players screen"
 * settings) and their changes are applied by the DM's app, checked here.
 */

/** The player's token as their card shows it: DM-only fields left out (and conditions, if the DM hides them). */
export function cardToken(t: Token): Token {
  const { hidden: _h, playerName: _p, secretConditions, discovered: _d, conditions, ...rest } = t;
  return { ...rest, ...(conditions && !secretConditions ? { conditions } : {}) };
}

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);
const SIDES = Object.keys(SIDE_NAMES) as TokenSide[];
const SIZES = CREATURE_SIZES.map((c) => c.id);

function cleanLight(v: unknown): LightSpec | undefined | null {
  if (v === undefined || v === null) return undefined;
  const l = v as LightSpec;
  if (typeof l !== 'object' || typeof l.preset !== 'string' || !Number.isFinite(l.bright) || !Number.isFinite(l.dim)) return null;
  return { preset: l.preset.slice(0, 40), bright: Math.max(0, Math.min(600, l.bright)), dim: Math.max(0, Math.min(600, l.dim)), ...(Number.isFinite(l.angle) ? { angle: l.angle } : {}) };
}

function cleanConditions(v: unknown): TokenCondition[] | undefined | null {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length > 40) return null;
  const out: TokenCondition[] = [];
  for (const c of v as TokenCondition[]) {
    if (!c || typeof c.id !== 'string') return null;
    out.push({
      id: c.id.slice(0, 40),
      ...(Number.isFinite(c.rounds) ? { rounds: Math.max(0, Math.min(999, Math.round(c.rounds!))) } : {}),
      ...(Number.isFinite(c.level) ? { level: Math.max(0, Math.min(6, Math.round(c.level!))) } : {}),
      ...(typeof c.name === 'string' ? { name: c.name.slice(0, 40) } : {}),
      ...(typeof c.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.color) ? { color: c.color } : {}),
    });
  }
  return out.length ? out : undefined;
}

/**
 * Applies a player's change to their own token, keeping only what the card can change and values that make sense.
 * Height changes count as movement, so they follow the movement rules (in combat only on their turn). Returns the
 * same scenario when nothing applies.
 */
export function applyPlayerEdit(s: Scenario, playerName: string, tokenId: string, patch: Record<string, unknown>): Scenario {
  const t = ownsToken(s, playerName, tokenId);
  if (!t || !patch || typeof patch !== 'object') return s;
  let next: Token = { ...t };
  const set = <K extends keyof Token>(k: K, v: Token[K] | undefined) => {
    if (v === undefined) delete next[k];
    else next[k] = v;
  };
  const has = (k: string) => Object.prototype.hasOwnProperty.call(patch, k);
  if (has('name')) { const v = str(patch.name, 60); if (v !== undefined) set('name', v); }
  if (has('label')) { const v = str(patch.label, 3); if (v !== undefined) set('label', v); }
  if (has('color') && typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color)) set('color', patch.color);
  if (has('side') && SIDES.includes(patch.side as TokenSide)) set('side', patch.side as TokenSide);
  if (has('creatureSize') && SIZES.includes(patch.creatureSize as CreatureSize)) {
    set('creatureSize', patch.creatureSize as CreatureSize);
    set('size', squaresFor(patch.creatureSize as CreatureSize));
  }
  if (has('party') && typeof patch.party === 'boolean') set('party', patch.party);
  if (has('icon') && (patch.icon === undefined || patch.icon === null || typeof patch.icon === 'string')) set('icon', (patch.icon as string | null) ?? undefined);
  if (has('image')) {
    const v = patch.image;
    if (v === undefined || v === null) set('image', undefined);
    else if (typeof v === 'string' && /^data:image\/(webp|png|jpeg);base64,/.test(v) && v.length <= 400_000) set('image', v);
  }
  if (has('speed')) {
    const v = patch.speed;
    if (v === undefined || v === null) set('speed', undefined);
    else if (typeof v === 'number' && v > 0 && v <= 1000) set('speed', v);
  }
  for (const k of ['climbSpeed', 'nimble'] as const) {
    if (has(k)) set(k, patch[k] === true ? true : undefined);
  }
  if (has('vision')) {
    const v = patch.vision as Token['vision'];
    if (v && typeof v.on === 'boolean' && (v.rangeFt === null || (typeof v.rangeFt === 'number' && v.rangeFt > 0 && v.rangeFt <= 1000))) {
      set('vision', { on: v.on, rangeFt: v.rangeFt });
    }
  }
  if (has('light')) { const v = cleanLight(patch.light); if (v !== null) set('light', v); }
  if (has('senses')) {
    const v = patch.senses as Token['senses'];
    if (v === undefined || v === null) set('senses', undefined);
    else if (typeof v === 'object') {
      const out: NonNullable<Token['senses']> = {};
      for (const k of ['darkvision', 'blindsight', 'magicSight'] as const) {
        const n = v[k];
        if (typeof n === 'number' && n > 0 && n <= 1000) out[k] = n;
      }
      set('senses', Object.keys(out).length ? out : undefined);
    }
  }
  // Conditions the DM hides from players stay as the DM set them.
  if (has('conditions') && !t.secretConditions) { const v = cleanConditions(patch.conditions); if (v !== null) set('conditions', v); }
  if (has('elevation') && typeof patch.elevation === 'number' && Number.isFinite(patch.elevation) && !moveBlockReason(s, playerName, t.id)) {
    next = setTokenElevation(next, Math.max(-1000, Math.min(1000, Math.round(patch.elevation / 5) * 5)), s.elevation);
  }
  if (JSON.stringify(next) === JSON.stringify(t)) return s;
  return { ...s, tokens: s.tokens.map((x) => (x.id === t.id ? next : x)) };
}
