/**
 * Dice notation: terms joined by + or -.
 *   NdM      roll N dice with M sides (N defaults to 1, d% = d100)
 *   NdMkhK   keep the highest K (also "kK"); NdMklK keeps the lowest K
 *   C        a constant modifier
 * Examples: "d20+5", "2d6 + 1d4 - 1", "4d6kh3", "2d20kl1".
 */

export interface DiceTerm {
  kind: 'dice';
  sign: 1 | -1;
  count: number;
  sides: number;
  keep?: { mode: 'high' | 'low'; n: number };
}
export interface ModTerm {
  kind: 'mod';
  sign: 1 | -1;
  value: number;
}
export type Term = DiceTerm | ModTerm;

export interface DieRoll {
  value: number;
  kept: boolean;
}
export type RolledTerm = (DiceTerm & { rolls: DieRoll[]; subtotal: number }) | (ModTerm & { subtotal: number });

export interface RollResult {
  formula: string;
  terms: RolledTerm[];
  total: number;
  /** Set when the roll is a single kept d20 showing 20 or 1. */
  natural?: 20 | 1;
}

export const MAX_DICE = 100;
export const MAX_SIDES = 1000;

export class DiceError extends Error {}

export function parseDice(input: string): Term[] {
  // Spaces are fine around + and -, but not inside a term ("2d6 3" must not become "2d63").
  const src = input.toLowerCase().trim().replace(/\s*([+-])\s*/g, '$1');
  if (!src) throw new DiceError('Type a roll, for example 1d20+5.');
  if (/\s/.test(src)) throw new DiceError(`Can't read "${input.trim()}". Put + or - between terms, like 2d6 + 3.`);
  const terms: Term[] = [];
  const re = /([+-]?)(?:(\d*)d(\d+|%)(?:(kh|kl|k)(\d+))?|(\d+))/y;
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m || m[0] === '' || (terms.length > 0 && !m[1])) {
      throw new DiceError(`Can't read "${input.trim()}" near "${src.slice(i, i + 6)}". Use notation like 2d6+3.`);
    }
    const sign = m[1] === '-' ? -1 : 1;
    if (m[6] !== undefined) {
      terms.push({ kind: 'mod', sign, value: parseInt(m[6], 10) });
    } else {
      const count = m[2] ? parseInt(m[2], 10) : 1;
      const sides = m[3] === '%' ? 100 : parseInt(m[3], 10);
      if (count < 1 || count > MAX_DICE) throw new DiceError(`Roll between 1 and ${MAX_DICE} dice at a time.`);
      if (sides < 2 || sides > MAX_SIDES) throw new DiceError(`Dice need between 2 and ${MAX_SIDES} sides.`);
      const term: DiceTerm = { kind: 'dice', sign, count, sides };
      if (m[4]) {
        const n = parseInt(m[5], 10);
        if (n < 1 || n > count) throw new DiceError(`Can't keep ${n} of ${count} dice.`);
        term.keep = { mode: m[4] === 'kl' ? 'low' : 'high', n };
      }
      terms.push(term);
    }
    i = re.lastIndex;
  }
  return terms;
}

export function formatDice(terms: Term[]): string {
  return terms
    .map((t, i) => {
      const op = t.sign < 0 ? (i === 0 ? '-' : ' - ') : i === 0 ? '' : ' + ';
      if (t.kind === 'mod') return `${op}${t.value}`;
      const keep = t.keep ? `${t.keep.mode === 'high' ? 'kh' : 'kl'}${t.keep.n}` : '';
      return `${op}${t.count}d${t.sides}${keep}`;
    })
    .join('');
}

export type Advantage = 'normal' | 'advantage' | 'disadvantage';

/** Turn the first plain 1d20 into 2d20kh1 (advantage) or 2d20kl1 (disadvantage). */
export function applyAdvantage(terms: Term[], adv: Advantage): { terms: Term[]; applied: boolean } {
  if (adv === 'normal') return { terms, applied: false };
  const i = terms.findIndex((t) => t.kind === 'dice' && t.sides === 20 && t.count === 1 && !t.keep);
  if (i < 0) return { terms, applied: false };
  const next = [...terms];
  next[i] = { ...(terms[i] as DiceTerm), count: 2, keep: { mode: adv === 'advantage' ? 'high' : 'low', n: 1 } };
  return { terms: next, applied: true };
}

/** Uniform integer in [1, sides] from a crypto source, without modulo bias. */
export function cryptoDie(sides: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  let x: number;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return (x % sides) + 1;
}

export function rollTerms(terms: Term[], die: (sides: number) => number = cryptoDie): RollResult {
  const rolled: RolledTerm[] = terms.map((t) => {
    if (t.kind === 'mod') return { ...t, subtotal: t.sign * t.value };
    const values = Array.from({ length: t.count }, () => die(t.sides));
    const keptIdx = new Set<number>();
    if (t.keep) {
      const order = values.map((v, i) => [v, i] as const).sort((a, b) => (t.keep!.mode === 'high' ? b[0] - a[0] : a[0] - b[0]) || a[1] - b[1]);
      order.slice(0, t.keep.n).forEach(([, i]) => keptIdx.add(i));
    } else values.forEach((_, i) => keptIdx.add(i));
    const rolls = values.map((value, i) => ({ value, kept: keptIdx.has(i) }));
    const sum = rolls.filter((r) => r.kept).reduce((s, r) => s + r.value, 0);
    return { ...t, rolls, subtotal: t.sign * sum };
  });
  const total = rolled.reduce((s, t) => s + t.subtotal, 0);
  const d20s = rolled.filter((t): t is Extract<RolledTerm, { kind: 'dice' }> => t.kind === 'dice' && t.sides === 20);
  let natural: 20 | 1 | undefined;
  if (d20s.length === 1) {
    const kept = d20s[0].rolls.filter((r) => r.kept);
    if (kept.length === 1 && (kept[0].value === 20 || kept[0].value === 1)) natural = kept[0].value as 20 | 1;
  }
  return { formula: formatDice(terms), terms: rolled, total, natural };
}

/** Add one die of `sides` to a formula: "1d20+5" + d6 -> "1d20+1d6+5"; "2d6" + d6 -> "3d6". */
export function addDie(formula: string, sides: number): string {
  let terms: Term[];
  try {
    terms = formula.trim() ? parseDice(formula) : [];
  } catch {
    return `${formula.trim()}+1d${sides}`;
  }
  const i = terms.findIndex((t) => t.kind === 'dice' && t.sides === sides && !t.keep && t.sign > 0);
  if (i >= 0) {
    const t = terms[i] as DiceTerm;
    terms[i] = { ...t, count: Math.min(MAX_DICE, t.count + 1) };
  } else {
    const firstMod = terms.findIndex((t) => t.kind === 'mod');
    const term: DiceTerm = { kind: 'dice', sign: 1, count: 1, sides };
    if (firstMod < 0) terms.push(term);
    else terms.splice(firstMod, 0, term);
  }
  return formatDice(terms);
}

/** Change the constant modifier by `delta`, keeping it as one trailing term. */
export function shiftModifier(formula: string, delta: number): string {
  let terms: Term[];
  try {
    terms = formula.trim() ? parseDice(formula) : [];
  } catch {
    return formula;
  }
  const mod = terms.filter((t): t is ModTerm => t.kind === 'mod').reduce((s, t) => s + t.sign * t.value, 0) + delta;
  const dice: Term[] = terms.filter((t) => t.kind === 'dice');
  if (mod !== 0) dice.push({ kind: 'mod', sign: mod < 0 ? -1 : 1, value: Math.abs(mod) });
  return formatDice(dice);
}

/** Dice picked for a pool roll: sides → how many. */
export type DicePool = Record<number, number>;

/** Pool order on screen and in formulas. */
export const POOL_SIDES = [4, 6, 8, 10, 12, 20, 100];

/** Add one die to a pool (at most MAX_DICE of a kind). */
export function addToPool(pool: DicePool, sides: number): DicePool {
  return { ...pool, [sides]: Math.min(MAX_DICE, (pool[sides] ?? 0) + 1) };
}

/** Take one die of a kind out of a pool, or all of that kind. */
export function removeDie(pool: DicePool, sides: number, all = false): DicePool {
  const next = { ...pool };
  const n = all ? 0 : (next[sides] ?? 0) - 1;
  if (n > 0) next[sides] = n;
  else delete next[sides];
  return next;
}

/** Number of dice in a pool. */
export const poolSize = (pool: DicePool) => Object.values(pool).reduce((s, n) => s + n, 0);

/** A pool plus a modifier as dice notation, e.g. "2d6+1d4+5" (empty pool → ""). */
export function poolFormula(pool: DicePool, mod = 0): string {
  const terms: Term[] = POOL_SIDES.filter((s) => pool[s]).map((s) => ({ kind: 'dice', sign: 1, count: pool[s], sides: s }));
  if (!terms.length) return '';
  if (mod) terms.push({ kind: 'mod', sign: mod < 0 ? -1 : 1, value: Math.abs(mod) });
  return formatDice(terms);
}
