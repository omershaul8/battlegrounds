import { DEFAULT_PLAYERS, type Camera, type FogState, type GridConfig, type RulerRule, type Ruler, type Scenario, type Template, type Token } from '../types';
import { NO_FOG, tokenUnderFog } from './fog';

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
  };
  if (!t.secretConditions && t.conditions?.length) out.conditions = t.conditions;
  return out;
}

export function toPlayerScene(s: Scenario, ui: { ruler: Ruler | null; camera: Camera | null }): PlayerScene {
  const players = { ...DEFAULT_PLAYERS, ...s.players };
  const fog = s.fog ?? NO_FOG;
  const revealed = new Set(fog.revealed);
  return {
    grid: s.grid,
    tokens: s.tokens.filter((t) => !t.hidden && !tokenUnderFog(t, fog, revealed)).map((t) => publicToken(t, players.shareTrails)),
    templates: s.templates.filter((t) => !t.hidden).map(({ hidden: _hidden, ...t }) => t),
    rulerRule: s.rulerRule,
    diagonalLimit: s.diagonalLimit,
    fog,
    ruler: players.shareRuler ? ui.ruler : null,
    camera: ui.camera,
  };
}
