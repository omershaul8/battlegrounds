import { useRef, useState } from 'react';
import MapUploader from '../components/MapUploader';
import MapViewport, { type Mode, type ViewportApi } from '../components/MapViewport';
import GridControls from '../components/GridControls';
import type { GridConfig, Point } from '../types';
import { cellSizeFromPoints, offsetThroughPoint } from '../lib/gridMath';

interface Props {
  image: HTMLImageElement | null;
  grid: GridConfig | null;
  hasTokens: boolean;
  onGridChange: (patch: Partial<GridConfig>) => void;
  onFile: (file: File) => void;
  onImport: (file: File) => void;
  onReset: () => void;
  onContinue: () => void;
}

export default function SetupPage({ image, grid, hasTokens, onGridChange, onFile, onImport, onReset, onContinue }: Props) {
  const [mode, setMode] = useState<Mode>('pan');
  const [pending, setPending] = useState<{ a: Point; b: Point } | null>(null);
  const [squares, setSquares] = useState('1');
  const api = useRef<ViewportApi | null>(null);

  if (!image || !grid) {
    return (
      <div className="main">
        <div className="stage" style={{ display: 'flex' }}>
          <MapUploader onFile={onFile} onImport={onImport} />
        </div>
      </div>
    );
  }

  const applyCalibration = () => {
    const n = parseFloat(squares);
    if (!pending || !Number.isFinite(n) || n <= 0) return;
    const cellSize = cellSizeFromPoints(pending.a, pending.b, n);
    const off = offsetThroughPoint(pending.a, cellSize);
    onGridChange({ cellSize, offsetX: off.x, offsetY: off.y });
    setPending(null);
    setMode('pan');
  };

  return (
    <div className="main">
      <div className="stage">
        <MapViewport
          image={image}
          grid={grid}
          mode={mode}
          onGridChange={onGridChange}
          onCalibrationPoints={(a, b) => {
            setSquares('1');
            setPending({ a, b });
          }}
          apiRef={api}
        />
        {pending && (
          <form className="cal-dialog" onSubmit={(e) => { e.preventDefault(); applyCalibration(); }}>
            <label>
              Grid squares between the two points
              <input type="number" min={0.5} step={0.5} autoFocus value={squares}
                aria-label="Squares between points" onChange={(e) => setSquares(e.target.value)} />
            </label>
            <div className="row">
              <button type="submit" className="primary">Apply</button>
              <button type="button" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </form>
        )}
      </div>
      <GridControls
        grid={grid}
        mode={mode}
        onMode={setMode}
        onChange={onGridChange}
        onFit={() => api.current?.fit()}
        onZoom={(f) => api.current?.zoomBy(f)}
        onReset={onReset}
        onContinue={onContinue}
        hasTokens={hasTokens}
        imageSize={{ w: image.naturalWidth, h: image.naturalHeight }}
      />
    </div>
  );
}
