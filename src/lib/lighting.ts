import type { Cell, LightLevel, LightSpec, MapLight, Point, Scenario, Token } from '../types';
import { groundAt, tokenZ, creatureHeight } from './elevation';
import { cellKey } from './fog';
import { SAMPLES, TARGET_FT, clearLine, nearSegs, squaresFromFootprint, toSegs, visionTokens, type CellBounds } from './vision';

export interface LightPreset {
  id: string;
  label: string;
  group: 'Equipment' | 'Spells' | 'Scenery';
  /** Where the numbers come from. */
  source: string;
  bright: number;
  dim: number;
  cone?: boolean;
}

/**
 * Light sources and their ranges: bright light out to `bright` ft, then dim light for `dim` ft more.
 * Equipment and spells follow the rules (PHB / SRD); scenery has no official numbers, so those are the DM's choice.
 */
export const LIGHT_PRESETS: LightPreset[] = [
  { id: 'candle', label: 'Candle', group: 'Equipment', source: 'PHB', bright: 5, dim: 5 },
  { id: 'torch', label: 'Torch', group: 'Equipment', source: 'PHB', bright: 20, dim: 20 },
  { id: 'lamp', label: 'Lamp', group: 'Equipment', source: 'PHB', bright: 15, dim: 30 },
  { id: 'hooded-lantern', label: 'Hooded lantern', group: 'Equipment', source: 'PHB', bright: 30, dim: 30 },
  { id: 'hooded-lantern-low', label: 'Hooded lantern (hood lowered)', group: 'Equipment', source: 'PHB', bright: 0, dim: 5 },
  { id: 'bullseye-lantern', label: 'Bullseye lantern (60 ft cone)', group: 'Equipment', source: 'PHB', bright: 60, dim: 60, cone: true },
  { id: 'light', label: 'Light (cantrip)', group: 'Spells', source: 'spell', bright: 20, dim: 20 },
  { id: 'continual-flame', label: 'Continual Flame', group: 'Spells', source: 'spell', bright: 20, dim: 20 },
  { id: 'produce-flame', label: 'Produce Flame', group: 'Spells', source: 'spell', bright: 10, dim: 10 },
  { id: 'flame-blade', label: 'Flame Blade', group: 'Spells', source: 'spell', bright: 10, dim: 10 },
  { id: 'dancing-lights', label: 'Dancing Lights (one light)', group: 'Spells', source: 'spell', bright: 0, dim: 10 },
  { id: 'faerie-fire', label: 'Faerie Fire (on a creature)', group: 'Spells', source: 'spell', bright: 0, dim: 10 },
  { id: 'moonbeam', label: 'Moonbeam', group: 'Spells', source: 'spell', bright: 0, dim: 5 },
  { id: 'daylight', label: 'Daylight', group: 'Spells', source: 'spell', bright: 60, dim: 60 },
  { id: 'campfire', label: 'Campfire', group: 'Scenery', source: "DM's choice", bright: 20, dim: 20 },
  { id: 'brazier', label: 'Brazier', group: 'Scenery', source: "DM's choice", bright: 10, dim: 10 },
  { id: 'crystals', label: 'Glowing crystals', group: 'Scenery', source: "DM's choice", bright: 0, dim: 10 },
];

export const presetById = (id: string | undefined) => LIGHT_PRESETS.find((p) => p.id === id);

/** "20 ft bright + 20 ft dim", "10 ft dim", "60 ft cone bright + 60 ft dim". */
export function lightRangeLabel(l: { bright: number; dim: number; preset?: string }): string {
  const cone = presetById(l.preset)?.cone ? ' cone' : '';
  const parts: string[] = [];
  if (l.bright) parts.push(`${l.bright} ft${cone} bright`);
  if (l.dim) parts.push(`${l.dim} ft dim`);
  return parts.join(' + ') || 'no light';
}

export function specFromPreset(id: string, angle?: number): LightSpec {
  const p = presetById(id);
  if (!p) return { preset: 'custom', bright: 20, dim: 20 };
  return { preset: p.id, bright: p.bright, dim: p.dim, ...(p.cone ? { angle: angle ?? 0 } : {}) };
}

const RANK: Record<LightLevel, number> = { magic: -1, dark: 0, dim: 1, bright: 2 };

/** Is there any lighting that differs from plain daylight everywhere? */
export function lightingActive(s: Pick<Scenario, 'ambientLight' | 'lightAreas'>): boolean {
  return (!!s.ambientLight && s.ambientLight !== 'bright') || !!(s.lightAreas && Object.keys(s.lightAreas).length);
}

interface Source {
  /** Where the light comes from (grid units) and how high (ft). */
  at: Point;
  z: number;
  spec: LightSpec;
  /** Distance in squares from the source to a square's centre. */
  dist: (c: Cell) => number;
}

function sources(s: Pick<Scenario, 'tokens' | 'lights' | 'elevation'>): Source[] {
  const out: Source[] = [];
  const elev = s.elevation;
  for (const t of s.tokens) {
    if (!t.light || (!t.light.bright && !t.light.dim)) continue;
    const at = { x: t.x + t.size / 2, y: t.y + t.size / 2 };
    out.push({ at, z: tokenZ(elev, t) + creatureHeight(t.size) / 2, spec: t.light, dist: (c) => squaresFromFootprint(t, c) });
  }
  for (const l of s.lights ?? []) {
    if (!l.on || (!l.bright && !l.dim)) continue;
    const at = { x: l.x + 0.5, y: l.y + 0.5 };
    out.push({ at, z: groundAt(elev, { x: l.x, y: l.y }) + TARGET_FT, spec: l, dist: (c) => Math.hypot(c.x + 0.5 - at.x, c.y + 0.5 - at.y) });
  }
  return out;
}

/** 5e cone: as wide as it is long, so a square is inside when its offset across is at most half its offset along. */
function inCone(at: Point, angle: number, c: Cell): boolean {
  const r = (angle * Math.PI) / 180;
  const vx = c.x + 0.5 - at.x;
  const vy = c.y + 0.5 - at.y;
  const along = vx * Math.cos(r) + vy * Math.sin(r);
  const across = Math.abs(-vx * Math.sin(r) + vy * Math.cos(r));
  return along > 0 && across <= along / 2 + 1e-9;
}

/**
 * How lit each square is: its painted level, else the ambient level, raised by every light source that
 * reaches it (circle from the source, measured from a token's edge; walls block light like sight).
 * Magical darkness is never lit. Returns null when nothing differs from daylight (everything bright).
 */
export function lightLevels(
  s: Pick<Scenario, 'tokens' | 'lights' | 'elevation' | 'walls' | 'ambientLight' | 'lightAreas'>,
  bounds: CellBounds,
): Map<string, LightLevel> | null {
  if (!lightingActive(s)) return null;
  const ambient: LightLevel = s.ambientLight ?? 'bright';
  const levels = new Map<string, LightLevel>();
  for (let y = bounds.y0; y <= bounds.y1; y++) {
    for (let x = bounds.x0; x <= bounds.x1; x++) {
      const k = cellKey({ x, y });
      levels.set(k, s.lightAreas?.[k] ?? ambient);
    }
  }
  const segs = toSegs(s.walls);
  const elev = s.elevation;
  for (const src of sources(s)) {
    const reach = (src.spec.bright + src.spec.dim) / 5;
    const near = nearSegs(segs, src.at, reach + 3);
    const cone = presetById(src.spec.preset)?.cone ? src.spec.angle ?? 0 : null;
    const x0 = Math.max(bounds.x0, Math.floor(src.at.x - reach - 2));
    const x1 = Math.min(bounds.x1, Math.ceil(src.at.x + reach + 2));
    const y0 = Math.max(bounds.y0, Math.floor(src.at.y - reach - 2));
    const y1 = Math.min(bounds.y1, Math.ceil(src.at.y + reach + 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = cellKey({ x, y });
        const cur = levels.get(k)!;
        if (cur === 'magic' || cur === 'bright') continue;
        const d = src.dist({ x, y }) * 5;
        if (d > src.spec.bright + src.spec.dim + 1e-9) continue;
        if (cone !== null && d > 0 && !inCone(src.at, cone, { x, y })) continue;
        const lit: LightLevel = d <= src.spec.bright + 1e-9 ? 'bright' : 'dim';
        if (RANK[lit] <= RANK[cur]) continue;
        const z = groundAt(elev, { x, y }) + TARGET_FT;
        if (d > 0 && !SAMPLES.some((p) => clearLine(src.at, src.z, { x: x + p.x, y: y + p.y }, z, near, elev))) continue;
        levels.set(k, lit);
      }
    }
  }
  return levels;
}

/** The carried light of a token, as text for its card. */
export function tokenLightLabel(t: Token): string {
  if (!t.light) return 'none';
  const p = presetById(t.light.preset);
  return `${p?.label ?? 'Custom light'} · ${lightRangeLabel(t.light)}`;
}

/**
 * Lit map lights that some party member (a vision token) can see, near or far: a burning light is visible
 * across darkness, so only walls and the token's own sight range matter.
 */
export function lightsInSight(s: Pick<Scenario, 'tokens' | 'lights' | 'walls' | 'elevation'>): Set<string> {
  const out = new Set<string>();
  const lights = (s.lights ?? []).filter((l) => l.on);
  if (!lights.length) return out;
  const segs = toSegs(s.walls);
  const elev = s.elevation;
  for (const t of visionTokens(s.tokens)) {
    const eye = { x: t.x + t.size / 2, y: t.y + t.size / 2 };
    const eyeZ = tokenZ(elev, t) + creatureHeight(t.size);
    const range = t.vision?.rangeFt ?? null;
    for (const l of lights) {
      if (out.has(l.id)) continue;
      if (range !== null && squaresFromFootprint(t, { x: l.x, y: l.y }) * 5 > range + 1e-9) continue;
      const at = { x: l.x + 0.5, y: l.y + 0.5 };
      if (clearLine(eye, eyeZ, at, groundAt(elev, { x: l.x, y: l.y }) + TARGET_FT, segs, elev)) out.add(l.id);
    }
  }
  return out;
}

/**
 * Lit map lights a party member stands in (its footprint within the light's reach, in the cone for a bullseye,
 * with no wall between): the players screen may draw their glow from then on.
 */
export function lightsEnteredBy(s: Pick<Scenario, 'tokens' | 'lights' | 'walls' | 'elevation'>): Set<string> {
  const out = new Set<string>();
  const segs = toSegs(s.walls);
  const elev = s.elevation;
  const party = visionTokens(s.tokens);
  for (const l of s.lights ?? []) {
    if (!l.on || l.entered) continue;
    const at = { x: l.x + 0.5, y: l.y + 0.5 };
    const z = groundAt(elev, { x: l.x, y: l.y }) + TARGET_FT;
    const cone = presetById(l.preset)?.cone ? l.angle ?? 0 : null;
    const inside = party.some((t) => {
      for (let dy = 0; dy < t.size; dy++) {
        for (let dx = 0; dx < t.size; dx++) {
          const c = { x: t.x + dx, y: t.y + dy };
          const d = Math.hypot(c.x + 0.5 - at.x, c.y + 0.5 - at.y) * 5;
          if (d > l.bright + l.dim + 1e-9) continue;
          if (cone !== null && d > 0 && !inCone(at, cone, c)) continue;
          if (d === 0 || clearLine(at, z, { x: c.x + 0.5, y: c.y + 0.5 }, groundAt(elev, c) + TARGET_FT, segs, elev)) return true;
        }
      }
      return false;
    });
    if (inside) out.add(l.id);
  }
  return out;
}

export type { MapLight };
