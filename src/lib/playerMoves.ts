import type { Scenario, Token } from '../types';
import { DEFAULT_PLAYERS } from '../types';
import { combineDifficult, combineSteps, creatureRuleFor, trimToEndable } from './creatures';
import { stepRule } from './walls';
import { keepAbsoluteHeight, moveToken, tokenZAt } from './scenario';
import { difficultAt, difficultCells } from './areaEffects';
import { effectiveSpeed, reachableCells, reachFootprint } from './reach';
import type { MovementReach } from './renderScene';

/**
 * Remote play: players move their own token. Moves happen at once (the DM never approves them); the DM's app applies
 * the same rules as a DM drag. In combat a player moves only on their own turn.
 */

/** Player names are matched trimmed and in any case. */
export const playerKey = (name: string) => name.trim().toLowerCase();

/** The token the DM gave this player, if it still exists. */
export function assignedToken(s: Scenario, name: string): Token | null {
  const id = s.players?.assign?.[playerKey(name)];
  return (id && s.tokens.find((t) => t.id === id)) || null;
}

/** Gives a player a token (null takes it away). Each token belongs to at most one player. */
export function assignToken(s: Scenario, name: string, tokenId: string | null): Scenario {
  const key = playerKey(name);
  const assign: Record<string, string> = {};
  for (const [k, v] of Object.entries(s.players?.assign ?? {})) if (k !== key && v !== tokenId) assign[k] = v;
  if (tokenId) assign[key] = tokenId;
  return { ...s, players: { ...DEFAULT_PLAYERS, ...s.players, assign } };
}

/** Why this player can't move this token right now, or null if they can. */
export function moveBlockReason(s: Scenario, name: string, tokenId: string): string | null {
  const t = assignedToken(s, name);
  if (!t || t.id !== tokenId) return 'This isn’t your token.';
  if (s.players?.playersMove === false) return 'The DM has paused moving.';
  if (t.hidden) return 'Your token is hidden right now.';
  if (s.combat && s.combat.turn !== t.id) return 'Wait for your turn.';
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
