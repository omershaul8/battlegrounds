import type { FogState, LightLevel, Scenario, Token } from '../types';
import { DEFAULT_PLAYERS } from '../types';
import { NO_FOG } from './fog';
import { visibility, type CellBounds } from './vision';
import { lightsInSight } from './lighting';
import { isParty } from './initiative';

/**
 * Remote play with private views: what one player's screen is built from. Each player sees only what their own
 * token sees now, and remembers only what it has seen.
 */
export interface Viewer {
  /** The player's tokens, always shown to them (empty: no token yet — they see only what the DM revealed by hand). */
  tokenIds: string[];
  /** Squares their eyes (see eyeTokens) see now. */
  visible: Set<string>;
  /** Of those, the ones seen only in dim light. */
  dim: Set<string>;
  /** Squares their eyes have seen before. */
  explored: string[];
  /** Lit lights their eyes have a line of sight to. */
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

/**
 * Whose eyes a player sees through: all their tokens that aren't player characters (companions, familiars) and, of
 * their player characters, only the one they have selected (or their first).
 */
export function eyeTokens(tokens: Token[], selected: string | null): Token[] {
  const pcs = tokens.filter(isParty);
  const pc = pcs.find((t) => t.id === selected) ?? pcs[0];
  return tokens.filter((t) => !isParty(t) || t === pc);
}

/** A player's viewer: their tokens, and the combined sight and memory of their eyes (`sights` by token id). */
export function viewerFor(s: Scenario, tokens: Token[], eyes: Token[], sights: Map<string, ReturnType<typeof tokenSight>>): Viewer {
  const players = { ...DEFAULT_PLAYERS, ...s.players };
  const visible = new Set<string>();
  const dimAny = new Set<string>();
  const lights = new Set<string>();
  const explored = new Set<string>();
  for (const t of eyes) {
    const v = sights.get(t.id);
    if (v) {
      v.visible.forEach((k) => visible.add(k));
      v.dim.forEach((k) => dimAny.add(k));
      v.lights.forEach((k) => lights.add(k));
    }
    s.fog?.exploredBy?.[t.id]?.forEach((k) => explored.add(k));
  }
  // Dim only where no eye sees it clearly.
  const dim = new Set([...dimAny].filter((k) => !eyes.some((t) => {
    const v = sights.get(t.id);
    return v && v.visible.has(k) && !v.dim.has(k);
  })));
  return { tokenIds: tokens.map((t) => t.id), visible, dim, explored: [...explored], lights, allies: !!players.showAllies };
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
