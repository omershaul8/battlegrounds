import type { FogMode, Tool } from './CombatCanvas';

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
}

const FOG_TOOL = { id: 'fog' as Tool, label: 'Fog', key: 'F', hint: 'Drag to reveal or cover squares on the players screen; Shift-drag for a rectangle, Alt to switch brush' };

const TOOLS: { id: Tool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Move', key: 'V', hint: 'Drag tokens and templates; drag empty map to pan' },
  { id: 'ruler', label: 'Measure', key: 'R', hint: 'Drag between squares to measure distance' },
  { id: 'template', label: 'Area', key: 'A', hint: 'Click an origin point and drag to aim a spell area' },
];

export default function ToolBar({ tool, onTool, onUndo, onRedo, canUndo, canRedo, onZoom, onFit, diceOpen, onDice, split, fogMode, onFogMode }: Props) {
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
