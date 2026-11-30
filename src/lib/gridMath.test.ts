import { describe, expect, it } from 'vitest';
import {
  cellSizeFromPoints,
  fitView,
  gridLines,
  imageToScreen,
  offsetThroughPoint,
  screenToImage,
  zoomAt,
} from './gridMath';

describe('gridMath', () => {
  it('round-trips screen/image coordinates', () => {
    const view = { x: 30, y: -20, scale: 2.5 };
    const p = { x: 123, y: 45 };
    const back = screenToImage(imageToScreen(p, view), view);
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('zoomAt keeps the anchor point fixed', () => {
    const view = { x: 10, y: 20, scale: 1 };
    const anchor = { x: 200, y: 150 };
    const before = screenToImage(anchor, view);
    const next = zoomAt(view, anchor, 2);
    const after = screenToImage(anchor, next);
    expect(next.scale).toBe(2);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('fitView centers the image', () => {
    const v = fitView(1000, 500, 500, 500, 0);
    expect(v.scale).toBeCloseTo(0.5);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeCloseTo(125);
  });

  it('computes cell size from two points', () => {
    expect(cellSizeFromPoints({ x: 10, y: 10 }, { x: 110, y: 12 }, 4)).toBe(25);
    expect(() => cellSizeFromPoints({ x: 0, y: 0 }, { x: 1, y: 1 }, 0)).toThrow();
  });

  it('offsetThroughPoint wraps into one cell', () => {
    const o = offsetThroughPoint({ x: 130, y: -10 }, 50);
    expect(o).toEqual({ x: 30, y: 40 });
  });

  it('gridLines respects offset and length', () => {
    expect(gridLines(100, 25, 10)).toEqual([10, 35, 60, 85]);
    expect(gridLines(100, 0, 0)).toEqual([]);
  });
});
