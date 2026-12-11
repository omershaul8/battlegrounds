import { del, get, set } from 'idb-keyval';
import type { Scenario } from '../types';
import { addScenarioRef, newCampaign, scenarioRef, type Campaign } from '../lib/campaigns';
import { loadScenario as loadOldScenario, normalizeScenario } from '../lib/storage';

/** Campaigns kept in this browser (IndexedDB): the list, and each scenario under its own key. */
const CAMPAIGNS = 'battlegrounds:campaigns';
const scenarioKey = (id: string) => `battlegrounds:scn:${id}`;

/**
 * The campaigns in this browser. On the first run after campaigns arrived, the single autosaved scenario of earlier
 * versions becomes the campaign "My campaign" (the old save is left in place as a backup).
 */
export async function loadCampaigns(): Promise<Campaign[]> {
  const list = await get<Campaign[]>(CAMPAIGNS);
  if (Array.isArray(list)) return list;
  const old = await loadOldScenario().catch(() => undefined);
  if (!old) return [];
  const ref = scenarioRef(old);
  const campaign = addScenarioRef(newCampaign('My campaign'), ref);
  await set(scenarioKey(ref.id), old);
  await set(CAMPAIGNS, [campaign]);
  return [campaign];
}

export async function saveCampaigns(list: Campaign[]): Promise<void> {
  await set(CAMPAIGNS, list);
}

/** Some browsers (e.g. some private windows) can't store a picture file in IndexedDB; then the map is stored as bytes. */
type Stored = Scenario | (Omit<Scenario, 'map'> & { map: { name: string; bytes: ArrayBuffer; type: string } });

export async function loadScenarioById(id: string): Promise<Scenario | undefined> {
  const s = await get<Stored>(scenarioKey(id));
  if (!s) return undefined;
  const m = s.map as { name: string; blob?: Blob; bytes?: ArrayBuffer; type?: string };
  const map = m.blob ? { name: m.name, blob: m.blob } : { name: m.name, blob: new Blob([m.bytes ?? new ArrayBuffer(0)], { type: m.type ?? 'image/png' }) };
  return normalizeScenario({ ...(s as Scenario), map });
}

export async function saveScenarioById(id: string, s: Scenario): Promise<void> {
  try {
    await set(scenarioKey(id), s);
  } catch {
    const bytes = await s.map.blob.arrayBuffer();
    await set(scenarioKey(id), { ...s, map: { name: s.map.name, bytes, type: s.map.blob.type } } satisfies Stored);
  }
}

export async function deleteScenarioById(id: string): Promise<void> {
  await del(scenarioKey(id));
}

/** Where the DM was: the campaign and scenario to come back to (this browser only). */
export interface Active {
  campaignId: string | null;
  scenarioId: string | null;
}
const ACTIVE = 'battlegrounds:active';
const WELCOMED = 'battlegrounds:welcomed';

export function loadActive(): Active {
  try {
    const a = JSON.parse(localStorage.getItem(ACTIVE) ?? 'null') as Active | null;
    return { campaignId: a?.campaignId ?? null, scenarioId: a?.scenarioId ?? null };
  } catch {
    return { campaignId: null, scenarioId: null };
  }
}

export function saveActive(a: Active): void {
  try {
    localStorage.setItem(ACTIVE, JSON.stringify(a));
  } catch {
    /* storage unavailable */
  }
}

/** The DM has been past the welcome screen in this browser (chose local or signed in). */
export function loadWelcomed(): boolean {
  try {
    return !!localStorage.getItem(WELCOMED);
  } catch {
    return false;
  }
}

export function saveWelcomed(how: 'local' | 'google'): void {
  try {
    localStorage.setItem(WELCOMED, how);
  } catch {
    /* storage unavailable */
  }
}

/** Back to the welcome screen next time (after signing out). */
export function clearWelcomed(): void {
  try {
    localStorage.removeItem(WELCOMED);
  } catch {
    /* storage unavailable */
  }
}
