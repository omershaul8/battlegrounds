import { describe, expect, it } from 'vitest';
import { gridDistanceFt, pathDistanceFt, stepPath } from './distance';
import { cellsInTemplate } from './templates';
import { freeSpotNear, moveToken, newToken, tokensInCells } from './scenario';
import { snapAngle, snapHalf, tokenTopLeftAt } from './snap';
import { dataUrlToBlob, exportScenario, parseScenario } from './scenarioIO';
import { DEFAULT_GRID, type Template } from '../types';

const key = (c: { x: number; y: number }) => `${c.x},${c.y}`;
const tpl = (p: Partial<Template>): Template => ({
  id: 't', kind: 'circle', origin: { x: 0, y: 0 }, sizeFt: 20, angle: 0, color: '#f00', ...p,
});

describe('distance', () => {
  it('measures diagonals under both rules', () => {
    expect(gridDistanceFt({ x: 0, y: 0 }, { x: 4, y: 4 }, '5-5-5')).toBe(20);
    expect(gridDistanceFt({ x: 0, y: 0 }, { x: 4, y: 4 }, '5-10-5')).toBe(30);
    expect(gridDistanceFt({ x: 0, y: 0 }, { x: 3, y: 1 }, '5-10-5')).toBe(15);
    expect(gridDistanceFt({ x: 2, y: 2 }, { x: 2, y: 2 }, '5-10-5')).toBe(0);
  });

  it('steps diagonally first', () => {
    expect(stepPath({ x: 0, y: 0 }, { x: 2, y: 1 })).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }]);
  });

  it('counts alternating diagonals along a path', () => {
    const path = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 3 }];
    expect(pathDistanceFt(path, '5-5-5')).toBe(20);
    expect(pathDistanceFt(path, '5-10-5')).toBe(25);
    // Non-adjacent hops are filled in.
    expect(pathDistanceFt([{ x: 0, y: 0 }, { x: 4, y: 4 }], '5-10-5')).toBe(30);
  });
});

describe('snapping', () => {
  it('centers tokens on the pointer', () => {
    expect(tokenTopLeftAt({ x: 3.7, y: 2.2 }, 1)).toEqual({ x: 3, y: 2 });
    expect(tokenTopLeftAt({ x: 4.1, y: 4.9 }, 2)).toEqual({ x: 3, y: 4 });
  });
  it('snaps template origins and angles', () => {
    expect(snapHalf({ x: 1.3, y: 2.8 })).toEqual({ x: 1.5, y: 3 });
    expect(snapAngle(-50, 15)).toBe(315);
  });
});

describe('templates', () => {
  it('cube covers an exact block', () => {
    const cells = cellsInTemplate(tpl({ kind: 'cube', sizeFt: 15, angle: 45 }));
    expect(cells.length).toBe(9);
    expect(new Set(cells.map(key))).toEqual(new Set(['0,0', '1,0', '2,0', '0,1', '1,1', '2,1', '0,2', '1,2', '2,2']));
  });

  it('cube flips into the dragged quadrant', () => {
    const cells = cellsInTemplate(tpl({ kind: 'cube', sizeFt: 10, angle: 225 }));
    expect(new Set(cells.map(key))).toEqual(new Set(['-1,-1', '-2,-1', '-1,-2', '-2,-2']));
  });

  it('line from an edge midpoint covers one row', () => {
    const cells = cellsInTemplate(tpl({ kind: 'line', sizeFt: 30, origin: { x: 0, y: 0.5 } }));
    expect(cells.map(key)).toEqual(['0,0', '1,0', '2,0', '3,0', '4,0', '5,0']);
  });

  it('circle around an intersection is symmetric', () => {
    const cells = cellsInTemplate(tpl({ kind: 'circle', sizeFt: 10 }));
    expect(cells.length).toBe(12);
    const s = new Set(cells.map(key));
    for (const c of cells) expect(s.has(key({ x: -1 - c.x, y: -1 - c.y }))).toBe(true);
  });

  it('cone widens with distance', () => {
    const s = new Set(cellsInTemplate(tpl({ kind: 'cone', sizeFt: 15, origin: { x: 0, y: 0.5 } })).map(key));
    for (const k of ['1,0', '2,0', '2,1', '2,-1']) expect(s.has(k)).toBe(true);
    for (const k of ['1,1', '1,-1', '3,0', '-1,0']) expect(s.has(k)).toBe(false);
  });
});

describe('tokens', () => {
  it('records a trail and shortens it when stepping back', () => {
    let t = newToken({ name: 'A', color: '#00f', size: 1, x: 0, y: 0 });
    t = moveToken(t, 2, 0);
    expect(t.trail).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }]);
    t = moveToken(t, 1, 0);
    expect(t.trail).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    expect(moveToken(t, 1, 0)).toBe(t);
  });

  it('finds tokens in cells by footprint', () => {
    const big = newToken({ name: 'Ogre', color: '#f00', size: 2, x: 5, y: 5 });
    const small = newToken({ name: 'Elf', color: '#0f0', size: 1, x: 0, y: 0 });
    expect(tokensInCells([big, small], [{ x: 6, y: 6 }])).toEqual([big]);
  });

  it('places new tokens on a free square', () => {
    const a = newToken({ name: 'A', color: '#f00', size: 1, x: 0, y: 0 });
    const spot = freeSpotNear([a], { x: 0, y: 0 }, 1);
    expect(spot).not.toEqual({ x: 0, y: 0 });
  });
});

describe('scenario files', () => {
  it('round-trips through JSON', async () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const blob = dataUrlToBlob(dataUrl);
    expect(blob.size).toBe(8);
    const s = {
      name: 'Ambush', map: { name: 'm.png', blob }, grid: DEFAULT_GRID,
      tokens: [newToken({ name: 'A', color: '#f00', size: 1, x: 1, y: 2 })],
      templates: [tpl({})], rulerRule: '5-10-5' as const,
    };
    const back = parseScenario(exportScenario(s, dataUrl));
    expect(back.name).toBe('Ambush');
    expect(back.tokens).toEqual(s.tokens);
    expect(back.templates).toEqual(s.templates);
    expect(back.rulerRule).toBe('5-10-5');
    expect(back.map.blob.size).toBe(8);
  });

  it('rejects other files', () => {
    expect(() => parseScenario('{"foo":1}')).toThrow(/not a Battlegrounds/);
    expect(() => parseScenario('nope')).toThrow(/not valid JSON/);
  });
});
