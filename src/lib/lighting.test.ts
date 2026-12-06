import { describe, expect, it } from 'vitest';
import { LIGHT_PRESETS, lightLevels, lightRangeLabel, lightsEnteredBy, specFromPreset } from './lighting';
import { visibility, visibleCells } from './vision';
import { newToken } from './scenario';
import { toPlayerScene } from './playerView';
import { DEFAULT_GRID, type MapLight, type Scenario, type Token, type Wall } from '../types';

const B = { x0: 0, y0: 0, x1: 19, y1: 9 };
const tok = (x: number, y: number, extra: Partial<Token> = {}): Token => ({ ...newToken({ name: 'T', color: '#2f6fed', size: 1, x, y }), ...extra });
const viewer = (x: number, y: number, extra: Partial<Token> = {}) => tok(x, y, { vision: { on: true, rangeFt: null }, ...extra });
const base = (p: Partial<Scenario>): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [], templates: [], rulerRule: '5-5-5', diagonalLimit: null, ...p,
});
const wall = (ax: number, ay: number, bx: number, by: number): Wall => ({ id: `${ax}${ay}${bx}${by}`, a: { x: ax, y: ay }, b: { x: bx, y: by } });
const lamp = (x: number, y: number, extra: Partial<MapLight> = {}): MapLight => ({ id: `l${x}${y}`, x, y, on: true, ...specFromPreset('torch'), ...extra });

describe('presets', () => {
  it('have the official ranges', () => {
    const r = Object.fromEntries(LIGHT_PRESETS.map((p) => [p.id, [p.bright, p.dim]]));
    expect(r.torch).toEqual([20, 20]);
    expect(r.candle).toEqual([5, 5]);
    expect(r.lamp).toEqual([15, 30]);
    expect(r['hooded-lantern']).toEqual([30, 30]);
    expect(r.daylight).toEqual([60, 60]);
    expect(lightRangeLabel(specFromPreset('bullseye-lantern'))).toBe('60 ft cone bright + 60 ft dim');
    expect(lightRangeLabel(specFromPreset('dancing-lights'))).toBe('10 ft dim');
  });
});

describe('light levels', () => {
  it('is daylight (no map) until lighting is set up', () => {
    expect(lightLevels(base({ lights: [lamp(0, 0)] }), B)).toBeNull();
  });
  it('a torch lights 20 ft bright and 20 ft more dim; walls block it', () => {
    const l = lightLevels(base({ ambientLight: 'dark', lights: [lamp(0, 5)] }), B)!;
    expect(l.get('4,5')).toBe('bright');
    expect(l.get('5,5')).toBe('dim');
    expect(l.get('8,5')).toBe('dim');
    expect(l.get('9,5')).toBe('dark');
    const walled = lightLevels(base({ ambientLight: 'dark', lights: [lamp(0, 5)], walls: [wall(2, 0, 2, 10)] }), B)!;
    expect(walled.get('3,5')).toBe('dark');
    expect(lightLevels(base({ ambientLight: 'dark', lights: [lamp(0, 5, { on: false })] }), B)!.get('1,5')).toBe('dark');
  });
  it('carried light moves with the creature; magical darkness is never lit', () => {
    const l = lightLevels(base({ ambientLight: 'dark', tokens: [tok(10, 5, { light: specFromPreset('torch') })], lightAreas: { '11,5': 'magic' } }), B)!;
    expect(l.get('12,5')).toBe('bright');
    expect(l.get('11,5')).toBe('magic');
  });
  it('a bullseye lantern lights a cone', () => {
    const l = lightLevels(base({ ambientLight: 'dark', lights: [lamp(0, 5, specFromPreset('bullseye-lantern', 0))] }), B)!;
    expect(l.get('6,5')).toBe('bright');
    expect(l.get('6,0')).toBe('dark'); // outside the cone
    expect(l.get('0,8')).toBe('dark');
  });
  it('painted squares replace the ambient level', () => {
    const l = lightLevels(base({ ambientLight: 'dark', lightAreas: { '3,3': 'bright', '4,4': 'dim' } }), B)!;
    expect([l.get('3,3'), l.get('4,4'), l.get('5,5')]).toEqual(['bright', 'dim', 'dark']);
  });
});

describe('seeing in the dark', () => {
  const see = (s: Scenario) => visibility(s, B, lightLevels(s, B));
  it('without light or darkvision nothing but your own square is seen', () => {
    const v = see(base({ ambientLight: 'dark', tokens: [viewer(5, 5)] }));
    expect([...v.visible]).toEqual(['5,5']);
  });
  it('a torch: bright squares clear, dim ones veiled', () => {
    const v = see(base({ ambientLight: 'dark', tokens: [viewer(5, 5, { light: specFromPreset('torch') })] }));
    expect(v.visible.has('9,5') && !v.dim.has('9,5')).toBe(true);
    expect(v.dim.has('10,5') && v.dim.has('13,5')).toBe(true);
    expect(v.visible.has('14,5')).toBe(false);
  });
  it('darkvision: darkness as dim, dim as bright, within range', () => {
    const v = see(base({ ambientLight: 'dark', tokens: [viewer(5, 5, { senses: { darkvision: 60 } })] }));
    expect(v.dim.has('17,5')).toBe(true);
    expect(v.visible.has('18,5')).toBe(false);
    const dimMap = see(base({ ambientLight: 'dim', tokens: [viewer(5, 5, { senses: { darkvision: 60 } })] }));
    expect(dimMap.visible.has('10,5') && !dimMap.dim.has('10,5')).toBe(true);
  });
  it('a lit creature far away is seen; magical darkness needs blindsight or Devil’s Sight', () => {
    const v = see(base({ ambientLight: 'dark', tokens: [viewer(0, 5), tok(15, 5, { light: specFromPreset('torch') })] }));
    expect(v.visible.has('15,5')).toBe(true);
    const magic = { ambientLight: 'dark' as const, lightAreas: { '8,5': 'magic' as const } };
    expect(see(base({ ...magic, tokens: [viewer(5, 5, { senses: { darkvision: 120 } })] })).visible.has('8,5')).toBe(false);
    expect(see(base({ ...magic, tokens: [viewer(5, 5, { senses: { magicSight: 120 } })] })).visible.has('8,5')).toBe(true);
    expect(see(base({ ...magic, tokens: [viewer(5, 5, { senses: { blindsight: 30 } })] })).visible.has('8,5')).toBe(true);
  });
  it('daylight everywhere sees exactly as before', () => {
    const s = base({ tokens: [viewer(5, 5)], walls: [wall(8, 0, 8, 10)] });
    const v = see(s);
    expect(v.dim.size).toBe(0);
    expect([...v.visible].sort()).toEqual([...visibleCells(s, B)].sort());
  });
});

describe('players screen', () => {
  it('hides a monster in the dark until it carries a light, and lists dim squares', () => {
    const hero = viewer(0, 5, { light: specFromPreset('torch') });
    const gob = tok(12, 5);
    const sc = (g: Token) => base({ ambientLight: 'dark', tokens: [hero, g], fog: { enabled: true, revealed: [], vision: true } });
    const run = (s: Scenario) => {
      const v = visibility(s, B, lightLevels(s, B));
      return toPlayerScene(s, { ruler: null, camera: null, visible: v.visible, dim: v.dim });
    };
    expect(run(sc(gob)).tokens.map((t) => t.id)).not.toContain(gob.id);
    expect(run(sc({ ...gob, light: specFromPreset('torch') })).tokens.map((t) => t.id)).toContain(gob.id);
    expect(run(sc(gob)).dimCells).toContain('6,5');
  });
});

describe('light sources on the players screen', () => {
  const fog = { enabled: true, revealed: [] as string[], vision: true };
  const run = (s: Scenario) => {
    const v = visibility(s, B, lightLevels(s, B));
    return toPlayerScene(s, { ruler: null, camera: null, visible: v.visible, dim: v.dim });
  };
  it('a burning light is seen from afar, across darkness, but not through walls', () => {
    const far = lamp(15, 5, { name: 'Brazier of secrets' });
    const s = base({ ambientLight: 'dark', fog, tokens: [viewer(0, 5)], lights: [far] });
    const p = run(s);
    expect(p.lights?.map((l) => l.id)).toEqual([far.id]);
    expect(p.lights?.[0].name).toBeUndefined(); // the DM's name for it stays private
    expect(run({ ...s, walls: [wall(8, 0, 8, 10)] }).lights).toBeUndefined();
    expect(run({ ...s, lights: [{ ...far, on: false }] }).lights).toBeUndefined(); // unlit and unseen
  });
  it('a light counts as entered once a party member stands in it', () => {
    const l = lamp(10, 5);
    expect(lightsEnteredBy(base({ tokens: [viewer(0, 5)], lights: [l] })).size).toBe(0);
    expect(lightsEnteredBy(base({ tokens: [viewer(7, 5)], lights: [l] })).has(l.id)).toBe(true); // 15 ft away, in its light
    expect(lightsEnteredBy(base({ tokens: [viewer(7, 5)], lights: [l], walls: [wall(9, 0, 9, 10)] })).size).toBe(0);
  });
});

describe('memory of dark squares', () => {
  it('dark squares go back to black once no one sees them; lit ones stay explored', () => {
    const hero = viewer(0, 5, { light: specFromPreset('torch') });
    const fog = { enabled: true, revealed: [] as string[], vision: true, explored: ['15,5', '3,3'] };
    const s = base({ ambientLight: 'dark', fog, tokens: [hero], lightAreas: { '3,3': 'bright' } });
    const levels = lightLevels(s, B);
    const v = visibility(s, B, levels);
    const p = toPlayerScene(s, { ruler: null, camera: null, visible: v.visible, dim: v.dim, levels });
    expect(p.fog.explored).toEqual(['3,3']);
    expect(p.fog.revealed.includes('15,5')).toBe(false);
  });
});
