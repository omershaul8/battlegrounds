import { useEffect, useMemo, useRef, useState } from 'react';
import type { Camera, Ruler, Scenario } from '../types';
import { toPlayerScene } from '../lib/playerView';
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
) {
  const transport = useRef<Transport | null>(null);
  const seen = useRef(new Map<string, number>());
  const [connected, setConnected] = useState(0);
  const [unsupported, setUnsupported] = useState(false);
  const latest = useRef({ scenario, ruler, camera, visible, focus, reach, dim, levels });
  latest.current = { scenario, ruler, camera, visible, focus, reach, dim, levels };

  const mapId = mapIdFor(scenario.map.blob);
  const scene = useMemo(() => toPlayerScene(scenario, { ruler, camera, visible, focus, reach, dim, levels }), [scenario, ruler, camera, visible, focus, reach, dim, levels]);

  useEffect(() => {
    if (!enabled) return;
    const t = createLocalChannel();
    if (!t) {
      setUnsupported(true);
      return;
    }
    transport.current = t;
    const sendAll = () => {
      const { scenario: s, ruler: r, camera: c, visible: v, focus: f, reach: m, dim: dm, levels: lv } = latest.current;
      const id = mapIdFor(s.map.blob);
      t.send({ type: 'map', mapId: id, blob: s.map.blob });
      t.send({ type: 'scene', mapId: id, scene: toPlayerScene(s, { ruler: r, camera: c, visible: v, focus: f, reach: m, dim: dm, levels: lv }) });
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

  // New map: send it before the scene that refers to it.
  useEffect(() => {
    if (enabled) transport.current?.send({ type: 'map', mapId, blob: scenario.map.blob });
  }, [enabled, mapId, scenario.map.blob]);

  // Scene updates, at most one per animation frame.
  const pending = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled || !transport.current) return;
    if (pending.current !== null) cancelAnimationFrame(pending.current);
    pending.current = requestAnimationFrame(() => {
      pending.current = null;
      transport.current?.send({ type: 'scene', mapId, scene });
    });
  }, [enabled, scene, mapId]);

  return { connected, unsupported, scene };
}
