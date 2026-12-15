import type { Scenario, Token } from '../types';
import { DEFAULT_PLAYERS } from '../types';
import { combineDifficult, combineSteps, creatureRuleFor, trimToEndable } from './creatures';
import { stepRule } from './walls';
import { keepAbsoluteHeight, moveToken, tokenZAt } from './scenario';
import { difficultAt, difficultCells } from './areaEffects';
import { effectiveSpeed, reachableCells, reachFootprint } from './reach';
import type { MovementReach } from './renderScene';
import { isParty } from './initiative';

/**
 * Remote play: players move their own tokens (a player may have several: their character, a companion, a familiar).
 * Moves happen at once (the DM never approves them); the DM's app applies the same rules as a DM drag. In combat a
 * token moves only on its turn (see moveBlockReason).
 */

/** Player names are matched trimmed and in any case. */
export const playerKey = (name: string) => name.trim().toLowerCase();

/** Token ids of an assignment (older saves hold a single id). */
const idsOf = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []);

/** The tokens the DM gave this player (that still exist), in the order given. */
export function assignedTokens(s: Scenario, name: string): Token[] {
  const ids = idsOf(s.players?.assign?.[playerKey(name)]);
  return ids.map((id) => s.tokens.find((t) => t.id === id)).filter((t): t is Token => !!t);
}

/** Whether this token is one of this player's. */
export function ownsToken(s: Scenario, name: string, tokenId: string): Token | null {
  return assignedTokens(s, name).find((t) => t.id === tokenId) ?? null;
}

/** The player's main token: their first party member, else their first token. */
export function mainToken(tokens: Token[]): Token | null {
  return tokens.find(isParty) ?? tokens[0] ?? null;
}

/** Gives a player a token as well as the ones they have. Each token belongs to at most one player. */
export function assignToken(s: Scenario, name: string, tokenId: string): Scenario {
  const key = playerKey(name);
  const assign: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(s.players?.assign ?? {})) {
    const ids = idsOf(v).filter((id) => id !== tokenId);
    if (ids.length) assign[k] = ids;
  }
  assign[key] = [...(assign[key] ?? []), tokenId];
  return { ...s, players: { ...DEFAULT_PLAYERS, ...s.players, assign } };
}

/** Takes one token away from a player. */
export function unassignToken(s: Scenario, name: string, tokenId: string): Scenario {
  const key = playerKey(name);
  const assign: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(s.players?.assign ?? {})) {
    const ids = k === key ? idsOf(v).filter((id) => id !== tokenId) : idsOf(v);
    if (ids.length) assign[k] = ids;
  }
  return { ...s, players: { ...DEFAULT_PLAYERS, ...s.players, assign } };
}

/** The player whose token this is (their key), if any. */
export function tokenPlayer(s: Scenario, tokenId: string): string | null {
  for (const [k, v] of Object.entries(s.players?.assign ?? {})) if (idsOf(v).includes(tokenId)) return k;
  return null;
}

/**
 * Why this player can't move this token right now, or null if they can. In combat a token in the turn order moves
 * on its own turn; one that isn't in it (a familiar, a companion) moves during the turn of another of their tokens.
 */
export function moveBlockReason(s: Scenario, name: string, tokenId: string): string | null {
  const t = ownsToken(s, name, tokenId);
  if (!t) return 'This isn’t your token.';
  if (s.players?.playersMove === false) return 'The DM has paused moving.';
  if (t.hidden) return 'Your token is hidden right now.';
  if (s.combat) {
    const inOrder = s.combat.order.some((e) => e.tokenId === t.id);
    const ok = inOrder ? s.combat.turn === t.id : !!s.combat.turn && !!ownsToken(s, name, s.combat.turn);
    if (!ok) return 'Wait for your turn.';
  }
  return null;
}

/** The DM-drag rules: walls and closed doors, other creatures, the diagonal limit, difficult terrain, heights. */
export function dragTokenTo(s: Scenario, tokenId: string, x: number, y: number, difficult = difficultCells(s.templates)): Scenario {
  let changed = false;
  const tokens = s.tokens.map((t) => {
    if (t.id !== tokenId) return t;
    const zAt = s.elevation ? tokenZAt(s.elevation, t) : undefined;
    const creatures = creatureRuleFor(s, t, zAt);
    const rule = combineSteps(s.blockMovement !== false ? stepRule(s.walls, t, s.elevation, zAt) : undefined, creatures);
    let moved = moveToken(t, x, y, s.diagonalLimit, rule, zAt, combineDifficult(difficultAt(difficult, t.size), creatures?.isDifficult));
    // It can't stop in another creature's space (unless the DM allows it): it stays on the last free square.
    if (creatures && !s.endInOccupied && moved !== t) moved = trimToEndable(moved, creatures.canEnd);
    // Flying creatures keep their absolute height over terrain.
    if (zAt && moved !== t) moved = keepAbsoluteHeight(moved, zAt, s.elevation);
    if (moved !== t) changed = true;
    return moved;
  });
  return changed ? { ...s, tokens } : s;
}

/**
 * A player's own range when it isn't their turn (or outside combat): everything a full turn's movement reaches from
 * where the token stands, to plan the next move. Drawn fainter. Null without a speed.
 */
export function nextTurnReach(
  s: Scenario,
  t: Token,
  bounds: { x0: number; y0: number; x1: number; y1: number },
  others?: Token[],
): MovementReach | null {
  const speed = effectiveSpeed(t, s.templates);
  if (speed === null) return null;
  const fresh = { ...t, trail: [] };
  const cells = [...reachFootprint(reachableCells(s, fresh, speed, bounds, others), t.size)];
  return { tokenId: t.id, cells, movedFt: 0, speedFt: speed, faint: true };
}
