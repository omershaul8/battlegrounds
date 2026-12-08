import type { Camera, Scenario } from '../../types';
import { DEFAULT_PLAYERS } from '../../types';
import type { ScenarioStore } from '../../hooks/useScenario';
import { NO_FOG, coverAll, revealAll } from '../../lib/fog';

interface StripProps {
  scenario: Scenario;
  store: ScenarioStore;
  connected: number;
  unsupported: boolean;
  pinned: Camera | null;
  onShowView: () => void;
  onShowWholeMap: () => void;
  /** The DM is ready to show the map; otherwise players see the loading screen. */
  ready: boolean;
  onReady: (ready: boolean) => void;
}

const setPlayersIn = (store: ScenarioStore) => (patch: Partial<typeof DEFAULT_PLAYERS>) =>
  store.update((s) => ({ ...s, players: { ...DEFAULT_PLAYERS, ...s.players, ...patch } }));

/** Sidebar: the players screen at a glance (connection, open it, whose view it follows). */
export function PlayersStrip({ scenario, store, connected, unsupported, pinned, onShowView, onShowWholeMap, ready, onReady }: StripProps) {
  const players = { ...DEFAULT_PLAYERS, ...scenario.players };
  const setPlayers = setPlayersIn(store);
  return (
    <section className="players-strip" aria-label="Players screen">
      <div className="strip-row">
        {unsupported ? (
          <span className="conn" role="status">This browser can't link two windows</span>
        ) : (
          <span className={`conn${connected ? ' on' : ''}`} role="status" title="Players screen">
            <span className="dot" aria-hidden="true" />
            {connected ? `Connected (${connected})` : 'No players screen'}
          </span>
        )}
        <a className="button small" href="#players" target="_blank" rel="noopener" title="Open the players screen in a new window">Open</a>
        <label className="check" title="The players screen shows what you're looking at">
          <input id="players-follow" type="checkbox" checked={players.followDm} onChange={(e) => setPlayers({ followDm: e.target.checked })} />
          Follow me
        </label>
      </div>
      {!players.followDm && (
        <div className="row">
          <button className="small" onClick={onShowView}>Show players this view</button>
          <button className="small" onClick={onShowWholeMap} disabled={!pinned}>Whole map</button>
        </div>
      )}
      <button type="button" id="players-ready" aria-pressed={ready} className={`ready-toggle${ready ? ' on' : ''}`} onClick={() => onReady(!ready)}
        title={ready ? 'Players see the map. Click to show them the loading screen instead.' : 'Players see the loading screen. Click when you are ready to show the map.'}>
        <span className="ready-state"><span className="ready-dot" aria-hidden="true" />{ready ? 'Players see the map' : 'Players see the loading screen'}</span>
        <span className="ready-action">{ready ? 'Show loading screen' : 'Show the map'}</span>
      </button>
    </section>
  );
}

interface SettingsProps {
  scenario: Scenario;
  store: ScenarioStore;
  image: HTMLImageElement;
}

/** Settings › Players: what the players screen shares, and fog of war. */
export function PlayersSettings({ scenario, store, image }: SettingsProps) {
  const players = { ...DEFAULT_PLAYERS, ...scenario.players };
  const fog = scenario.fog ?? NO_FOG;
  const setPlayers = setPlayersIn(store);
  const setFog = (next: typeof fog) => store.change((s) => ({ ...s, fog: next }));

  return (
    <div className="stack players-panel">
      <h3>Players see</h3>
      <label className="check">
        <input id="players-ruler" type="checkbox" checked={players.shareRuler} onChange={(e) => setPlayers({ shareRuler: e.target.checked })} />
        My measurements
      </label>
      <label className="check">
        <input id="players-trails" type="checkbox" checked={players.shareTrails} onChange={(e) => setPlayers({ shareTrails: e.target.checked })} />
        Movement trails
      </label>
      <label className="check">
        <input id="players-elevation" type="checkbox" checked={players.showElevation !== false} onChange={(e) => setPlayers({ showElevation: e.target.checked })} />
        Painted elevation
      </label>
      <label className="check">
        <input id="players-reach" type="checkbox" checked={players.showReach !== false} onChange={(e) => setPlayers({ showReach: e.target.checked })} />
        The movement range on each turn
      </label>

      <h3>Fog of war</h3>
      <label className="check">
        <input id="fog-enabled" type="checkbox" checked={fog.enabled} onChange={(e) => setFog({ ...fog, enabled: e.target.checked })} />
        Cover unexplored areas
      </label>
      <label className="check">
        <input id="fog-vision" type="checkbox" checked={!!fog.vision}
          onChange={(e) => setFog({ ...fog, enabled: fog.enabled || e.target.checked, vision: e.target.checked })} />
        Reveal what the party can see
      </label>
      {fog.enabled && fog.vision && (
        <>
          <p className="hint">
            Tokens with vision (Party tokens by default) reveal what they can see; walls and closed doors block sight. Areas
            seen earlier stay dimmed, and monsters show only while someone sees them. Draw walls with the Walls tool (W);
            click a door with Move to open or close it.
          </p>
          <button onClick={() => setFog({ ...fog, explored: [] })} disabled={!fog.explored?.length}>Forget explored areas</button>
        </>
      )}
      {fog.enabled && (
        <>
          <div className="row">
            <button onClick={() => setFog(revealAll(fog, image.naturalWidth, image.naturalHeight, scenario.grid))}>Reveal all</button>
            <button onClick={() => setFog(coverAll(fog))}>Cover all</button>
          </div>
          <p className="hint">Use the Fog tool (F) and brush over squares to reveal them. Pick the brush size in the toolbar, or press [ and ]. Shift-drag fills a rectangle; hold Alt to cover instead.</p>
        </>
      )}

      <h3>Opening it on a TV</h3>
      <p className="hint">
        Press <strong>Open</strong> in the sidebar, move that window to the TV or second monitor and press Full screen there. If it
        opens in this same window instead, press <strong>Back to DM screen</strong> there, then open this page's address in a new
        browser window with <code>#players</code> added to the end.
      </p>
    </div>
  );
}
