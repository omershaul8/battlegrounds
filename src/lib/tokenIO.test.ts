import { describe, expect, it } from 'vitest';
import { applyTokenLoad, exportTokens, parseTokens, planTokenLoad } from './tokenIO';
import { newToken } from './scenario';
import { exportScenario, parseScenario } from './scenarioIO';
import { DEFAULT_GRID, type Scenario, type Token } from '../types';

const tok = (name: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  ...newToken({ name, color: '#2f6fed', size: 1, x, y }),
  ...extra,
});
const base = (tokens: Token[]): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens, templates: [], rulerRule: '5-5-5', diagonalLimit: null,
});

describe('token files', () => {
  const fighter = tok('Fighter', 3, 4, {
    party: true, speed: 30, senses: { darkvision: 60 }, light: { preset: 'torch', bright: 20, dim: 20 }, side: 'party', creatureSize: 'medium',
    elevation: 10, conditions: [{ id: 'poisoned' }], discovered: true, vision: { on: true, rangeFt: null }, initBonus: 2,
    trail: [{ x: 2, y: 4 }, { x: 3, y: 4 }],
  });

  it('keep abilities and looks, not place, trail, height or conditions', () => {
    const [s] = parseTokens(exportTokens([fighter]));
    expect(s).toMatchObject({ name: 'Fighter', party: true, speed: 30, senses: { darkvision: 60 }, side: 'party', initBonus: 2, size: 1 });
    expect(s.light?.preset).toBe('torch');
    for (const k of ['id', 'x', 'y', 'start', 'trail', 'elevation', 'conditions', 'discovered']) expect(s).not.toHaveProperty(k);
  });

  it('reject other files with a clear message', () => {
    expect(() => parseTokens('nope')).toThrow(/not valid JSON/);
    const scenario = exportScenario(base([fighter]), 'data:image/png;base64,AA==');
    expect(() => parseTokens(scenario)).toThrow(/scenario file/);
    expect(() => parseScenario(exportTokens([fighter]))).toThrow(/token file/);
    expect(() => parseTokens(JSON.stringify({ app: 'battlegrounds', kind: 'tokens', version: 1, tokens: [{ name: '', size: 1 }] }))).toThrow(/no usable/);
  });

  it('match names ignoring spaces and capitals', () => {
    const plan = planTokenLoad([tok(' fighter ', 0, 0), tok('Goblin', 1, 0)], parseTokens(exportTokens([fighter, tok('Cleric', 0, 0)])));
    expect(plan.updates.map((u) => u.name)).toEqual([' fighter ']);
    expect(plan.adds.map((a) => a.name)).toEqual(['Cleric']);
  });

  it('update a token in place and add new ones without overlapping', () => {
    const old = tok('Fighter', 7, 7, { conditions: [{ id: 'prone' }], trail: [{ x: 6, y: 7 }, { x: 7, y: 7 }], elevation: 5 });
    const s = base([old, tok('Goblin', 0, 0)]);
    const saved = parseTokens(exportTokens([fighter, tok('Cleric', 0, 0), tok('Rogue', 0, 0, { size: 2 })]));
    const next = applyTokenLoad(s, planTokenLoad(s.tokens, saved), { x: 7, y: 7 });
    const f = next.tokens.find((t) => t.name === 'Fighter')!;
    expect(f).toMatchObject({ id: old.id, x: 7, y: 7, elevation: 5, speed: 30, side: 'party', senses: { darkvision: 60 } });
    expect(f.conditions).toEqual([{ id: 'prone' }]);
    expect(f.trail).toEqual(old.trail);
    const added = next.tokens.filter((t) => t.name === 'Cleric' || t.name === 'Rogue');
    expect(added).toHaveLength(2);
    const cells = next.tokens.flatMap((t) => Array.from({ length: t.size * t.size }, (_, i) => `${t.x + (i % t.size)},${t.y + Math.floor(i / t.size)}`));
    expect(new Set(cells).size).toBe(cells.length);
    for (const t of added) expect(t.trail).toEqual([{ x: t.x, y: t.y }]);
  });
});
