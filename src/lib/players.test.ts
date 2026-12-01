import { describe, expect, it } from 'vitest';
import { cellsInRect, coverAll, mapCellBounds, paintFog, revealAll, tokenUnderFog } from './fog';
import { toPlayerScene } from './playerView';
import { newToken } from './scenario';
import { DEFAULT_GRID, type Scenario, type Template } from '../types';

const tpl = (p: Partial<Template> = {}): Template => ({ id: 't1', kind: 'circle', origin: { x: 0, y: 0 }, sizeFt: 10, angle: 0, color: '#f00', ...p });
const scenario = (p: Partial<Scenario> = {}): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [], templates: [], rulerRule: '5-5-5', diagonalLimit: 1, ...p,
});

describe('fog', () => {
  it('paints and covers squares', () => {
    let f = { enabled: true, revealed: [] as string[] };
    f = paintFog(f, cellsInRect({ x: 0, y: 0 }, { x: 1, y: 1 }), true);
    expect(f.revealed.sort()).toEqual(['0,0', '0,1', '1,0', '1,1']);
    expect(paintFog(f, [{ x: 0, y: 0 }], true)).toBe(f);
    f = paintFog(f, [{ x: 0, y: 0 }], false);
    expect(f.revealed).toHaveLength(3);
    expect(coverAll(f).revealed).toEqual([]);
  });

  it('knows which squares cover the map', () => {
    const g = { ...DEFAULT_GRID, cellSize: 50, offsetX: 20, offsetY: 0 };
    expect(mapCellBounds(200, 100, g)).toEqual({ x0: -1, y0: 0, x1: 3, y1: 1 });
    expect(revealAll({ enabled: true, revealed: [] }, 200, 100, g).revealed).toHaveLength(10);
  });

  it('hides a token only when all its squares are fogged', () => {
    const big = newToken({ name: 'Ogre', color: '#f00', size: 2, x: 0, y: 0 });
    expect(tokenUnderFog(big, { enabled: true, revealed: [] })).toBe(true);
    expect(tokenUnderFog(big, { enabled: true, revealed: ['1,1'] })).toBe(false);
    expect(tokenUnderFog(big, { enabled: false, revealed: [] })).toBe(false);
    expect(tokenUnderFog(big, undefined)).toBe(false);
  });
});

describe('player scene', () => {
  const goblin = { ...newToken({ name: 'Goblin boss', color: '#f00', size: 1, x: 2, y: 2 }), playerName: 'Hooded figure', conditions: [{ id: 'poisoned' }] };
  const spy = { ...newToken({ name: 'Spy', color: '#f00', size: 1, x: 3, y: 3 }), hidden: true };
  const hero = { ...newToken({ name: 'Hero', color: '#00f', size: 1, x: 0, y: 0 }), trail: [{ x: -1, y: 0 }, { x: 0, y: 0 }], start: { x: -1, y: 0 } };

  it('removes hidden tokens and areas and DM-only fields', () => {
    const s = scenario({ tokens: [goblin, spy, hero], templates: [tpl(), tpl({ id: 't2', hidden: true })] });
    const p = toPlayerScene(s, { ruler: null, camera: null });
    expect(p.tokens.map((t) => t.name)).toEqual(['Hooded figure', 'Hero']);
    expect(p.templates.map((t) => t.id)).toEqual(['t1']);
    const json = JSON.stringify(p);
    for (const secret of ['Goblin boss', 'Spy', 'playerName', 'hidden']) expect(json).not.toContain(secret);
  });

  it('hides secret conditions', () => {
    const p = toPlayerScene(scenario({ tokens: [{ ...goblin, secretConditions: true }] }), { ruler: null, camera: null });
    expect(p.tokens[0].conditions).toBeUndefined();
    expect(toPlayerScene(scenario({ tokens: [goblin] }), { ruler: null, camera: null }).tokens[0].conditions).toHaveLength(1);
  });

  it('shares the conditions popup only for a visible token with public conditions', () => {
    const s = scenario({ tokens: [goblin, spy, { ...hero, conditions: [{ id: 'prone' }], secretConditions: true }] });
    expect(toPlayerScene(s, { ruler: null, camera: null, focus: goblin.id }).focusToken).toBe(goblin.id);
    expect(toPlayerScene(s, { ruler: null, camera: null, focus: spy.id }).focusToken).toBeNull();
    expect(toPlayerScene(s, { ruler: null, camera: null, focus: hero.id }).focusToken).toBeNull();
    expect(toPlayerScene(s, { ruler: null, camera: null }).focusToken).toBeNull();
  });

  it('drops tokens under fog', () => {
    const s = scenario({ tokens: [goblin, hero], fog: { enabled: true, revealed: ['0,0'] } });
    expect(toPlayerScene(s, { ruler: null, camera: null }).tokens.map((t) => t.name)).toEqual(['Hero']);
  });

  it('shares the ruler and trails only when allowed', () => {
    const ruler = { a: { x: 0, y: 0 }, b: { x: 3, y: 0 } };
    const shared = toPlayerScene(scenario({ tokens: [hero] }), { ruler, camera: null });
    expect(shared.ruler).toEqual(ruler);
    expect(shared.tokens[0].trail).toHaveLength(2);
    const secret = toPlayerScene(scenario({ tokens: [hero], players: { followDm: true, shareRuler: false, shareTrails: false } }), { ruler, camera: null });
    expect(secret.ruler).toBeNull();
    expect(secret.tokens[0].trail).toEqual([{ x: 0, y: 0 }]);
    expect(secret.tokens[0].start).toEqual({ x: 0, y: 0 });
  });
});

describe('fog brush', () => {
  it('covers a round area of the chosen width', async () => {
    const { brushCells, brushStroke } = await import('./fog');
    expect(brushCells({ x: 4, y: 4 }, 1)).toEqual([{ x: 4, y: 4 }]);
    const three = brushCells({ x: 0, y: 0 }, 3).map((c) => `${c.x},${c.y}`);
    expect(three).toHaveLength(9);
    const five = brushCells({ x: 0, y: 0 }, 5);
    expect(five).toHaveLength(21); // a 5×5 square minus its four corners
    expect(five.some((c) => c.x === 2 && c.y === 2)).toBe(false);
    expect(brushCells({ x: 0, y: 0 }, 9).every((c) => c.x * c.x + c.y * c.y <= 20.25)).toBe(true);
    // Strokes don't repeat squares.
    const stroke = brushStroke([{ x: 0, y: 0 }, { x: 1, y: 0 }], 3);
    expect(new Set(stroke.map((c) => `${c.x},${c.y}`)).size).toBe(stroke.length);
    expect(stroke).toHaveLength(12);
  });
});
