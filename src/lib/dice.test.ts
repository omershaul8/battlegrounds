import { describe, expect, it } from 'vitest';
import { DiceError, addDie, addToPool, applyAdvantage, cryptoDie, formatDice, parseDice, poolFormula, poolSize, removeDie, rollTerms, shiftModifier } from './dice';

/** Die that returns the given values in order. */
const seq = (...vals: number[]) => {
  let i = 0;
  return () => vals[i++];
};

describe('dice notation', () => {
  it('parses dice, keeps and modifiers', () => {
    expect(formatDice(parseDice('d20+5'))).toBe('1d20 + 5');
    expect(formatDice(parseDice(' 2D6 + 1d4 - 1 '))).toBe('2d6 + 1d4 - 1');
    expect(formatDice(parseDice('4d6k3'))).toBe('4d6kh3');
    expect(formatDice(parseDice('2d20kl1'))).toBe('2d20kl1');
    expect(formatDice(parseDice('d%'))).toBe('1d100');
    expect(formatDice(parseDice('-1+d8'))).toBe('-1 + 1d8');
  });

  it('rejects bad input with a readable message', () => {
    expect(() => parseDice('')).toThrow(DiceError);
    expect(() => parseDice('2d6 3')).toThrow(/Can't read/);
    expect(() => parseDice('fireball')).toThrow(/Can't read/);
    expect(() => parseDice('500d6')).toThrow(/between 1 and 100 dice/);
    expect(() => parseDice('1d1')).toThrow(/sides/);
    expect(() => parseDice('2d6kh3')).toThrow(/keep 3 of 2/);
  });
});

describe('rolling', () => {
  it('sums dice and modifiers', () => {
    const r = rollTerms(parseDice('2d6+1d4-2'), seq(3, 5, 4));
    expect(r.total).toBe(10);
    expect(r.terms.map((t) => t.subtotal)).toEqual([8, 4, -2]);
  });

  it('keeps highest or lowest dice', () => {
    const r = rollTerms(parseDice('4d6kh3'), seq(2, 6, 1, 4));
    expect(r.total).toBe(12);
    const t = r.terms[0];
    // Rolled 2, 6, 1, 4: the 1 is dropped.
    expect(t.kind === 'dice' && t.rolls.map((x) => x.kept)).toEqual([true, true, false, true]);
    const low = rollTerms(parseDice('2d20kl1'), seq(15, 7));
    expect(low.total).toBe(7);
  });

  it('flags natural 20 and natural 1 on a single kept d20', () => {
    expect(rollTerms(parseDice('1d20+3'), seq(20)).natural).toBe(20);
    expect(rollTerms(parseDice('2d20kh1'), seq(1, 20)).natural).toBe(20);
    expect(rollTerms(parseDice('2d20kl1'), seq(1, 20)).natural).toBe(1);
    expect(rollTerms(parseDice('1d20+1d20'), seq(20, 20)).natural).toBeUndefined();
    expect(rollTerms(parseDice('1d6'), seq(1)).natural).toBeUndefined();
  });

  it('applies advantage and disadvantage to a plain d20', () => {
    const adv = applyAdvantage(parseDice('1d20+4'), 'advantage');
    expect(adv.applied).toBe(true);
    expect(formatDice(adv.terms)).toBe('2d20kh1 + 4');
    expect(formatDice(applyAdvantage(parseDice('d20'), 'disadvantage').terms)).toBe('2d20kl1');
    expect(applyAdvantage(parseDice('2d6'), 'advantage').applied).toBe(false);
  });

  it('crypto die stays in range', () => {
    for (let i = 0; i < 2000; i++) {
      const v = cryptoDie(6);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
    }
  });
});

describe('formula builder', () => {
  it('adds dice to the formula', () => {
    expect(addDie('', 20)).toBe('1d20');
    expect(addDie('1d20', 20)).toBe('2d20');
    expect(addDie('1d20+5', 6)).toBe('1d20 + 1d6 + 5');
  });
  it('shifts the modifier', () => {
    expect(shiftModifier('1d20', 1)).toBe('1d20 + 1');
    expect(shiftModifier('1d20+1', -2)).toBe('1d20 - 1');
    expect(shiftModifier('1d20+1', -1)).toBe('1d20');
  });
});

describe('dice pools', () => {
  it('adds, removes one, removes a kind, and writes the formula', () => {
    let p = addToPool(addToPool(addToPool({}, 6), 6), 4);
    expect(poolSize(p)).toBe(3);
    expect(poolFormula(p, 5)).toBe('1d4 + 2d6 + 5');
    expect(poolFormula(p, -1)).toBe('1d4 + 2d6 - 1');
    p = removeDie(p, 6);
    expect(p).toEqual({ 4: 1, 6: 1 });
    p = removeDie(p, 4, true);
    expect(p).toEqual({ 6: 1 });
    expect(poolFormula(removeDie(p, 6), 3)).toBe('');
    const parsed = parseDice(poolFormula({ 20: 1, 100: 2 }, 2));
    expect(parsed).toHaveLength(3);
  });
});
