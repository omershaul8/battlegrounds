import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { View } from '../types';
import { fitView, zoomAt } from '../lib/gridMath';
import { perfCount } from '../lib/perf';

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

  // Pans and zooms are applied at most once per screen frame (mice and trackpads can send events faster than that).
  const queued = useRef<{ view?: View; zoom?: { at: { x: number; y: number }; f: number } }>({});
  const frame = useRef(0);
  const flush = useCallback(() => {
    frame.current = 0;
    const q = queued.current;
    queued.current = {};
    if (q.view) setView(q.zoom ? zoomAt(q.view, q.zoom.at, q.zoom.f) : q.view);
    else if (q.zoom) setView((v) => zoomAt(v, q.zoom!.at, q.zoom!.f));
  }, []);
  const soon = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(flush);
  }, [flush]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  /** Move the view while dragging (drawn on the next frame). */
  const panTo = useCallback((v: View) => {
    perfCount('map moves (while dragging)');
    queued.current = { view: v };
    soon();
  }, [soon]);
  const zoomSoon = useCallback((at: { x: number; y: number }, f: number) => {
    perfCount('map moves (while dragging)');
    const q = queued.current;
    q.zoom = q.zoom ? { at, f: q.zoom.f * f } : { at, f };
    soon();
  }, [soon]);

  // Wheel and trackpad pinch zoom the map, never the page: Chrome/Firefox/Edge send a pinch as a wheel event with
  // ctrlKey, Safari sends gesture events. Over the map (and the buttons floating on it) the map zooms at the pointer;
  // elsewhere on the page a pinch zooms the map about its centre instead of zooming the whole page.
  useEffect(() => {
    const c = canvasRef.current!;
    const box = c.parentElement ?? c;
    const at = (e: { clientX: number; clientY: number }, target: EventTarget | null) => {
      const r = c.getBoundingClientRect();
      if (target instanceof Node && box.contains(target)) return { x: e.clientX - r.left, y: e.clientY - r.top };
      return { x: r.width / 2, y: r.height / 2 };
    };
    const onWheel = (e: WheelEvent) => {
      const overMap = e.target === c;
      if (!overMap && !e.ctrlKey) return; // plain scrolling elsewhere keeps scrolling panels
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomSoon(at(e, e.target), Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    let last = 1;
    const onGesture = (e: Event) => {
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      e.preventDefault();
      if (e.type === 'gesturestart') last = 1;
      else if (e.type === 'gesturechange' && g.scale > 0) {
        const f = g.scale / last;
        last = g.scale;
        zoomSoon(at(g, e.target), f);
      }
    };
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
    document.addEventListener('wheel', onWheel, { passive: false });
    for (const t of gestures) document.addEventListener(t, onGesture, { passive: false });
    return () => {
      document.removeEventListener('wheel', onWheel);
      for (const t of gestures) document.removeEventListener(t, onGesture);
    };
  }, [canvasRef, zoomSoon]);

  const zoomBy = useCallback(
    (f: number) => {
      const c = canvasRef.current;
      if (!c) return;
      setView((v) => zoomAt(v, { x: c.clientWidth / 2, y: c.clientHeight / 2 }, f));
    },
    [canvasRef],
  );

  return { view, setView, panTo, size, fit, zoomBy };
}
