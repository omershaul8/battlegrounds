import { describe, expect, it } from 'vitest';
import { areaLines, areasAt, difficultAt, difficultCells, minutesToRounds, roundsLabel, tickAreas } from './areaEffects';
import { nextTurn, startCombat } from './initiative';
import { moveToken, newToken } from './scenario';
import { pathDistanceFt } from './distance';
import { parseScenario } from './scenarioIO';
import { toPlayerScene } from './playerView';
import { DEFAULT_GRID, type Scenario, type Template, type Token } from '../types';

const tok = (id: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({ ...newToken({ name: id, color: '#d93a3a', size: 1, x, y }), id, ...extra });
const area = (p: Partial<Template> = {}): Template => ({ id: 'a1', kind: 'circle', origin: { x: 5, y: 5 }, sizeFt: 10, angle: 0, color: '#f00', ...p });
const base = (p: Partial<Scenario>): Scenario => ({
  name: 's', map: { name: 'm', blob: new Blob() }, grid: DEFAULT_GRID, tokens: [], templates: [], rulerRule: '5-5-5', diagonalLimit: null, ...p,
});

describe('time', () => {
  it('turns minutes into rounds of 6 seconds', () => {
    expect(minutesToRounds(1)).toBe(10);
    expect(minutesToRounds(10)).toBe(100);
    expect(minutesToRounds(0.1)).toBe(1);
    expect(minutesToRounds(0.01)).toBe(1);
    expect(roundsLabel(10)).toBe('10 rounds (1 min)');
    expect(roundsLabel(3)).toBe('3 rounds (18 s)');
    expect(roundsLabel(1, true)).toBe('1 rd (6 s)');
    expect(roundsLabel(15, true)).toBe('15 rds (1.5 min)');
  });
});

describe('durations', () => {
  const druid = tok('Druid', 0, 0);
  const gob = tok('Gob', 9, 9);
  const spike = area({ name: 'Spike Growth', caster: 'Druid', damage: { dice: '2d4', type: 'piercing', rounds: 2 }, movement: { kind: 'difficult', rounds: 2 } });

  it('counts down on the caster’s turn start and removes the area when its effects end', () => {
    let s = base({ tokens: [druid, gob], templates: [spike] });
    s = tickAreas(s, 'Gob', 'start');
    expect(s.templates[0].damage?.rounds).toBe(2);
    s = tickAreas(s, 'Druid', 'end'); // counts at the start, not the end
    expect(s.templates[0].damage?.rounds).toBe(2);
    s = tickAreas(s, 'Druid', 'start');
    expect(s.templates[0].damage?.rounds).toBe(1);
    expect(areaLines(s.templates[0])).toEqual(['Spike Growth', '⚔ 2d4 piercing · 1 rd (6 s)', '⛰ Difficult terrain · 1 rd (6 s)']);
    s = tickAreas(s, 'Druid', 'start');
    expect(s.templates).toHaveLength(0);
  });

  it('keeps an area while an untimed effect remains', () => {
    const a = area({ caster: 'Druid', damage: { dice: '1d6', type: 'fire', rounds: 1 }, movement: { kind: 'speed', note: 'halved' } });
    const s = tickAreas(base({ tokens: [druid], templates: [a] }), 'Druid', 'start');
    expect(s.templates[0].damage).toBeUndefined();
    expect(s.templates[0].movement?.note).toBe('halved');
  });

  it('runs through initiative: end of the caster’s turn, or by round without a caster', () => {
    const endOfTurn = area({ id: 'e', caster: 'Druid', tick: 'end', damage: { dice: '1d6', type: 'fire', rounds: 1 } });
    const byRound = area({ id: 'r', damage: { dice: '1d6', type: 'cold', rounds: 2 } });
    let s = startCombat(base({ tokens: [druid, gob], templates: [endOfTurn, byRound] }));
    s = nextTurn(s); // Druid's turn starts
    expect(s.templates.map((t) => t.id)).toEqual(['e', 'r']);
    s = nextTurn(s); // Druid's turn ends -> end-of-turn effect with 1 round ends
    expect(s.templates.map((t) => t.id)).toEqual(['r']);
    s = nextTurn(s); // new round
    expect(s.templates[0].damage?.rounds).toBe(1);
    s = nextTurn(s);
    s = nextTurn(s); // another new round
    expect(s.templates).toHaveLength(0);
  });
});

describe('who is inside, difficult terrain', () => {
  it('finds creatures whose footprint touches the area', () => {
    const a = area({ origin: { x: 5, y: 5 }, sizeFt: 5, movement: { kind: 'difficult' } });
    expect(areasAt([a], tok('A', 5, 5))).toHaveLength(1);
    expect(areasAt([a], tok('B', 3, 3, { size: 2 }))).toHaveLength(1); // Large, its corner square (4,4) is inside
    expect(areasAt([a], tok('C', 8, 8))).toHaveLength(0);
    expect(areasAt([area({ origin: { x: 5, y: 5 } })], tok('D', 5, 5))).toHaveLength(0); // no effects
  });

  it('doubles the cost of steps into difficult terrain', () => {
    const cells = difficultCells([area({ kind: 'cube', origin: { x: 2, y: 0 }, sizeFt: 10, angle: 45, movement: { kind: 'difficult' } })]);
    expect(cells.has('2,0') && cells.has('3,1')).toBe(true);
    const t = tok('T', 0, 0);
    const moved = moveToken(t, 5, 0, null, undefined, undefined, difficultAt(cells, 1));
    expect(moved.trail.map((p) => !!p.difficult)).toEqual([false, false, true, true, false, false]);
    expect(pathDistanceFt(moved.trail, '5-5-5')).toBe(35); // 5 + 10 + 10 + 5 + 5
    // Climbing in difficult terrain: 2 extra per foot.
    expect(pathDistanceFt([{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 5, climb: 5, difficult: true }], '5-5-5')).toBe(20);
  });
});

describe('files and players', () => {
  it('keeps area effects in files, and old files without them still load', () => {
    const a = area({ name: 'Web', caster: 'Druid', tick: 'end', movement: { kind: 'difficult', rounds: 10 } });
    const json = JSON.stringify({ app: 'battlegrounds', version: 1, name: 's', map: { name: 'm', dataUrl: 'data:image/png;base64,AA==' }, tokens: [], templates: [a, area({ id: 'old' })] });
    const s = parseScenario(json);
    expect(s.templates[0]).toEqual(a);
    expect(s.templates[1].damage).toBeUndefined();
  });
  it('sends effects to players but not who cast them', () => {
    const a = area({ name: 'Web', caster: 'Druid', movement: { kind: 'difficult', rounds: 10 } });
    const p = toPlayerScene(base({ tokens: [tok('Druid', 0, 0, { hidden: true })], templates: [a, area({ id: 'h', hidden: true })] }), { ruler: null, camera: null });
    expect(p.templates).toHaveLength(1);
    expect(p.templates[0].caster).toBeUndefined();
    expect(p.templates[0].movement?.rounds).toBe(10);
  });
});
