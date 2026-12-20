import { useEffect, useRef, useState } from 'react';
import SetupPage from './pages/SetupPage';
import WelcomePage from './pages/WelcomePage';
import CampaignsPage from './pages/CampaignsPage';
import CampaignPage from './pages/CampaignPage';
import { loadMode, modeTitle, saveMode, type Mode } from './lib/settings';
import CombatPage from './pages/CombatPage';
import { useScenario } from './hooks/useScenario';
import { useCampaigns } from './hooks/useCampaigns';
import { DEFAULT_GRID, type GridConfig } from './types';
import { imageSize } from './lib/thumb';
import { newScenario } from './lib/scenario';
import { APP_VERSION } from './version';
import { parseScenario } from './lib/scenarioIO';
import { markPlayed, renameScenario, touchScenario, visibleTo, withParty, type ScenarioRef } from './lib/campaigns';
import { isParty } from './lib/initiative';
import {
  clearWelcomed, loadActive, loadScenarioById, loadWelcomed, saveActive, saveScenarioById, saveWelcomed, type Active,
} from './storage/localStore';
import { useCloud } from './hooks/useCloud';
import { driveChanges } from './storage/cloudQueue';
import { AuthError } from './storage/drive';
import { DriveBadge } from './components/CloudBits';
import PerfOverlay from './components/PerfOverlay';
import { loadNewVersion, useNewVersion } from './hooks/useNewVersion';
import SlowWarning from './components/SlowWarning';
import { perfCount, perfNote, perfOn, togglePerf } from './lib/perf';
import { registerMapFile } from './lib/draw';

/** Give up waiting for Drive after `ms` (the scenario then opens from this browser's copy). */
const within = <T,>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

type Page = 'welcome' | 'campaigns' | 'campaign' | 'setup' | 'combat';
interface Route { page: Page | null; id?: string }

function readRoute(): Route {
  const h = window.location.hash.replace(/^#\/?/, '');
  const [p, id] = h.split('/');
  if (p === 'campaign' && id) return { page: 'campaign', id: decodeURIComponent(id) };
  if (p === 'start') return { page: 'campaigns' }; // older links
  return p === 'welcome' || p === 'campaigns' || p === 'setup' || p === 'combat' ? { page: p } : { page: null };
}

function useHashRoute(): [Route, (hash: string) => void] {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [route, (hash) => { window.location.hash = hash; setRoute(readRoute()); }];
}

/** Decode the scenario's map blob into an image element. */
function useBlobImage(blob: Blob | undefined): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!blob) {
      setImage(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    const img = new Image();
    let live = true;
    img.onload = () => {
      perfNote('map', `${img.naturalWidth}×${img.naturalHeight} px, ${(blob.size / 1048576).toFixed(1)} MB`);
      registerMapFile(img, blob);
      // Decode the picture in the background first, so the first frame doesn't freeze the page.
      img.decode().catch(() => {}).then(() => live && setImage(img));
    };
    img.onerror = () => live && setImage(null);
    img.src = url;
    return () => {
      live = false;
      URL.revokeObjectURL(url);
    };
  }, [blob]);
  return image;
}

export default function App() {
  perfCount('app renders');
  const newVersion = useNewVersion();
  const camps = useCampaigns();
  const store = useScenario();
  const { scenario } = store;
  const image = useBlobImage(scenario?.map.blob);
  const [route, go] = useHashRoute();
  const [active, setActive] = useState<Active>(loadActive);
  const [welcomed, setWelcomed] = useState(loadWelcomed);
  const [mode, setMode] = useState<Mode | null>(loadMode);
  // The browser tab: "– DM" when someone else watches (split screen, remote players); just the name on one screen.
  useEffect(() => {
    document.title = mode === 'split' || mode === 'remote' ? 'Battlegrounds – DM' : 'Battlegrounds';
  }, [mode]);
  const [status, setStatus] = useState('');
  const [driveNote, setDriveNote] = useState('');
  /** Name of a scenario being downloaded from Drive before it opens. */
  const [loadingDrive, setLoadingDrive] = useState('');
  const cloud = useCloud({ getCampaign: camps.byId, patchCampaign: camps.editQuiet, loadScenario: loadScenarioById, saveScenario: saveScenarioById });

  // Every change to the campaigns list and every scenario save is queued for Drive (campaigns kept there only).
  camps.listener.current = (prev, next, quiet) => {
    const ch = driveChanges(prev, next, quiet);
    ch.campaigns.forEach((id) => cloud.queue.markCampaign(id));
    ch.scenarios.forEach(([cid, sid]) => cloud.queue.markScenario(cid, sid));
    cloud.queue.trash(ch.trash);
  };
  store.onSaved.current = (sid) => {
    const c = camps.all().find((x) => x.scenarios.some((r) => r.id === sid));
    if (c?.drive) cloud.queue.markScenario(c.id, sid);
  };

  /** Read the campaigns list from Drive (new or changed on other devices). */
  const refreshFromDrive = async () => {
    try {
      const next = await cloud.queue.refreshCampaigns(camps.all());
      if (next) camps.replaceFromCloud(next);
      setDriveNote('');
    } catch (e) {
      if (e instanceof AuthError) cloud.queue.resume();
      else setDriveNote(`Couldn't read your campaigns from Google Drive (${e instanceof Error ? e.message : 'error'}). Showing the copies saved in this browser.`);
    }
  };

  useEffect(() => saveActive(active), [active]);

  // Ctrl+Alt+P: performance readout on/off.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.code === 'KeyP') {
        e.preventDefault();
        togglePerf();
      }
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, []);

  // Once the campaigns are loaded, reopen the scenario that was open last time.
  const restored = useRef(false);
  useEffect(() => {
    if (!camps.loaded || restored.current) return;
    restored.current = true;
    let a = active;
    // Coming from a version before campaigns: the old autosave is now "My campaign"; keep playing it.
    if (!camps.byId(a.campaignId) && camps.campaigns.length === 1 && camps.campaigns[0].scenarios.length === 1) {
      a = { campaignId: camps.campaigns[0].id, scenarioId: camps.campaigns[0].scenarios[0].id };
      setActive(a);
    }
    const c = camps.byId(a.campaignId);
    const ref = c && c.scenarios.find((r) => r.id === a.scenarioId);
    if (c && ref && visibleTo(cloud.account)(c)) {
      void (async () => {
        if (c.drive && cloud.connected && (await within(cloud.queue.freshenScenario(ref), 10_000, false))) {
          setStatus('Loaded the newer version from Google Drive (it was changed on another device).');
        }
        store.open(ref.id);
      })();
    }
    void refreshFromDrive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camps.loaded]);

  const shown = camps.campaigns.filter(visibleTo(cloud.account));
  const activeCampaign = shown.find((c) => c.id === active.campaignId);
  const activeRef = activeCampaign?.scenarios.find((r) => r.id === store.activeId);

  // The scenario's own name (Settings › File) and its name in the campaign stay the same.
  useEffect(() => {
    if (scenario && activeCampaign && activeRef && scenario.name.trim() && scenario.name !== activeRef.name) {
      camps.edit(activeCampaign.id, (c) => renameScenario(c, activeRef.id, scenario.name));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario?.name]);

  // "Changed 2 minutes ago" in the campaign follows edits (at most every few seconds).
  useEffect(() => {
    const cid = active.campaignId;
    const sid = store.activeId;
    if (!scenario || !cid || !sid) return;
    const t = setTimeout(() => camps.edit(cid, (c) => touchScenario(c, sid)), 3000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario]);

  // Look for changes from other devices whenever the campaigns list or a campaign page is shown.
  const listPage = route.page === 'campaigns' || route.page === 'campaign' ? route.page + (route.id ?? '') : '';
  useEffect(() => {
    if (listPage && camps.loaded) void refreshFromDrive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listPage, cloud.connected]);

  if (!camps.loaded) return null;

  let page: Page = route.page ?? 'campaigns';
  if (!welcomed) page = 'welcome';
  else if (page === 'welcome') page = 'campaigns';
  if (page === 'campaign' && !shown.some((c) => c.id === route.id)) page = 'campaigns';
  if ((page === 'setup' || page === 'combat') && !store.activeId && !store.opening) page = active.campaignId && activeCampaign ? 'campaign' : 'campaigns';
  const campaignForPage = page === 'campaign' ? shown.find((c) => c.id === route.id) ?? activeCampaign : undefined;

  const chooseMode = (m: Mode) => {
    saveMode(m);
    setMode(m);
  };

  const playScenario = async (campaignId: string, scenarioId: string, target: 'combat' | 'setup' = 'combat') => {
    const c = camps.byId(campaignId);
    const ref: ScenarioRef | undefined = c?.scenarios.find((r) => r.id === scenarioId);
    if (!c || !ref) return;
    setStatus('');
    if (store.activeId !== scenarioId) {
      let note = '';
      if (c.drive && cloud.connected && ref.drive?.jsonId) {
        setLoadingDrive(ref.name);
        if (await within(cloud.queue.freshenScenario(ref), 15_000, false)) note = 'Loaded the newer version from Google Drive (it was changed on another device).';
        setLoadingDrive('');
      }
      if (!(await loadScenarioById(scenarioId))) {
        setStatus(c.drive
          ? `“${ref.name}” is in your Google Drive but couldn't be downloaded${cloud.connected ? '. Check the internet connection and try again.' : ': reconnect to Google first.'}`
          : `“${ref.name}” couldn't be found in this browser.`);
        return;
      }
      store.open(scenarioId);
      setStatus(note);
    }
    setActive({ campaignId, scenarioId });
    camps.edit(campaignId, (x) => markPlayed(x, scenarioId));
    if (!mode) chooseMode('local');
    go(target);
  };

  const signIn = async (o: { chooseAccount?: boolean } = {}) => {
    await cloud.signIn(o);
    saveWelcomed('google');
    setWelcomed(true);
    go('campaigns');
    setTimeout(() => void refreshFromDrive(), 0);
  };

  const signOut = async () => {
    const sent = await cloud.signOut();
    if (activeCampaign?.drive) {
      await store.open(null);
      setActive({ campaignId: null, scenarioId: null });
    }
    clearWelcomed();
    setWelcomed(false);
    setDriveNote(sent ? '' : 'Some changes could not be sent to Google Drive yet. They are kept here and will be sent the next time you sign in.');
    go('welcome');
  };

  const uploadToDrive = (campaignId: string) => {
    if (!cloud.account) return;
    camps.edit(campaignId, (c) => (c.drive ? c : { ...c, drive: { account: cloud.account! } }));
  };

  const newFromMap = async (campaignId: string, file: File) => {
    setStatus('');
    const mb = (file.size / 1024 / 1024).toFixed(1);
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      return setStatus(`“${file.name}” isn't a PNG, JPG or WebP picture.`);
    }
    if (!(await imageSize(file))) {
      return setStatus(`This browser couldn't open “${file.name}” (${mb} MB). It may be damaged or too large; try saving a smaller copy (for example under 8000 × 8000 pixels) or as JPG/WebP.`);
    }
    try {
      const { id, scenario: s } = await camps.addScenario(campaignId, newScenario(file.name, file, { ...DEFAULT_GRID }));
      setActive({ campaignId, scenarioId: id });
      camps.edit(campaignId, (c) => markPlayed(c, id));
      if (!mode) chooseMode('local');
      await store.open(id, s);
      go('setup');
    } catch (e) {
      setStatus(`Couldn't save the new scenario in this browser (${e instanceof Error ? e.message : String(e)}). Private windows and full storage can cause this.`);
    }
  };

  const importInto = async (campaignId: string, file: File) => {
    try {
      const s = parseScenario(await file.text());
      const { id, scenario: added } = await camps.addScenario(campaignId, s, { withParty: false });
      setActive({ campaignId, scenarioId: id });
      camps.edit(campaignId, (c) => markPlayed(c, id));
      if (!mode) chooseMode('local');
      await store.open(id, added);
      setStatus(`Opened “${s.name}”.`);
      go('combat');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Could not open that file.');
    }
  };

  /** Import from inside a scenario: into its campaign (or a new one). */
  const onImport = (file: File) => importInto(active.campaignId && activeCampaign ? active.campaignId : camps.create('Imported scenarios', cloud.account).id, file);

  const renameEverywhere = async (campaignId: string, scenarioId: string, name: string) => {
    const n = name.trim();
    if (!n) return;
    camps.edit(campaignId, (c) => renameScenario(c, scenarioId, n));
    if (store.activeId === scenarioId) store.update((s) => ({ ...s, name: n }));
    else {
      const s = await loadScenarioById(scenarioId);
      if (s) await saveScenarioById(scenarioId, { ...s, name: n });
    }
  };

  const partyFrom = async (campaignId: string, scenarioId: string) => {
    const s = store.activeId === scenarioId ? scenario : await loadScenarioById(scenarioId);
    const members = (s?.tokens ?? []).filter(isParty);
    if (!members.length) return setStatus('That scenario has no party members (tick "Party member" on a token).');
    camps.edit(campaignId, (c) => withParty(c, members));
    setStatus(`The campaign's party is now ${members.map((t) => t.name).join(', ')}.`);
  };

  const removeMap = async () => {
    const cid = active.campaignId;
    const sid = store.activeId;
    await store.open(null);
    setActive({ campaignId: cid, scenarioId: null });
    if (cid && sid) await camps.removeScenarioFrom(cid, sid);
    go(cid ? `campaign/${encodeURIComponent(cid)}` : 'campaigns');
  };

  const onGridChange = (patch: Partial<GridConfig>) => store.update((s) => ({ ...s, grid: { ...s.grid, ...patch } }));
  const inScenario = page === 'setup' || page === 'combat';

  return (
    <div className="app">
      {perfOn && <PerfOverlay />}
      {newVersion && (
        <div className="new-version" role="status" id="new-version">
          New version v{newVersion} is out (this page is v{APP_VERSION}).
          <button type="button" className="primary small" onClick={() => loadNewVersion(newVersion)}>Reload</button>
        </div>
      )}
      {!newVersion && <SlowWarning active={inScenario} />}
      {page !== 'welcome' && (
        <header className="top">
          <h1>Battlegrounds <span className="version" title="Site version">v{APP_VERSION}</span></h1>
          <nav className="crumbs" aria-label="Where you are">
            <button type="button" className={page === 'campaigns' ? 'on' : ''} id="crumb-campaigns" onClick={() => go('campaigns')}>Campaigns</button>
            {(campaignForPage ?? (inScenario ? activeCampaign : undefined)) && (
              <>
                <span className="sep" aria-hidden="true">›</span>
                <button type="button" className={page === 'campaign' ? 'on' : ''} id="crumb-campaign"
                  onClick={() => go(`campaign/${encodeURIComponent((campaignForPage ?? activeCampaign)!.id)}`)}>
                  {(campaignForPage ?? activeCampaign)!.name}
                </button>
              </>
            )}
            {inScenario && activeRef && (
              <>
                <span className="sep" aria-hidden="true">›</span>
                <span className="crumb-here">{activeRef.name}</span>
              </>
            )}
          </nav>
          {inScenario && (
            <nav className="tabs" aria-label="Pages">
              <button className={page === 'setup' ? 'on' : ''} aria-current={page === 'setup' ? 'page' : undefined} onClick={() => go('setup')}>
                1. Map &amp; grid
              </button>
              <button className={page === 'combat' ? 'on' : ''} aria-current={page === 'combat' ? 'page' : undefined}
                disabled={!scenario} title={scenario ? undefined : 'Upload a map first'} onClick={() => go('combat')}>
                2. Combat
              </button>
            </nav>
          )}
          <DriveBadge cloud={cloud} local={!!(inScenario || page === 'campaign') && !(page === 'campaign' ? campaignForPage : activeCampaign)?.drive} />
          {inScenario && mode && activeCampaign && (
            <button type="button" className="mode-pill grow-right" onClick={() => go(`campaign/${encodeURIComponent(activeCampaign.id)}`)} title="Change how you're playing (on the campaign page)">
              {modeTitle(mode)} <span className="hint">· Change</span>
            </button>
          )}
        </header>
      )}
      {page === 'welcome' ? (
        <WelcomePage blocked={cloud.blocked} onGoogle={() => signIn()} onLocal={() => { saveWelcomed('local'); setWelcomed(true); go('campaigns'); }} />
      ) : page === 'campaigns' ? (
        <CampaignsPage camps={camps} campaigns={shown} cloud={cloud}
          onOpen={(id) => go(`campaign/${encodeURIComponent(id)}`)}
          onContinue={(id) => { const c = camps.byId(id); if (c?.lastPlayed) void playScenario(id, c.lastPlayed.scenarioId); }}
          onSignIn={() => signIn({ chooseAccount: true })} onSignOut={() => void signOut()} onUpload={uploadToDrive}
          note={loadingDrive ? `Opening “${loadingDrive}” from Google Drive…` : status || driveNote} />
      ) : page === 'campaign' && campaignForPage ? (
        <CampaignPage key={campaignForPage.id} campaign={campaignForPage} camps={camps} mode={mode} onMode={chooseMode}
          onBack={() => go('campaigns')}
          onPlay={(sid) => void playScenario(campaignForPage.id, sid)}
          onNewScenario={(f) => newFromMap(campaignForPage.id, f)}
          onImport={(f) => importInto(campaignForPage.id, f)}
          onRenameScenario={(sid, name) => renameEverywhere(campaignForPage.id, sid, name)}
          onPartyFrom={(sid) => partyFrom(campaignForPage.id, sid)}
          status={loadingDrive ? `Opening “${loadingDrive}” from Google Drive…` : status || driveNote}
          saveNote={cloud.user ? (campaignForPage.drive ? 'Kept in your Google Drive.' : 'Saved in this browser only.') : undefined}
          onUpload={cloud.user && !campaignForPage.drive ? () => uploadToDrive(campaignForPage.id) : undefined} />
      ) : page === 'combat' && scenario && image ? (
        <CombatPage image={image} scenario={scenario} store={store} onImport={onImport} importStatus={status} mode={mode ?? 'local'}
          roomCode={activeCampaign?.roomCode}
          onRoomCode={(code) => activeCampaign && camps.edit(activeCampaign.id, (c) => ({ ...c, roomCode: code }))}
          roomPassword={activeCampaign?.roomPassword}
          onRoomPassword={activeCampaign ? (pw) => camps.edit(activeCampaign.id, (c) => ({ ...c, roomPassword: pw || undefined })) : undefined} />
      ) : page === 'combat' ? null : (
        <>
          <SetupPage
            image={scenario ? image : null}
            grid={scenario?.grid ?? null}
            hasTokens={!!scenario && (scenario.tokens.length > 0 || scenario.templates.length > 0)}
            onGridChange={onGridChange}
            onFile={(f) => (activeCampaign ? newFromMap(activeCampaign.id, f) : newFromMap(camps.create('My campaign', cloud.account).id, f))}
            onImport={onImport}
            onReset={removeMap}
            onContinue={() => go('combat')}
          />
          {!scenario && status && <p className="toast" role="alert">{status}</p>}
        </>
      )}
    </div>
  );
}
