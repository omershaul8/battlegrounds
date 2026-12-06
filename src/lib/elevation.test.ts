import { describe, expect, it } from 'vitest';
import { moveCostFt, pathDistanceFt, climbExtraFt } from './distance';
import { elevationRegions, heightEdges, paintElevation, straightLineFt, tokenDistanceFt, tokenGap, tokenGround, tokenZ } from './elevation';
import { keepAbsoluteHeight, moveToken, newToken, setTokenElevation, tokenZAt } from './scenario';
import { stepRule } from './walls';
import { visibleCells } from './vision';
import { coverFromWalls } from './cover';
import { DEFAULT_GRID, type Scenario, type Token, type Wall } from '../types';

const tok = (x: number, y: number, extra: Partial<Token> = {}): Token => ({ ...newToken({ name: 'T', color: '#2f6fed', size: 1, x, y }), ...extra });
const wall = (ax: number, ay: number, bx: number, by: number, extra: Partial<Wall> = {}): Wall => ({ id: `${ax}${ay}${bx}${by}`, a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });
const base = (p: Partial<Scenario>): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [], templates: [], rulerRule: '5-5-5', diagonalLimit: null, ...p,
});
const B = { x0: 0, y0: 0, x1: 9, y1: 9 };

describe('3D distance', () => {
  it('extends 5-5-5 to height: the longest leg', () => {
    expect(moveCostFt(4, 0, 10, '5-5-5')).toBe(50); // 20 ft away, 50 ft up
    expect(moveCostFt(2, 1, 1, '5-5-5')).toBe(10);
  });
  it('counts height steps as diagonals with 5-10-5', () => {
    expect(moveCostFt(4, 0, 10, '5-10-5')).toBe(60); // 10 steps, 4 of them diagonal: 50 + 2×5
    expect(moveCostFt(1, 1, 0, '5-10-5')).toBe(5);
    const st = { diagonals: 0 };
    expect(moveCostFt(1, 1, 0, '5-10-5', st) + moveCostFt(0, 1, 1, '5-10-5', st)).toBe(15); // parity carries
  });
  it('adds height changes on a trail, plus climbing cost when walked up', () => {
    const flown = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 10 }, { x: 2, y: 0, z: 10 }];
    expect(pathDistanceFt(flown, '5-5-5')).toBe(15);
    const walked = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 10, climb: 10 }, { x: 2, y: 0, z: 10 }];
    expect(pathDistanceFt(walked, '5-5-5')).toBe(25);
    expect(pathDistanceFt(walked, '5-5-5', { climbFree: true })).toBe(15);
    expect(pathDistanceFt(walked, '5-5-5', { climbing: false })).toBe(15);
    expect(pathDistanceFt([{ x: 0, y: 0 }, { x: 3, y: 0 }], '5-5-5')).toBe(15); // old trails unchanged
  });
  it('charges for climbing over low walls unless the creature has a climb speed', () => {
    expect(climbExtraFt(0, 3)).toBe(10);
    expect(climbExtraFt(5, 0)).toBe(5);
    const trail = [{ x: 0, y: 0 }, { x: 1, y: 0, over: 3 }];
    expect(pathDistanceFt(trail, '5-5-5')).toBe(15);
    expect(pathDistanceFt(trail, '5-5-5', { climbFree: true })).toBe(5);
  });
});

describe('painting and regions', () => {
  it('paints, erases and keeps the same object when nothing changes', () => {
    const e1 = paintElevation(undefined, [{ x: 1, y: 1 }, { x: 2, y: 1 }], 10);
    expect(e1).toEqual({ '1,1': 10, '2,1': 10 });
    expect(paintElevation(e1, [{ x: 1, y: 1 }], 10)).toBe(e1);
    expect(paintElevation(e1, [{ x: 1, y: 1 }, { x: 2, y: 1 }], 0)).toBeUndefined();
  });
  it('groups connected squares of equal height and outlines them', () => {
    const e = { '0,0': 10, '1,0': 10, '3,0': 10, '0,1': -5 };
    const regions = elevationRegions(e);
    expect(regions.map((r) => [r.ft, r.cells.length]).sort()).toEqual([[-5, 1], [10, 1], [10, 2]]);
    // A lone raised square has 4 edges; two side by side share none between them.
    expect(heightEdges({ '0,0': 10 }).length).toBe(4);
    expect(heightEdges({ '0,0': 10, '1,0': 10 }).length).toBe(6);
    expect(heightEdges({ '0,0': 10, '1,0': 5 }).length).toBe(7);
  });
  it('puts tokens on the highest ground under them', () => {
    const e = { '1,0': 10 };
    expect(tokenGround(e, { x: 0, y: 0, size: 2 })).toBe(10);
    expect(tokenZ(e, { x: 0, y: 0, size: 2, elevation: 20 })).toBe(30);
  });
});

describe('token to token', () => {
  it('measures nearest squares, with creatures as tall as they are wide', () => {
    expect(tokenDistanceFt(tok(0, 0), tok(1, 0), undefined, '5-5-5')).toBe(5);
    expect(tokenDistanceFt(tok(0, 0), tok(0, 0, { elevation: 5 }), undefined, '5-5-5')).toBe(5); // hovering just above
    expect(tokenDistanceFt(tok(0, 0), tok(0, 0, { elevation: 10 }), undefined, '5-5-5')).toBe(10);
    expect(tokenDistanceFt(tok(0, 0), tok(4, 0, { elevation: 50 }), undefined, '5-5-5')).toBe(50);
    // A Large creature (10 ft tall) reaches a flyer 10 ft up in the next square.
    expect(tokenDistanceFt(tok(0, 0, { size: 2 }), tok(2, 0, { elevation: 10 }), undefined, '5-5-5')).toBe(5);
    // Ground counts: on a 10 ft ledge next to you is 10 ft away.
    expect(tokenDistanceFt(tok(0, 0), tok(1, 0), { '1,0': 10 }, '5-5-5')).toBe(10);
  });
});

describe('moving with heights', () => {
  it('records heights on the trail when walking up a ledge', () => {
    const e = { '2,0': 10 };
    const t = tok(0, 0);
    const moved = moveToken(t, 3, 0, null, undefined, tokenZAt(e, t));
    expect(moved.trail.map((p) => p.z)).toEqual([0, 0, 10, 0]);
    expect(moved.trail.map((p) => p.climb ?? 0)).toEqual([0, 0, 10, 10]);
    expect(pathDistanceFt(moved.trail, "5-5-5")).toBe(45); // 5 + 10 (up 10 ft) + 10 (down) + 2 × 10 climbing
    expect(pathDistanceFt(moved.trail, "5-5-5", { climbFree: true })).toBe(25);
  });
  it('flying up counts as movement and is undone by flying back down', () => {
    const t = tok(0, 0);
    const up = setTokenElevation(t, 20, undefined);
    expect(up.elevation).toBe(20);
    expect(pathDistanceFt(up.trail, '5-5-5')).toBe(20);
    const down = setTokenElevation(up, 0, undefined);
    expect(down.elevation).toBeUndefined();
    expect(pathDistanceFt(down.trail, '5-5-5')).toBe(0);
  });
  it('blocks full walls, flies over low ones, climbs over walls up to 5 ft', () => {
    const full = [wall(1, 0, 1, 1)];
    expect(stepRule(full, tok(0, 0), undefined)!({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(false);
    const low = [wall(1, 0, 1, 1, { height: 3 })];
    expect(stepRule(low, tok(0, 0), undefined)!({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(3);
    expect(stepRule(low, tok(0, 0, { elevation: 5 }), undefined)!({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(0);
    const tall = [wall(1, 0, 1, 1, { height: 10 })];
    expect(stepRule(tall, tok(0, 0), undefined)!({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(false);
    expect(stepRule(tall, tok(0, 0, { elevation: 10 }), undefined)!({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(0);
    // A 3 ft parapet on a 10 ft ledge: from below it is 13 ft up.
    expect(stepRule(low, tok(0, 0), { '1,0': 10 })!({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(false);
    const moved = moveToken(tok(0, 0), 2, 0, null, stepRule(low, tok(0, 0), undefined));
    expect(moved.x).toBe(2);
    expect(moved.trail[1].over).toBe(3);
    expect(pathDistanceFt(moved.trail, '5-5-5')).toBe(20);
  });
});

describe('sight with heights', () => {
  const viewer = (x: number, y: number, extra: Partial<Token> = {}) => tok(x, y, { vision: { on: true, rangeFt: null }, ...extra });
  const line = (h?: number) => [wall(3, 0, 3, 10, h === undefined ? {} : { height: h })];
  it('sees over a 3 ft wall but not a 10 ft one', () => {
    expect(visibleCells(base({ tokens: [viewer(0, 5)], walls: line(3) }), B).has('6,5')).toBe(true);
    expect(visibleCells(base({ tokens: [viewer(0, 5)], walls: line(10) }), B).has('6,5')).toBe(false);
    expect(visibleCells(base({ tokens: [viewer(0, 5)], walls: line() }), B).has('6,5')).toBe(false);
  });
  it('sees over a wall from a balcony or while flying', () => {
    expect(visibleCells(base({ tokens: [viewer(0, 5)], walls: line(10), elevation: { '0,5': 20 } }), B).has('6,5')).toBe(true);
    expect(visibleCells(base({ tokens: [viewer(0, 5, { elevation: 20 })], walls: line(10) }), B).has('6,5')).toBe(true);
    // Full walls block at any height.
    expect(visibleCells(base({ tokens: [viewer(0, 5, { elevation: 50 })], walls: line() }), B).has('6,5')).toBe(false);
  });
});

describe('cover (DMG grid method)', () => {
  it('none in the open, half behind a low wall, total behind a full one', () => {
    const a = tok(0, 2);
    const t = tok(4, 2);
    expect(coverFromWalls(a, t, [], undefined)).toBe('none');
    expect(coverFromWalls(a, t, [wall(3, 0, 3, 6, { height: 3 })], undefined)).toBe('half'); // PHB: low wall = half cover
    expect(coverFromWalls(a, t, [wall(3, 0, 3, 6, { height: 10 })], undefined)).toBe('total');
    expect(coverFromWalls(a, t, [wall(3, 0, 3, 6)], undefined)).toBe('total');
    // A wall covering only part of the target's side gives half cover.
    expect(coverFromWalls(a, t, [wall(3, 2.5, 3, 6)], undefined)).toBe('half');
    // Firing down from a 20 ft ledge clears a 3 ft wall.
    expect(coverFromWalls(a, t, [wall(3, 0, 3, 6, { height: 3 })], { '0,2': 20 })).toBe('none');
  });
  it('three-quarters through an arrow slit', () => {
    const walls = [wall(2, -5, 2, 2.25), wall(2, 2.5, 2, 10)];
    expect(coverFromWalls(tok(0, 2), tok(4, 2), walls, undefined)).toBe('three-quarters');
  });
});

describe('straight-line distance and flying over terrain', () => {
  it('gives the straight line only off a single axis', () => {
    expect(straightLineFt({ dx: 4, dy: 0, dz: 0 })).toBeNull();
    expect(straightLineFt({ dx: 4, dy: 0, dz: 2 })).toBe(22);
    expect(straightLineFt(tokenGap(tok(0, 0), tok(3, 3), undefined))).toBe(21);
  });
  it('a flyer keeps its absolute height over lower ledges and drops', () => {
    const e = { '2,0': 10, '4,0': -10 };
    const t = tok(0, 0, { elevation: 20 });
    const zAt = tokenZAt(e, t);
    const moved = keepAbsoluteHeight(moveToken(t, 3, 0, null, undefined, zAt), zAt, e);
    expect(moved.trail.map((p) => p.z)).toEqual([20, 20, 20, 20]);
    expect(pathDistanceFt(moved.trail, '5-5-5')).toBe(15); // no height change, no climbing
    expect(moved.elevation).toBe(20); // (3,0) is flat ground again
    const onLedge = keepAbsoluteHeight(moveToken(t, 2, 0, null, undefined, zAt), zAt, e);
    expect(onLedge.elevation).toBe(10); // 20 ft absolute = 10 ft above the ledge
    const overPit = keepAbsoluteHeight(moveToken(t, 4, 0, null, undefined, zAt), zAt, e);
    expect(overPit.elevation).toBe(30);
  });
  it('a flyer rises over ground higher than itself, then stands on it', () => {
    const e = { '2,0': 20 };
    const t = tok(0, 0, { elevation: 10 });
    const zAt = tokenZAt(e, t);
    const moved = keepAbsoluteHeight(moveToken(t, 2, 0, null, undefined, zAt), zAt, e);
    expect(moved.trail.map((p) => p.z)).toEqual([10, 10, 20]);
    expect(moved.trail.some((p) => p.climb)).toBe(false); // flying, not climbing
    expect(moved.elevation).toBeUndefined(); // now on the cliff top
    expect(pathDistanceFt(moved.trail, '5-5-5')).toBe(15);
  });
  it('a flyer at a low wall\'s height crosses it, wherever the ground is', () => {
    const w = [wall(2, 0, 2, 1, { height: 5 })];
    const t = tok(0, 0, { elevation: 10 });
    const e = { '1,0': 10 }; // the flyer at 10 ft absolute sits on this ledge's surface, still at 10 ft
    expect(stepRule(w, t, e, tokenZAt(e, t))!({ x: 1, y: 0 }, { x: 2, y: 0 })).toBe(5); // wall top 15 on the ledge side
    expect(stepRule(w, t, undefined, tokenZAt(undefined, t))!({ x: 1, y: 0 }, { x: 2, y: 0 })).toBe(0);
  });
});
