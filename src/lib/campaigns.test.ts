import { describe, expect, it, vi } from 'vitest';
import {
  addParty, addScenarioRef, lastPlayedRef, markPlayed, newCampaign, removeScenario, renameScenario, scenarioRef,
  sortCampaigns, timeAgo, withParty,
} from './campaigns';
import { newScenario, newToken } from './scenario';
import { DEFAULT_GRID } from '../types';

const store = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (k: string) => store.get(k),
  set: async (k: string, v: unknown) => void store.set(k, v),
  del: async (k: string) => void store.delete(k),
}));

const scn = (name: string) => newScenario(`${name}.png`, new Blob(), { ...DEFAULT_GRID });

describe('campaigns', () => {
  it('hold scenarios, a last-played marker and a party', () => {
    let c = newCampaign('  Lost Mine ', 1000);
    expect(c.name).toBe('Lost Mine');
    const cave = scenarioRef(scn('Goblin cave'), 2000);
    const keep = scenarioRef(scn('Cragmaw'), 3000);
    c = addScenarioRef(addScenarioRef(c, cave), keep);
    expect(c.scenarios.map((r) => r.name)).toEqual(['Goblin cave', 'Cragmaw']);
    c = markPlayed(c, cave.id, 5000);
    expect(lastPlayedRef(c)?.name).toBe('Goblin cave');
    c = renameScenario(c, cave.id, 'Cave of goblins', 6000);
    expect(lastPlayedRef(c)?.name).toBe('Cave of goblins');
    expect(renameScenario(c, cave.id, '   ')).toBe(c);
    c = removeScenario(c, cave.id);
    expect(c.scenarios).toHaveLength(1);
    expect(c.lastPlayed).toBeUndefined();
  });

  it('add the party to a new scenario, without positions or trails', () => {
    const fighter = { ...newToken({ name: 'Fighter', color: '#2f6fed', size: 1, x: 9, y: 9 }), party: true, speed: 30 };
    const c = withParty(newCampaign('X'), [fighter]);
    expect(c.party[0]).not.toHaveProperty('x');
    const s = addParty(scn('Map'), c, { x: 2, y: 2 });
    expect(s.tokens).toHaveLength(1);
    expect(s.tokens[0]).toMatchObject({ name: 'Fighter', speed: 30, x: 2, y: 2 });
    expect(s.tokens[0].id).not.toBe(fighter.id);
    expect(addParty(scn('Map'), newCampaign('Empty')).tokens).toHaveLength(0);
  });

  it('sort by latest activity and say how long ago', () => {
    const a = { ...newCampaign('A', 1000) };
    const b = markPlayed(newCampaign('B', 500), 'x', 9000);
    expect(sortCampaigns([a, b]).map((c) => c.name)).toEqual(['B', 'A']);
    const now = 10 * 86400_000;
    expect(timeAgo(now - 20_000, now)).toBe('just now');
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5 minutes ago');
    expect(timeAgo(now - 86400_000, now)).toBe('yesterday');
    expect(timeAgo(now - 3 * 86400_000, now)).toBe('3 days ago');
  });
});

describe('local campaign store', () => {
  it('turns the old single autosave into "My campaign" once, keeping the old save', async () => {
    const { loadCampaigns, loadScenarioById } = await import('../storage/localStore');
    store.clear();
    expect(await loadCampaigns()).toEqual([]);
    const old = scn('Old map');
    store.set('battlegrounds:scenario', old);
    const list = await loadCampaigns();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('My campaign');
    expect(list[0].scenarios[0].name).toBe('Old map');
    expect((await loadScenarioById(list[0].scenarios[0].id))?.name).toBe('Old map');
    expect(store.has('battlegrounds:scenario')).toBe(true);
    expect(await loadCampaigns()).toEqual(list); // no second migration
  });
});
