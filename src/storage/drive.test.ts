import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Drive, RESUMABLE_OVER } from './drive';
import { DriveSync } from './driveSync';
import { createFakeDrive, type FakeDrive } from './fakeDrive';
import { CloudQueue, driveChanges, retryDelay, type CloudStatus, type Pending } from './cloudQueue';
import { addScenarioRef, newCampaign, renameCampaign, renameScenario, removeScenario, scenarioRef, type Campaign } from '../lib/campaigns';
import { newScenario } from '../lib/scenario';
import { DEFAULT_GRID, type Scenario } from '../types';

const ME = 'dm@example.com';
const map = (bytes = 10) => new Blob([new Uint8Array(bytes).fill(7)], { type: 'image/png' });
const scn = (name = 'Goblin cave', blob = map()) => ({ ...newScenario('cave.png', blob, { ...DEFAULT_GRID }), name });

function setup(token: { value: string | null } = { value: 'tok' }) {
  const fake = createFakeDrive();
  const sync = new DriveSync(new Drive(fake.fetch, () => token.value));
  return { fake, sync, token };
}

describe('DriveSync', () => {
  it('makes the Battlegrounds folder once, a campaign folder and campaign.json, and reads them back', async () => {
    const { fake, sync } = setup();
    const c = newCampaign('Lost Mine', 1, ME);
    const r = await sync.pushCampaign(c);
    expect(r.campaign.drive).toMatchObject({ account: ME, folderName: 'Lost Mine' });
    const again = await sync.pushCampaign(r.campaign);
    expect(again.campaign.drive?.fileId).toBe(r.campaign.drive?.fileId);
    const folders = [...fake.files.values()].filter((f) => f.appProperties?.bg === 'root');
    expect(folders).toHaveLength(1);
    const list = await new DriveSync(sync.drive).listCampaigns(ME);
    expect(list.map((x) => x.campaign.name)).toEqual(['Lost Mine']);
    expect(list[0].campaign.drive?.folderId).toBe(r.campaign.drive?.folderId);
    // Renaming the campaign renames its folder.
    await sync.pushCampaign(renameCampaign(again.campaign, 'Phandelver'));
    expect(fake.files.get(r.campaign.drive!.folderId!)?.name).toBe('Phandelver');
  });

  it('uploads the map once, not again on later saves, and pulls a scenario back', async () => {
    const { fake, sync } = setup();
    const s = scn();
    const ref = scenarioRef(s, 1);
    const c = (await sync.pushCampaign(addScenarioRef(newCampaign('Lost Mine', 1, ME), ref))).campaign;
    const first = await sync.pushScenario(c, ref, s);
    expect(first.drive.mapId && first.drive.jsonId).toBeTruthy();
    const ref2 = { ...ref, drive: first.drive };
    fake.calls.length = 0;
    const moved: Scenario = { ...s, tokens: [] };
    await sync.pushScenario(c, ref2, moved);
    expect(fake.calls.filter((x) => x.includes('upload'))).toHaveLength(1); // only the scenario JSON
    const json = JSON.parse(await fake.text(first.drive.jsonId!));
    expect(json.map).toEqual({ name: 'cave.png' });
    expect(json.kind).toBe('scenario');
    // On another device (no local copy) the map comes from Drive.
    const back = await sync.pullScenario(ref2);
    expect(back?.scenario.name).toBe('Goblin cave');
    expect(back?.scenario.map.blob.size).toBe(10);
    // With a local copy of the same map, it isn't downloaded again.
    fake.calls.length = 0;
    await sync.pullScenario(ref2, s);
    expect(fake.calls.filter((x) => x.startsWith('GET') && x.includes(first.drive.mapId!))).toHaveLength(0);
  });

  it('uses a resumable upload for big maps', async () => {
    const { fake, sync } = setup();
    const s = scn('Big', map(RESUMABLE_OVER + 10));
    const ref = scenarioRef(s, 1);
    const c = (await sync.pushCampaign(addScenarioRef(newCampaign('C', 1, ME), ref))).campaign;
    const r = await sync.pushScenario(c, ref, s);
    expect(fake.calls.some((x) => x.endsWith('?resumable'))).toBe(true);
    expect((await fake.files.get(r.drive.mapId!)?.content?.arrayBuffer())?.byteLength).toBe(RESUMABLE_OVER + 10);
  });

  it('recreates a file that was deleted in Drive, and trashing tolerates missing files', async () => {
    const { fake, sync } = setup();
    const s = scn();
    const ref = scenarioRef(s, 1);
    const c = (await sync.pushCampaign(addScenarioRef(newCampaign('C', 1, ME), ref))).campaign;
    const r = await sync.pushScenario(c, ref, s);
    fake.files.delete(r.drive.jsonId!);
    const r2 = await sync.pushScenario(c, { ...ref, drive: r.drive }, s);
    expect(r2.drive.jsonId).not.toBe(r.drive.jsonId);
    await sync.trash(['nope', r2.drive.jsonId!]);
    expect(fake.isTrashed(r2.drive.jsonId!)).toBe(true);
  });
});

describe('CloudQueue', () => {
  let fake: FakeDrive;
  let sync: DriveSync;
  let token: { value: string | null };
  let campaigns: Campaign[];
  let scenarios: Map<string, Scenario>;
  let statuses: CloudStatus[];
  let store: { p: Pending; v: Record<string, string> };

  const queue = (account: string | null = ME) => {
    const q = new CloudQueue({
      sync: () => (token.value ? sync : null),
      account: () => account,
      getCampaign: (id) => campaigns.find((c) => c.id === id),
      patchCampaign: (id, fn) => { campaigns = campaigns.map((c) => (c.id === id ? fn(c) : c)); },
      loadScenario: async (id) => scenarios.get(id),
      saveScenario: async (id, s) => { scenarios.set(id, s); },
      onStatus: (s) => statuses.push(s),
      store: { load: () => store.p, save: (p) => { store.p = p; }, versions: () => store.v, saveVersions: (v) => { store.v = v; } },
    });
    q.start();
    return q;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    ({ fake, sync, token } = setup());
    statuses = [];
    store = { p: { campaigns: {}, scenarios: {}, trash: [] }, v: {} };
    const s = scn();
    const ref = scenarioRef(s, 1);
    campaigns = [addScenarioRef(newCampaign('Lost Mine', 1, ME), ref)];
    scenarios = new Map([[ref.id, s]]);
  });
  afterEach(() => vi.useRealTimers());

  it('sends on a 10-second beat, not on each change', async () => {
    const q = queue();
    const c = campaigns[0];
    q.markScenario(c.id, c.scenarios[0].id);
    q.markCampaign(c.id);
    expect(statuses.at(-1)?.state).toBe('pending');
    await vi.advanceTimersByTimeAsync(9_000);
    expect(fake.calls).toHaveLength(0);
    q.markScenario(c.id, c.scenarios[0].id); // changes don't send or move the beat
    await vi.advanceTimersByTimeAsync(1_500);
    expect(statuses.at(-1)?.state).toBe('saved');
    expect(campaigns[0].drive?.folderId).toBeTruthy();
    expect(campaigns[0].scenarios[0].drive?.jsonId).toBeTruthy();
    expect(q.hasPending).toBe(false);
    const saved = JSON.parse(await fake.text(campaigns[0].drive!.fileId!));
    expect(saved.scenarios[0].drive.jsonId).toBe(campaigns[0].scenarios[0].drive?.jsonId);
  });

  it('flush sends at once; a network failure keeps the changes and retries', async () => {
    const q = queue();
    const c = campaigns[0];
    q.markScenario(c.id, c.scenarios[0].id);
    fake.failNext = 1;
    await q.flush();
    expect(statuses.at(-1)?.state).toBe('offline');
    expect(store.p.scenarios[c.scenarios[0].id]).toBeTruthy(); // still pending (and kept for the next visit)
    await vi.advanceTimersByTimeAsync(retryDelay(1) + 100);
    expect(statuses.at(-1)?.state).toBe('saved');
    expect(q.hasPending).toBe(false);
  });

  it('an expired sign-in asks to reconnect and sends after signing in again', async () => {
    const q = queue();
    const c = campaigns[0];
    token.value = null;
    q.markCampaign(c.id);
    await q.flush();
    expect(statuses.at(-1)?.state).toBe('reconnect');
    token.value = 'tok2';
    q.resume();
    expect(statuses.at(-1)?.state).toBe('pending');
    await vi.advanceTimersByTimeAsync(10_100);
    expect(statuses.at(-1)?.state).toBe('saved');
    expect(campaigns[0].drive?.fileId).toBeTruthy();
  });

  it("another account's campaigns wait; deletions go to the Drive trash", async () => {
    campaigns = [{ ...campaigns[0], drive: { account: 'other@example.com' } }];
    const q = queue();
    q.markCampaign(campaigns[0].id);
    await q.flush();
    expect(fake.calls).toHaveLength(0);
    expect(q.hasPending).toBe(true);
    // As the right account: send, then delete a scenario
    const q2 = queue('other@example.com');
    await q2.flush();
    const jsonId = campaigns[0].drive?.fileId;
    expect(jsonId).toBeTruthy();
    q2.trash([jsonId]);
    await q2.flush();
    expect(fake.isTrashed(jsonId!)).toBe(true);
  });

  it('refreshCampaigns adds new ones, replaces changed ones and drops deleted ones', async () => {
    const q = queue();
    const c = campaigns[0];
    q.markScenario(c.id, c.scenarios[0].id);
    await q.flush();
    // Another device: a second campaign and a rename of the first.
    const other = new DriveSync(sync.drive);
    await other.pushCampaign(newCampaign('Curse of Strahd', 5, ME));
    await other.pushCampaign(renameCampaign(campaigns[0], 'Lost Mine (renamed)'));
    const next = await q.refreshCampaigns(campaigns);
    expect(next?.map((x) => x.name).sort()).toEqual(['Curse of Strahd', 'Lost Mine (renamed)']);
    expect(await q.refreshCampaigns(next!)).toBeNull(); // nothing new
    await sync.trash([campaigns[0].drive!.folderId!]);
    const after = await q.refreshCampaigns(next!);
    expect(after?.map((x) => x.name)).toEqual(['Curse of Strahd']);
  });

  it('freshenScenario takes the newer copy from Drive, but not over newer unsent changes here', async () => {
    const q = queue();
    const c = campaigns[0];
    const sid = c.scenarios[0].id;
    q.markScenario(c.id, sid);
    await q.flush();
    const ref = campaigns[0].scenarios[0];
    expect(await q.freshenScenario(ref)).toBe(false); // same version
    await sync.pushScenario(campaigns[0], ref, { ...scenarios.get(sid)!, name: 'Changed elsewhere' });
    expect(await q.freshenScenario(ref)).toBe(true);
    expect(scenarios.get(sid)?.name).toBe('Changed elsewhere');
    // Changed on both: the later change wins (here: ours, made after Drive's).
    await sync.pushScenario(campaigns[0], ref, { ...scenarios.get(sid)!, name: 'Elsewhere again' });
    q.markScenario(c.id, sid, Date.parse('2030-01-01'));
    expect(await q.freshenScenario(ref)).toBe(false);
  });
});

describe('driveChanges', () => {
  it('finds campaigns to write, scenarios to send and files to trash', () => {
    const s = scn();
    const a = scenarioRef(s, 1);
    const b = { ...scenarioRef(s, 1), drive: { jsonId: 'j', mapId: 'm' } };
    const local = addScenarioRef(newCampaign('Local', 1), a);
    const drv = addScenarioRef(addScenarioRef(newCampaign('Drive', 1, ME), a), b);
    const quiet = new WeakSet<Campaign>();
    // Moving a local campaign to Drive sends all its scenarios.
    const moved = { ...local, drive: { account: ME } };
    expect(driveChanges([local], [moved], quiet)).toEqual({ campaigns: [local.id], scenarios: [[local.id, a.id]], trash: [] });
    // Rename one scenario, delete another.
    const next = renameScenario(removeScenario(drv, b.id), a.id, 'New name');
    expect(driveChanges([drv], [next], quiet)).toEqual({ campaigns: [drv.id], scenarios: [[drv.id, a.id]], trash: ['j', 'm'] });
    // Changes made by the sync itself are quiet; local campaigns never go to Drive.
    quiet.add(next);
    expect(driveChanges([drv], [next], quiet).campaigns).toEqual([]);
    expect(driveChanges([local], [renameCampaign(local, 'x')], quiet).campaigns).toEqual([]);
    // Deleting a Drive campaign trashes its folder.
    expect(driveChanges([{ ...drv, drive: { account: ME, folderId: 'F' } }], [], quiet).trash).toEqual(['F']);
  });
});

describe('refreshCampaigns and a lagging Drive search', () => {
  it("keeps a campaign that the search doesn't list yet but still exists", async () => {
    const { fake, sync } = setup();
    const c = (await sync.pushCampaign(newCampaign('Fresh', 1, ME))).campaign;
    const real = fake.fetch;
    // The search misses it (as Drive's search can for a few seconds after a file is made).
    fake.fetch = async (url, init) => (url.includes('/files?') && !(init?.method && init.method !== 'GET') ? new Response(JSON.stringify({ files: [] })) : real(url, init));
    const q = new CloudQueue({
      sync: () => new DriveSync(new Drive(fake.fetch, () => 'tok')),
      account: () => ME,
      getCampaign: () => c,
      patchCampaign: () => {},
      loadScenario: async () => undefined,
      saveScenario: async () => {},
      onStatus: () => {},
      store: { load: () => ({ campaigns: {}, scenarios: {}, trash: [] }), save: () => {}, versions: () => ({}), saveVersions: () => {} },
    });
    expect(await q.refreshCampaigns([c])).toBeNull();
    void sync;
  });
});
