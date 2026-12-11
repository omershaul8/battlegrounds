import { useState } from 'react';
import type { GridConfig } from '../types';
import type { Mode } from './MapViewport';
import { perfOn, togglePerf } from '../lib/perf';

interface Props {
  grid: GridConfig;
  mode: Mode;
  onMode: (m: Mode) => void;
  onChange: (patch: Partial<GridConfig>) => void;
  onFit: () => void;
  onZoom: (f: number) => void;
  onReset: () => void;
  onContinue: () => void;
  hasTokens: boolean;
  imageSize: { w: number; h: number };
}

const num = (v: string, fallback: number) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

export default function GridControls({ grid, mode, onMode, onChange, onFit, onZoom, onReset, onContinue, hasTokens, imageSize }: Props) {
  const [confirmReset, setConfirmReset] = useState(false);
  return (
    <aside className="panel">
      <h2>View</h2>
      <div className="row">
        <button onClick={() => onZoom(1 / 1.25)} aria-label="Zoom out">−</button>
        <button onClick={() => onZoom(1.25)} aria-label="Zoom in">+</button>
        <button onClick={onFit}>Fit</button>
      </div>
      <p className="hint">Scroll or pinch to zoom, drag to pan. Image: {imageSize.w}×{imageSize.h}px.</p>

      <h2>Grid (1 square = 5 ft)</h2>
      <label>
        Square size (px): {grid.cellSize.toFixed(1)}
        <input type="range" min={10} max={400} step={0.5} value={grid.cellSize}
          onChange={(e) => onChange({ cellSize: num(e.target.value, grid.cellSize) })} />
        <input type="number" min={2} step={0.1} value={Number(grid.cellSize.toFixed(2))} aria-label="Square size"
          onChange={(e) => onChange({ cellSize: Math.max(2, num(e.target.value, grid.cellSize)) })} />
      </label>
      <div className="row">
        <label>Offset X
          <input type="number" step={0.5} value={Number(grid.offsetX.toFixed(2))} aria-label="Offset X"
            onChange={(e) => onChange({ offsetX: num(e.target.value, grid.offsetX) })} />
        </label>
        <label>Offset Y
          <input type="number" step={0.5} value={Number(grid.offsetY.toFixed(2))} aria-label="Offset Y"
            onChange={(e) => onChange({ offsetY: num(e.target.value, grid.offsetY) })} />
        </label>
      </div>

      <div className="row">
        <button className={mode === 'moveGrid' ? 'active' : ''} onClick={() => onMode(mode === 'moveGrid' ? 'pan' : 'moveGrid')}>
          Drag grid
        </button>
        <button className={mode === 'calibrate' ? 'active' : ''} onClick={() => onMode(mode === 'calibrate' ? 'pan' : 'calibrate')}>
          Calibrate
        </button>
      </div>
      <p className="hint">
        {mode === 'moveGrid' && 'Drag on the map to slide the grid until its lines match the map.'}
        {mode === 'calibrate' && 'Click two grid intersections on the map, then enter how many squares apart they are.'}
        {mode === 'pan' && 'Use Drag grid to align offset, or Calibrate to set the square size from two points.'}
      </p>

      <h2>Appearance</h2>
      <label>
        <span><input type="checkbox" checked={grid.visible} onChange={(e) => onChange({ visible: e.target.checked })} /> Show grid</span>
      </label>
      <label>Opacity
        <input type="range" min={0.1} max={1} step={0.05} value={grid.opacity}
          onChange={(e) => onChange({ opacity: num(e.target.value, grid.opacity) })} />
      </label>
      <label>Color
        <input type="color" value={grid.color} onChange={(e) => onChange({ color: e.target.value })} />
      </label>

      <button className="primary" onClick={onContinue}>Continue to combat</button>
      {confirmReset ? (
        <div className="confirm">
          <p className="hint">
            {hasTokens ? 'This removes the current map and every token and template on it.' : 'This removes the current map.'}
          </p>
          <div className="row">
            <button className="danger" onClick={onReset}>Remove map</button>
            <button onClick={() => setConfirmReset(false)}>Keep it</button>
          </div>
        </div>
      ) : (
        <button onClick={() => setConfirmReset(true)}>Choose another map</button>
      )}
      <label className="check perf-check">
        <input type="checkbox" id="perf-toggle-setup" checked={perfOn} onChange={togglePerf} />
        Show the performance readout (to find lag)
      </label>
    </aside>
  );
}
