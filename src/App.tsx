import { useEffect, useRef, useState } from 'react';
import MapUploader from './components/MapUploader';
import MapViewport, { type Mode, type ViewportApi } from './components/MapViewport';
import GridControls from './components/GridControls';
import { DEFAULT_GRID, type GridConfig, type Point } from './types';
import { cellSizeFromPoints, offsetThroughPoint } from './lib/gridMath';
import { clearMap, loadMap, saveMap } from './lib/storage';

interface Loaded {
  name: string;
  blob: Blob;
  image: HTMLImageElement;
}

function decode(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = url;
  });
}

export default function App() {
  const [map, setMap] = useState<Loaded | null>(null);
  const [grid, setGrid] = useState<GridConfig>(DEFAULT_GRID);
  const [mode, setMode] = useState<Mode>('pan');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const api = useRef<ViewportApi | null>(null);

  // Restore saved map
  useEffect(() => {
    loadMap()
      .then(async (saved) => {
        if (saved) {
          setMap({ name: saved.name, blob: saved.blob, image: await decode(saved.blob) });
          setGrid({ ...DEFAULT_GRID, ...saved.grid });
        }
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  // Persist
  useEffect(() => {
    if (map) saveMap({ name: map.name, blob: map.blob, grid }).catch(() => {});
  }, [map, grid]);

  const onFile = async (file: File) => {
    try {
      const image = await decode(file);
      setMap({ name: file.name, blob: file, image });
      setGrid({ ...DEFAULT_GRID });
      setMode('pan');
      setError('');
    } catch {
      setError('That file could not be loaded as an image.');
    }
  };

  const [pending, setPending] = useState<{ a: Point; b: Point } | null>(null);
  const [squares, setSquares] = useState('1');

  const onCalibrate = (a: Point, b: Point) => {
    setSquares('1');
    setPending({ a, b });
  };

  const applyCalibration = () => {
    const n = parseFloat(squares);
    if (!pending || !Number.isFinite(n) || n <= 0) return;
    const cellSize = cellSizeFromPoints(pending.a, pending.b, n);
    const off = offsetThroughPoint(pending.a, cellSize);
    setGrid((g) => ({ ...g, cellSize, offsetX: off.x, offsetY: off.y }));
    setPending(null);
    setMode('pan');
  };

  const reset = async () => {
    await clearMap().catch(() => {});
    setMap(null);
    setMode('pan');
  };

  return (
    <div className="app">
      <header className="top">
        <h1>Battlegrounds — Map setup</h1>
        {map && <span className="hint">{map.name}</span>}
      </header>
      <div className="main">
        {!ready ? null : !map ? (
          <div className="stage" style={{ display: 'flex' }}>
            <MapUploader onFile={onFile} />
            {error && <p role="alert">{error}</p>}
          </div>
        ) : (
          <>
            <div className="stage">
              <MapViewport
                image={map.image}
                grid={grid}
                mode={mode}
                onGridChange={(p) => setGrid((g) => ({ ...g, ...p }))}
                onCalibrationPoints={onCalibrate}
                apiRef={api}
              />
              {pending && (
                <form
                  className="cal-dialog"
                  onSubmit={(e) => { e.preventDefault(); applyCalibration(); }}
                >
                  <label>
                    Grid squares between the two points
                    <input type="number" min={0.5} step={0.5} autoFocus value={squares}
                      aria-label="Squares between points"
                      onChange={(e) => setSquares(e.target.value)} />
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
              onChange={(p) => setGrid((g) => ({ ...g, ...p }))}
              onFit={() => api.current?.fit()}
              onZoom={(f) => api.current?.zoomBy(f)}
              onReset={reset}
              imageSize={{ w: map.image.naturalWidth, h: map.image.naturalHeight }}
            />
          </>
        )}
      </div>
    </div>
  );
}
