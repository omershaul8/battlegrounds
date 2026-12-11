/**
 * Performance readout for finding lag on the DM's own computer. Turn on with `?perf` in the address (remembered in
 * this browser), off with `?perf=off`. Costs nothing while off.
 */
const KEY = 'battlegrounds:perf';

function readFlag(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('perf');
    if (q === 'off' || q === '0') localStorage.removeItem(KEY);
    else if (q !== null) localStorage.setItem(KEY, '1');
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
}
export const perfOn = typeof window !== 'undefined' && readFlag();

/** Ctrl+Alt+P turns the readout on or off (for the artifact preview, whose address can't be edited). */
export function togglePerf(): void {
  try {
    if (localStorage.getItem(KEY)) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '1');
  } catch {
    /* storage unavailable */
  }
  // Drop ?perf from the address, or it would turn the readout straight back on.
  // (Going to the same address with a #… part doesn't reload the page, so reload then.)
  const u = new URL(location.href);
  u.searchParams.delete('perf');
  if (u.toString() === location.href) location.reload();
  else location.replace(u.toString());
}

interface Series {
  samples: number[];
}
const series = new Map<string, Series>();
const counters = new Map<string, number[]>();
export const perfInfo: Record<string, string> = {};

/** A duration sample (ms), e.g. how long a frame took to draw. */
export function perfTime(name: string, ms: number): void {
  if (!perfOn) return;
  let s = series.get(name);
  if (!s) series.set(name, (s = { samples: [] }));
  s.samples.push(ms);
  if (s.samples.length > 120) s.samples.shift();
}

/** Measure `fn` under `name`. */
export function perfMeasure<T>(name: string, fn: () => T): T {
  if (!perfOn) return fn();
  const t = performance.now();
  try {
    return fn();
  } finally {
    perfTime(name, performance.now() - t);
  }
}

/** Count an event (e.g. a page render); shown per second. */
export function perfCount(name: string): void {
  if (!perfOn) return;
  let c = counters.get(name);
  if (!c) counters.set(name, (c = []));
  c.push(performance.now());
}

/** A fact to show (map size, …). */
export function perfNote(name: string, value: string): void {
  if (perfOn) perfInfo[name] = value;
}

export function perfSnapshot() {
  const now = performance.now();
  const times = [...series].map(([name, s]) => {
    const a = s.samples;
    const avg = a.reduce((x, y) => x + y, 0) / (a.length || 1);
    return { name, last: a[a.length - 1] ?? 0, avg, max: Math.max(0, ...a), n: a.length };
  });
  const rates = [...counters].map(([name, c]) => {
    while (c.length && now - c[0] > 1000) c.shift();
    return { name, perSec: c.length };
  });
  return { times, rates, info: { ...perfInfo } };
}
