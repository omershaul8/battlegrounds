import { describe, expect, it } from 'vitest';
import { applySpeedNote, effectiveSpeed, reachableCells, reachFootprint } from './reach';
import { moveToken, newToken, tokenZAt } from './scenario';
import { pathDistanceFt } from './distance';
import { DEFAULT_GRID, type Scenario, type Template, type Token, type Wall } from '../types';

const tok = (x: number, y: number, extra: Partial<Token> = {}): Token => ({ ...newToken({ name: 'T', color: '#2f6fed', size: 1, x, y }), speed: 30, ...extra });
const base = (p: Partial<Scenario>): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [], templates: [], rulerRule: '5-5-5', diagonalLimit: null, ...p,
});
const wall = (ax: number, ay: number, bx: number, by: number, extra: Partial<Wall> = {}): Wall => ({ id: `${ax}${ay}${bx}${by}`, a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });
const area = (p: Partial<Template>): Template => ({ id: 'a', kind: 'cube', origin: { x: 0, y: 0 }, sizeFt: 10, angle: 45, color: '#f00', ...p });

describe('speed notes', () => {
  it('reads common speed reductions', () => {
    expect(applySpeedNote(30, 'halved')).toBe(15);
    expect(applySpeedNote(25, 'half')).toBe(10);
    expect(applySpeedNote(30, '−10 ft')).toBe(20);
    expect(applySpeedNote(30, '-40')).toBe(0);
    expect(applySpeedNote(30, '0')).toBe(0);
    expect(applySpeedNote(30, 'only on the ground')).toBe(30);
  });
  it('applies areas the creature stands in', () => {
    const t = tok(0, 0);
    expect(effectiveSpeed(t, [area({ movement: { kind: 'speed', note: 'halved' } })])).toBe(15);
    expect(effectiveSpeed({ ...t, speed: undefined }, [])).toBeNull();
  });
});

describe('movement range', () => {
  it('is a square with 5-5-5 and a diamond-ish shape with 5-10-5', () => {
    const t = tok(10, 10);
    const r = reachableCells(base({ tokens: [t] }), t, 10);
    expect(r.size).toBe(25); // 2 squares in every direction
    const r2 = reachableCells(base({ tokens: [t], rulerRule: '5-10-5' }), t, 10);
    expect(r2.has('12,12')).toBe(false); // two diagonals = 15 ft
    expect(r2.has('11,11') && r2.has('12,11')).toBe(true);
  });
  it('respects the per-turn diagonal limit', () => {
    const t = tok(10, 10);
    const r = reachableCells(base({ tokens: [t], diagonalLimit: 1 }), t, 10);
    expect(r.get('12,12')).toBeUndefined(); // would need 2 diagonals or 4 straight steps (20 ft)
    expect(r.get('11,11')).toBe(5);
  });
  it('walls block, difficult terrain and climbing cost more', () => {
    const t = tok(0, 0);
    const walled = reachableCells(base({ tokens: [t], walls: [wall(1, -5, 1, 5)] }), t, 30);
    expect(walled.has('1,0')).toBe(false);
    const hard = reachableCells(base({ tokens: [t], templates: [area({ origin: { x: 1, y: 0 }, movement: { kind: 'difficult' } })] }), t, 30);
    expect(hard.get('1,0')).toBe(10);
    const ledge = reachableCells(base({ tokens: [t], elevation: { '1,0': 10 } }), t, 30);
    expect(ledge.get('1,0')).toBe(20); // 10 ft (3D) + 10 climbing
    const climber = reachableCells(base({ tokens: [{ ...t, climbSpeed: true }], elevation: { '1,0': 10 } }), { ...t, climbSpeed: true }, 30);
    expect(climber.get('1,0')).toBe(10);
  });
  it('matches what dragging the token costs', () => {
    // A ledge across the whole width, so there is no way around it.
    const elev: Record<string, number> = {};
    for (let y = -8; y <= 8; y++) for (const x of [2, 3]) elev[`${x},${y}`] = 10;
    const t = tok(0, 0);
    const s = base({ tokens: [t], elevation: elev });
    const moved = moveToken(t, 4, 0, null, undefined, tokenZAt(elev, t));
    expect(reachableCells(s, t, 60).get('4,0')).toBe(pathDistanceFt(moved.trail, '5-5-5'));
  });
  it('stays on the map', () => {
    const t = tok(0, 0);
    const r = reachableCells(base({ tokens: [t] }), t, 30, { x0: 0, y0: 0, x1: 9, y1: 9 });
    expect([...r.keys()].every((k) => k.split(',').map(Number).every((n) => n >= 0 && n <= 9))).toBe(true);
    expect(r.size).toBe(49);
  });
  it('covers the whole footprint of large creatures', () => {
    const r = new Map([['0,0', 0], ['1,0', 5]]);
    expect(reachFootprint(r, 2).size).toBe(6);
  });
});

describe('flying creatures in the movement range', () => {
  it('cross lower ledges at no extra cost', () => {
    const t = tok(0, 0, { elevation: 20 });
    const r = reachableCells(base({ tokens: [t], elevation: { '1,0': 10, '2,0': 10 } }), t, 30);
    expect(r.get('2,0')).toBe(10);
    const walker = tok(0, 0);
    expect(reachableCells(base({ tokens: [walker], elevation: { '1,0': 10, '2,0': 10 } }), walker, 30).get('2,0')).toBe(25);
  });
});
