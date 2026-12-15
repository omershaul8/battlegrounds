import { describe, expect, it } from 'vitest';
import { DEFAULT_GRID, type Scenario, type Token } from '../types';
import { newToken } from './scenario';
import { assignToken } from './playerMoves';
import { applyPlayerEdit, cardToken } from './playerCard';

const tok = (name: string, p: Partial<Token> = {}): Token => ({ ...newToken({ name, color: '#2f6fed', size: 1, x: 2, y: 2 }), id: name, ...p });
const base = (p: Partial<Scenario> = {}): Scenario =>
  assignToken({ name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, templates: [], rulerRule: '5-5-5', diagonalLimit: 1,
    tokens: [tok('Thalia', { party: true, speed: 30 }), tok('Goblin', { color: '#dc2626' })], ...p }, 'Ana', 'Thalia');
const thalia = (s: Scenario) => s.tokens.find((t) => t.id === 'Thalia')!;

describe("player's token card", () => {
  it('leaves out what only the DM may see', () => {
    const c = cardToken(tok('X', { hidden: true, playerName: 'Y', discovered: true, conditions: [{ id: 'poisoned' }] }));
    expect(c.hidden).toBeUndefined();
    expect(c.playerName).toBeUndefined();
    expect(c.discovered).toBeUndefined();
    expect(c.conditions).toEqual([{ id: 'poisoned' }]);
    expect(cardToken(tok('X', { secretConditions: true, conditions: [{ id: 'poisoned' }] })).conditions).toBeUndefined();
  });

  it('applies what the card changes, to their own token only', () => {
    let s = base();
    s = applyPlayerEdit(s, 'ana', 'Thalia', { name: 'Thalia the Bold', speed: 35, conditions: [{ id: 'concentrating' }], senses: { darkvision: 60 } });
    expect(thalia(s)).toMatchObject({ name: 'Thalia the Bold', speed: 35, conditions: [{ id: 'concentrating' }], senses: { darkvision: 60 } });
    expect(applyPlayerEdit(s, 'Ana', 'Goblin', { name: 'mine' })).toBe(s);
    expect(applyPlayerEdit(s, 'Bo', 'Thalia', { name: 'mine' })).toBe(s);
  });

  it('ignores DM-only and made-up fields and bad values', () => {
    const s = base();
    const out = applyPlayerEdit(s, 'Ana', 'Thalia', { hidden: true, x: 9, playerName: 'z', secretConditions: true, color: 'red', speed: -5, image: 'javascript:1' });
    expect(out).toBe(s);
  });

  it('keeps conditions the DM hides, and counts height as movement (only on their turn in combat)', () => {
    let s = base();
    s = { ...s, tokens: s.tokens.map((t) => (t.id === 'Thalia' ? { ...t, secretConditions: true, conditions: [{ id: 'cursed' }] } : t)) };
    expect(applyPlayerEdit(s, 'Ana', 'Thalia', { conditions: [] })).toBe(s);
    const up = applyPlayerEdit(s, 'Ana', 'Thalia', { elevation: 10 });
    expect(thalia(up).elevation).toBe(10);
    expect(thalia(up).trail.length).toBeGreaterThan(1);
    const fight = { ...s, combat: { round: 1, turn: 'Goblin', order: [{ tokenId: 'Goblin', value: 15 }, { tokenId: 'Thalia', value: 10 }] } } as Scenario;
    expect(applyPlayerEdit(fight, 'Ana', 'Thalia', { elevation: 10 })).toBe(fight);
  });

  it('sizes the token with its size category', () => {
    expect(thalia(applyPlayerEdit(base(), 'Ana', 'Thalia', { creatureSize: 'large' }))).toMatchObject({ creatureSize: 'large', size: 2 });
  });
});
