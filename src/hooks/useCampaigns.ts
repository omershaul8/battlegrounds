import { useCallback, useEffect, useRef, useState } from 'react';
import type { Scenario } from '../types';
import {
  addParty, addScenarioRef, newCampaign, removeScenario, scenarioRef, sortCampaigns, type Campaign,
} from '../lib/campaigns';
import { deleteScenarioById, loadCampaigns, loadScenarioById, saveCampaigns, saveScenarioById } from '../storage/localStore';
import { makeThumb } from '../lib/thumb';

/** The DM's campaigns (in this browser), saved whenever they change. */
export function useCampaigns() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loaded, setLoaded] = useState(false);
  /** Kept up to date as soon as a change is made (state catches up on the next render). */
  const latest = useRef(campaigns);
  /** The list as last saved, to tell what changed. */
  const saved = useRef<Campaign[]>([]);
  /** Campaign objects made by Drive syncing itself: not changes to send back. */
  const quiet = useRef(new WeakSet<Campaign>());
  /** Told about every change to the list (Drive saving listens here). */
  const listener = useRef<((prev: Campaign[], next: Campaign[], quiet: WeakSet<Campaign>) => void) | null>(null);

  const apply = useCallback((fn: (list: Campaign[]) => Campaign[]) => {
    latest.current = fn(latest.current);
    setCampaigns(latest.current);
  }, []);

  useEffect(() => {
    loadCampaigns()
      .then((list) => {
        saved.current = list;
        latest.current = list;
        setCampaigns(list);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded || campaigns === saved.current) return;
    const prev = saved.current;
    saved.current = campaigns;
    saveCampaigns(campaigns).catch(() => {});
    listener.current?.(prev, campaigns, quiet.current);
  }, [campaigns, loaded]);

  const byId = useCallback((id: string | null | undefined) => (id ? latest.current.find((c) => c.id === id) : undefined), []);
  /** Every campaign, including changes not rendered yet. */
  const all = useCallback(() => latest.current, []);

  /** Change one campaign. */
  const edit = useCallback((id: string, fn: (c: Campaign) => Campaign) => {
    apply((list) => list.map((c) => (c.id === id ? fn(c) : c)));
  }, [apply]);

  /** A change made by Drive syncing (ids of files written): saved here, not sent back to Drive. */
  const editQuiet = useCallback((id: string, fn: (c: Campaign) => Campaign) => {
    apply((list) => list.map((c) => {
      if (c.id !== id) return c;
      const x = fn(c);
      quiet.current.add(x);
      return x;
    }));
  }, [apply]);

  /** The list as read from Drive (new, changed and deleted campaigns from other devices). */
  const replaceFromCloud = useCallback((list: Campaign[]) => {
    const before = new Set(latest.current);
    for (const c of list) if (!before.has(c)) quiet.current.add(c);
    apply(() => list);
  }, [apply]);

  /** A new campaign; with `account`, kept in that Google account's Drive. */
  const create = useCallback((name: string, account?: string | null): Campaign => {
    const c = newCampaign(name, Date.now(), account ?? undefined);
    apply((list) => [...list, c]);
    return c;
  }, [apply]);

  const remove = useCallback(async (id: string) => {
    const c = latest.current.find((x) => x.id === id);
    apply((list) => list.filter((x) => x.id !== id));
    for (const r of c?.scenarios ?? []) await deleteScenarioById(r.id).catch(() => {});
  }, [apply]);

  /** Add a new scenario to a campaign (with the campaign's party); returns its id and the scenario to open. */
  const addScenario = useCallback(async (campaignId: string, s: Scenario, opts: { withParty?: boolean } = {}) => {
    const c = latest.current.find((x) => x.id === campaignId);
    const scenario = c && opts.withParty !== false ? addParty(s, c) : s;
    const ref = scenarioRef(scenario, Date.now(), await makeThumb(scenario.map.blob));
    await saveScenarioById(ref.id, scenario);
    edit(campaignId, (x) => addScenarioRef(x, ref));
    return { id: ref.id, scenario };
  }, [edit]);

  const removeScenarioFrom = useCallback(async (campaignId: string, scenarioId: string) => {
    edit(campaignId, (c) => removeScenario(c, scenarioId));
    await deleteScenarioById(scenarioId).catch(() => {});
  }, [edit]);

  const duplicateScenario = useCallback(async (campaignId: string, scenarioId: string) => {
    const s = await loadScenarioById(scenarioId);
    const c = latest.current.find((x) => x.id === campaignId);
    const from = c?.scenarios.find((r) => r.id === scenarioId);
    if (!s || !c || !from) return;
    const copy = { ...s, name: `${from.name} copy` };
    const ref = { ...scenarioRef(copy), ...(from.thumb ? { thumb: from.thumb } : {}) };
    await saveScenarioById(ref.id, copy);
    edit(campaignId, (x) => addScenarioRef(x, ref));
  }, [edit]);

  return {
    campaigns: sortCampaigns(campaigns), loaded, byId, all, edit, editQuiet, replaceFromCloud, listener, create, remove, addScenario, removeScenarioFrom,
    duplicateScenario,
  };
}

export type CampaignsStore = ReturnType<typeof useCampaigns>;
