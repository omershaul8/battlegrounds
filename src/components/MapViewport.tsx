import { useEffect, useRef, useState } from 'react';
import type { GridConfig, Point, View } from '../types';
import { imageToScreen, screenToImage } from '../lib/gridMath';
import { drawGrid, drawMap, prepareCanvas } from '../lib/draw';
import { useViewport } from '../hooks/useViewport';

export type Mode = 'pan' | 'moveGrid' | 'calibrate';

export interface ViewportApi {
  fit: () => void;
  zoomBy: (factor: number) => void;
}

interface Props {
  image: HTMLImageElement;
  grid: GridConfig;
  mode: Mode;
  onGridChange: (patch: Partial<GridConfig>) => void;
  /** Called with two image-space points when calibrate mode collects them. */
  onCalibrationPoints: (a: Point, b: Point) => void;
  apiRef: React.MutableRefObject<ViewportApi | null>;
}

export default function MapViewport({ image, grid, mode, onGridChange, onCalibrationPoints, apiRef }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { view, setView, size, fit, zoomBy } = useViewport(canvasRef, image);
  const [calPts, setCalPts] = useState<Point[]>([]);
  const drag = useRef<{ start: Point; view: View; offset: Point } | null>(null);

  useEffect(() => {
    if (mode !== 'calibrate') setCalPts([]);
  }, [mode]);

  useEffect(() => {
    apiRef.current = { fit, zoomBy };
  }, [fit, zoomBy, apiRef]);

  useEffect(() => {
    const ctx = prepareCanvas(canvasRef.current!, size.w, size.h);
    drawMap(ctx, image, view);
    drawGrid(ctx, image, view, grid);
    ctx.fillStyle = '#2f6fed';
    for (const p of calPts) {
      const s = imageToScreen(p, view);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [image, view, grid, calPts, size]);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { start: local(e), view, offset: { x: grid.offsetX, y: grid.offsetY } };
    (e.target as Element).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = local(e);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    if (mode === 'moveGrid') {
      onGridChange({ offsetX: d.offset.x + dx / d.view.scale, offsetY: d.offset.y + dy / d.view.scale });
    } else {
      setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const p = local(e);
    const moved = Math.hypot(p.x - d.start.x, p.y - d.start.y);
    if (mode === 'calibrate' && moved < 4) {
      const next = [...calPts, screenToImage(p, view)];
      if (next.length >= 2) {
        setCalPts([]);
        onCalibrationPoints(next[0], next[1]);
      } else {
        setCalPts(next);
      }
    }
  };

  const cursor = mode === 'calibrate' ? 'crosshair' : mode === 'moveGrid' ? 'move' : 'grab';

  return (
    <canvas
      ref={canvasRef}
      style={{ cursor }}
      data-testid="map-canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  );
}
