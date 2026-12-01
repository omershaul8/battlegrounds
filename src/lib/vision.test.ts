import { describe, expect, it } from 'vitest';
import { distToSegment, segmentsIntersect, snapWallPoint, wallAt } from './walls';
import { effectiveFog, exploreFog, visibleCells } from './vision';
import { paintFog } from './fog';
import { toPlayerScene } from './playerView';
import { newToken } from './scenario';
import { DEFAULT_GRID, type FogState, type Scenario, type Token, type Wall } from '../types';

const B = { x0: 0, y0: 0, x1: 9, y1: 9 };
const hero = (x: number, y: number, rangeFt: number | null = null): Token => ({
  ...newToken({ name: 'Hero', color: '#2f6fed', size: 1, x, y }),
  vision: { on: true, rangeFt },
});
const wall = (ax: number, ay: number, bx: number, by: number, extra: Partial<Wall> = {}): Wall => ({ id: `${ax}${ay}${bx}${by}`, a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });
const base = (p: Partial<Scenario>): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [], templates: [], rulerRule: '5-5-5', diagonalLimit: 1, ...p,
});

describe('walls', () => {
  it('snaps, measures and hit-tests', () => {
    expect(snapWallPoint({ x: 2.4, y: 3.6 })).toEqual({ x: 2, y: 4 });
    expect(snapWallPoint({ x: 2.4, y: 3.6 }, true)).toEqual({ x: 2.5, y: 3.5 });
    expect(distToSegment({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 2, y: 0 })).toBe(1);
    const w = wall(0, 0, 4, 0);
    expect(wallAt([w], { x: 2, y: 0.2 }, 0.3)).toBe(w);
    expect(wallAt([w], { x: 2, y: 0.5 }, 0.3)).toBeUndefined();
  });
  it('intersects crossing segments but not parallel ones', () => {
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBe(false);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 0 })).toBe(true); // touching counts
  });
});

describe('vision', () => {
  it('sees everything in an open room, limited by range', () => {
    expect(visibleCells(base({ tokens: [hero(5, 5)] }), B).size).toBe(100);
    // 10 ft = 2 squares: a round area, so the corners of the 5×5 block are out of sight.
    const near = visibleCells(base({ tokens: [hero(5, 5, 10)] }), B);
    expect(near.size).toBe(21);
    expect(near.has('7,5')).toBe(true);
    expect(near.has('7,6')).toBe(true);
    expect(near.has('7,7')).toBe(false);
    expect(near.has('8,5')).toBe(false);
    // 30 ft: 6 squares straight out, but only 4 diagonally.
    const far = visibleCells(base({ tokens: [hero(0, 0, 30)] }), { x0: 0, y0: 0, x1: 12, y1: 12 });
    expect(far.has('6,0')).toBe(true);
    expect(far.has('7,0')).toBe(false);
    expect(far.has('4,4')).toBe(true);
    expect(far.has('5,5')).toBe(false);
    // A Large creature sees from its whole body.
    const ogre = { ...newToken({ name: 'Ogre', color: '#2f6fed', size: 2, x: 0, y: 0 }), vision: { on: true, rangeFt: 10 } };
    const big = visibleCells(base({ tokens: [ogre] }), { x0: 0, y0: 0, x1: 12, y1: 12 });
    expect(big.has('3,0')).toBe(true);
    expect(big.has('3,1')).toBe(true);
    expect(big.has('4,0')).toBe(false);
  });

  it('is blocked by walls and closed doors, not open doors', () => {
    // A wall across the room at x = 5 with a door from y=4 to y=5.
    const walls = [wall(5, 0, 5, 4), wall(5, 4, 5, 5, { door: true }), wall(5, 5, 5, 10)];
    const shut = visibleCells(base({ tokens: [hero(2, 4)], walls }), B);
    expect(shut.has('3,4')).toBe(true);
    expect(shut.has('7,4')).toBe(false);
    const open = visibleCells(base({ tokens: [hero(2, 4)], walls: walls.map((w) => (w.door ? { ...w, open: true } : w)) }), B);
    expect(open.has('7,4')).toBe(true);
    expect(open.has('9,0')).toBe(false); // still hidden at a steep angle through the doorway
  });

  it('ignores tokens without vision or hidden from players', () => {
    const goblin = newToken({ name: 'Goblin', color: '#d93a3a', size: 1, x: 1, y: 1 });
    const hiddenHero = { ...hero(8, 8), hidden: true };
    expect(visibleCells(base({ tokens: [goblin, hiddenHero] }), B).size).toBe(0);
  });

  it('remembers explored squares and dims them', () => {
    let fog: FogState = { enabled: true, vision: true, revealed: [] };
    fog = exploreFog(fog, new Set(['1,1', '1,2']));
    expect(exploreFog(fog, new Set(['1,1']))).toBe(fog);
    const eff = effectiveFog(fog, new Set(['1,2']));
    expect(eff.revealed).toEqual(['1,2']);
    expect(eff.explored).toEqual(['1,1', '1,2']);
    // Covering by hand also forgets.
    expect(paintFog(fog, [{ x: 1, y: 1 }], false).explored).toEqual(['1,2']);
  });

  it('is fast enough for a busy map', () => {
    const walls: Wall[] = [];
    for (let i = 0; i < 200; i++) walls.push(wall((i * 7) % 40, (i * 3) % 30, ((i * 7) % 40) + 1, (i * 3) % 30));
    const tokens = [hero(3, 3), hero(20, 15), hero(35, 25), hero(10, 25), hero(30, 5), hero(20, 2)];
    const t0 = performance.now();
    visibleCells(base({ tokens, walls }), { x0: 0, y0: 0, x1: 39, y1: 29 });
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(150); // generous for CI; typically well under 50 ms
  });
});

describe('player scene with vision', () => {
  const goblin = newToken({ name: 'Goblin', color: '#d93a3a', size: 1, x: 7, y: 4 });
  const walls = [wall(5, 0, 5, 4), wall(5, 4, 5, 5, { door: true }), wall(5, 5, 5, 10)];
  const fog = { enabled: true, vision: true, revealed: [] as string[] };

  it('shows monsters only while seen', () => {
    const s = base({ tokens: [hero(2, 4), goblin], walls, fog });
    const shut = toPlayerScene(s, { ruler: null, camera: null, visible: visibleCells(s, B) });
    expect(shut.tokens.map((t) => t.name)).toEqual(['Hero']);
    const opened = { ...s, walls: walls.map((w) => (w.door ? { ...w, open: true } : w)) };
    const open = toPlayerScene(opened, { ruler: null, camera: null, visible: visibleCells(opened, B) });
    expect(open.tokens.map((t) => t.name)).toEqual(['Hero', 'Goblin']);
    expect(JSON.stringify(open)).not.toContain('"walls"');
  });

  it('hides monsters in explored but unseen squares, and the hidden flag still wins', () => {
    const s = base({ tokens: [hero(2, 4), goblin], walls, fog: { ...fog, explored: ['7,4'] } });
    const p = toPlayerScene(s, { ruler: null, camera: null, visible: visibleCells(s, B) });
    expect(p.tokens.map((t) => t.name)).toEqual(['Hero']);
    expect(p.fog.explored).toContain('7,4');
    const open = { ...s, walls: [], tokens: [hero(2, 4), { ...goblin, hidden: true }] };
    expect(toPlayerScene(open, { ruler: null, camera: null, visible: visibleCells(open, B) }).tokens.map((t) => t.name)).toEqual(['Hero']);
  });
});

describe('movement through walls', () => {
  // Wall along x = 3 from y = 0 to 10, with a door at y 4..5.
  const walls = [wall(3, 0, 3, 4), wall(3, 4, 3, 5, { door: true }), wall(3, 5, 3, 10)];
  const mover = (x: number, y: number, size: 1 | 2 = 1) => newToken({ name: 'A', color: '#00f', size, x, y });

  it('stops at a wall', async () => {
    const { movementBlocker } = await import('./walls');
    const { moveToken } = await import('./scenario');
    const t = moveToken(mover(0, 1), 6, 1, null, movementBlocker(walls, 1));
    expect([t.x, t.y]).toEqual([2, 1]);
    expect(t.trail[t.trail.length - 1]).toEqual({ x: 2, y: 1 });
  });

  it('passes an open door but not a closed one', async () => {
    const { movementBlocker } = await import('./walls');
    const { moveToken } = await import('./scenario');
    expect(moveToken(mover(0, 4), 6, 4, null, movementBlocker(walls, 1)).x).toBe(2);
    const open = walls.map((w) => (w.door ? { ...w, open: true } : w));
    expect(moveToken(mover(0, 4), 6, 4, null, movementBlocker(open, 1)).x).toBe(6);
  });

  it('goes around a corner instead of cutting through it', async () => {
    const { movementBlocker } = await import('./walls');
    const { moveToken } = await import('./scenario');
    const { countDiagonals } = await import('./distance');
    // A short wall segment on the corner the diagonal would cut through.
    const corner = [wall(1, 0, 1, 1)];
    const t = moveToken(mover(0, 0), 1, 1, null, movementBlocker(corner, 1));
    expect([t.x, t.y]).toEqual([1, 1]);
    expect(countDiagonals(t.trail)).toBe(0);
  });

  it('checks the whole footprint of large creatures', async () => {
    const { movementBlocker } = await import('./walls');
    const { moveToken } = await import('./scenario');
    // A Large token covering rows 4 and 5 can't fit through a one-square open door.
    const open = walls.map((w) => (w.door ? { ...w, open: true } : w));
    expect(moveToken(mover(0, 4, 2), 6, 4, null, movementBlocker(open, 2)).x).toBe(1);
  });

  it('does nothing without walls', async () => {
    const { movementBlocker } = await import('./walls');
    expect(movementBlocker([], 1)).toBeUndefined();
  });
});
