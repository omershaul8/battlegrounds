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

  // Wheel and trackpad pinch zoom the map, not the page. The listeners sit on the map's box, so pinching over the
  // buttons floating on the map zooms the map too. Chrome/Firefox/Edge send a pinch as a wheel event with ctrlKey;
  // Safari sends gesture events.
  useEffect(() => {
    const c = canvasRef.current!;
    const box = c.parentElement ?? c;
    const at = (e: { clientX: number; clientY: number }) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onWheel = (e: WheelEvent) => {
      if (e.target !== c && !e.ctrlKey) return; // plain scrolling over panels keeps scrolling them
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      setView((v) => zoomAt(v, at(e), Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015))));
    };
    let last = 1;
    const onGesture = (e: Event) => {
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      e.preventDefault();
      if (e.type === 'gesturestart') last = 1;
      else if (e.type === 'gesturechange' && g.scale > 0) {
        const f = g.scale / last;
        last = g.scale;
        setView((v) => zoomAt(v, at(g), f));
      }
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    for (const t of ['gesturestart', 'gesturechange', 'gestureend']) box.addEventListener(t, onGesture, { passive: false });
    return () => {
      box.removeEventListener('wheel', onWheel);
      for (const t of ['gesturestart', 'gesturechange', 'gestureend']) box.removeEventListener(t, onGesture);
    };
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
