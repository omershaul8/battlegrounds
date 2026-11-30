import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { View } from '../types';
import { fitView, zoomAt } from '../lib/gridMath';

/** Pan/zoom state for a canvas showing `image`: fit on load, wheel zoom about the cursor, resize tracking. */
export function useViewport(canvasRef: RefObject<HTMLCanvasElement>, image: HTMLImageElement) {
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [size, setSize] = useState({ w: 0, h: 0 });

  const fit = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    setView(fitView(image.naturalWidth, image.naturalHeight, c.clientWidth, c.clientHeight));
  }, [image, canvasRef]);

  useEffect(() => {
    fit();
  }, [fit]);

  useEffect(() => {
    const c = canvasRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: c.clientWidth, h: c.clientHeight }));
    ro.observe(c);
    return () => ro.disconnect();
  }, [canvasRef]);

  // Non-passive wheel listener so the page doesn't scroll.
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
  }, [canvasRef]);

  const zoomBy = useCallback(
    (f: number) => {
      const c = canvasRef.current;
      if (!c) return;
      setView((v) => zoomAt(v, { x: c.clientWidth / 2, y: c.clientHeight / 2 }, f));
    },
    [canvasRef],
  );

  return { view, setView, size, fit, zoomBy };
}
