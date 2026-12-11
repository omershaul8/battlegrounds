import { useEffect, useRef, useState } from 'react';
import { perfSnapshot } from '../lib/perf';
import { liteOn } from '../lib/lite';

/** Which graphics renderer the browser uses ("SwiftShader" / "Basic Render Driver" = no graphics acceleration). */
let gpuName: string | null = null;
function gpu(): string {
  if (gpuName !== null) return gpuName;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    gpuName = (gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : gl ? String(gl.getParameter(gl.RENDERER)) : 'no WebGL') || 'unknown';
    const soft = /swiftshader|basic render|llvmpipe|software/i.test(gpuName);
    if (soft) gpuName += ' ⚠ software: graphics acceleration is off';
  } catch {
    gpuName = 'unknown';
  }
  return gpuName;
}

/** Small readout in the corner (only with ?perf): frame rate, draw times, renders per second, map size. */
export default function PerfOverlay() {
  const [, setTick] = useState(0);
  const fps = useRef({ frames: 0, value: 0, worst: 0, last: performance.now(), since: performance.now() });
  const longTasks = useRef({ count: 0, ms: 0 });

  useEffect(() => {
    let raf = 0;
    const loop = (t: number) => {
      const f = fps.current;
      f.frames++;
      f.worst = Math.max(f.worst, t - f.last);
      f.last = t;
      if (t - f.since >= 1000) {
        f.value = Math.round((f.frames * 1000) / (t - f.since));
        f.frames = 0;
        f.since = t;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const iv = setInterval(() => setTick((n) => n + 1), 500);
    let po: PerformanceObserver | null = null;
    try {
      po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          longTasks.current.count++;
          longTasks.current.ms += e.duration;
        }
      });
      po.observe({ entryTypes: ['longtask'] });
    } catch {
      po = null; // not in this browser (Safari, Firefox)
    }
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(iv);
      po?.disconnect();
    };
  }, []);

  const s = perfSnapshot();
  const f = fps.current;
  const worst = f.worst;
  f.worst = 0;
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'other';
  return (
    <div className="perf-overlay" aria-hidden="true">
      <div><b>{f.value} fps</b> · slowest frame {worst.toFixed(0)} ms</div>
      {s.times.map((t) => (
        <div key={t.name}>{t.name}: {t.last.toFixed(1)} ms (avg {t.avg.toFixed(1)}, max {t.max.toFixed(0)})</div>
      ))}
      {s.rates.map((r) => (
        <div key={r.name}>{r.name}: {r.perSec}/s</div>
      ))}
      {Object.entries(s.info).map(([k, v]) => (
        <div key={k}>{k}: {v}</div>
      ))}
      <div>long tasks: {longTasks.current.count} ({longTasks.current.ms.toFixed(0)} ms)</div>
      <div>{browser} · screen ×{window.devicePixelRatio} · {window.innerWidth}×{window.innerHeight}</div>
      <div>visual effects: {liteOn() ? 'reduced' : 'full (blur, shadows)'}</div>
      <div>graphics: {gpu()}</div>
      <div className="perf-hint">Turn off: untick “Show the performance readout” (Map &amp; grid page, or Settings › File)</div>
    </div>
  );
}
