import { useRef, type ReactNode } from 'react';
import { DEFAULT_DIAGONAL_LIMIT, type RulerRule, type Scenario } from '../../types';
import type { ScenarioStore } from '../../hooks/useScenario';
import TokenFileSection from './TokenFileSection';
import { perfOn, togglePerf } from '../../lib/perf';

export type SettingsTab = 'rules' | 'lighting' | 'elevation' | 'players' | 'file';

interface Props {
  scenario: Scenario;
  store: ScenarioStore;
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  onClose: () => void;
  /** Split mode: the Players tab. */
  playersSettings?: ReactNode;
  onExport: () => void;
  onCopy: () => void;
  onImport: (file: File) => void;
  status: string;
  showElevation: boolean;
  onShowElevation: (on: boolean) => void;
  showLighting: boolean;
  onShowLighting: (on: boolean) => void;
  /** Where new tokens from a token file are placed. */
  centerCell: () => { x: number; y: number };
}

const TABS: [SettingsTab, string][] = [
  ['rules', 'Rules'],
  ['lighting', 'Lighting'],
  ['elevation', 'Elevation'],
  ['players', 'Players'],
  ['file', 'File'],
];

/** Settings that change rarely, in a drawer over the map so their effect shows while you change them. */
export default function SettingsDrawer(p: Props) {
  const { scenario, store } = p;
  const rule = scenario.rulerRule;
  const importInput = useRef<HTMLInputElement>(null);
  const tabs = TABS.filter(([t]) => t !== 'players' || p.playersSettings);
  const tab = tabs.some(([t]) => t === p.tab) ? p.tab : 'rules';
  const heightMode = (
    <div className="seg small" role="radiogroup" aria-label="Token heights">
      {([['absolute', 'Absolute'], ['relative', 'Above ground']] as const).map(([m, label]) => (
        <button key={m} type="button" role="radio" aria-checked={(scenario.elevationMode ?? 'absolute') === m}
          className={(scenario.elevationMode ?? 'absolute') === m ? 'active' : ''}
          onClick={() => store.update((s) => ({ ...s, elevationMode: m === 'absolute' ? undefined : 'relative' }))}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <aside className="drawer" aria-label="Settings" data-testid="settings-drawer">
      <header className="drawer-head">
        <h2>Settings</h2>
        <button type="button" className="icon-btn" aria-label="Close settings" title="Close (Esc)" onClick={p.onClose}>✕</button>
      </header>
      <div className="drawer-tabs" role="tablist">
        {tabs.map(([t, label]) => (
          <button key={t} type="button" role="tab" id={`settings-tab-${t}`} aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => p.onTab(t)}>
            {label}
          </button>
        ))}
      </div>
      <div className="drawer-body" role="tabpanel" aria-labelledby={`settings-tab-${tab}`}>
        {tab === 'rules' && (
          <section>
            <h3>Measuring and movement</h3>
              <div className="seg" role="radiogroup" aria-label="Diagonal rule">
                {(['5-5-5', '5-10-5'] as RulerRule[]).map((r) => (
                  <button key={r} role="radio" aria-checked={rule === r} className={rule === r ? 'active' : ''}
                    onClick={() => store.update((s) => ({ ...s, rulerRule: r }))}>
                    {r === '5-5-5' ? 'Diagonals 5 ft' : 'Diagonals 5/10 ft'}
                  </button>
                ))}
              </div>
              <label className="check">
                <input id="limit-diagonals" type="checkbox" checked={scenario.diagonalLimit !== null}
                  onChange={(e) => store.update((s) => ({ ...s, diagonalLimit: e.target.checked ? DEFAULT_DIAGONAL_LIMIT : null }))} />
                Limit diagonal steps per turn
              </label>
              {scenario.diagonalLimit !== null && (
                <label>Diagonal steps allowed per turn
                  <input id="diagonal-limit" type="number" min={0} step={1} value={scenario.diagonalLimit}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      if (Number.isFinite(n) && n >= 0) store.update((s) => ({ ...s, diagonalLimit: n }));
                    }} />
                </label>
              )}
              <p className="hint">
                {scenario.diagonalLimit === null
                  ? 'Tokens and the ruler move diagonally as often as they like.'
                  : `After ${scenario.diagonalLimit} diagonal step${scenario.diagonalLimit === 1 ? '' : 's'} in a turn, tokens and the ruler go around in an L shape instead.`}
              </p>
              <label className="check">
                <input id="block-movement" type="checkbox" checked={scenario.blockMovement !== false}
                  onChange={(e) => store.update((s) => ({ ...s, blockMovement: e.target.checked }))} />
                Walls and closed doors block movement
              </label>
              <p className="hint">Low walls can be climbed over (up to 5 ft above a creature's feet, at climbing cost) or flown over.</p>
              <label className="check">
                <input id="creatures-block" type="checkbox" checked={scenario.creaturesBlock !== false}
                  onChange={(e) => store.update((s) => ({ ...s, creaturesBlock: e.target.checked ? undefined : false }))} />
                Other creatures block movement
              </label>
              {scenario.creaturesBlock !== false && (
                <>
                  <div className="seg" role="radiogroup" aria-label="Rules for moving through creatures">
                    {(['2014', '2024'] as const).map((r) => (
                      <button key={r} type="button" role="radio" id={`creature-rules-${r}`} aria-checked={(scenario.creatureRules ?? '2014') === r}
                        className={(scenario.creatureRules ?? '2014') === r ? 'active' : ''}
                        onClick={() => store.update((s) => ({ ...s, creatureRules: r === '2014' ? undefined : r }))}>
                        {r} rules
                      </button>
                    ))}
                  </div>
                  <label className="check">
                    <input id="end-in-occupied" type="checkbox" checked={!!scenario.endInOccupied}
                      onChange={(e) => store.update((s) => ({ ...s, endInOccupied: e.target.checked || undefined }))} />
                    Creatures can end a move in another creature's space
                  </label>
                  <p className="hint">
                    {(scenario.creatureRules ?? '2014') === '2014'
                      ? "2014: pass through non-hostile creatures, or hostile ones two or more sizes larger or smaller; every other creature's space costs double."
                      : "2024: pass through allies, Tiny or Incapacitated creatures, or ones two or more sizes larger or smaller; spaces cost double unless the creature is Tiny or an ally."}
                    {' '}Downed creatures (dead, unconscious, stunned…) never block, objects always do, and flyers pass over creatures below them.
                  </p>
                </>
              )}
          </section>
        )}
        {tab === 'lighting' && (
          <section>
            <h3>Ambient light</h3>
              <div className="seg" role="radiogroup" aria-label="Ambient light">
                {([['bright', 'Bright'], ['dim', 'Dim'], ['dark', 'Dark']] as const).map(([v, label]) => (
                  <button key={v} role="radio" aria-checked={(scenario.ambientLight ?? 'bright') === v} className={(scenario.ambientLight ?? 'bright') === v ? 'active' : ''}
                    onClick={() => store.change((s) => ({ ...s, ambientLight: v === 'bright' ? undefined : v }))}>
                    {label}
                  </button>
                ))}
              </div>
              <label className="check">
                <input id="show-lighting" type="checkbox" checked={p.showLighting} onChange={(e) => p.onShowLighting(e.target.checked)} />
                Show lighting on my screen
              </label>
              <p className="hint">
                Ambient light covers the whole map (daylight, twilight, a dungeon). Use the Light tool (L) to place torches, lanterns and spells, or to
                paint lit rooms and magical darkness. In split screen with "Reveal what the party can see", darkness hides squares and creatures
                from the players; dim squares are veiled.
              </p>
              {scenario.lightAreas && (
                <button onClick={() => store.change((s) => ({ ...s, lightAreas: undefined }))}>Clear painted light</button>
              )}
          </section>
        )}
        {tab === 'elevation' && (
          <section>
            <h3>Heights and climbing</h3>
              <label className="check">
                <input id="show-elevation" type="checkbox" checked={p.showElevation} onChange={(e) => p.onShowElevation(e.target.checked)} />
                Show painted elevation
              </label>
              <div className="field">
                <span>Token heights</span>
                {heightMode}
                <p className="hint">Absolute: ground + height above it (on a 10 ft ledge = 10 ft). Above ground: only how high the creature flies or climbs.</p>
              </div>
              <label className="check">
                <input id="climb-cost" type="checkbox" checked={scenario.climbCost !== false}
                  onChange={(e) => store.update((s) => ({ ...s, climbCost: e.target.checked ? undefined : false }))} />
                Climbing costs extra movement
              </label>
              <p className="hint">
                Paint ledges and pits with the Height tool (E). Going up or down counts as movement in 3D using the diagonal rule above.
                Climbing on foot (ground height changes, low walls) costs 1 extra foot per foot, unless the creature has a climb speed;
                flying up or down doesn't. Falling: 1d6 bludgeoning per 10 ft (max 20d6).
              </p>
              {scenario.elevation && (
                <button onClick={() => store.change((s) => ({ ...s, elevation: undefined }))}>Clear all elevation</button>
              )}
          </section>
        )}
        {tab === 'players' && p.playersSettings}
        {tab === 'file' && (
          <section>
            <h3>Scenario</h3>
              <label>Name
                <input id="scenario-name" value={scenario.name} onChange={(e) => store.update((s) => ({ ...s, name: e.target.value }))} />
              </label>
              <div className="row">
                <button onClick={p.onExport}>Save file</button>
                <button onClick={p.onCopy}>Copy JSON</button>
              </div>
              <button onClick={() => importInput.current?.click()}>Open file…</button>
              <input ref={importInput} type="file" accept=".json,application/json" hidden data-testid="combat-import"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onImport(f); }} />
              {p.status && <p className="hint" role="status">{p.status}</p>}
            <TokenFileSection scenario={scenario} store={store} centerCell={p.centerCell} />
              <p className="hint">Changes save automatically in this browser.</p>
            <h3>Troubleshooting</h3>
              <label className="check">
                <input type="checkbox" id="perf-toggle" checked={perfOn} onChange={togglePerf} />
                Show the performance readout (frame rate and drawing times, to find lag)
              </label>
              <p className="hint credit">
                Creature icons by <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a>, licensed{' '}
                <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>.
              </p>
          </section>
        )}
      </div>
    </aside>
  );
}
