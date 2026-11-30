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

  const onCalibrate = (a: Point, b: Point) => {
    const raw = window.prompt('How many grid squares are between the two points you clicked?', '1');
    const squares = raw ? parseFloat(raw) : NaN;
    if (!Number.isFinite(squares) || squares <= 0) return;
    const cellSize = cellSizeFromPoints(a, b, squares);
    const off = offsetThroughPoint(a, cellSize);
    setGrid((g) => ({ ...g, cellSize, offsetX: off.x, offsetY: off.y }));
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
