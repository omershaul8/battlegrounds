import type { FogMode, Tool, WallMode } from './CombatCanvas';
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
  split: boolean;
  fogMode: FogMode;
  onFogMode: (m: FogMode) => void;
  fogBrush: number;
  onFogBrush: (n: number) => void;
  wallMode: WallMode;
  onWallMode: (m: WallMode) => void;
  /** "Round 3 · Goblin 2" while a combat is running. */
  turnLabel?: string | null;
  onNextTurn?: () => void;
}

const FOG_TOOL = { id: 'fog' as Tool, label: 'Fog', key: 'F', hint: 'Drag to reveal or cover squares on the players screen; Shift-drag for a rectangle, Alt to switch brush' };

const WALLS_TOOL = { id: 'walls' as Tool, label: 'Walls', key: 'W', hint: 'Click corners to draw walls that block token vision; double-click or right-click to finish' };

const TOOLS: { id: Tool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Move', key: 'V', hint: 'Drag tokens and templates; drag empty map to pan' },
  { id: 'ruler', label: 'Measure', key: 'R', hint: 'Drag between squares to measure distance' },
  { id: 'template', label: 'Area', key: 'A', hint: 'Click an origin point and drag to aim a spell area' },
];

export default function ToolBar({ tool, onTool, onUndo, onRedo, canUndo, canRedo, onZoom, onFit, diceOpen, onDice, split, fogMode, onFogMode, fogBrush, onFogBrush, wallMode, onWallMode, turnLabel, onNextTurn }: Props) {
  const tools = split ? [...TOOLS, FOG_TOOL, WALLS_TOOL] : TOOLS;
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
            ['erase', 'Erase', 'Click a wall or door to remove it.'],
          ] as [WallMode, string, string][]).map(([m, label, hint]) => (
            <button key={m} role="radio" aria-checked={wallMode === m} title={hint} className={wallMode === m ? 'active' : ''} onClick={() => onWallMode(m)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {tool === 'fog' && (
        <div className="group" role="radiogroup" aria-label="Brush size" title="Brush size in squares ([ and ] to change)">
          <span className="group-label">Brush</span>
          {BRUSH_SIZES.map((n) => (
            <button key={n} role="radio" aria-checked={fogBrush === n} aria-label={`Brush ${n} ${n === 1 ? 'square' : 'squares'} wide`}
              className={fogBrush === n ? 'active' : ''} onClick={() => onFogBrush(n)}>
              {n}
            </button>
          ))}
        </div>
      )}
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
        <button className={diceOpen ? 'active' : ''} aria-pressed={diceOpen} title="Dice roller (D)" onClick={onDice}>
          Dice <kbd>D</kbd>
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
