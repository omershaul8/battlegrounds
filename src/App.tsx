import { useEffect, useState } from 'react';
import SetupPage from './pages/SetupPage';
import StartPage from './pages/StartPage';
import { loadMode, modeTitle, saveMode, type Mode } from './lib/settings';
import CombatPage from './pages/CombatPage';
import { useScenario } from './hooks/useScenario';
import { DEFAULT_GRID, type GridConfig } from './types';
import { newScenario } from './lib/scenario';
import { APP_VERSION } from './version';
import { parseScenario } from './lib/scenarioIO';

type Route = 'start' | 'setup' | 'combat';

function useHashRoute(): [Route | null, (r: Route) => void] {
  const read = (): Route | null => {
    const h = window.location.hash.replace(/^#\/?/, '');
    return h === 'start' || h === 'setup' || h === 'combat' ? h : null;
  };
  const [route, setRoute] = useState<Route | null>(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return [route, (r) => { window.location.hash = r; setRoute(r); }];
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
  const store = useScenario();
  const { scenario } = store;
  const image = useBlobImage(scenario?.map.blob);
  const [route, go] = useHashRoute();
  const [importStatus, setImportStatus] = useState('');
  const [mode, setMode] = useState<Mode | null>(loadMode);

  // People who used the app before modes existed keep working in one-screen mode.
  useEffect(() => {
    if (store.loaded && !mode && scenario) {
      saveMode('local');
      setMode('local');
    }
  }, [store.loaded, mode, scenario]);

  if (!store.loaded) return null;

  const page: Route = !mode || route === 'start' ? 'start' : scenario && route !== 'setup' ? 'combat' : 'setup';

  const chooseMode = (m: Mode) => {
    saveMode(m);
    setMode(m);
    go(scenario ? 'combat' : 'setup');
  };

  const onFile = (file: File) => {
    store.replace(newScenario(file.name, file, { ...DEFAULT_GRID }));
    go('setup');
  };

  const onImport = async (file: File) => {
    try {
      const s = parseScenario(await file.text());
      store.replace(s);
      setImportStatus(`Opened “${s.name}”.`);
      go('combat');
    } catch (e) {
      setImportStatus(e instanceof Error ? e.message : 'Could not open that file.');
    }
  };

  const onGridChange = (patch: Partial<GridConfig>) => store.update((s) => ({ ...s, grid: { ...s.grid, ...patch } }));

  return (
    <div className="app">
      <header className="top">
        <h1>Battlegrounds <span className="version" title="Site version">v{APP_VERSION}</span></h1>
        <nav className="tabs" aria-label="Pages">
          <button className={page === 'setup' ? 'on' : ''} disabled={!mode} aria-current={page === 'setup' ? 'page' : undefined} onClick={() => go('setup')}>
            1. Map &amp; grid
          </button>
          <button className={page === 'combat' ? 'on' : ''} aria-current={page === 'combat' ? 'page' : undefined}
            disabled={!scenario || !mode} title={scenario ? undefined : 'Upload a map first'} onClick={() => go('combat')}>
            2. Combat
          </button>
        </nav>
        <span className="hint grow-right">{scenario?.name}</span>
        {mode && page !== 'start' && (
          <button type="button" className="mode-pill" onClick={() => go('start')} title="Change how you're playing">
            {modeTitle(mode)} <span className="hint">· Change</span>
          </button>
        )}
      </header>
      {page === 'start' ? (
        <StartPage current={mode} onChoose={chooseMode} />
      ) : page === 'combat' && scenario && image ? (
        <CombatPage image={image} scenario={scenario} store={store} onImport={onImport} importStatus={importStatus} mode={mode ?? 'local'} />
      ) : page === 'combat' ? null : (
        <>
          <SetupPage
            image={scenario ? image : null}
            grid={scenario?.grid ?? null}
            hasTokens={!!scenario && (scenario.tokens.length > 0 || scenario.templates.length > 0)}
            onGridChange={onGridChange}
            onFile={onFile}
            onImport={onImport}
            onReset={() => store.clear()}
            onContinue={() => go('combat')}
          />
          {!scenario && importStatus && <p className="toast" role="alert">{importStatus}</p>}
        </>
      )}
    </div>
  );
}
