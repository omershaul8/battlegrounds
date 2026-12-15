import type { FogState, LightLevel, Scenario, Token } from '../types';
import { DEFAULT_PLAYERS } from '../types';
import { NO_FOG } from './fog';
import { visibility, type CellBounds } from './vision';
import { lightsInSight } from './lighting';

/**
 * Remote play with private views: what one player's screen is built from. Each player sees only what their own
 * token sees now, and remembers only what it has seen.
 */
export interface Viewer {
  /** The player's token (null: no token yet, or it is hidden — they see only what the DM revealed by hand). */
  tokenId: string | null;
  /** Squares their token sees now. */
  visible: Set<string>;
  /** Of those, the ones seen only in dim light. */
  dim: Set<string>;
  /** Squares their token has seen before. */
  explored: string[];
  /** Lit lights their token has a line of sight to. */
  lights: Set<string>;
  /** Other party members are always shown (else only while seen). */
  allies: boolean;
}

/** Private views are on: remote play, fog with token vision, and the DM hasn't turned them off. */
export function privateViewsOn(s: Scenario, remote: boolean): boolean {
  const fog = s.fog ?? NO_FOG;
  return remote && fog.enabled && !!fog.vision && ({ ...DEFAULT_PLAYERS, ...s.players }).privateView !== false;
}

/** The token as an eye: it sees even if "Has vision" is off (with unlimited range then, like the party default). */
function asEye(t: Token): Token {
  return t.vision?.on ? t : { ...t, vision: { on: true, rangeFt: null } };
}

/** What one token sees now (squares, dim squares, lights in sight). Hidden tokens see nothing. */
export function tokenSight(
  s: Pick<Scenario, 'tokens' | 'walls' | 'elevation' | 'lights'>,
  t: Token,
  bounds: CellBounds,
  levels: Map<string, LightLevel> | null,
): { visible: Set<string>; dim: Set<string>; lights: Set<string> } {
  if (t.hidden) return { visible: new Set(), dim: new Set(), lights: new Set() };
  const one = { ...s, tokens: [asEye(t)] };
  const v = visibility(one, bounds, levels);
  return { visible: v.visible, dim: v.dim, lights: lightsInSight(one) };
}

const NOBODY = { visible: new Set<string>(), dim: new Set<string>(), lights: new Set<string>() };

/** A player's viewer from their token's sight (none = no token). */
export function viewerFor(s: Scenario, tokenId: string | null, sight: ReturnType<typeof tokenSight> | null): Viewer {
  const players = { ...DEFAULT_PLAYERS, ...s.players };
  const sees = tokenId && sight ? sight : NOBODY;
  return {
    tokenId: tokenId && sight ? tokenId : null,
    visible: sees.visible,
    dim: sees.dim,
    explored: tokenId && sight ? s.fog?.exploredBy?.[tokenId] ?? [] : [],
    lights: sees.lights,
    allies: !!players.showAllies,
  };
}

/** Adds what each token sees now to its own memory. Returns the same object when nothing is new. */
export function exploreFogBy(fog: FogState, sights: Map<string, Set<string>>): FogState {
  let by = fog.exploredBy;
  for (const [id, seen] of sights) {
    const had = by?.[id] ?? [];
    const set = new Set(had);
    const before = set.size;
    seen.forEach((k) => set.add(k));
    if (set.size === before && by?.[id]) continue;
    by = { ...by, [id]: [...set] };
  }
  return by === fog.exploredBy ? fog : { ...fog, exploredBy: by };
}
