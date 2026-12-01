import { DEFAULT_PLAYERS, type Camera, type FogState, type GridConfig, type RulerRule, type Ruler, type Scenario, type Template, type Token } from '../types';
import { NO_FOG, tokenUnderFog } from './fog';
import { effectiveFog } from './vision';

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
  };
  if (!t.secretConditions && t.conditions?.length) out.conditions = t.conditions;
  return out;
}

/**
 * `visible` is what vision tokens see right now (from visibleCells); pass null when vision is off.
 * With vision, other tokens are shown only while seen, and explored squares are sent for dimming.
 */
export function toPlayerScene(
  s: Scenario,
  ui: { ruler: Ruler | null; camera: Camera | null; visible?: Set<string> | null; focus?: string | null },
): PlayerScene {
  const players = { ...DEFAULT_PLAYERS, ...s.players };
  const fog = effectiveFog(s.fog ?? NO_FOG, ui.visible ?? null);
  const revealed = new Set(fog.revealed);
  const shown = (t: Token) => {
    if (t.hidden) return false;
    if (fog.enabled && fog.vision && t.vision?.on) return true; // the party always sees itself
    return !tokenUnderFog(t, fog, revealed);
  };
  const tokens = s.tokens.filter(shown).map((t) => publicToken(t, players.shareTrails));
  const focus = ui.focus ? tokens.find((t) => t.id === ui.focus && t.conditions?.length) : undefined;
  return {
    grid: s.grid,
    tokens,
    templates: s.templates.filter((t) => !t.hidden).map(({ hidden: _hidden, ...t }) => t),
    rulerRule: s.rulerRule,
    diagonalLimit: s.diagonalLimit,
    fog,
    ruler: players.shareRuler ? ui.ruler : null,
    camera: ui.camera,
    focusToken: focus?.id ?? null,
  };
}
