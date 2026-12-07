import { describe, expect, it } from 'vitest';
import { combineDifficult, combineSteps, creatureRuleFor, hostile, sideOf, sizeOf, trimToEndable } from './creatures';
import { moveToken, newToken, tokenZAt } from './scenario';
import { pathDistanceFt } from './distance';
import { reachableCells } from './reach';
import { parseScenario, exportScenario } from './scenarioIO';
import { toPlayerScene, tokensPlayersSee } from './playerView';
import { DEFAULT_GRID, type Scenario, type Token } from '../types';

const tok = (id: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  ...newToken({ name: id, color: '#2f6fed', size: 1, x, y }),
  id,
  speed: 30,
  ...extra,
});
const enemy = (id: string, x: number, y: number, extra: Partial<Token> = {}) => tok(id, x, y, { color: '#d93a3a', ...extra });
const ally = (id: string, x: number, y: number, extra: Partial<Token> = {}) => tok(id, x, y, { color: '#2fa84f', ...extra });
const base = (p: Partial<Scenario>): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [], templates: [], rulerRule: '5-5-5', diagonalLimit: null, ...p,
});

/** Drag `id` to (x, y) the way the map does. */
function drag(s: Scenario, id: string, x: number, y: number): Token {
  const t = s.tokens.find((o) => o.id === id)!;
  const zAt = s.elevation ? tokenZAt(s.elevation, t) : undefined;
  const c = creatureRuleFor(s, t, zAt);
  let moved = moveToken(t, x, y, s.diagonalLimit, combineSteps(undefined, c), zAt, combineDifficult(undefined, c?.isDifficult));
  if (c && !s.endInOccupied && moved !== t) moved = trimToEndable(moved, c.canEnd);
  return moved;
}
const ft = (t: Token) => pathDistanceFt(t.trail, '5-5-5');

describe('sides and sizes', () => {
  it('falls back to the colour and the squares', () => {
    expect(sideOf(tok('a', 0, 0))).toBe('party');
    expect(sideOf(enemy('a', 0, 0))).toBe('enemy');
    expect(sideOf(tok('a', 0, 0, { color: '#123456' }))).toBe('neutral');
    expect(sideOf(enemy('a', 0, 0, { side: 'ally' }))).toBe('ally');
    expect(sizeOf(tok('a', 0, 0))).toBe('medium');
    expect(sizeOf(tok('a', 0, 0, { size: 2 }))).toBe('large');
    expect(sizeOf(tok('a', 0, 0, { creatureSize: 'tiny' }))).toBe('tiny');
  });
  it('knows who is hostile', () => {
    expect(hostile(tok('a', 0, 0), enemy('b', 0, 0))).toBe(true);
    expect(hostile(tok('a', 0, 0, { side: 'summon' }), ally('b', 0, 0))).toBe(false);
    expect(hostile(tok('a', 0, 0, { side: 'neutral' }), enemy('b', 0, 0))).toBe(false);
  });
});

describe('moving around creatures (2014)', () => {
  it('stops at a hostile creature of a similar size', () => {
    const s = base({ tokens: [tok('F', 0, 0), enemy('G', 2, 0)] });
    expect(drag(s, 'F', 4, 0).x).toBe(1);
  });
  it('passes a hostile creature two sizes apart, at double cost', () => {
    const huge = base({ tokens: [tok('F', 0, 1), enemy('O', 2, 0, { size: 3 })] });
    const m = drag(huge, 'F', 6, 1);
    expect(m.x).toBe(6);
    expect(ft(m)).toBe(45); // 3 squares inside the ogre cost double
    const tiny = base({ tokens: [tok('F', 0, 0), enemy('R', 2, 0, { creatureSize: 'tiny' })] });
    expect(drag(tiny, 'F', 4, 0).x).toBe(4);
  });
  it('passes an ally at double cost but does not stop in its space', () => {
    const s = base({ tokens: [tok('F', 0, 0), ally('A', 2, 0)] });
    const through = drag(s, 'F', 3, 0);
    expect(through.x).toBe(3);
    expect(ft(through)).toBe(20);
    expect(drag(s, 'F', 2, 0).x).toBe(1);
    expect(drag({ ...s, endInOccupied: true }, 'F', 2, 0).x).toBe(2);
  });
  it('lets downed creatures and nimble movers through; objects block', () => {
    const down = base({ tokens: [tok('F', 0, 0), enemy('G', 2, 0, { conditions: [{ id: 'unconscious' }] })] });
    expect(drag(down, 'F', 4, 0).x).toBe(4);
    const nimble = base({ tokens: [tok('H', 0, 0, { creatureSize: 'small', nimble: true }), enemy('G', 2, 0)] });
    expect(drag(nimble, 'H', 4, 0).x).toBe(4);
    const smallFoe = base({ tokens: [tok('H', 0, 0, { creatureSize: 'small', nimble: true }), enemy('K', 2, 0, { creatureSize: 'small' })] });
    expect(drag(smallFoe, 'H', 4, 0).x).toBe(1);
    const crate = base({ tokens: [tok('F', 0, 0), tok('C', 2, 0, { color: '#6b7280' })] });
    expect(drag(crate, 'F', 4, 0).x).toBe(1);
  });
  it('lets flyers pass over creatures shorter than their height', () => {
    const s = base({ tokens: [tok('B', 0, 0, { elevation: 5 }), enemy('G', 2, 0)] });
    const m = drag(s, 'B', 4, 0);
    expect(m.x).toBe(4);
    expect(m.trail.some((p) => p.difficult)).toBe(false);
    const large = base({ tokens: [tok('B', 0, 1, { elevation: 5 }), enemy('L', 2, 0, { size: 2 })] });
    expect(drag(large, 'B', 5, 1).x).toBe(1);
  });
  it('can be switched off', () => {
    const s = base({ tokens: [tok('F', 0, 0), enemy('G', 2, 0)], creaturesBlock: false });
    expect(drag(s, 'F', 2, 0).x).toBe(2);
  });
});

describe('moving around creatures (2024)', () => {
  it('passes allies and Tiny creatures at normal cost, and incapacitated foes', () => {
    const s = base({ creatureRules: '2024', tokens: [tok('F', 0, 0), ally('A', 1, 0), enemy('R', 2, 0, { creatureSize: 'tiny' })] });
    const m = drag(s, 'F', 3, 0);
    expect(m.x).toBe(3);
    expect(ft(m)).toBe(15);
    const inc = base({ creatureRules: '2024', tokens: [tok('F', 0, 0), enemy('G', 1, 0, { conditions: [{ id: 'incapacitated' }] })] });
    expect(ft(drag(inc, 'F', 2, 0))).toBe(15);
  });
  it('blocks a neutral creature of a similar size', () => {
    const s = base({ creatureRules: '2024', tokens: [tok('F', 0, 0), tok('N', 1, 0, { side: 'neutral' })] });
    expect(drag(s, 'F', 3, 0).x).toBe(0);
    expect(drag({ ...s, creatureRules: undefined }, 'F', 3, 0).x).toBe(3);
  });
});

describe('movement range with creatures', () => {
  it('goes around a line of enemies and never ends on an ally', () => {
    const goblins = [0, 1, 2, 3, 4].map((y) => enemy(`G${y}`, 6, 3 + y));
    const t = tok('F', 5, 5);
    const s = base({ tokens: [t, ...goblins, ally('A', 4, 5)] });
    const r = reachableCells(s, t, 30);
    expect(r.has('6,5')).toBe(false);
    expect(r.has('4,5')).toBe(false); // ally: pass through only
    expect(r.has('3,5')).toBe(true);
    expect(r.get('7,5')).toBe(30); // around the end of the line: 3 squares up, 3 down
  });
  it('can ignore creatures the players do not see', () => {
    const t = tok('F', 0, 0);
    const s = base({ tokens: [t, enemy('G', 1, 0)] });
    expect(reachableCells(s, t, 10).has('1,0')).toBe(false);
    expect(reachableCells(s, t, 10, undefined, [t]).get('1,0')).toBe(5);
  });
});

describe('scenario files', () => {
  it('keep the creature settings', () => {
    const s = base({ creaturesBlock: false, creatureRules: '2024', endInOccupied: true, tokens: [tok('F', 0, 0, { side: 'enemy', creatureSize: 'small', nimble: true })] });
    const back = parseScenario(exportScenario(s, 'data:image/png;base64,AA=='));
    expect(back.creaturesBlock).toBe(false);
    expect(back.creatureRules).toBe('2024');
    expect(back.endInOccupied).toBe(true);
    expect(back.tokens[0]).toMatchObject({ side: 'enemy', creatureSize: 'small', nimble: true });
    const old = parseScenario(exportScenario(base({}), 'data:image/png;base64,AA=='));
    expect(old.creaturesBlock).toBeUndefined();
    expect(old.creatureRules).toBeUndefined();
  });
});

describe('players screen', () => {
  it('gets the range computed without hidden creatures, never the DM copy', () => {
    const s = base({ tokens: [tok('F', 0, 0)] });
    const scene = toPlayerScene(s, {
      ruler: null,
      camera: null,
      reach: { tokenId: 'F', cells: ['0,0'], playerCells: ['0,0', '1,0'], movedFt: 0, speedFt: 30 },
    });
    expect(scene.reach?.cells).toEqual(['0,0', '1,0']);
    expect(scene.reach && 'playerCells' in scene.reach).toBe(false);
  });
  it('lists the tokens players see', () => {
    const s = base({ tokens: [tok('F', 0, 0), enemy('G', 1, 0, { hidden: true })] });
    expect(tokensPlayersSee(s, null, null).map((t) => t.id)).toEqual(['F']);
  });
});
