import { DEFAULT_PLAYERS, type LightLevel, type MapLight, type Camera, type FogState, type GridConfig, type RulerRule, type Ruler, type Scenario, type Template, type Token } from '../types';
import { NO_FOG, tokenUnderFog } from './fog';
import { effectiveFog } from './vision';
import { lightsInSight } from './lighting';
import { isParty } from './initiative';
import type { MovementReach } from './renderScene';
import type { RollResult } from './dice';
import type { Viewer } from './privateView';
import type { PlayerMeasure } from './measures';

/** Everything the players screen needs to draw, with DM-only information removed. */
export interface PlayerScene {
  grid: GridConfig;
  tokens: Token[];
  templates: Template[];
  rulerRule: RulerRule;
  diagonalLimit: number | null;
  fog: FogState;
  ruler: Ruler | null;
  /** Region to show; null lets the players screen fit the whole map. */
  camera: Camera | null;
  /** Token whose conditions the DM is looking at (hovered or selected), shown as a popup to players too. */
  focusToken?: string | null;
  /** Turn order as players may see it; no initiative numbers. */
  initiative?: PlayerInitiative;
  /** Ground heights of squares players have seen (absent when the DM hides elevation). */
  elevation?: Record<string, number>;
  climbCost?: boolean;
  elevationMode?: 'absolute' | 'relative';
  reach?: MovementReach;
  /** Squares the party sees only in dim light (drawn veiled). */
  dimCells?: string[];
  /** Light sources players can see: lit ones in a party member's sight, unlit ones on seen squares. */
  lights?: MapLight[];
  /** Dice rolls the DM chose to show players, newest last. */
  rolls?: PlayerRoll[];
  /** Remote play: measurements players chose to show everyone. */
  measures?: SharedMeasure[];
}

/** A player's measurement shown to everyone (each screen labels it with what it knows). */
export interface SharedMeasure {
  by: string;
  color: string;
  measure: PlayerMeasure;
}

/** A roll the DM shared (DM side): the full result and who rolled it. */
export interface SharedRoll {
  id: number;
  /** Token that rolled, if any. */
  tokenId?: string;
  result: RollResult;
  /** Remote play: rolled by this player (their name) on their own screen. */
  by?: string;
}

/** A shared roll as players see it. */
export interface PlayerRoll {
  id: number;
  /** The name players know, or "DM" for hidden creatures and rolls without a token. */
  who: string;
  formula: string;
  total: number;
  dice: { sides: number; value: number; kept: boolean }[];
  /** Sum of the constant modifiers. */
  mod: number;
  natural?: 20 | 1;
}

/** What players may see of a shared roll. */
export function toPlayerRoll(r: SharedRoll, tokens: Token[]): PlayerRoll {
  const t = r.tokenId ? tokens.find((x) => x.id === r.tokenId) : undefined;
  const who = t && !t.hidden ? t.playerName?.trim() || t.name : r.by?.trim() || 'DM';
  const dice: PlayerRoll['dice'] = [];
  let mod = 0;
  for (const term of r.result.terms) {
    if (term.kind === 'mod') mod += term.sign * term.value;
    else for (const d of term.rolls) dice.push({ sides: term.sides, value: d.value, kept: d.kept });
  }
  return { id: r.id, who, formula: r.result.formula, total: r.result.total, dice, mod, ...(r.result.natural ? { natural: r.result.natural } : {}) };
}

export interface PlayerInitiative {
  round: number;
  /** Active token id when players can see it (for the ring on the map). */
  active: string | null;
  entries: { id?: string; name: string; color: string; icon?: string; active: boolean }[];
}

/** Strip a token down to what players may see. */
function publicToken(t: Token, shareTrails: boolean): Token {
  const out: Token = {
    id: t.id,
    name: t.playerName?.trim() || t.name,
    label: t.label,
    color: t.color,
    image: t.image,
    icon: t.icon,
    size: t.size,
    x: t.x,
    y: t.y,
    start: shareTrails ? t.start : { x: t.x, y: t.y },
    trail: shareTrails ? t.trail : [{ x: t.x, y: t.y }],
    ...(t.vision ? { vision: t.vision } : {}),
    ...(t.elevation ? { elevation: t.elevation } : {}),
    ...(t.climbSpeed ? { climbSpeed: true } : {}),
    ...(t.light ? { light: t.light } : {}),
  };
  if (!t.secretConditions && t.conditions?.length) out.conditions = t.conditions;
  return out;
}

/**
 * `visible` is what vision tokens see right now (from visibleCells); pass null when vision is off.
 * With vision, other tokens are shown only while seen, and explored squares are sent for dimming.
 */
/**
 * The tokens the players screen shows: not hidden by the DM, and not under fog (the party always sees itself).
 * With a private `viewer`: their own token, other party members if `allies`, anything else only while they see it.
 */
export function tokensPlayersSee(s: Scenario, visible: Set<string> | null, levels: Map<string, LightLevel> | null, viewer?: Viewer | null): Token[] {
  const fog = viewer ? viewerFog(s, viewer, levels) : effectiveFog(s.fog ?? NO_FOG, visible, levels);
  const revealed = new Set(fog.revealed);
  return s.tokens.filter((t) => {
    if (t.hidden) return false;
    if (viewer) {
      if (viewer.tokenIds.includes(t.id) || (viewer.allies && isParty(t))) return true;
    } else if (fog.enabled && fog.vision && t.vision?.on) return true;
    return !tokenUnderFog(t, fog, revealed);
  });
}

/** The fog one private viewer gets: the DM's revealed squares, what their token sees now and what it has seen. */
export function viewerFog(s: Scenario, viewer: Viewer, levels: Map<string, LightLevel> | null): FogState {
  const base = s.fog ?? NO_FOG;
  return effectiveFog({ ...base, explored: viewer.explored, exploredBy: undefined }, viewer.visible, levels);
}

export function toPlayerScene(
  s: Scenario,
  ui: {
    ruler: Ruler | null; camera: Camera | null; visible?: Set<string> | null; focus?: string | null; reach?: MovementReach | null;
    dim?: Set<string> | null; levels?: Map<string, LightLevel> | null; rolls?: SharedRoll[] | null;
    /** Remote play, private views: build the scene for this one player. */
    viewer?: Viewer | null;
    /** Players' measurements shown to everyone. */
    measures?: SharedMeasure[] | null;
  },
): PlayerScene {
  const players = { ...DEFAULT_PLAYERS, ...s.players };
  const viewer = ui.viewer ?? null;
  const dimIn = viewer ? viewer.dim : ui.dim;
  const fog = viewer ? viewerFog(s, viewer, ui.levels ?? null) : effectiveFog(s.fog ?? NO_FOG, ui.visible ?? null, ui.levels ?? null);
  const revealed = new Set(fog.revealed);
  const tokens = tokensPlayersSee(s, ui.visible ?? null, ui.levels ?? null, viewer).map((t) => publicToken(t, players.shareTrails));
  const focus = ui.focus ? tokens.find((t) => t.id === ui.focus && t.conditions?.length) : undefined;
  // Turn order: creatures hidden by the DM are left out. Creatures players have seen at some point
  // (on screen now, or discovered earlier) show by name; ones never seen show as "???".
  let initiative: PlayerInitiative | undefined;
  if (s.combat) {
    const seen = new Map(tokens.map((t) => [t.id, t]));
    const byId = new Map(s.tokens.map((t) => [t.id, t]));
    const entries: PlayerInitiative['entries'] = [];
    for (const e of s.combat.order) {
      const src = byId.get(e.tokenId);
      if (!src || src.hidden) continue;
      const active = e.tokenId === s.combat.turn;
      // Players always know their own party.
      const t = seen.get(e.tokenId) ?? (src.discovered || isParty(src) ? publicToken(src, false) : undefined);
      if (t) entries.push({ id: t.id, name: t.name, color: t.color, ...(t.icon ? { icon: t.icon } : {}), active });
      else entries.push({ name: '???', color: '#3a3f4b', active });
    }
    initiative = { round: s.combat.round, active: s.combat.turn && seen.has(s.combat.turn) ? s.combat.turn : null, entries };
  }
  // Elevation: only for squares players can see or have seen, so unexplored terrain doesn't give anything away.
  let elevation: Record<string, number> | undefined;
  if (s.elevation && players.showElevation !== false) {
    if (!fog.enabled) elevation = s.elevation;
    else {
      const known = new Set([...fog.revealed, ...(fog.vision ? fog.explored ?? [] : [])]);
      elevation = Object.fromEntries(Object.entries(s.elevation).filter(([k]) => known.has(k)));
    }
  }
  // Token measuring is only shared when players can see both creatures; cover stays with the DM.
  let ruler: Ruler | null = players.shareRuler ? ui.ruler : null;
  if (ruler?.from || ruler?.to) {
    const ids = new Set(tokens.map((t) => t.id));
    if ((ruler.from && !ids.has(ruler.from)) || (ruler.to && !ids.has(ruler.to))) ruler = null;
  }
  if (ruler?.cover !== undefined) {
    const { cover: _cover, ...rest } = ruler;
    ruler = rest;
  }
  // Movement range of the creature whose turn it is: only when players can see it, and only over seen squares.
  let reach: MovementReach | undefined;
  if (ui.reach && players.showReach !== false && tokens.some((t) => t.id === ui.reach!.tokenId)) {
    reach = playerReach(ui.reach, fog.enabled, revealed);
  }
  // Light sources: a burning light is seen from afar (line of sight from a party member, within its sight range);
  // an unlit one only on a square players see. Without token vision, players see every light the fog doesn't hide.
  let lights: MapLight[] | undefined;
  if (s.lights?.length) {
    const inSight = fog.enabled && fog.vision ? viewer?.lights ?? lightsInSight(s) : null;
    lights = s.lights
      .filter((l) => (inSight ? (l.on && inSight.has(l.id)) || revealed.has(`${l.x},${l.y}`) : !fog.enabled || revealed.has(`${l.x},${l.y}`)))
      .map(({ name: _name, ...l }) => l);
  }
  return {
    grid: s.grid,
    tokens,
    // Who cast an area stays with the DM (it could name a hidden creature).
    templates: s.templates.filter((t) => !t.hidden).map(({ hidden: _hidden, caster: _caster, ...t }) => t),
    rulerRule: s.rulerRule,
    diagonalLimit: s.diagonalLimit,
    // Each character's own memory stays with the DM.
    fog: fog.exploredBy ? (({ exploredBy: _by, ...f }) => f)(fog) : fog,
    ruler,
    camera: ui.camera,
    focusToken: focus?.id ?? null,
    ...(initiative ? { initiative } : {}),
    ...(elevation ? { elevation } : {}),
    ...(s.climbCost === false ? { climbCost: false } : {}),
    ...(s.elevationMode ? { elevationMode: s.elevationMode } : {}),
    ...(reach ? { reach } : {}),
    ...(ui.rolls?.length ? { rolls: ui.rolls.map((r) => toPlayerRoll(r, s.tokens)) } : {}),
    ...(fog.enabled && fog.vision && dimIn?.size ? { dimCells: [...dimIn] } : {}),
    ...(lights?.length ? { lights } : {}),
    ...(ui.measures?.length ? { measures: ui.measures } : {}),
  };
}

/** A range as players may see it: the copy that ignores creatures they can't see, and only over seen squares. */
function playerReach(r: MovementReach, fogOn: boolean, revealed: Set<string>): MovementReach {
  const { playerCells, ...rest } = r;
  const cells = playerCells ?? rest.cells;
  return { ...rest, cells: fogOn ? cells.filter((k) => revealed.has(k)) : cells };
}

/** Remote play: a player's own range (sent only to that player), trimmed like the shared one. Null if they can't see their token. */
export function ownPlayerReach(s: Scenario, r: MovementReach, visible: Set<string> | null, levels: Map<string, LightLevel> | null, viewer?: Viewer | null): MovementReach | null {
  if (!tokensPlayersSee(s, visible, levels, viewer).some((t) => t.id === r.tokenId)) return null;
  const fog = viewer ? viewerFog(s, viewer, levels) : effectiveFog(s.fog ?? NO_FOG, visible, levels);
  return playerReach(r, fog.enabled, new Set(fog.revealed));
}
