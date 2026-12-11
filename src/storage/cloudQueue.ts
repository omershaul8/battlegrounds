import type { Scenario } from '../types';
import type { Campaign, ScenarioRef } from '../lib/campaigns';
import { AuthError, DriveError } from './drive';
import type { DriveSync } from './driveSync';

/** What the Drive badge shows. */
export type CloudState = 'off' | 'saved' | 'pending' | 'saving' | 'offline' | 'reconnect' | 'error';
export interface CloudStatus {
  state: CloudState;
  /** When everything was last saved. */
  at?: number;
  message?: string;
}

/** Changes not yet in Drive (kept in localStorage, so they are sent on the next visit if the page closed first). */
export interface Pending {
  campaigns: Record<string, number>;
  scenarios: Record<string, { campaignId: string; at: number }>;
  trash: string[];
}

export interface QueueDeps {
  /** The Drive connection, or null while signed out or the sign-in has expired. */
  sync: () => DriveSync | null;
  /** The signed-in account (email), also known while the sign-in has expired. */
  account: () => string | null;
  getCampaign: (id: string) => Campaign | undefined;
  /** Change a campaign without it counting as a new change to send. */
  patchCampaign: (id: string, fn: (c: Campaign) => Campaign) => void;
  loadScenario: (id: string) => Promise<Scenario | undefined>;
  saveScenario: (id: string, s: Scenario) => Promise<void>;
  onStatus: (s: CloudStatus) => void;
  /** Seconds to wait before sending (default 10). */
  delayMs?: number;
  store?: { load: () => Pending; save: (p: Pending) => void; versions: () => Record<string, string>; saveVersions: (v: Record<string, string>) => void };
}

const PENDING = 'battlegrounds:drivePending';
const VERSIONS = 'battlegrounds:driveVersions';
const readJson = <T,>(key: string, fallback: T): T => {
  try {
    return { ...fallback, ...(JSON.parse(localStorage.getItem(key) ?? 'null') ?? {}) };
  } catch {
    return fallback;
  }
};
const writeJson = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or unavailable */
  }
};
export const localPendingStore = {
  load: (): Pending => readJson<Pending>(PENDING, { campaigns: {}, scenarios: {}, trash: [] }),
  save: (p: Pending) => writeJson(PENDING, p),
  versions: () => readJson<Record<string, string>>(VERSIONS, {}),
  saveVersions: (v: Record<string, string>) => writeJson(VERSIONS, v),
};

/** Retry waits after a network failure: 10 s, 20 s, 40 s … up to 2 minutes. */
export const retryDelay = (attempt: number) => Math.min(120_000, 10_000 * 2 ** Math.max(0, attempt - 1));
const transient = (e: unknown) => e instanceof DriveError && (e.status === 0 || e.status === 429 || e.status === 403 || e.status >= 500);

/**
 * Sends campaign and scenario changes to Drive: at most every 10 s while the DM keeps changing things, at once on
 * `flush()` (switching scenario, leaving the page), and again after a failure.
 */
export class CloudQueue {
  pending: Pending;
  private versions: Record<string, string>;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private again = false;
  private attempt = 0;
  private status: CloudStatus = { state: 'off' };
  private store: NonNullable<QueueDeps['store']>;

  constructor(private d: QueueDeps) {
    this.store = d.store ?? localPendingStore;
    this.pending = this.store.load();
    this.versions = this.store.versions();
  }

  get hasPending() {
    return Object.keys(this.pending.campaigns).length + Object.keys(this.pending.scenarios).length + this.pending.trash.length > 0;
  }

  private set(s: CloudStatus) {
    const o = this.status;
    if (o.state === s.state && o.at === s.at && o.message === s.message) return; // nothing new to show
    this.status = s;
    this.d.onStatus(s);
  }
  private persist() {
    this.store.save(this.pending);
  }
  version(fileId: string) {
    return this.versions[fileId];
  }
  setVersion(fileId: string, v: string | undefined) {
    if (!v) return;
    this.versions = { ...this.versions, [fileId]: v };
    this.store.saveVersions(this.versions);
  }

  /** Show the right badge for the current sign-in, and send anything left from last time. */
  resume() {
    if (!this.d.account()) return this.set({ state: 'off' });
    if (!this.d.sync()) return this.set({ state: 'reconnect' });
    if (this.hasPending) this.schedule(0);
    else this.set({ state: 'saved', at: this.status.at });
  }

  markCampaign(id: string, at = Date.now()) {
    this.pending.campaigns[id] = at;
    this.changed();
  }
  markScenario(campaignId: string, scenarioId: string, at = Date.now()) {
    this.pending.scenarios[scenarioId] = { campaignId, at };
    this.changed();
  }
  trash(ids: (string | undefined)[]) {
    const add = ids.filter((x): x is string => !!x && !this.pending.trash.includes(x));
    if (!add.length) return;
    this.pending.trash.push(...add);
    this.changed();
  }

  private changed() {
    this.persist();
    if (!this.d.account()) return;
    if (this.status.state !== 'saving' && this.status.state !== 'offline' && this.status.state !== 'reconnect') this.set({ state: 'pending', at: this.status.at });
    this.schedule(this.d.delayMs ?? 10_000);
  }

  /** Send in `ms` unless a send is already planned sooner (so constant changes still go out every 10 s). */
  private schedule(ms: number) {
    if (this.running) {
      this.again = true;
      return;
    }
    if (this.timer && ms > 0) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, ms);
  }

  /** Send now. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    return this.run();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return;
    }
    const account = this.d.account();
    const sync = this.d.sync();
    if (!account) return this.set({ state: 'off' });
    if (!sync) return this.set({ state: 'reconnect' });
    if (!this.hasPending) return this.set({ state: 'saved', at: this.status.at ?? Date.now() });
    this.running = true;
    this.set({ state: 'saving', at: this.status.at });
    try {
      // 1. Deletions
      while (this.pending.trash.length) {
        await sync.trash([this.pending.trash[0]]);
        this.pending.trash.shift();
        this.persist();
      }
      // 2. Scenarios (their folder first, if the campaign has none yet)
      for (const [sid, entry] of Object.entries(this.pending.scenarios)) {
        let c = this.d.getCampaign(entry.campaignId);
        const ref = c?.scenarios.find((r) => r.id === sid);
        if (!c?.drive || !ref) {
          delete this.pending.scenarios[sid];
          continue;
        }
        if (c.drive.account !== account) continue;
        if (!c.drive.folderId) c = await this.pushCampaign(c);
        const s = await this.d.loadScenario(sid);
        if (!s) {
          delete this.pending.scenarios[sid];
          continue;
        }
        const r = await sync.pushScenario(c, ref, s);
        if (r.drive.jsonId) this.setVersion(r.drive.jsonId, r.version);
        const before = ref.drive;
        if (before?.jsonId !== r.drive.jsonId || before?.mapId !== r.drive.mapId || before?.mapKey !== r.drive.mapKey) {
          this.d.patchCampaign(c.id, (x) => ({ ...x, scenarios: x.scenarios.map((y) => (y.id === sid ? { ...y, drive: r.drive } : y)) }));
          this.pending.campaigns[c.id] = Date.now();
        }
        if (this.pending.scenarios[sid]?.at === entry.at) delete this.pending.scenarios[sid];
        this.persist();
      }
      // 3. Campaigns (campaign.json: names, scenario list, party, last played)
      for (const [cid, at] of Object.entries(this.pending.campaigns)) {
        const c = this.d.getCampaign(cid);
        if (!c?.drive) {
          delete this.pending.campaigns[cid];
          continue;
        }
        if (c.drive.account !== account) continue;
        await this.pushCampaign(c);
        if (this.pending.campaigns[cid] === at) delete this.pending.campaigns[cid];
        this.persist();
      }
      this.attempt = 0;
      this.set({ state: this.hasPendingFor(account) ? 'pending' : 'saved', at: Date.now() });
    } catch (e) {
      this.persist();
      if (e instanceof AuthError) this.set({ state: 'reconnect', at: this.status.at });
      else if (transient(e)) {
        this.attempt++;
        this.set({ state: 'offline', at: this.status.at, message: e instanceof Error ? e.message : undefined });
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.run();
        }, retryDelay(this.attempt));
      } else this.set({ state: 'error', at: this.status.at, message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        if (!this.timer && this.status.state !== 'reconnect') this.schedule(0);
      }
    }
  }

  /** Changes waiting for this account (others wait until that account signs in again). */
  private hasPendingFor(account: string) {
    const mine = (cid: string) => this.d.getCampaign(cid)?.drive?.account === account;
    return this.pending.trash.length > 0 || Object.keys(this.pending.campaigns).some(mine) || Object.values(this.pending.scenarios).some((e) => mine(e.campaignId));
  }

  private async pushCampaign(c: Campaign): Promise<Campaign> {
    const sync = this.d.sync();
    if (!sync) throw new AuthError();
    const r = await sync.pushCampaign(c);
    const d = r.campaign.drive!;
    if (d.fileId) this.setVersion(d.fileId, r.version);
    if (c.drive?.folderId !== d.folderId || c.drive?.fileId !== d.fileId || c.drive?.folderName !== d.folderName) {
      this.d.patchCampaign(c.id, (x) => ({ ...x, drive: { ...x.drive!, folderId: d.folderId, folderName: d.folderName, fileId: d.fileId } }));
    }
    return { ...c, drive: d };
  }

  /**
   * The campaigns list after reading Drive: new campaigns from other devices are added, changed ones replace the
   * copy here (unless it has unsent changes), and ones deleted elsewhere leave the list. Null when nothing changed.
   */
  async refreshCampaigns(local: Campaign[]): Promise<Campaign[] | null> {
    const account = this.d.account();
    const sync = this.d.sync();
    if (!account || !sync) return null;
    const remote = new Map((await sync.listCampaigns(account)).map((r) => [r.campaign.id, r]));
    let changed = false;
    const out: Campaign[] = [];
    for (const c of local) {
      const r = remote.get(c.id);
      remote.delete(c.id);
      if (c.drive?.account !== account) {
        out.push(c);
        continue;
      }
      if (!r) {
        // Pushed before but not in the list: deleted (or trashed) on another device? Drive's search can lag behind a
        // new file, so ask for that exact file before dropping the campaign here.
        if (c.drive.fileId && !this.pending.campaigns[c.id] && (await sync.isGone(c.drive.fileId))) {
          changed = true;
          continue;
        }
        out.push(c);
        continue;
      }
      if (this.version(r.file.id) !== r.file.version && !this.pending.campaigns[c.id]) {
        this.setVersion(r.file.id, r.file.version);
        out.push(r.campaign);
        changed = true;
      } else out.push(c);
    }
    for (const r of remote.values()) {
      this.setVersion(r.file.id, r.file.version);
      out.push(r.campaign);
      changed = true;
    }
    return changed ? out : null;
  }

  /**
   * Before opening a scenario: if Drive has a newer copy (changed on another device), save it here first.
   * Returns true when it did.
   */
  async freshenScenario(ref: ScenarioRef): Promise<boolean> {
    const sync = this.d.sync();
    if (!sync || !ref.drive?.jsonId) return false;
    const meta = await sync.scenarioMeta(ref);
    if (!meta || this.version(meta.id) === meta.version) return false;
    const mine = this.pending.scenarios[ref.id];
    const local = await this.d.loadScenario(ref.id);
    if (local && mine && mine.at > Date.parse(meta.modifiedTime ?? '0')) return false; // ours is newer; it will be sent
    const r = await sync.pullScenario(ref, local);
    if (!r) return false;
    await this.d.saveScenario(ref.id, r.scenario);
    this.setVersion(meta.id, r.version);
    delete this.pending.scenarios[ref.id];
    this.persist();
    return !!local;
  }
}

/**
 * What changed between two versions of the campaigns list, for Drive: campaigns to write again, scenarios to send
 * (new, renamed, or all of a campaign that just moved to Drive) and files to trash.
 */
export function driveChanges(prev: Campaign[], next: Campaign[], quiet: WeakSet<Campaign>) {
  const before = new Map(prev.map((c) => [c.id, c]));
  const campaigns: string[] = [];
  const scenarios: [string, string][] = [];
  const trash: string[] = [];
  for (const c of next) {
    const p = before.get(c.id);
    before.delete(c.id);
    if (p === c || quiet.has(c) || !c.drive) continue;
    campaigns.push(c.id);
    const old = new Map((p?.drive ? p.scenarios : []).map((r) => [r.id, r]));
    for (const r of c.scenarios) {
      const o = old.get(r.id);
      old.delete(r.id);
      if (!o || o.name !== r.name) scenarios.push([c.id, r.id]);
    }
    for (const gone of old.values()) {
      if (!p?.drive) continue;
      if (gone.drive?.jsonId) trash.push(gone.drive.jsonId);
      if (gone.drive?.mapId) trash.push(gone.drive.mapId);
    }
  }
  for (const gone of before.values()) if (gone.drive?.folderId) trash.push(gone.drive.folderId);
  return { campaigns, scenarios, trash };
}
