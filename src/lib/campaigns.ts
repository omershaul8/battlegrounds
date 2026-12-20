import type { Scenario } from '../types';
import { uid } from './scenario';
import { applyTokenLoad, planTokenLoad, toSaved, type SavedToken } from './tokenIO';
import type { Token } from '../types';

/** A scenario (one map with everything on it) as listed in its campaign. */
export interface ScenarioRef {
  id: string;
  name: string;
  /** File name of the map image. */
  mapName: string;
  /** Small picture of the map (data URL), for cards and lists. */
  thumb?: string;
  createdAt: number;
  updatedAt: number;
  /** Its files in Google Drive (campaigns kept in Drive). */
  drive?: { jsonId?: string; mapId?: string; mapKey?: string };
}

/** Where a campaign is kept in Google Drive: the account and its folder and campaign.json there. */
export interface DriveLink {
  account: string;
  folderId?: string;
  /** The folder's name as last written (to rename it when the campaign is renamed). */
  folderName?: string;
  fileId?: string;
}

export interface Campaign {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  scenarios: ScenarioRef[];
  /** The party, added to every new scenario of the campaign. */
  party: SavedToken[];
  /** The scenario played last, for "Continue". */
  lastPlayed?: { scenarioId: string; at: number };
  /** Kept in Google Drive (absent = this browser only). */
  drive?: DriveLink;
  /** Remote play: the room code players join with; the same every session until the DM asks for a new one. */
  roomCode?: string;
  /** Remote play: players need this password to join ('' / absent = none). Never sent to players. */
  roomPassword?: string;
}

export function newCampaign(name: string, now = Date.now(), account?: string): Campaign {
  return {
    id: uid(), name: name.trim() || 'New campaign', createdAt: now, updatedAt: now, scenarios: [], party: [],
    ...(account ? { drive: { account } } : {}),
  };
}

/** Campaigns shown to whoever is signed in (or no one): this browser's own, plus that Google account's. */
export const visibleTo = (account: string | null) => (c: Campaign) => !c.drive || c.drive.account === account;

/** A key for the map image, to upload it to Drive again only when it changes. */
export const mapKey = (s: Scenario) => `${s.map.name}:${s.map.blob.size}`;

export function scenarioRef(s: Scenario, now = Date.now(), thumb?: string): ScenarioRef {
  return { id: uid(), name: s.name, mapName: s.map.name, ...(thumb ? { thumb } : {}), createdAt: now, updatedAt: now };
}

export function addScenarioRef(c: Campaign, ref: ScenarioRef): Campaign {
  return { ...c, scenarios: [...c.scenarios, ref], updatedAt: ref.updatedAt };
}

export function renameCampaign(c: Campaign, name: string, now = Date.now()): Campaign {
  return { ...c, name: name.trim() || c.name, updatedAt: now };
}

export function renameScenario(c: Campaign, id: string, name: string, now = Date.now()): Campaign {
  const n = name.trim();
  if (!n) return c;
  return { ...c, updatedAt: now, scenarios: c.scenarios.map((r) => (r.id === id ? { ...r, name: n, updatedAt: now } : r)) };
}

export function touchScenario(c: Campaign, id: string, now = Date.now()): Campaign {
  return { ...c, updatedAt: now, scenarios: c.scenarios.map((r) => (r.id === id ? { ...r, updatedAt: now } : r)) };
}

export function removeScenario(c: Campaign, id: string, now = Date.now()): Campaign {
  return {
    ...c,
    updatedAt: now,
    scenarios: c.scenarios.filter((r) => r.id !== id),
    ...(c.lastPlayed?.scenarioId === id ? { lastPlayed: undefined } : {}),
  };
}

export function markPlayed(c: Campaign, scenarioId: string, now = Date.now()): Campaign {
  return { ...c, lastPlayed: { scenarioId, at: now }, updatedAt: now };
}

/** The party from these tokens (abilities and looks only, as in token files). */
export function withParty(c: Campaign, tokens: Token[], now = Date.now()): Campaign {
  return { ...c, party: tokens.map(toSaved), updatedAt: now };
}

/** A new scenario gets the campaign's party, placed side by side near `centre`. */
export function addParty(s: Scenario, c: Campaign, centre = { x: 2, y: 2 }): Scenario {
  if (!c.party.length) return s;
  return applyTokenLoad(s, planTokenLoad(s.tokens, c.party), centre);
}

export function lastPlayedRef(c: Campaign): ScenarioRef | undefined {
  return c.lastPlayed ? c.scenarios.find((r) => r.id === c.lastPlayed!.scenarioId) : undefined;
}

/** "just now", "5 minutes ago", "yesterday", "3 days ago", or a date. */
export function timeAgo(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 30) return `${d} days ago`;
  return new Date(at).toLocaleDateString();
}

/** Newest activity first. */
export const sortCampaigns = (list: Campaign[]) =>
  [...list].sort((a, b) => (b.lastPlayed?.at ?? b.updatedAt) - (a.lastPlayed?.at ?? a.updatedAt));
