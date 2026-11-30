import type { Tool } from './CombatCanvas';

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
}

const TOOLS: { id: Tool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Move', key: 'V', hint: 'Drag tokens and templates; drag empty map to pan' },
  { id: 'ruler', label: 'Measure', key: 'R', hint: 'Drag between squares to measure distance' },
  { id: 'template', label: 'Area', key: 'A', hint: 'Click an origin point and drag to aim a spell area' },
];

export default function ToolBar({ tool, onTool, onUndo, onRedo, canUndo, canRedo, onZoom, onFit, diceOpen, onDice }: Props) {
  return (
    <div className="toolbar" role="toolbar" aria-label="Map tools">
      <div className="group">
        {TOOLS.map((t) => (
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
