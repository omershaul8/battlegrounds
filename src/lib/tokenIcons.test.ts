import { describe, expect, it } from 'vitest';
import { ICON_GROUPS, TOKEN_ICONS, getIcon } from './tokenIcons';

describe('token icons', () => {
  it('has unique ids, known groups and path data', () => {
    expect(new Set(TOKEN_ICONS.map((i) => i.id)).size).toBe(TOKEN_ICONS.length);
    for (const i of TOKEN_ICONS) {
      expect(ICON_GROUPS).toContain(i.group);
      expect(i.path).toMatch(/^[Mm]/);
    }
    for (const g of ICON_GROUPS) expect(TOKEN_ICONS.some((i) => i.group === g)).toBe(true);
    expect(ICON_GROUPS).toContain('Mythical');
  });
  it('looks icons up by id', () => {
    expect(getIcon('horse-head')?.label).toBe('Horse');
    expect(getIcon('nope')).toBeUndefined();
    expect(getIcon(undefined)).toBeUndefined();
  });
});
