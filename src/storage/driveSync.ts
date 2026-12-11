import type { Scenario } from '../types';
import { mapKey, type Campaign, type ScenarioRef } from '../lib/campaigns';
import { normalizeScenario } from '../lib/storage';
import { Drive, DriveError, type DriveFile } from './drive';

/**
 * Campaigns in the DM's Google Drive:
 *
 *   Battlegrounds/                     (appProperties bg=root)
 *     <Campaign name>/                 (bgCampaign=<id>)
 *       campaign.json                  (bgKind=campaign): the Campaign, with its scenario list and party
 *       <Scenario>.scenario.json       (bgKind=scenario): everything but the map picture
 *       <Scenario>.map.png             (bgKind=map): the map, uploaded again only when it changes
 */

const notFound = (e: unknown) => e instanceof DriveError && e.status === 404;
const ext = (s: Scenario) => /\.(\w+)$/.exec(s.map.name)?.[1] ?? (s.map.blob.type.split('/')[1] || 'png');
/** Drive takes any name; only drop characters that trouble other systems when the folder is downloaded. */
const fileBase = (name: string) => name.trim().replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
const jsonBlob = (v: unknown) => new Blob([JSON.stringify(v)], { type: 'application/json' });

export class DriveSync {
  private rootId: string | null = null;

  constructor(public drive: Drive) {}

  /** The "Battlegrounds" folder (made on first use). */
  async root(): Promise<string> {
    if (this.rootId) return this.rootId;
    const found = await this.drive.find(`appProperties has { key='bg' and value='root' } and trashed=false`);
    this.rootId = found[0]?.id ?? (await this.drive.createFolder('Battlegrounds', null, { bg: 'root' })).id;
    return this.rootId;
  }

  /** Every campaign in this account's Drive, with the campaign.json file it came from. */
  async listCampaigns(account: string): Promise<{ campaign: Campaign; file: DriveFile }[]> {
    const files = await this.drive.find(`appProperties has { key='bgKind' and value='campaign' } and trashed=false`);
    const out: { campaign: Campaign; file: DriveFile }[] = [];
    for (const file of files) {
      try {
        const c = JSON.parse(await (await this.drive.download(file.id)).text()) as Campaign;
        if (!c?.id || !Array.isArray(c.scenarios)) continue;
        out.push({
          campaign: { ...c, party: c.party ?? [], drive: { account, folderId: file.parents?.[0], folderName: c.drive?.folderName, fileId: file.id } },
          file,
        });
      } catch (e) {
        if (!notFound(e)) throw e;
      }
    }
    return out;
  }

  /** Write campaign.json (making the campaign's folder first if needed). Returns the campaign with its Drive ids. */
  async pushCampaign(c: Campaign): Promise<{ campaign: Campaign; version?: string }> {
    if (!c.drive) throw new Error('This campaign is not kept in Google Drive.');
    let { folderId, folderName, fileId } = c.drive;
    if (!folderId) {
      folderId = (await this.drive.createFolder(c.name, await this.root(), { bgCampaign: c.id })).id;
      folderName = c.name;
    } else if (folderName !== c.name) {
      await this.drive.patch(folderId, { name: c.name });
      folderName = c.name;
    }
    const drive = { account: c.drive.account, folderId, folderName };
    const body = jsonBlob({ ...c, drive });
    let file: DriveFile;
    try {
      file = fileId
        ? await this.drive.write(fileId, { name: 'campaign.json' }, body)
        : await this.create(folderId, 'campaign.json', { bgKind: 'campaign', bgCampaign: c.id }, body);
    } catch (e) {
      if (!fileId || !notFound(e)) throw e;
      file = await this.create(folderId, 'campaign.json', { bgKind: 'campaign', bgCampaign: c.id }, body);
    }
    return { campaign: { ...c, drive: { ...drive, fileId: file.id } }, version: file.version };
  }

  /** Write a scenario (and its map, if it is new or changed) into its campaign's folder. */
  async pushScenario(c: Campaign, ref: ScenarioRef, s: Scenario): Promise<{ drive: NonNullable<ScenarioRef['drive']>; version?: string }> {
    const folderId = c.drive?.folderId;
    if (!folderId) throw new Error('The campaign has no Drive folder yet.');
    const base = fileBase(ref.name) || 'Scenario';
    const key = mapKey(s);
    let mapId = ref.drive?.mapId;
    if (!mapId || ref.drive?.mapKey !== key) {
      mapId = (await this.put(mapId, folderId, `${base}.map.${ext(s)}`, { bgKind: 'map', bgScenario: ref.id }, s.map.blob)).id;
    }
    const { map, ...rest } = s;
    const body = jsonBlob({ app: 'battlegrounds', kind: 'scenario', version: 1, ...rest, map: { name: map.name } });
    const file = await this.put(ref.drive?.jsonId, folderId, `${base}.scenario.json`, { bgKind: 'scenario', bgScenario: ref.id, bgCampaign: c.id }, body);
    return { drive: { jsonId: file.id, mapId, mapKey: key }, version: file.version };
  }

  /** Read a scenario back. The map is downloaded only if `local` doesn't already have the same one. */
  async pullScenario(ref: ScenarioRef, local?: Scenario): Promise<{ scenario: Scenario; version?: string } | undefined> {
    const d = ref.drive;
    if (!d?.jsonId) return undefined;
    const meta = await this.drive.get(d.jsonId);
    const raw = JSON.parse(await (await this.drive.download(d.jsonId)).text()) as Omit<Scenario, 'map'> & { map: { name: string }; app?: string; kind?: string; version?: number };
    let blob = local && mapKey(local) === d.mapKey ? local.map.blob : undefined;
    if (!blob && d.mapId) blob = await this.drive.download(d.mapId);
    if (!blob) return undefined;
    const { app: _a, kind: _k, version: _v, ...rest } = raw;
    return { scenario: normalizeScenario({ ...rest, map: { name: raw.map?.name ?? 'map', blob } } as Scenario), version: meta.version };
  }

  /** The scenario file's current metadata (version, modified time), or null if it's gone. */
  async scenarioMeta(ref: ScenarioRef): Promise<DriveFile | null> {
    if (!ref.drive?.jsonId) return null;
    try {
      const f = await this.drive.get(ref.drive.jsonId);
      return f.trashed ? null : f;
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  }

  /** Is this file deleted or in the trash? */
  async isGone(id: string): Promise<boolean> {
    try {
      return !!(await this.drive.get(id)).trashed;
    } catch (e) {
      if (notFound(e)) return true;
      throw e;
    }
  }

  /** Move files or folders to the Drive trash; ones already gone are fine. */
  async trash(ids: string[]): Promise<void> {
    for (const id of ids) {
      try {
        await this.drive.trash(id);
      } catch (e) {
        if (!notFound(e)) throw e;
      }
    }
  }

  private create(parent: string, name: string, appProperties: Record<string, string>, body: Blob) {
    return this.drive.write(undefined, { name, parents: [parent], appProperties }, body);
  }

  /** Update the file `id`, or create it in `parent` (also when the old one was deleted in Drive). */
  private async put(id: string | undefined, parent: string, name: string, appProperties: Record<string, string>, body: Blob) {
    if (id) {
      try {
        return await this.drive.write(id, { name }, body);
      } catch (e) {
        if (!notFound(e)) throw e;
      }
    }
    return this.create(parent, name, appProperties, body);
  }
}
