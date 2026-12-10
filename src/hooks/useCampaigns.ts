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
  const latest = useRef(campaigns);
  latest.current = campaigns;

  useEffect(() => {
    loadCampaigns()
      .then((list) => setCampaigns(list))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (loaded) saveCampaigns(campaigns).catch(() => {});
  }, [campaigns, loaded]);

  const byId = useCallback((id: string | null | undefined) => (id ? latest.current.find((c) => c.id === id) : undefined), []);

  /** Change one campaign. */
  const edit = useCallback((id: string, fn: (c: Campaign) => Campaign) => {
    setCampaigns((list) => list.map((c) => (c.id === id ? fn(c) : c)));
  }, []);

  const create = useCallback((name: string): Campaign => {
    const c = newCampaign(name);
    setCampaigns((list) => [...list, c]);
    return c;
  }, []);

  const remove = useCallback(async (id: string) => {
    const c = latest.current.find((x) => x.id === id);
    setCampaigns((list) => list.filter((x) => x.id !== id));
    for (const r of c?.scenarios ?? []) await deleteScenarioById(r.id).catch(() => {});
  }, []);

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

  return { campaigns: sortCampaigns(campaigns), loaded, byId, edit, create, remove, addScenario, removeScenarioFrom, duplicateScenario };
}

export type CampaignsStore = ReturnType<typeof useCampaigns>;
