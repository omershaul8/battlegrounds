import { useEffect, useRef, useState } from 'react';
import { perfSnapshot } from '../lib/perf';
import { liteReason } from '../lib/lite';
import { browserName, rendererName, softwareRendering } from '../lib/gpu';

function gpu(): string {
  return rendererName() + (softwareRendering() ? ' ⚠ software: no graphics acceleration' : '');
}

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
  const browser = browserName();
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
      <div>light mode: {liteReason()}</div>
      <div>graphics: {gpu()}</div>
      <div className="perf-hint">Turn off: untick “Show the performance readout” (Map &amp; grid page, or Settings › File)</div>
    </div>
  );
}
