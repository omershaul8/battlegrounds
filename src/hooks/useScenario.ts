import { useCallback, useEffect, useRef, useState } from 'react';
import type { Combat, FogState, LightLevel, MapLight, Scenario, Template, Token, Wall } from '../types';
import { clearScenario, loadScenario, saveScenario } from '../lib/storage';

interface Snapshot {
  tokens: Token[];
  templates: Template[];
  fog: FogState | undefined;
  walls: Wall[] | undefined;
  combat: Combat | undefined;
  elevation: Record<string, number> | undefined;
  lights: MapLight[] | undefined;
  lightAreas: Record<string, LightLevel> | undefined;
}

const LIMIT = 200;

/** Current scenario with autosave and undo/redo over tokens, templates, fog, walls, combat and elevation. */
export function useScenario() {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [counts, setCounts] = useState({ past: 0, future: 0 });
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const current = useRef<Scenario | null>(null);
  current.current = scenario;

  const sync = () => setCounts({ past: past.current.length, future: future.current.length });

  useEffect(() => {
    loadScenario()
      .then((s) => s && setScenario(s))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  // Debounced autosave, flushed right away when the page is about to go away
  // (closing, reloading, or switching this window to the players screen).
  const unsaved = useRef<Scenario | null>(null);
  useEffect(() => {
    if (!loaded || !scenario) return;
    unsaved.current = scenario;
    const t = setTimeout(() => {
      unsaved.current = null;
      saveScenario(scenario).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [scenario, loaded]);
  useEffect(() => {
    const flush = () => {
      if (unsaved.current) saveScenario(unsaved.current).catch(() => {});
      unsaved.current = null;
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('hashchange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('hashchange', flush);
    };
  }, []);

  const snap = (): Snapshot | null =>
    current.current
      ? {
          tokens: current.current.tokens,
          templates: current.current.templates,
          fog: current.current.fog,
          walls: current.current.walls,
          combat: current.current.combat,
          elevation: current.current.elevation,
          lights: current.current.lights,
          lightAreas: current.current.lightAreas,
        }
      : null;

  /** Apply a change without recording history (live drags, typing, grid tweaks). */
  const update = useCallback((fn: (s: Scenario) => Scenario) => {
    setScenario((s) => (s ? fn(s) : s));
  }, []);

  /** Record the current state so the next changes can be undone. */
  const checkpoint = useCallback(() => {
    const s = snap();
    if (!s) return;
    past.current.push(s);
    if (past.current.length > LIMIT) past.current.shift();
    future.current = [];
    sync();
  }, []);

  /** Drop the last checkpoint if nothing changed since it was taken. */
  const settle = useCallback(() => {
    const top = past.current[past.current.length - 1];
    const s = current.current;
    if (top && s && top.tokens === s.tokens && top.templates === s.templates && top.fog === s.fog && top.walls === s.walls && top.combat === s.combat && top.elevation === s.elevation && top.lights === s.lights && top.lightAreas === s.lightAreas) {
      past.current.pop();
      sync();
    }
  }, []);

  /** A discrete, undoable change. */
  const change = useCallback(
    (fn: (s: Scenario) => Scenario) => {
      checkpoint();
      update(fn);
    },
    [checkpoint, update],
  );

  const undo = useCallback(() => {
    const prev = past.current.pop();
    const now = snap();
    if (!prev || !now) return;
    future.current.push(now);
    setScenario((s) => (s ? { ...s, ...prev } : s)); // keys with undefined values clear what was there
    sync();
  }, []);

  const redo = useCallback(() => {
    const next = future.current.pop();
    const now = snap();
    if (!next || !now) return;
    past.current.push(now);
    setScenario((s) => (s ? { ...s, ...next } : s));
    sync();
  }, []);

  /** Load a whole new scenario (new map or imported file). Clears history. */
  const replace = useCallback((s: Scenario) => {
    past.current = [];
    future.current = [];
    sync();
    setScenario(s);
  }, []);

  const clear = useCallback(async () => {
    past.current = [];
    future.current = [];
    sync();
    setScenario(null);
    await clearScenario().catch(() => {});
  }, []);

  return {
    scenario,
    loaded,
    update,
    change,
    checkpoint,
    settle,
    undo,
    redo,
    canUndo: counts.past > 0,
    canRedo: counts.future > 0,
    replace,
    clear,
  };
}

export type ScenarioStore = ReturnType<typeof useScenario>;
