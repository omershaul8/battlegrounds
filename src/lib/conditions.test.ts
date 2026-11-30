import { describe as group, expect, it } from 'vitest';
import {
  CONDITIONS, addCustomCondition, describe, exhaustionLevel, hasCondition, removeCondition, setExhaustion, toggleCondition,
} from './conditions';

group('conditions', () => {
  it('has the 15 standard conditions plus extras with unique ids', () => {
    expect(CONDITIONS.filter((c) => c.group === 'Conditions')).toHaveLength(15);
    expect(new Set(CONDITIONS.map((c) => c.id)).size).toBe(CONDITIONS.length);
    for (const c of CONDITIONS) expect(c.path).toMatch(/^[Mm]/);
  });

  it('toggles catalog conditions', () => {
    let l = toggleCondition(undefined, 'poisoned');
    l = toggleCondition(l, 'prone');
    expect(l.map((c) => c.id)).toEqual(['poisoned', 'prone']);
    l = toggleCondition(l, 'poisoned');
    expect(l.map((c) => c.id)).toEqual(['prone']);
    expect(removeCondition(l, 'prone')).toEqual([]);
  });

  it('tracks exhaustion levels 1–6', () => {
    let l = toggleCondition([], 'exhaustion');
    expect(exhaustionLevel(l)).toBe(1);
    l = setExhaustion(l, 4);
    expect(describe(l[0])).toMatchObject({ label: 'Exhaustion 4', text: '4' });
    l = setExhaustion(l, 9);
    expect(exhaustionLevel(l)).toBe(6);
    l = setExhaustion(l, 0);
    expect(hasCondition(l, 'exhaustion')).toBe(false);
    expect(exhaustionLevel(setExhaustion(undefined, 2))).toBe(2);
  });

  it('adds custom conditions once per name', () => {
    let l = addCustomCondition([], '  Hexed ', '#8b5cf6');
    l = addCustomCondition(l, 'hexed', '#f00');
    l = addCustomCondition(l, '   ', '#f00');
    expect(l).toHaveLength(1);
    expect(l[0].id).toMatch(/^custom:/);
    expect(describe(l[0])).toEqual({ label: 'Hexed', color: '#8b5cf6', text: 'H' });
  });

  it('describes catalog conditions with their icon', () => {
    const v = describe({ id: 'stunned' });
    expect(v.label).toBe('Stunned');
    expect(v.path).toBeTruthy();
  });
});
