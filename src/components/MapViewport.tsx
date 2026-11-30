import { useCallback, useEffect, useRef, useState } from 'react';
import type { GridConfig, Point, View } from '../types';
import { fitView, gridLines, imageToScreen, screenToImage, zoomAt } from '../lib/gridMath';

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
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [calPts, setCalPts] = useState<Point[]>([]);
  const drag = useRef<{ start: Point; view: View; offset: Point } | null>(null);

  const size = () => {
    const c = canvasRef.current!;
    return { w: c.clientWidth, h: c.clientHeight };
  };

  const fit = useCallback(() => {
    const { w, h } = size();
    setView(fitView(image.naturalWidth, image.naturalHeight, w, h));
  }, [image]);

  useEffect(() => { fit(); }, [fit]);
  useEffect(() => { if (mode !== 'calibrate') setCalPts([]); }, [mode]);

  useEffect(() => {
    apiRef.current = {
      fit,
      zoomBy: (f) => {
        const { w, h } = size();
        setView((v) => zoomAt(v, { x: w / 2, y: h / 2 }, f));
      },
    };
  }, [fit, apiRef]);

  // Draw
  useEffect(() => {
    const c = canvasRef.current!;
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = size();
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, view.x, view.y, image.naturalWidth * view.scale, image.naturalHeight * view.scale);

    if (grid.visible && grid.cellSize > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(view.x, view.y, image.naturalWidth * view.scale, image.naturalHeight * view.scale);
      ctx.clip();
      ctx.strokeStyle = grid.color;
      ctx.globalAlpha = grid.opacity;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const gx of gridLines(image.naturalWidth, grid.cellSize, grid.offsetX)) {
        const sx = Math.round(gx * view.scale + view.x) + 0.5;
        ctx.moveTo(sx, view.y);
        ctx.lineTo(sx, view.y + image.naturalHeight * view.scale);
      }
      for (const gy of gridLines(image.naturalHeight, grid.cellSize, grid.offsetY)) {
        const sy = Math.round(gy * view.scale + view.y) + 0.5;
        ctx.moveTo(view.x, sy);
        ctx.lineTo(view.x + image.naturalWidth * view.scale, sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#2f6fed';
    for (const p of calPts) {
      const s = imageToScreen(p, view);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [image, view, grid, calPts]);

  // Redraw on resize
  useEffect(() => {
    const c = canvasRef.current!;
    const ro = new ResizeObserver(() => setView((v) => ({ ...v })));
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Non-passive wheel listener so we can preventDefault
  useEffect(() => {
    const c = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
      setView((v) => zoomAt(v, anchor, Math.exp(-e.deltaY * 0.0015)));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    const p = local(e);
    if (mode === 'calibrate' && e.button === 0 && !e.shiftKey) {
      // Click records a point; press-and-drag still pans (handled on move).
      drag.current = { start: p, view, offset: { x: grid.offsetX, y: grid.offsetY } };
      (e.target as Element).setPointerCapture(e.pointerId);
      return;
    }
    drag.current = { start: p, view, offset: { x: grid.offsetX, y: grid.offsetY } };
    (e.target as Element).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = local(e);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    if (mode === 'moveGrid') {
      onGridChange({
        offsetX: d.offset.x + dx / d.view.scale,
        offsetY: d.offset.y + dy / d.view.scale,
      });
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
      const ip = screenToImage(p, view);
      const next = [...calPts, ip];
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
