import { describe, expect, it } from 'vitest';
import { assignToken, assignedTokens, dragTokenTo, mainToken, moveBlockReason, nextTurnReach, unassignToken } from './playerMoves';
import { newToken } from './scenario';
import { ownPlayerReach } from './playerView';
import { DEFAULT_GRID, type Scenario, type Token } from '../types';

const tok = (id: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  ...newToken({ name: id, color: '#2f6fed', size: 1, x, y }),
  id,
  speed: 30,
  ...extra,
});
const base = (p: Partial<Scenario> = {}): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [tok('thalia', 2, 2), tok('bram', 5, 5)], templates: [], rulerRule: '5-5-5', diagonalLimit: null, ...p,
});
const bounds = { x0: 0, y0: 0, x1: 20, y1: 20 };

describe('remote players moving their own token', () => {
  it('assigns tokens by player name: adding keeps the others, each token has one player', () => {
    const ids = (s: Scenario, n: string) => assignedTokens(s, n).map((t) => t.id);
    let s = assignToken(base({ tokens: [tok('thalia', 2, 2), tok('bram', 5, 5), tok('wolf', 3, 2, { party: false, color: '#16a34a' })] }), '  Ana ', 'thalia');
    s = assignToken(s, 'ana', 'wolf');
    expect(ids(s, 'ANA')).toEqual(['thalia', 'wolf']);
    expect(mainToken(assignedTokens(s, 'Ana'))?.id).toBe('thalia');
    s = assignToken(s, 'Bo', 'thalia'); // the token moves to Bo
    expect(ids(s, 'Ana')).toEqual(['wolf']);
    expect(ids(s, 'BO')).toEqual(['thalia']);
    s = unassignToken(s, 'Bo', 'thalia');
    expect(ids(s, 'Bo')).toEqual([]);
    // Older saves hold one id per player.
    const old = { ...base(), players: { followDm: true, shareRuler: true, shareTrails: true, assign: { ana: 'bram' } } };
    expect(ids(old, 'Ana')).toEqual(['bram']);
  });

  it('moves a token that is not in the turn order on the turn of another of the player\'s tokens', () => {
    let s = base({ tokens: [tok('thalia', 2, 2), tok('bram', 5, 5), tok('wolf', 3, 2, { party: false })] });
    s = assignToken(assignToken(s, 'Ana', 'thalia'), 'Ana', 'wolf');
    s = { ...s, combat: { round: 1, turn: 'thalia', order: [{ tokenId: 'thalia', value: 12 }, { tokenId: 'bram', value: 15 }] } };
    expect(moveBlockReason(s, 'Ana', 'wolf')).toBeNull();
    s = { ...s, combat: { ...s.combat!, turn: 'bram' } };
    expect(moveBlockReason(s, 'Ana', 'wolf')).toBe('Wait for your turn.');
    // A token in the order still waits for its own turn.
    s = assignToken(s, 'Ana', 'bram');
    s = { ...s, combat: { ...s.combat!, turn: 'thalia' } };
    expect(moveBlockReason(s, 'Ana', 'bram')).toBe('Wait for your turn.');
  });

  it('lets a player move only their own token, and only on their turn in combat', () => {
    let s = assignToken(base(), 'Ana', 'thalia');
    expect(moveBlockReason(s, 'Ana', 'thalia')).toBeNull();
    expect(moveBlockReason(s, 'Ana', 'bram')).toMatch(/your token/);
    expect(moveBlockReason(s, 'Bo', 'thalia')).toMatch(/your token/);
    s = { ...s, combat: { round: 1, turn: 'bram', order: [{ tokenId: 'thalia', value: 12 }, { tokenId: 'bram', value: 15 }] } };
    expect(moveBlockReason(s, 'Ana', 'thalia')).toBe('Wait for your turn.');
    s = { ...s, combat: { ...s.combat!, turn: 'thalia' } };
    expect(moveBlockReason(s, 'Ana', 'thalia')).toBeNull();
    s = { ...s, players: { ...s.players!, playersMove: false } };
    expect(moveBlockReason(s, 'Ana', 'thalia')).toMatch(/paused/);
  });

  it('moves with the DM-drag rules: a wall stops the token', () => {
    // A wall along x = 4 between rows 0 and 10.
    const s = base({ walls: [{ id: 'w', a: { x: 4, y: 0 }, b: { x: 4, y: 10 } }] });
    const next = dragTokenTo(s, 'thalia', 7, 2);
    const t = next.tokens.find((o) => o.id === 'thalia')!;
    expect(t.x).toBe(3);
    expect(t.trail.length).toBeGreaterThan(1);
    expect(dragTokenTo(s, 'thalia', 2, 2)).toBe(s); // no change, same object
  });

  it('shows a full turn of movement off-turn, fainter, from where the token stands', () => {
    const s = base({ tokens: [tok('thalia', 2, 2, { trail: [{ x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }] }), tok('bram', 9, 9)] });
    const r = nextTurnReach(s, s.tokens[0], bounds)!;
    expect(r.faint).toBe(true);
    expect(r.movedFt).toBe(0);
    expect(r.speedFt).toBe(30);
    expect(r.cells).toContain('8,2'); // 30 ft = 6 squares away, ignoring the 10 ft already walked
    expect(r.cells).not.toContain('9,2');
    expect(nextTurnReach(s, { ...s.tokens[0], speed: undefined }, bounds)).toBeNull();
    // Players only get it over squares they've seen, and not when their token is hidden from them.
    const fogged = { ...s, fog: { enabled: true, revealed: ['2,2', '3,2'] } };
    expect(ownPlayerReach(fogged, r, null, null)?.cells.sort()).toEqual(['2,2', '3,2']);
    const hidden = { ...s, tokens: [{ ...s.tokens[0], hidden: true }, s.tokens[1]] };
    expect(ownPlayerReach(hidden, r, null, null)).toBeNull();
  });
});

describe('remote players rolling', () => {
  it('fills a player\'s empty initiative from their roll and sorts, but never overwrites one', async () => {
    const { playerInitiative, rollInitiative } = await import('./initiative');
    const r = rollInitiative(3, () => 14);
    expect(r.total).toBe(17);
    expect(r.text).toContain('14 + 3 = 17');
    let s = base({ combat: { round: 1, turn: null, order: [{ tokenId: 'bram', value: 12 }, { tokenId: 'thalia', value: null }] } });
    s = playerInitiative(s, 'thalia', 17, r.text);
    expect(s.combat!.order.map((e) => [e.tokenId, e.value])).toEqual([['thalia', 17], ['bram', 12]]);
    expect(playerInitiative(s, 'thalia', 3, 'x')).toBe(s); // already set (by the roll or the DM)
    expect(playerInitiative(s, 'nobody', 3, 'x')).toBe(s);
  });

  it('names a player\'s roll after their token, or the player when they have none', async () => {
    const { toPlayerRoll } = await import('./playerView');
    const result = { total: 9, terms: [{ kind: 'dice' as const, sides: 20, count: 1, rolls: [{ value: 9, kept: true }] }] } as unknown as import('./dice').RollResult;
    const s = base();
    expect(toPlayerRoll({ id: 1, result, by: 'Ana', tokenId: 'thalia' }, s.tokens).who).toBe('thalia');
    expect(toPlayerRoll({ id: 1, result, by: 'Ana' }, s.tokens).who).toBe('Ana');
    expect(toPlayerRoll({ id: 1, result }, s.tokens).who).toBe('DM');
  });
});
