import { describe, expect, it } from 'vitest';
import { TIPS, nextTip } from './tips';

describe('loading tips', () => {
  it('has 20 tips, none empty or repeated', () => {
    expect(TIPS).toHaveLength(20);
    expect(TIPS.every((t) => t.trim().length > 0)).toBe(true);
    expect(new Set(TIPS).size).toBe(TIPS.length);
  });

  it('never shows the same tip twice in a row and reaches every tip', () => {
    let prev: string | null = null;
    const shown = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const t = nextTip(prev);
      expect(t).not.toBe(prev);
      shown.add(t);
      prev = t;
    }
    expect(shown.size).toBe(TIPS.length);
    expect(nextTip(TIPS[0], () => 0.9999)).not.toBe(TIPS[0]);
    expect(nextTip(null, () => 0)).toBe(TIPS[0]);
  });
});
