import { describe, expect, it } from 'vitest';
import { DEFAULT_GRID, type Scenario, type Token } from '../types';
import { newToken } from './scenario';
import { exploreFogBy, eyeTokens, privateViewsOn, tokenSight, viewerFor } from './privateView';
import { toPlayerScene, tokensPlayersSee } from './playerView';
import { squareRuler } from './rulerLabel';

const B = { x0: 0, y0: 0, x1: 19, y1: 9 };
const tok = (name: string, x: number, y: number, p: Partial<Token> = {}): Token => ({
  ...newToken({ name, color: '#2f6fed', size: 1, x, y }),
  id: name,
  ...p,
});
// Two rooms split by a wall at x = 10: Ana in the left room, Bo in the right, a goblin with each.
const base = (p: Partial<Scenario> = {}): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, templates: [], rulerRule: '5-5-5', diagonalLimit: 1,
  tokens: [
    tok('Ana', 2, 5, { party: true, vision: { on: true, rangeFt: null } }),
    tok('Bo', 15, 5, { party: true, vision: { on: true, rangeFt: null } }),
    tok('GobL', 5, 5, { color: '#dc2626', party: false }),
    tok('GobR', 17, 5, { color: '#dc2626', party: false }),
  ],
  walls: [{ id: 'w', a: { x: 10, y: 0 }, b: { x: 10, y: 10 } }],
  fog: { enabled: true, vision: true, revealed: [] },
  ...p,
});
const viewerOf = (s: Scenario, id: string | null, more: string[] = [], selected: string | null = null) => {
  const mine = [id, ...more].filter((x): x is string => !!x).map((x) => s.tokens.find((t) => t.id === x)!);
  const eyes = eyeTokens(mine, selected);
  return viewerFor(s, mine, eyes, new Map(eyes.map((t) => [t.id, tokenSight(s, t, B, null)])));
};
const names = (s: Scenario, id: string | null) =>
  toPlayerScene(s, { ruler: null, camera: null, viewer: viewerOf(s, id) }).tokens.map((t) => t.id).sort();

describe('private views', () => {
  it('are on in remote play with token vision, unless the DM turns them off', () => {
    expect(privateViewsOn(base(), true)).toBe(true);
    expect(privateViewsOn(base(), false)).toBe(false);
    expect(privateViewsOn(base({ fog: { enabled: true, revealed: [] } }), true)).toBe(false);
    expect(privateViewsOn(base({ players: { followDm: true, shareRuler: true, shareTrails: true, privateView: false } }), true)).toBe(false);
  });

  it('show each player only what their own token sees', () => {
    const s = base();
    expect(names(s, 'Ana')).toEqual(['Ana', 'GobL']);
    expect(names(s, 'Bo')).toEqual(['Bo', 'GobR']);
    const ana = toPlayerScene(s, { ruler: null, camera: null, viewer: viewerOf(s, 'Ana') });
    expect(ana.fog.revealed).toContain('3,5');
    expect(ana.fog.revealed).not.toContain('15,5');
    // The party's shared view shows everything both see.
    expect(toPlayerScene(s, { ruler: null, camera: null, visible: tokenSight(s, s.tokens[0], B, null).visible }).tokens.length).toBeGreaterThan(2);
  });

  it('can always show the other party members', () => {
    const s = base({ players: { followDm: true, shareRuler: true, shareTrails: true, showAllies: true } });
    expect(names(s, 'Ana')).toEqual(['Ana', 'Bo', 'GobL']);
  });

  it('remember only what that character has seen', () => {
    let s = base();
    const fog = exploreFogBy(s.fog!, new Map([['Ana', tokenSight(s, s.tokens[0], B, null).visible]]));
    expect(exploreFogBy(fog, new Map([['Ana', tokenSight(s, s.tokens[0], B, null).visible]]))).toBe(fog);
    s = { ...s, fog };
    // Ana walks into Bo's room: the left room stays in her memory, not in Bo's.
    const moved = { ...s, tokens: s.tokens.map((t) => (t.id === 'Ana' ? { ...t, x: 14 } : t)) };
    const anaScene = toPlayerScene(moved, { ruler: null, camera: null, viewer: viewerOf(moved, 'Ana') });
    const boScene = toPlayerScene(moved, { ruler: null, camera: null, viewer: viewerOf(moved, 'Bo') });
    expect(anaScene.fog.explored).toContain('3,5');
    expect(boScene.fog.explored).not.toContain('3,5');
    // Their memories are never sent.
    expect('exploredBy' in anaScene.fog).toBe(false);
  });

  it('give a player without a token only what the DM revealed by hand', () => {
    const s = base({ fog: { enabled: true, vision: true, revealed: ['5,5'] } });
    const sc = toPlayerScene(s, { ruler: null, camera: null, viewer: viewerOf(s, null) });
    expect(sc.tokens.map((t) => t.id)).toEqual(['GobL']);
    expect(sc.fog.revealed).toEqual(['5,5']);
  });

  it('keep the turn order\'s unknown creatures per player', () => {
    const s = base({ combat: { round: 1, turn: 'GobR', order: ['Ana', 'Bo', 'GobL', 'GobR'].map((id) => ({ tokenId: id, value: 10 })) } as Scenario['combat'] });
    const ana = toPlayerScene(s, { ruler: null, camera: null, viewer: viewerOf(s, 'Ana') });
    expect(ana.initiative!.entries.map((e) => e.name)).toEqual(['Ana', 'Bo', 'GobL', '???']);
    expect(ana.initiative!.active).toBeNull();
  });

  it('see from a token even when "Has vision" is off, but not from a hidden one', () => {
    const s = base({ tokens: [tok('Cy', 2, 5), tok('GobL', 5, 5)] });
    expect(names(s, 'Cy')).toEqual(['Cy', 'GobL']);
    const hidden = { ...s, tokens: [tok('Cy', 2, 5, { hidden: true }), tok('GobL', 5, 5)] };
    expect(tokensPlayersSee(hidden, null, null, viewerOf(hidden, 'Cy'))).toEqual([]);
  });

  it('add what a companion sees, but only the selected one of two player characters', () => {
    // A wolf (not a player character) in Bo's room, owned by Ana.
    const s = base({ tokens: [...base().tokens, tok('Wolf', 13, 5, { party: false, color: '#16a34a' })] });
    const sc = (v: ReturnType<typeof viewerOf>) => toPlayerScene(s, { ruler: null, camera: null, viewer: v }).tokens.map((t) => t.id).sort();
    expect(sc(viewerOf(s, 'Ana', ['Wolf']))).toEqual(['Ana', 'Bo', 'GobL', 'GobR', 'Wolf']);
    // Ana also plays Bo: she sees through the one she has selected.
    expect(sc(viewerOf(s, 'Ana', ['Bo'], 'Ana'))).toEqual(['Ana', 'Bo', 'GobL']);
    expect(sc(viewerOf(s, 'Ana', ['Bo'], 'Bo'))).toEqual(['Ana', 'Bo', 'GobR', 'Wolf']);
    // Memories of all her eyes are combined.
    const fog = exploreFogBy(s.fog!, new Map([['Wolf', new Set(['16,1'])], ['Ana', new Set(['1,1'])]]));
    expect(viewerOf({ ...s, fog }, 'Ana', ['Wolf']).explored.sort()).toEqual(['16,1', '1,1'].sort());
  });
});

describe('square ruler label', () => {
  it('leaves plain ground to the renderer, and counts climbing and difficult terrain', () => {
    const w = { templates: [], rulerRule: '5-5-5' as const, diagonalLimit: 1 };
    const r = { a: { x: 0, y: 0 }, b: { x: 3, y: 0 } };
    expect(squareRuler(r, w)).toBe(r);
    expect(squareRuler(r, { ...w, elevation: { '3,0': 10 } }).label).toBe('30 ft (↑10 ft)');
    expect(squareRuler(r, { ...w, elevation: { '3,0': 10 }, climbCost: false }).label).toBe('20 ft (↑10 ft)');
  });
});
