import { describe, expect, it } from 'vitest';
import {
  addCombatant, endCombat, moveCombatant, nextTurn, prevTurn, removeCombatant, rollMonsters, setValue, sortOrder, startCombat,
} from './initiative';
import { newToken } from './scenario';
import { toPlayerScene } from './playerView';
import { DEFAULT_GRID, type Scenario, type Token } from '../types';

const tok = (name: string, color: string, extra: Partial<Token> = {}): Token => ({ ...newToken({ name, color, size: 1, x: 0, y: 0 }), id: name, ...extra });
const base = (tokens: Token[]): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens, templates: [], rulerRule: '5-5-5', diagonalLimit: 1,
});
const seq = (...v: number[]) => { let i = 0; return () => v[i++]; };
const names = (s: Scenario) => s.combat!.order.map((e) => e.tokenId);

describe('initiative', () => {
  const fighter = tok('Fighter', '#2f6fed', { initBonus: 1 });
  const rogue = tok('Rogue', '#2f6fed', { initBonus: 4 });
  const goblin = tok('Goblin', '#d93a3a', { initBonus: 2 });
  const ogre = tok('Ogre', '#d93a3a', { initBonus: -1 });

  it('starts with everyone and no turn, forgetting discovered creatures', () => {
    expect(startCombat(base([{ ...goblin, discovered: true }])).tokens[0].discovered).toBeUndefined();
    const s = startCombat(base([fighter, goblin]));
    expect(s.combat).toEqual({ round: 1, turn: null, order: [{ tokenId: 'Fighter', value: null }, { tokenId: 'Goblin', value: null }] });
    expect(endCombat(s).combat).toBeUndefined();
  });

  it('rolls only for monsters without a value, then sorts', () => {
    let s = startCombat(base([fighter, rogue, goblin, ogre]));
    s = setValue(s, 'Fighter', 12);
    s = rollMonsters(s, seq(15, 3)); // goblin 15+2=17, ogre 3-1=2
    const v = Object.fromEntries(s.combat!.order.map((e) => [e.tokenId, e.value]));
    expect(v).toEqual({ Goblin: 17, Fighter: 12, Ogre: 2, Rogue: null });
    expect(names(s)).toEqual(['Goblin', 'Fighter', 'Ogre', 'Rogue']);
    expect(s.combat!.order[0].roll).toBe('1d20 + 2: 15 + 2 = 17');
    // A second roll leaves rolled monsters alone.
    expect(rollMonsters(s, seq(1, 1)).combat!.order.find((e) => e.tokenId === 'Goblin')!.value).toBe(17);
  });

  it('uses the Party member setting, falling back to the Party colour for older tokens', async () => {
    const { isParty } = await import('./initiative');
    expect(isParty(fighter)).toBe(true); // older token: blue, no setting
    expect(isParty({ ...fighter, party: false })).toBe(false);
    expect(isParty({ ...goblin, party: true })).toBe(true);
    // A purple player character isn't rolled for; a blue monster marked non-party is.
    let s = startCombat(base([{ ...goblin, color: '#8e4fd6', party: true }, { ...ogre, color: '#2f6fed', party: false }]));
    s = rollMonsters(s, seq(10));
    expect(Object.fromEntries(s.combat!.order.map((e) => [e.tokenId, e.value]))).toEqual({ Ogre: 9, Goblin: null });
  });

  it('breaks ties by bonus, then keeps the manual order', () => {
    const order = [{ tokenId: 'Fighter', value: 15 }, { tokenId: 'Rogue', value: 15 }, { tokenId: 'Goblin', value: 15 }];
    expect(sortOrder(order, [fighter, rogue, goblin]).map((e) => e.tokenId)).toEqual(['Rogue', 'Goblin', 'Fighter']);
    const same = [{ tokenId: 'A', value: 10 }, { tokenId: 'B', value: 10 }];
    expect(sortOrder(same, []).map((e) => e.tokenId)).toEqual(['A', 'B']);
  });

  it('advances turns, wraps into a new round and steps back', () => {
    let s = startCombat(base([fighter, goblin, ogre]));
    s = nextTurn(s);
    expect([s.combat!.turn, s.combat!.round]).toEqual(['Fighter', 1]);
    s = nextTurn(nextTurn(s));
    expect([s.combat!.turn, s.combat!.round]).toEqual(['Ogre', 1]);
    s = nextTurn(s);
    expect([s.combat!.turn, s.combat!.round]).toEqual(['Fighter', 2]);
    s = prevTurn(s);
    expect([s.combat!.turn, s.combat!.round]).toEqual(['Ogre', 1]);
    s = prevTurn(prevTurn(prevTurn(s)));
    expect([s.combat!.turn, s.combat!.round]).toEqual(['Fighter', 1]); // can't go before the first turn
  });

  it('skips creatures removed from the map and reorders', () => {
    let s = nextTurn(startCombat(base([fighter, goblin, ogre])));
    s = { ...s, tokens: s.tokens.filter((t) => t.id !== 'Goblin') };
    s = nextTurn(s);
    expect(s.combat!.turn).toBe('Ogre');
    s = moveCombatant(s, 'Ogre', -1);
    expect(names(s)).toEqual(['Ogre', 'Fighter']);
    s = removeCombatant(s, 'Ogre');
    expect(s.combat!.turn).toBe('Fighter');
    expect(names(addCombatant(s, 'Fighter'))).toEqual(['Fighter']);
  });

  it('resets every trail when a new round starts', () => {
    const walked = (t: Token, x: number): Token => ({ ...t, x, start: { x: 0, y: 0 }, trail: [{ x: 0, y: 0 }, { x, y: 0 }] });
    let s = startCombat(base([fighter, goblin]));
    s = nextTurn(nextTurn(s)); // Fighter, then Goblin (round 1)
    s = { ...s, tokens: [walked(s.tokens[0], 1), walked(s.tokens[1], 1)] };
    s = nextTurn(s); // wraps to round 2, Fighter's turn
    expect(s.combat!.round).toBe(2);
    expect(s.tokens.map((t) => t.trail)).toEqual([[{ x: 1, y: 0 }], [{ x: 1, y: 0 }]]);
    // A turn change within a round only resets the creature whose turn starts.
    s = { ...s, tokens: [walked(s.tokens[0], 2), s.tokens[1]] };
    s = nextTurn(s); // Goblin
    expect(s.tokens[0].trail).toHaveLength(2);
  });

  it("resets a creature's trail and counts down its conditions at the start of its turn", () => {
    const moved = { ...goblin, x: 3, trail: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], start: { x: 0, y: 0 },
      conditions: [{ id: 'poisoned', rounds: 1 }, { id: 'prone' }, { id: 'stunned', rounds: 2 }] };
    let s = startCombat(base([fighter, moved]));
    s = nextTurn(s); // fighter
    expect(s.tokens[1].trail).toHaveLength(4);
    s = nextTurn(s); // goblin
    const g = s.tokens[1];
    expect(g.trail).toEqual([{ x: 3, y: 0 }]);
    expect(g.conditions).toEqual([{ id: 'prone' }, { id: 'stunned', rounds: 1 }]);
  });
});

describe('initiative on the players screen', () => {
  const hero = { ...tok('Hero', '#2f6fed'), x: 0, y: 0 };
  const spy = { ...tok('Spy', '#d93a3a'), hidden: true };
  const lurker = { ...tok('Lurker', '#d93a3a'), x: 5, y: 5 };
  const fogged = (s: Scenario): Scenario => ({ ...s, fog: { enabled: true, revealed: ['0,0'] } });

  it('leaves out hidden creatures, shows undiscovered ones as ??? and hides numbers', () => {
    let s = fogged(startCombat(base([hero, spy, lurker])));
    s = setValue(s, 'Spy', 19);
    s = nextTurn(s); // Hero's turn
    const p = toPlayerScene(s, { ruler: null, camera: null });
    expect(p.initiative).toEqual({
      round: 1,
      active: 'Hero',
      entries: [{ id: 'Hero', name: 'Hero', color: '#2f6fed', active: true }, { name: '???', color: '#3a3f4b', active: false }],
    });
    const json = JSON.stringify(p);
    expect(json).not.toContain('Spy');
    expect(json).not.toContain('Lurker');
    expect(json).not.toContain('19');
  });

  it('shows an unseen acting creature as ???', () => {
    let s = fogged(startCombat(base([hero, lurker])));
    s = nextTurn(nextTurn(s)); // Lurker's turn, under fog
    const p = toPlayerScene(s, { ruler: null, camera: null });
    expect(p.initiative!.entries.map((e) => [e.name, e.active])).toEqual([['Hero', false], ['???', true]]);
    expect(p.initiative!.active).toBeNull();
    expect(JSON.stringify(p)).not.toContain('Lurker');
  });

  it('always names party members, even under fog and never seen', () => {
    const s = { ...startCombat(base([{ ...hero, x: 9, y: 9 }, lurker])), fog: { enabled: true, revealed: [] } };
    expect(toPlayerScene(s, { ruler: null, camera: null }).initiative!.entries.map((e) => e.name)).toEqual(['Hero', '???']);
  });

  it('keeps discovered creatures by name when they go out of sight', () => {
    const known = { ...lurker, discovered: true, playerName: 'Shadowy figure', conditions: [{ id: 'poisoned' }], secretConditions: true };
    let s = fogged(startCombat(base([hero, { ...known, discovered: undefined }])));
    // Seen by the players during this combat:
    s = { ...s, tokens: s.tokens.map((t) => (t.id === 'Lurker' ? { ...t, discovered: true } : t)) };
    s = nextTurn(nextTurn(s)); // Lurker's turn, still under fog
    const p = toPlayerScene(s, { ruler: null, camera: null });
    expect(p.initiative!.entries.map((e) => [e.name, e.active])).toEqual([['Hero', false], ['Shadowy figure', true]]);
    expect(p.initiative!.active).toBeNull(); // not on the map, so no ring
    expect(p.tokens.map((t) => t.id)).toEqual(['Hero']); // and still not drawn
    // Test ids equal names, so check the real name isn't shown (real tokens have random ids).
    expect(p.initiative!.entries.some((e) => e.name === 'Lurker')).toBe(false);
    // A discovered creature the DM hides again leaves the strip.
    const hidden = { ...s, tokens: s.tokens.map((t) => (t.id === 'Lurker' ? { ...t, hidden: true } : t)) };
    expect(toPlayerScene(hidden, { ruler: null, camera: null }).initiative!.entries.map((e) => e.name)).toEqual(['Hero']);
  });

  it('sends no strip without a combat', () => {
    expect(toPlayerScene(base([hero]), { ruler: null, camera: null }).initiative).toBeUndefined();
  });
});

describe('skipping creatures hidden from players', () => {
  const a = tok('A', '#2f6fed');
  const h = { ...tok('Hidden', '#d93a3a'), hidden: true };
  const c = tok('C', '#d93a3a');
  it('keeps their place but skips their turns until visible', async () => {
    const { skipHidden } = await import('./initiative');
    let s = startCombat(base([a, h, c]));
    s = nextTurn(s, skipHidden);
    expect(s.combat!.turn).toBe('A');
    s = nextTurn(s, skipHidden);
    expect(s.combat!.turn).toBe('C');
    s = nextTurn(s, skipHidden);
    expect([s.combat!.turn, s.combat!.round]).toEqual(['A', 2]);
    expect(s.combat!.order.map((e) => e.tokenId)).toEqual(['A', 'Hidden', 'C']);
    // Back from A in round 2 skips the hidden one too.
    expect(prevTurn(s, skipHidden).combat!.turn).toBe('C');
    // Made visible: it gets its turn.
    s = { ...s, tokens: s.tokens.map((t) => (t.id === 'Hidden' ? { ...t, hidden: false } : t)) };
    expect(nextTurn(s, skipHidden).combat!.turn).toBe('Hidden');
    // Without the rule (one-screen mode) nobody is skipped.
    expect(nextTurn(nextTurn(startCombat(base([a, h, c])))).combat!.turn).toBe('Hidden');
  });
  it('does nothing when everyone is skipped', async () => {
    const { skipHidden } = await import('./initiative');
    const s = startCombat(base([h]));
    expect(nextTurn(s, skipHidden)).toBe(s);
  });
});
