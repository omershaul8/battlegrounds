import { useCallback, useEffect, useRef, useState } from 'react';
import type { Combat, FogState, LightLevel, MapLight, Scenario, Template, Token, Wall } from '../types';
import { loadScenarioById, saveScenarioById } from '../storage/localStore';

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

/**
 * The open scenario (one map of a campaign) with autosave and undo/redo over tokens, templates, fog, walls, combat,
 * elevation and lights. `open(id)` switches scenarios; saves go to the scenario they were made in.
 */
export function useScenario() {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** Opening a scenario (loading it from storage). */
  const [opening, setOpening] = useState(false);
  const idRef = useRef<string | null>(null);
  const [counts, setCounts] = useState({ past: 0, future: 0 });
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const current = useRef<Scenario | null>(null);
  current.current = scenario;

  const sync = () => setCounts({ past: past.current.length, future: future.current.length });

  // Debounced autosave, flushed right away when the page is about to go away
  // (closing, reloading, or switching this window to the players screen) or another scenario opens.
  const unsaved = useRef<{ id: string; s: Scenario } | null>(null);
  /** Told after each save of a scenario here (Drive saving listens). */
  const onSaved = useRef<((id: string) => void) | null>(null);
  const flushNow = () => {
    const u = unsaved.current;
    unsaved.current = null;
    if (u) saveScenarioById(u.id, u.s).then(() => onSaved.current?.(u.id)).catch(() => {});
  };
  /** The scenario as just opened: nothing to save until it changes. */
  const pristine = useRef<Scenario | null>(null);
  useEffect(() => {
    const id = idRef.current;
    if (!scenario || !id || scenario === pristine.current) return;
    unsaved.current = { id, s: scenario };
    const t = setTimeout(flushNow, 300);
    return () => clearTimeout(t);
  }, [scenario]);
  useEffect(() => {
    const flush = flushNow;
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

  /**
   * Open scenario `id` (or close with null). With `s` it is a new scenario to start from (it is saved under `id`);
   * otherwise it is loaded from storage. Clears undo history.
   */
  const open = useCallback(async (id: string | null, s?: Scenario) => {
    flushNow();
    idRef.current = id;
    setActiveId(id);
    past.current = [];
    future.current = [];
    sync();
    if (!id) return setScenario(null);
    if (s) {
      pristine.current = s;
      setScenario(s);
      await saveScenarioById(id, s).then(() => onSaved.current?.(id)).catch(() => {});
      return;
    }
    setOpening(true);
    setScenario(null);
    const loaded = await loadScenarioById(id).catch(() => undefined);
    if (idRef.current === id) {
      pristine.current = loaded ?? null;
      setScenario(loaded ?? null);
    }
    setOpening(false);
  }, []);

  return {
    scenario,
    activeId,
    opening,
    open,
    onSaved,
    update,
    change,
    checkpoint,
    settle,
    undo,
    redo,
    canUndo: counts.past > 0,
    canRedo: counts.future > 0,
  };
}

export type ScenarioStore = ReturnType<typeof useScenario>;
