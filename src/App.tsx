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
import { newScenario } from './lib/scenario';
import { APP_VERSION } from './version';
import { parseScenario } from './lib/scenarioIO';
import { markPlayed, renameScenario, touchScenario, withParty } from './lib/campaigns';
import { isParty } from './lib/initiative';
import { loadActive, loadScenarioById, loadWelcomed, saveActive, saveScenarioById, saveWelcomed, type Active } from './storage/localStore';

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
    img.onload = () => live && setImage(img);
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
  const camps = useCampaigns();
  const store = useScenario();
  const { scenario } = store;
  const image = useBlobImage(scenario?.map.blob);
  const [route, go] = useHashRoute();
  const [active, setActive] = useState<Active>(loadActive);
  const [welcomed, setWelcomed] = useState(loadWelcomed);
  const [mode, setMode] = useState<Mode | null>(loadMode);
  const [status, setStatus] = useState('');

  useEffect(() => saveActive(active), [active]);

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
    if (c && a.scenarioId && c.scenarios.some((r) => r.id === a.scenarioId)) store.open(a.scenarioId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camps.loaded]);

  const activeCampaign = camps.byId(active.campaignId);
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

  if (!camps.loaded) return null;

  let page: Page = route.page ?? 'campaigns';
  if (!welcomed) page = 'welcome';
  else if (page === 'welcome') page = 'campaigns';
  if (page === 'campaign' && !camps.byId(route.id)) page = 'campaigns';
  if ((page === 'setup' || page === 'combat') && !store.activeId && !store.opening) page = active.campaignId && activeCampaign ? 'campaign' : 'campaigns';
  const campaignForPage = page === 'campaign' ? camps.byId(route.id) ?? activeCampaign : undefined;

  const chooseMode = (m: Mode) => {
    saveMode(m);
    setMode(m);
  };

  const playScenario = (campaignId: string, scenarioId: string, target: 'combat' | 'setup' = 'combat') => {
    setActive({ campaignId, scenarioId });
    camps.edit(campaignId, (c) => markPlayed(c, scenarioId));
    if (!mode) chooseMode('local');
    if (store.activeId !== scenarioId) store.open(scenarioId);
    setStatus('');
    go(target);
  };

  const newFromMap = async (campaignId: string, file: File) => {
    const { id, scenario: s } = await camps.addScenario(campaignId, newScenario(file.name, file, { ...DEFAULT_GRID }));
    setActive({ campaignId, scenarioId: id });
    camps.edit(campaignId, (c) => markPlayed(c, id));
    if (!mode) chooseMode('local');
    await store.open(id, s);
    go('setup');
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
  const onImport = (file: File) => importInto(active.campaignId && activeCampaign ? active.campaignId : camps.create('Imported scenarios').id, file);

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
          {inScenario && mode && activeCampaign && (
            <button type="button" className="mode-pill grow-right" onClick={() => go(`campaign/${encodeURIComponent(activeCampaign.id)}`)} title="Change how you're playing (on the campaign page)">
              {modeTitle(mode)} <span className="hint">· Change</span>
            </button>
          )}
        </header>
      )}
      {page === 'welcome' ? (
        <WelcomePage onLocal={() => { saveWelcomed('local'); setWelcomed(true); go('campaigns'); }} />
      ) : page === 'campaigns' ? (
        <CampaignsPage camps={camps}
          onOpen={(id) => go(`campaign/${encodeURIComponent(id)}`)}
          onContinue={(id) => { const c = camps.byId(id); if (c?.lastPlayed) playScenario(id, c.lastPlayed.scenarioId); }} />
      ) : page === 'campaign' && campaignForPage ? (
        <CampaignPage key={campaignForPage.id} campaign={campaignForPage} camps={camps} mode={mode} onMode={chooseMode}
          onBack={() => go('campaigns')}
          onPlay={(sid) => playScenario(campaignForPage.id, sid)}
          onNewScenario={(f) => newFromMap(campaignForPage.id, f)}
          onImport={(f) => importInto(campaignForPage.id, f)}
          onRenameScenario={(sid, name) => renameEverywhere(campaignForPage.id, sid, name)}
          onPartyFrom={(sid) => partyFrom(campaignForPage.id, sid)}
          status={status} />
      ) : page === 'combat' && scenario && image ? (
        <CombatPage image={image} scenario={scenario} store={store} onImport={onImport} importStatus={status} mode={mode ?? 'local'} />
      ) : page === 'combat' ? null : (
        <>
          <SetupPage
            image={scenario ? image : null}
            grid={scenario?.grid ?? null}
            hasTokens={!!scenario && (scenario.tokens.length > 0 || scenario.templates.length > 0)}
            onGridChange={onGridChange}
            onFile={(f) => (activeCampaign ? newFromMap(activeCampaign.id, f) : newFromMap(camps.create('My campaign').id, f))}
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
