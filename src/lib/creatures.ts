import type { Cell, CreatureSize, Scenario, Token, TokenSide, TokenSize } from '../types';
import { creatureHeight, tokenZ } from './elevation';

/** Side colours offered when adding or editing a token. Picking one also sets the token's side. */
export const PALETTE: { color: string; name: string; side: TokenSide }[] = [
  { color: '#2f6fed', name: 'Party', side: 'party' },
  { color: '#2fa84f', name: 'Ally', side: 'ally' },
  { color: '#d93a3a', name: 'Enemy', side: 'enemy' },
  { color: '#e0a526', name: 'Neutral', side: 'neutral' },
  { color: '#8e4fd6', name: 'Summon', side: 'summon' },
  { color: '#6b7280', name: 'Object', side: 'object' },
];

export const SIDE_NAMES: Record<TokenSide, string> = {
  party: 'Party',
  ally: 'Ally',
  enemy: 'Enemy',
  neutral: 'Neutral',
  summon: 'Summon',
  object: 'Object',
};

/** Size categories, smallest first, with the squares each takes. */
export const CREATURE_SIZES: { id: CreatureSize; label: string; squares: TokenSize }[] = [
  { id: 'tiny', label: 'Tiny', squares: 1 },
  { id: 'small', label: 'Small', squares: 1 },
  { id: 'medium', label: 'Medium', squares: 1 },
  { id: 'large', label: 'Large (2×2)', squares: 2 },
  { id: 'huge', label: 'Huge (3×3)', squares: 3 },
  { id: 'gargantuan', label: 'Gargantuan (4×4)', squares: 4 },
];

const FROM_SQUARES: Record<number, CreatureSize> = { 1: 'medium', 2: 'large', 3: 'huge', 4: 'gargantuan' };

/** The token's size category (older tokens: from the squares it takes). */
export const sizeOf = (t: Pick<Token, 'size' | 'creatureSize'>): CreatureSize => t.creatureSize ?? FROM_SQUARES[t.size] ?? 'medium';

/** 0 = Tiny … 5 = Gargantuan. */
export const sizeRank = (t: Pick<Token, 'size' | 'creatureSize'>): number => CREATURE_SIZES.findIndex((c) => c.id === sizeOf(t));

export const squaresFor = (c: CreatureSize): TokenSize => CREATURE_SIZES.find((x) => x.id === c)?.squares ?? 1;

/** The token's side (older tokens: from a palette colour, else neutral). */
export function sideOf(t: Pick<Token, 'side' | 'color'>): TokenSide {
  return t.side ?? PALETTE.find((p) => p.color.toLowerCase() === t.color?.toLowerCase())?.side ?? 'neutral';
}

/** Party, allies and summons fight together; enemies are the other team; neutrals and objects belong to none. */
export function teamOf(t: Pick<Token, 'side' | 'color'>): 'heroes' | 'foes' | null {
  const s = sideOf(t);
  if (s === 'party' || s === 'ally' || s === 'summon') return 'heroes';
  if (s === 'enemy') return 'foes';
  return null;
}

/** Opposing teams. Neutral creatures are hostile to no one. */
export function hostile(a: Pick<Token, 'side' | 'color'>, b: Pick<Token, 'side' | 'color'>): boolean {
  const ta = teamOf(a);
  const tb = teamOf(b);
  return !!ta && !!tb && ta !== tb;
}

/** Same team, or the same side (two neutrals): an ally for the 2024 rules. */
export function friendly(a: Pick<Token, 'side' | 'color'>, b: Pick<Token, 'side' | 'color'>): boolean {
  const ta = teamOf(a);
  return (!!ta && ta === teamOf(b)) || sideOf(a) === sideOf(b);
}

const DOWNED = new Set(['dead', 'unconscious', 'paralyzed', 'petrified', 'stunned', 'incapacitated']);

/** Down or out of the fight: its space can be moved through. */
export const downed = (t: Pick<Token, 'conditions'>): boolean => (t.conditions ?? []).some((c) => DOWNED.has(c.id));
const dead = (t: Pick<Token, 'conditions'>): boolean => (t.conditions ?? []).some((c) => c.id === 'dead');

export interface CreatureRule {
  /** Whether the mover may step onto `to` (its top-left square). */
  canStep: (from: Cell, to: Cell) => boolean;
  /** Stepping onto `c` costs double (another creature's space). */
  isDifficult: (c: Cell) => boolean;
  /** The mover may end its move with its top-left on `c`. */
  canEnd: (c: Cell) => boolean;
}

/**
 * Moving around other creatures (PHB "Moving Around Other Creatures").
 * 2014: pass a non-hostile creature, or a hostile one two or more sizes larger or smaller; every other creature's
 * space is difficult terrain. 2024: pass an ally, an Incapacitated or Tiny creature, or one two or more sizes larger
 * or smaller; the space is difficult terrain unless the creature is Tiny or an ally. Both: you can't end a move in
 * another creature's space. Extras: downed creatures (dead, unconscious, …) never block, a nimble creature passes
 * anything larger, objects block, and a creature only counts when the two overlap in height (flyers pass over).
 * Returns undefined when the mover is an object (moved freely by the DM) or no one is in the way.
 */
export function creatureRule(
  s: Pick<Scenario, 'tokens' | 'elevation' | 'creatureRules'>,
  mover: Token,
  /** The mover's absolute height with its top-left on a square (tokenZAt); default: ground + its elevation. */
  zAt?: (c: Cell) => number,
  /** Tokens that count (default: all the others), e.g. only those the players can see. */
  others?: Token[],
): CreatureRule | undefined {
  if (sideOf(mover) === 'object') return undefined;
  const list = (others ?? s.tokens).filter((o) => o.id !== mover.id);
  if (!list.length) return undefined;
  const rules = s.creatureRules ?? '2014';
  const elev = s.elevation;
  const at = new Map<string, Token[]>();
  for (const o of list) {
    for (let dy = 0; dy < o.size; dy++) {
      for (let dx = 0; dx < o.size; dx++) {
        const k = `${o.x + dx},${o.y + dy}`;
        const a = at.get(k);
        if (a) a.push(o);
        else at.set(k, [o]);
      }
    }
  }
  const rank = sizeRank(mover);
  const tall = creatureHeight(mover.size);
  const zOf = zAt ?? ((c: Cell) => tokenZ(elev, { x: c.x, y: c.y, size: mover.size, elevation: mover.elevation }));

  /** Other tokens the mover would share space with, its top-left on `c` (overlapping in height too). */
  const meets = (c: Cell): Token[] => {
    const found = new Set<Token>();
    for (let dy = 0; dy < mover.size; dy++) {
      for (let dx = 0; dx < mover.size; dx++) {
        for (const o of at.get(`${c.x + dx},${c.y + dy}`) ?? []) found.add(o);
      }
    }
    if (!found.size) return [];
    const z0 = zOf(c);
    const z1 = z0 + tall;
    return [...found].filter((o) => {
      const b = tokenZ(elev, o);
      return z0 < b + creatureHeight(o.size) && b < z1;
    });
  };

  const passable = (o: Token): boolean => {
    if (sideOf(o) === 'object') return false;
    if (downed(o)) return true;
    const r = sizeRank(o);
    if (mover.nimble && r > rank) return true;
    if (Math.abs(r - rank) >= 2) return true;
    if (rules === '2024') return friendly(mover, o) || r === 0;
    return !hostile(mover, o);
  };
  const slows = (o: Token): boolean => {
    if (rules === '2024') return !(friendly(mover, o) || sizeRank(o) === 0);
    return true;
  };

  return {
    canStep: (_from, to) => meets(to).every(passable),
    isDifficult: (c) => meets(c).some(slows),
    canEnd: (c) => meets(c).every(dead),
  };
}

/** Walls and creatures together: false when either blocks, else the feet climbed over a low wall. */
export function combineSteps(
  walls: ((from: Cell, to: Cell) => number | false) | undefined,
  creatures: CreatureRule | undefined,
): ((from: Cell, to: Cell) => number | false) | undefined {
  if (!creatures) return walls;
  return (from, to) => {
    if (!creatures.canStep(from, to)) return false;
    return walls ? walls(from, to) : 0;
  };
}

/** Difficult terrain from areas or from creatures' spaces. */
export function combineDifficult(
  a: ((c: Cell) => boolean) | undefined,
  b: ((c: Cell) => boolean) | undefined,
): ((c: Cell) => boolean) | undefined {
  if (!a) return b;
  if (!b) return a;
  return (c) => a(c) || b(c);
}

/** The creature rule for a scenario, or undefined when the DM turned it off. */
export function creatureRuleFor(
  s: Pick<Scenario, 'tokens' | 'elevation' | 'creatureRules' | 'creaturesBlock'>,
  mover: Token,
  zAt?: (c: Cell) => number,
  others?: Token[],
): CreatureRule | undefined {
  return s.creaturesBlock === false ? undefined : creatureRule(s, mover, zAt, others);
}

/** A move that ended in another creature's space goes back along its trail to the last square it may stop on. */
export function trimToEndable(t: Token, canEnd: (c: Cell) => boolean): Token {
  if (canEnd(t)) return t;
  for (let i = t.trail.length - 2; i >= 0; i--) {
    const p = t.trail[i];
    if (canEnd(p)) return { ...t, x: p.x, y: p.y, trail: t.trail.slice(0, i + 1) };
  }
  return t;
}
