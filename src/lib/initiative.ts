import type { Combat, CombatEntry, Scenario, Token } from '../types';
import { cryptoDie, formatDice, parseDice, rollTerms, type RollResult } from './dice';
import { resetTrail } from './scenario';
import { tickAreas } from './areaEffects';

export const PARTY_COLOR = '#2f6fed';

/** Player characters: the token's Party member setting, or (older tokens without it) the Party colour. */
export const isParty = (t: Token) => t.party ?? t.color === PARTY_COLOR;

/** Entries whose token is still on the map. */
export function liveOrder(s: Scenario): CombatEntry[] {
  const ids = new Set(s.tokens.map((t) => t.id));
  return (s.combat?.order ?? []).filter((e) => ids.has(e.tokenId));
}

/**
 * A new combat: everyone joins the order, and players forget which creatures they had discovered,
 * so unknown monsters show as ??? again.
 */
export function startCombat(s: Scenario): Scenario {
  return {
    ...s,
    tokens: s.tokens.map(({ discovered: _d, ...t }) => t),
    combat: { round: 1, turn: null, order: s.tokens.map((t) => ({ tokenId: t.id, value: null })) },
  };
}

export function endCombat(s: Scenario): Scenario {
  const { combat: _c, ...rest } = s;
  return rest;
}

/** Highest first; ties by bonus, then the existing order; entries without a value go last. */
export function sortOrder(order: CombatEntry[], tokens: Token[]): CombatEntry[] {
  const bonus = new Map(tokens.map((t) => [t.id, t.initBonus ?? 0]));
  return order
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const av = a.e.value;
      const bv = b.e.value;
      if (av === null && bv === null) return a.i - b.i;
      if (av === null) return 1;
      if (bv === null) return -1;
      return bv - av || (bonus.get(b.e.tokenId) ?? 0) - (bonus.get(a.e.tokenId) ?? 0) || a.i - b.i;
    })
    .map((x) => x.e);
}

function withCombat(s: Scenario, fn: (c: Combat) => Combat): Scenario {
  return s.combat ? { ...s, combat: fn(s.combat) } : s;
}

export function sortCombat(s: Scenario): Scenario {
  return withCombat(s, (c) => ({ ...c, order: sortOrder(c.order, s.tokens) }));
}

/** Roll d20 + bonus for every non-party combatant that has no value yet, then sort. */
export function rollMonsters(s: Scenario, die: (sides: number) => number = cryptoDie): Scenario {
  const byId = new Map(s.tokens.map((t) => [t.id, t]));
  const rolled = withCombat(s, (c) => ({
    ...c,
    order: c.order.map((e) => {
      const t = byId.get(e.tokenId);
      if (!t || e.value !== null || isParty(t)) return e;
      const bonus = t.initBonus ?? 0;
      const terms = parseDice(bonus ? `1d20${bonus > 0 ? '+' : ''}${bonus}` : '1d20');
      const r = rollTerms(terms, die);
      const d20 = r.terms[0].kind === 'dice' ? r.terms[0].rolls[0].value : 0;
      return { ...e, value: r.total, roll: `${formatDice(terms)}: ${d20}${bonus ? (bonus > 0 ? ` + ${bonus}` : ` − ${-bonus}`) : ''} = ${r.total}` };
    }),
  }));
  return sortCombat(rolled);
}

/** d20 + bonus, as a remote player rolls initiative on their own screen. */
export function rollInitiative(bonus: number, die: (sides: number) => number = cryptoDie): { total: number; text: string; result: RollResult } {
  const terms = parseDice(bonus ? `1d20${bonus > 0 ? '+' : ''}${bonus}` : '1d20');
  const result = rollTerms(terms, die);
  const d20 = result.terms[0].kind === 'dice' ? result.terms[0].rolls[0].value : 0;
  const text = `${formatDice(terms)}: ${d20}${bonus ? (bonus > 0 ? ` + ${bonus}` : ` − ${-bonus}`) : ''} = ${result.total}`;
  return { total: result.total, text, result };
}

/** A remote player's initiative roll: fills their place if it's still empty (the DM may have typed one), then sorts. */
export function playerInitiative(s: Scenario, tokenId: string, total: number, text: string): Scenario {
  const e = s.combat?.order.find((x) => x.tokenId === tokenId);
  if (!e || e.value !== null || !Number.isFinite(total)) return s;
  const set = withCombat(s, (c) => ({ ...c, order: c.order.map((x) => (x.tokenId === tokenId ? { ...x, value: Math.round(total), roll: String(text).slice(0, 80) } : x)) }));
  return sortCombat(set);
}

export function setValue(s: Scenario, tokenId: string, value: number | null): Scenario {
  return withCombat(s, (c) => ({ ...c, order: c.order.map((e) => (e.tokenId === tokenId ? { ...e, value, roll: undefined } : e)) }));
}

export function addCombatant(s: Scenario, tokenId: string): Scenario {
  return withCombat(s, (c) => (c.order.some((e) => e.tokenId === tokenId) ? c : { ...c, order: [...c.order, { tokenId, value: null }] }));
}

export function removeCombatant(s: Scenario, tokenId: string): Scenario {
  return withCombat(s, (c) => {
    const order = c.order.filter((e) => e.tokenId !== tokenId);
    // If it was this creature's turn, the turn passes to whoever came next.
    let turn = c.turn;
    if (turn === tokenId) {
      const i = c.order.findIndex((e) => e.tokenId === tokenId);
      turn = order.length ? order[Math.min(i, order.length - 1)].tokenId : null;
    }
    return { ...c, order, turn };
  });
}

export function moveCombatant(s: Scenario, tokenId: string, dir: -1 | 1): Scenario {
  return withCombat(s, (c) => {
    const i = c.order.findIndex((e) => e.tokenId === tokenId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= c.order.length) return c;
    const order = [...c.order];
    [order[i], order[j]] = [order[j], order[i]];
    return { ...c, order };
  });
}

/** Start of a creature's turn: fresh movement trail, and timed conditions count down. */
function beginTurn(t: Token): Token {
  const next = resetTrail(t);
  if (!t.conditions?.some((k) => k.rounds !== undefined)) return next;
  const conditions = t.conditions
    .map((k) => (k.rounds === undefined ? k : { ...k, rounds: k.rounds - 1 }))
    .filter((k) => k.rounds === undefined || k.rounds > 0);
  return { ...next, conditions };
}

/** Creatures that keep their place in the order but don't get a turn (e.g. hidden from players). */
export type SkipTurn = (t: Token) => boolean;

/** In split screen, creatures hidden from players are skipped until they're made visible. */
export const skipHidden: SkipTurn = (t) => !!t.hidden;

/** Advance to the next creature that isn't skipped; wrapping around starts a new round. */
export function nextTurn(s: Scenario, skip?: SkipTurn): Scenario {
  if (!s.combat) return s;
  const order = liveOrder(s);
  const n = order.length;
  if (!n) return s;
  const byId = new Map(s.tokens.map((t) => [t.id, t]));
  const i = s.combat.turn ? order.findIndex((e) => e.tokenId === s.combat!.turn) : -1;
  for (let k = 1; k <= n; k++) {
    const j = i + k;
    const t = byId.get(order[j % n].tokenId)!;
    if (skip?.(t)) continue;
    const wrapped = !!s.combat.turn && j >= n;
    // Area durations: the current creature's turn ends, the round may end and a new one start,
    // then the next creature's turn starts.
    let out = s;
    if (s.combat.turn) out = tickAreas(out, s.combat.turn, 'end');
    if (wrapped) out = tickAreas(tickAreas(out, null, 'end'), null, 'start');
    out = tickAreas(out, t.id, 'start');
    // A new round starts everyone's movement afresh (like the New round button); the creature
    // whose turn it is also gets its turn start (trail reset and timed conditions).
    return {
      ...out,
      tokens: out.tokens.map((x) => (x.id === t.id ? beginTurn(x) : wrapped ? resetTrail(x) : x)),
      combat: { ...s.combat, order, turn: t.id, round: wrapped ? s.combat.round + 1 : s.combat.round },
    };
  }
  return s; // everyone is skipped
}

/** Step back one turn (a correction: trails and conditions are left as they are; use Undo to revert a turn). */
export function prevTurn(s: Scenario, skip?: SkipTurn): Scenario {
  if (!s.combat?.turn) return s;
  const order = liveOrder(s);
  const n = order.length;
  const i = order.findIndex((e) => e.tokenId === s.combat!.turn);
  if (i < 0) return s;
  const byId = new Map(s.tokens.map((t) => [t.id, t]));
  for (let k = 1; k < n; k++) {
    const j = i - k;
    if (j < 0 && s.combat.round <= 1) return s; // nothing before the first turn
    const t = byId.get(order[((j % n) + n) % n].tokenId)!;
    if (skip?.(t)) continue;
    return { ...s, combat: { ...s.combat, order, turn: t.id, round: j < 0 ? s.combat.round - 1 : s.combat.round } };
  }
  return s;
}
