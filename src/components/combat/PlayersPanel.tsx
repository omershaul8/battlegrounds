import type { Camera, Scenario } from '../../types';
import { DEFAULT_PLAYERS } from '../../types';
import type { ScenarioStore } from '../../hooks/useScenario';
import { NO_FOG, coverAll, revealAll } from '../../lib/fog';

interface Props {
  scenario: Scenario;
  store: ScenarioStore;
  image: HTMLImageElement;
  connected: number;
  unsupported: boolean;
  pinned: Camera | null;
  onShowView: () => void;
  onShowWholeMap: () => void;
}

export default function PlayersPanel({ scenario, store, image, connected, unsupported, pinned, onShowView, onShowWholeMap }: Props) {
  const players = { ...DEFAULT_PLAYERS, ...scenario.players };
  const fog = scenario.fog ?? NO_FOG;
  const setPlayers = (patch: Partial<typeof players>) => store.update((s) => ({ ...s, players: { ...DEFAULT_PLAYERS, ...s.players, ...patch } }));
  const setFog = (next: typeof fog) => store.change((s) => ({ ...s, fog: next }));

  return (
    <section className="card players-panel">
      <h2>Players screen</h2>
      {unsupported ? (
        <p className="hint">This browser can't link two windows. Try a current version of Chrome, Edge, Firefox or Safari.</p>
      ) : (
        <p className={`conn${connected ? ' on' : ''}`} role="status">
          <span className="dot" aria-hidden="true" />
          {connected ? `Connected (${connected} ${connected === 1 ? 'screen' : 'screens'})` : 'No players screen open'}
        </p>
      )}
      <a className="button primary" href="#players" target="_blank" rel="noopener">Open players screen</a>
      <p className="hint">
        Move that window to the TV or second monitor and press Full screen there. If it opens in this same window instead,
        press <strong>Back to DM screen</strong> there, then open this page's address in a new browser window with{' '}
        <code>#players</code> added to the end.
      </p>

      <label className="check">
        <input id="players-follow" type="checkbox" checked={players.followDm} onChange={(e) => setPlayers({ followDm: e.target.checked })} />
        Players see what I'm looking at
      </label>
      {!players.followDm && (
        <div className="row">
          <button onClick={onShowView}>Show players this view</button>
          <button onClick={onShowWholeMap} disabled={!pinned}>Whole map</button>
        </div>
      )}
      <label className="check">
        <input id="players-ruler" type="checkbox" checked={players.shareRuler} onChange={(e) => setPlayers({ shareRuler: e.target.checked })} />
        Show my measurements
      </label>
      <label className="check">
        <input id="players-trails" type="checkbox" checked={players.shareTrails} onChange={(e) => setPlayers({ shareTrails: e.target.checked })} />
        Show movement trails
      </label>
      <label className="check">
        <input id="players-elevation" type="checkbox" checked={players.showElevation !== false} onChange={(e) => setPlayers({ showElevation: e.target.checked })} />
        Show painted elevation
      </label>
      <label className="check">
        <input id="players-reach" type="checkbox" checked={players.showReach !== false} onChange={(e) => setPlayers({ showReach: e.target.checked })} />
        Show the movement range on each turn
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
    </section>
  );
}
