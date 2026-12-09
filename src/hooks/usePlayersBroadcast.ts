import { useEffect, useMemo, useRef, useState } from 'react';
import type { Camera, Ruler, Scenario } from '../types';
import { toPlayerScene, type SharedRoll } from '../lib/playerView';

const NO_ROLLS: SharedRoll[] = [];
import type { MovementReach } from '../lib/renderScene';
import type { LightLevel } from '../types';
import { uid } from '../lib/scenario';
import { createLocalChannel } from '../sync/localChannel';
import { HEARTBEAT_MS, TIMEOUT_MS, type Transport } from '../sync/transport';

const mapIds = new WeakMap<Blob, string>();
function mapIdFor(blob: Blob): string {
  let id = mapIds.get(blob);
  if (!id) {
    id = uid();
    mapIds.set(blob, id);
  }
  return id;
}

/**
 * DM side of the players screen: answers players screens, keeps them up to date with the
 * player projection of the scenario, and reports how many are connected.
 */
export function usePlayersBroadcast(
  enabled: boolean,
  scenario: Scenario,
  ruler: Ruler | null,
  camera: Camera | null,
  visible: Set<string> | null = null,
  focus: string | null = null,
  reach: MovementReach | null = null,
  dim: Set<string> | null = null,
  levels: Map<string, LightLevel> | null = null,
  /** The DM is ready to show the map. Until then players only get `standby` (the loading screen), never map data. */
  ready = true,
  /** Dice rolls the DM shared with players (the last few). */
  rolls: SharedRoll[] = NO_ROLLS,
) {
  const transport = useRef<Transport | null>(null);
  const seen = useRef(new Map<string, number>());
  const [connected, setConnected] = useState(0);
  const [unsupported, setUnsupported] = useState(false);
  const latest = useRef({ scenario, ruler, camera, visible, focus, reach, dim, levels, ready, rolls });
  latest.current = { scenario, ruler, camera, visible, focus, reach, dim, levels, ready, rolls };

  const mapId = mapIdFor(scenario.map.blob);
  const scene = useMemo(() => toPlayerScene(scenario, { ruler, camera, visible, focus, reach, dim, levels, rolls }), [scenario, ruler, camera, visible, focus, reach, dim, levels, rolls]);

  useEffect(() => {
    if (!enabled) return;
    const t = createLocalChannel();
    if (!t) {
      setUnsupported(true);
      return;
    }
    transport.current = t;
    const sendAll = () => {
      if (!latest.current.ready) {
        t.send({ type: 'standby' });
        return;
      }
      const { scenario: s, ruler: r, camera: c, visible: v, focus: f, reach: m, dim: dm, levels: lv, rolls: rl } = latest.current;
      const id = mapIdFor(s.map.blob);
      t.send({ type: 'map', mapId: id, blob: s.map.blob });
      t.send({ type: 'scene', mapId: id, scene: toPlayerScene(s, { ruler: r, camera: c, visible: v, focus: f, reach: m, dim: dm, levels: lv, rolls: rl }) });
    };
    const recount = () => {
      const now = Date.now();
      for (const [k, at] of seen.current) if (now - at > TIMEOUT_MS) seen.current.delete(k);
      setConnected(seen.current.size);
    };
    const off = t.subscribe((m) => {
      if (m.type === 'hello') {
        const isNew = !seen.current.has(m.screen);
        seen.current.set(m.screen, Date.now());
        if (isNew) sendAll();
        recount();
      } else if (m.type === 'bye') {
        seen.current.delete(m.screen);
        recount();
      }
    });
    const beat = setInterval(() => {
      t.send({ type: 'heartbeat' });
      recount();
    }, HEARTBEAT_MS);
    const onUnload = () => t.send({ type: 'dm-closed' });
    window.addEventListener('pagehide', onUnload);
    // Wake up any players screens already open.
    sendAll();
    return () => {
      window.removeEventListener('pagehide', onUnload);
      clearInterval(beat);
      off();
      t.send({ type: 'dm-closed' });
      t.close();
      transport.current = null;
      seen.current.clear();
      setConnected(0);
    };
  }, [enabled]);

  // Ready switched: show the map (map first, then the scene that refers to it) or go back to the loading screen.
  const firstReady = useRef(true);
  useEffect(() => {
    if (firstReady.current) {
      firstReady.current = false;
      return;
    }
    if (!enabled || !transport.current) return;
    if (ready) {
      transport.current.send({ type: 'map', mapId, blob: scenario.map.blob });
      transport.current.send({ type: 'scene', mapId, scene });
    } else transport.current.send({ type: 'standby' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // New map: send it before the scene that refers to it.
  useEffect(() => {
    if (enabled && ready) transport.current?.send({ type: 'map', mapId, blob: scenario.map.blob });
  }, [enabled, ready, mapId, scenario.map.blob]);

  // Scene updates, at most one per animation frame.
  const pending = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled || !ready || !transport.current) return;
    if (pending.current !== null) cancelAnimationFrame(pending.current);
    pending.current = requestAnimationFrame(() => {
      pending.current = null;
      transport.current?.send({ type: 'scene', mapId, scene });
    });
  }, [enabled, ready, scene, mapId]);

  return { connected, unsupported, scene };
}
