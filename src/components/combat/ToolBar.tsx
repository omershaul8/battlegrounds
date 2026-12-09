import { PAINT_LABEL, type FogMode, type LightMode, type MeasureMode, type PaintLight, type Tool, type WallMode } from './CombatCanvas';
import { LIGHT_PRESETS, lightRangeLabel } from '../../lib/lighting';
import { BRUSH_SIZES } from '../../lib/fog';

interface Props {
  tool: Tool;
  onTool: (t: Tool) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onZoom: (f: number) => void;
  onFit: () => void;
  diceOpen: boolean;
  onDice: () => void;
  settingsOpen: boolean;
  onSettings: () => void;
  split: boolean;
  fogMode: FogMode;
  onFogMode: (m: FogMode) => void;
  fogBrush: number;
  onFogBrush: (n: number) => void;
  wallMode: WallMode;
  onWallMode: (m: WallMode) => void;
  wallHeight: number | null;
  onWallHeight: (h: number | null) => void;
  measureMode: MeasureMode;
  onMeasureMode: (m: MeasureMode) => void;
  elevHeight: number;
  onElevHeight: (ft: number) => void;
  elevBrush: number;
  onElevBrush: (n: number) => void;
  lightMode: LightMode;
  onLightMode: (m: LightMode) => void;
  lightPreset: string;
  onLightPreset: (id: string) => void;
  paintLight: PaintLight;
  onPaintLight: (l: PaintLight) => void;
  lightBrush: number;
  onLightBrush: (n: number) => void;
  /** "Round 3 · Goblin 2" while a combat is running. */
  turnLabel?: string | null;
  onNextTurn?: () => void;
}

const FOG_TOOL = { id: 'fog' as Tool, label: 'Fog', key: 'F', hint: 'Drag to reveal or cover squares on the players screen; Shift-drag for a rectangle, Alt to switch brush' };

const TOOLS: { id: Tool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Move', key: 'V', hint: 'Drag tokens and templates; drag empty map to pan' },
  { id: 'ruler', label: 'Measure', key: 'R', hint: 'Drag between squares, or from token to token, to measure distance' },
  { id: 'template', label: 'Area', key: 'A', hint: 'Click an origin point and drag to aim a spell area' },
  { id: 'elevation', label: 'Height', key: 'E', hint: 'Paint ground height (ledges, pits); Shift-drag for a rectangle, Alt for ground level, Ctrl-click to pick a height' },
  { id: 'walls', label: 'Walls', key: 'W', hint: 'Click corners to draw walls and doors; double-click or right-click to finish' },
  { id: 'light', label: 'Light', key: 'L', hint: 'Place light sources (torches, lanterns, spells) or paint light and darkness' },
];

const WALL_HEIGHTS = [3, 5, 10, 15, 20];

const lightPainting = (tool: Tool, mode: LightMode) => tool === 'light' && mode === 'paint';

function BrushSizes({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="group" role="radiogroup" aria-label="Brush size" title="Brush size in squares ([ and ] to change)">
      <span className="group-label">Brush</span>
      {BRUSH_SIZES.map((n) => (
        <button key={n} role="radio" aria-checked={value === n} aria-label={`Brush ${n} ${n === 1 ? 'square' : 'squares'} wide`}
          className={value === n ? 'active' : ''} onClick={() => onChange(n)}>
          {n}
        </button>
      ))}
    </div>
  );
}

export default function ToolBar(props: Props) {
  const { tool, onTool, onUndo, onRedo, canUndo, canRedo, onZoom, onFit, diceOpen, onDice, settingsOpen, onSettings, split, fogMode, onFogMode, fogBrush, onFogBrush, wallMode, onWallMode, turnLabel, onNextTurn } = props;
  const { wallHeight, onWallHeight, measureMode, onMeasureMode, elevHeight, onElevHeight, elevBrush, onElevBrush } = props;
  const { lightMode, onLightMode, lightPreset, onLightPreset, paintLight, onPaintLight, lightBrush, onLightBrush } = props;
  const tools = split ? [...TOOLS, FOG_TOOL] : TOOLS;
  return (
    <div className="toolbar" role="toolbar" aria-label="Map tools">
      <div className="group">
        {tools.map((t) => (
          <button
            key={t.id}
            className={tool === t.id ? 'active' : ''}
            aria-pressed={tool === t.id}
            title={`${t.hint} (${t.key})`}
            onClick={() => onTool(t.id)}
          >
            {t.label} <kbd>{t.key}</kbd>
          </button>
        ))}
      </div>
      {tool === 'fog' && (
        <div className="group" role="radiogroup" aria-label="Fog brush">
          {(['reveal', 'cover'] as FogMode[]).map((m) => (
            <button key={m} role="radio" aria-checked={fogMode === m} className={fogMode === m ? 'active' : ''} onClick={() => onFogMode(m)}>
              {m === 'reveal' ? 'Reveal' : 'Cover'}
            </button>
          ))}
        </div>
      )}
      {tool === 'walls' && (
        <div className="group" role="radiogroup" aria-label="Walls mode">
          {([
            ['wall', 'Wall', 'Click grid corners to draw walls. Hold Alt for half squares. Double-click or right-click to finish a line.'],
            ['door', 'Door', 'Click a wall to make it a door (or back), or draw door segments like walls.'],
            ['height', 'Set height', 'Click a wall or door to give it the height chosen on the right.'],
            ['erase', 'Erase', 'Click a wall or door to remove it.'],
          ] as [WallMode, string, string][]).map(([m, label, hint]) => (
            <button key={m} role="radio" aria-checked={wallMode === m} title={hint} className={wallMode === m ? 'active' : ''} onClick={() => onWallMode(m)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {tool === 'walls' && (
        <div className="group" title="Height of new walls and doors (and for Set height). Full height blocks everything; lower walls can be seen, climbed or flown over.">
          <span className="group-label">Height</span>
          <select id="wall-height" aria-label="Wall height" value={wallHeight === null ? 'full' : WALL_HEIGHTS.includes(wallHeight) ? String(wallHeight) : 'custom'}
            onChange={(e) => onWallHeight(e.target.value === 'full' ? null : e.target.value === 'custom' ? wallHeight ?? 8 : Number(e.target.value))}>
            <option value="full">Full</option>
            {WALL_HEIGHTS.map((h) => <option key={h} value={h}>{h} ft</option>)}
            <option value="custom">Custom…</option>
          </select>
          {wallHeight !== null && !WALL_HEIGHTS.includes(wallHeight) && (
            <input id="wall-height-custom" className="num" type="number" min={1} step={1} aria-label="Custom wall height in feet" value={wallHeight}
              onChange={(e) => { const n = parseFloat(e.target.value); if (n > 0) onWallHeight(n); }} />
          )}
        </div>
      )}
      {tool === 'ruler' && (
        <div className="group" role="radiogroup" aria-label="Measure mode">
          {([
            ['squares', 'Squares', 'Measure between squares (includes the height of painted ground)'],
            ['tokens', 'Tokens', 'Drag from one token to another: distance including elevation, and cover from walls'],
          ] as [MeasureMode, string, string][]).map(([m, label, hint]) => (
            <button key={m} role="radio" aria-checked={measureMode === m} title={hint} className={measureMode === m ? 'active' : ''} onClick={() => onMeasureMode(m)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {tool === 'elevation' && (
        <div className="group" title="Ground height to paint, in feet (negative for pits). Alt-drag paints ground level; Ctrl-click picks a height.">
          <span className="group-label">Height</span>
          <button aria-label="Lower 5 ft" onClick={() => onElevHeight(elevHeight - 5)}>−</button>
          <input id="elev-height" className="num" type="number" step={5} aria-label="Height to paint in feet" value={elevHeight}
            onChange={(e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) onElevHeight(n); }} />
          <button aria-label="Raise 5 ft" onClick={() => onElevHeight(elevHeight + 5)}>+</button>
          <span className="group-label">ft</span>
        </div>
      )}
      {tool === 'elevation' && <BrushSizes value={elevBrush} onChange={onElevBrush} />}
      {tool === 'light' && (
        <div className="group" role="radiogroup" aria-label="Light tool mode">
          {([['place', 'Place light', 'Click a square to place the chosen light; drag a light to move it (a bullseye lantern: drag to aim)'],
            ['paint', 'Paint', 'Paint squares bright, dim, dark or magical darkness; Shift-drag for a rectangle, Alt to clear']] as [LightMode, string, string][]).map(([m, label, hint]) => (
            <button key={m} role="radio" aria-checked={lightMode === m} title={hint} className={lightMode === m ? 'active' : ''} onClick={() => onLightMode(m)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {tool === 'light' && lightMode === 'place' && (
        <div className="group" title="Light source to place, with its range from the rules">
          <select id="light-preset" aria-label="Light source" value={lightPreset} onChange={(e) => onLightPreset(e.target.value)}>
            {(['Equipment', 'Spells', 'Scenery'] as const).map((g) => (
              <optgroup key={g} label={g === 'Scenery' ? "Scenery (DM's choice)" : g}>
                {LIGHT_PRESETS.filter((p) => p.group === g).map((p) => (
                  <option key={p.id} value={p.id}>{p.label} · {lightRangeLabel({ ...p, preset: p.id })}</option>
                ))}
              </optgroup>
            ))}
            <option value="custom">Custom (set the range after placing)</option>
          </select>
        </div>
      )}
      {lightPainting(tool, lightMode) && (
        <div className="group" role="radiogroup" aria-label="Light to paint">
          {(['bright', 'dim', 'dark', 'magic', 'clear'] as PaintLight[]).map((l) => (
            <button key={l} role="radio" aria-checked={paintLight === l} className={paintLight === l ? 'active' : ''} onClick={() => onPaintLight(l)}>
              {PAINT_LABEL[l]}
            </button>
          ))}
        </div>
      )}
      {lightPainting(tool, lightMode) && <BrushSizes value={lightBrush} onChange={onLightBrush} />}
      {tool === 'fog' && <BrushSizes value={fogBrush} onChange={onFogBrush} />}
      {turnLabel && (
        <div className="group turn-badge">
          <span className="group-label turn-label" title="Initiative">{turnLabel}</span>
          <button className="primary" onClick={onNextTurn} title="Next turn (N)">Next <kbd>N</kbd></button>
        </div>
      )}
      <div className="group">
        <button onClick={onUndo} disabled={!canUndo} title="Undo (Ctrl+Z)">Undo</button>
        <button onClick={onRedo} disabled={!canRedo} title="Redo (Ctrl+Y)">Redo</button>
      </div>
      <div className="group">
        <button id="dice-button" className={diceOpen ? 'active' : ''} aria-pressed={diceOpen} title="Dice roller (D)" onClick={onDice}>
          Dice <kbd>D</kbd>
        </button>
        <button id="settings-button" className={settingsOpen ? 'active' : ''} aria-pressed={settingsOpen} title="Settings: rules, lighting, elevation, players, file (S)" onClick={onSettings}>
          ⚙ Settings <kbd>S</kbd>
        </button>
      </div>
      <div className="group">
        <button onClick={() => onZoom(1 / 1.25)} aria-label="Zoom out">−</button>
        <button onClick={() => onZoom(1.25)} aria-label="Zoom in">+</button>
        <button onClick={onFit}>Fit</button>
      </div>
    </div>
  );
}
