import { describe, expect, it } from 'vitest';
import { newToken } from './scenario';
import type { Token } from '../types';
import { areaCaught, cleanMeasure, rangeCells, shownMeasure, tokenRulerLabel } from './measures';

const tok = (id: string, x: number, y: number, p: Partial<Token> = {}): Token => ({ ...newToken({ name: id, color: '#2f6fed', size: 1, x, y }), id, ...p });

describe("players' measuring tools", () => {
  it('rings the squares within range of the token edge, by the grid rule', () => {
    const med = tok('a', 10, 10);
    const r555 = rangeCells(med, 30, '5-5-5');
    expect(r555.size).toBe(13 * 13);
    expect(r555.has('16,16')).toBe(true);
    expect(r555.has('17,10')).toBe(false);
    const r5105 = rangeCells(med, 30, '5-10-5');
    expect(r5105.size).toBeLessThan(r555.size);
    expect(r5105.has('16,16')).toBe(false); // 6 diagonals = 45 ft
    expect(r5105.has('14,14')).toBe(true); // 4 diagonals = 30 ft
    // A Large creature measures from its edge.
    const large = rangeCells(tok('b', 10, 10, { size: 2 }), 5, '5-5-5');
    expect(large.size).toBe(4 * 4);
  });

  it('labels token to token like the DM, without cover', () => {
    const a = tok('a', 0, 0);
    const b = tok('b', 3, 0);
    expect(tokenRulerLabel({ a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, from: 'a', to: 'b' }, [a, b], undefined, '5-5-5')).toBe('15 ft');
    const flyer = tok('b', 3, 0, { elevation: 30 });
    expect(tokenRulerLabel({ a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, from: 'a', to: 'b' }, [a, flyer], undefined, '5-5-5')).toMatch(/^30 ft · ↑30 ft · straight line/);
    expect(tokenRulerLabel({ a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, from: 'gone' }, [a], undefined, '5-5-5')).toBeNull();
  });

  it('lists the creatures a planned area would catch, of those given', () => {
    const area = { kind: 'circle' as const, origin: { x: 5, y: 5 }, sizeFt: 10, angle: 0 };
    const tokens = [tok('in', 5, 5), tok('edge', 6, 5), tok('out', 12, 5)];
    expect(areaCaught(area, tokens).map((t) => t.id)).toEqual(['in', 'edge']);
    expect(areaCaught(area, [tokens[2]])).toEqual([]);
    expect(shownMeasure('Ana', '#f00', { area }, { tokens, templates: [], rulerRule: '5-5-5', diagonalLimit: 1 })?.label).toBe('10 ft circle');
  });

  it("checks what a player shows everyone (shapes, sizes, the player's own token for a range)", () => {
    const ids = new Set(['a', 'b']);
    const own = new Set(['a']);
    expect(cleanMeasure({ area: { kind: 'circle', origin: { x: 1.26, y: 2 }, sizeFt: 20, angle: 0 } }, ids, own)).toEqual({ area: { kind: 'circle', origin: { x: 1.5, y: 2 }, sizeFt: 20, angle: 0 } });
    expect(cleanMeasure({ area: { kind: 'blob', origin: { x: 1, y: 2 }, sizeFt: 20, angle: 0 } }, ids, own)).toBeNull();
    expect(cleanMeasure({ area: { kind: 'cone', origin: { x: 1, y: 2 }, sizeFt: 9000, angle: 0 } }, ids, own)).toBeNull();
    expect(cleanMeasure({ range: { tokenId: 'a', ft: 30 } }, ids, own)).toEqual({ range: { tokenId: 'a', ft: 30 } });
    expect(cleanMeasure({ range: { tokenId: 'b', ft: 30 } }, ids, own)).toBeNull();
    expect(cleanMeasure({ ruler: { a: { x: 0, y: 0 }, b: { x: 2, y: 0 }, from: 'a', to: 'nope' } }, ids, own)).toEqual({ ruler: { a: { x: 0, y: 0 }, b: { x: 2, y: 0 }, from: 'a' } });
    expect(cleanMeasure({ ruler: { a: { x: 'x' }, b: { x: 2, y: 0 } } }, ids, own)).toBeNull();
    expect(cleanMeasure(null, ids, own)).toBeNull();
  });
});
