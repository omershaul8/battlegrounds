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
