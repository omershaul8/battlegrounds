import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Camera, Ruler, Scenario } from '../types';
import { toPlayerScene, type SharedRoll } from '../lib/playerView';

const NO_ROLLS: SharedRoll[] = [];
import type { MovementReach } from '../lib/renderScene';
import type { LightLevel } from '../types';
import { uid } from '../lib/scenario';
import { createLocalChannel } from '../sync/localChannel';
import { HEARTBEAT_MS, TIMEOUT_MS, type SyncMessage, type Transport } from '../sync/transport';
import type { RoomHost } from '../sync/room';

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
  /** What players see: a fixed view, or (a ref) the DM's live view, which `cameraMoved()` sends without re-rendering. */
  cameraIn: Camera | null | { current: Camera | null },
  visible: Set<string> | null = null,
  focus: string | null = null,
  reach: MovementReach | null = null,
  dim: Set<string> | null = null,
  levels: Map<string, LightLevel> | null = null,
  /** The DM is ready to show the map. Until then players only get `standby` (the loading screen), never map data. */
  ready = true,
  /** Dice rolls the DM shared with players (the last few). */
  rolls: SharedRoll[] = NO_ROLLS,
  /** Remote play: the game room to send through (instead of this browser's other windows). */
  remote: RoomHost | null = null,
) {
  const transport = useRef<Transport | null>(null);
  const seen = useRef(new Map<string, number>());
  const [connected, setConnected] = useState(0);
  const [unsupported, setUnsupported] = useState(false);
  const camRef = cameraIn && 'current' in cameraIn ? cameraIn : null;
  const camera = camRef ? camRef.current : (cameraIn as Camera | null);
  const latest = useRef({ scenario, ruler, camera, visible, focus, reach, dim, levels, ready, rolls });
  latest.current = { scenario, ruler, camera, visible, focus, reach, dim, levels, ready, rolls };
  const liveRef = useRef(camRef);
  liveRef.current = camRef;
  const cam = () => (liveRef.current ? liveRef.current.current : latest.current.camera);

  const mapId = mapIdFor(scenario.map.blob);
  // Everything but the camera: panning the map changes only the camera, so it must not rebuild (and resend) the
  // whole scene on every frame.
  const scene = useMemo(
    () => toPlayerScene(scenario, { ruler, camera: null, visible, focus, reach, dim, levels, rolls }),
    [scenario, ruler, visible, focus, reach, dim, levels, rolls],
  );

  useEffect(() => {
    if (!enabled) return;
    if (remote) {
      // The room replays the current state to each player who connects, so it only needs to be kept up to date.
      transport.current = remote;
      const offPlayers = remote.onPlayers((ps) => setConnected(ps.filter((p) => p.status !== 'connecting').length));
      const beat = setInterval(() => remote.send({ type: 'heartbeat' }), HEARTBEAT_MS);
      if (latest.current.ready) {
        const { scenario: s, ruler: r, visible: v, focus: f, reach: m, dim: dm, levels: lv, rolls: rl } = latest.current;
        const id = mapIdFor(s.map.blob);
        remote.send({ type: 'map', mapId: id, blob: s.map.blob });
        remote.send({ type: 'scene', mapId: id, scene: toPlayerScene(s, { ruler: r, camera: cam(), visible: v, focus: f, reach: m, dim: dm, levels: lv, rolls: rl }) });
      } else remote.send({ type: 'standby' });
      return () => {
        clearInterval(beat);
        offPlayers();
        transport.current = null;
        setConnected(0);
      };
    }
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
      const { scenario: s, ruler: r, visible: v, focus: f, reach: m, dim: dm, levels: lv, rolls: rl } = latest.current;
      const id = mapIdFor(s.map.blob);
      t.send({ type: 'map', mapId: id, blob: s.map.blob });
      t.send({ type: 'scene', mapId: id, scene: toPlayerScene(s, { ruler: r, camera: cam(), visible: v, focus: f, reach: m, dim: dm, levels: lv, rolls: rl }) });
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, remote]);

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
      transport.current.send({ type: 'scene', mapId, scene: { ...scene, camera: cam() } });
    } else transport.current.send({ type: 'standby' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // New map: send it before the scene that refers to it.
  useEffect(() => {
    if (enabled && ready) transport.current?.send({ type: 'map', mapId, blob: scenario.map.blob });
  }, [enabled, ready, mapId, scenario.map.blob]);

  // Scene updates, at most one per animation frame; a camera move alone sends just the camera.
  const pending = useRef<number | null>(null);
  const sendScene = useRef(true);
  const sentCamera = useRef<Camera | null>(null);
  const live = useRef({ enabled, ready, scene, mapId });
  live.current = { enabled, ready, scene, mapId };
  const schedule = useCallback(() => {
    if (!live.current.enabled || !live.current.ready || !transport.current || pending.current !== null) return;
    pending.current = requestAnimationFrame(() => {
      pending.current = null;
      const { scene: sc, mapId: id } = live.current;
      const c = cam();
      if (sendScene.current) {
        sendScene.current = false;
        transport.current?.send({ type: 'scene', mapId: id, scene: { ...sc, camera: c } });
      } else if (c !== sentCamera.current) transport.current?.send({ type: 'camera', camera: c });
      sentCamera.current = c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    sendScene.current = true;
    schedule();
  }, [enabled, ready, scene, mapId, schedule]);
  useEffect(schedule, [camera, camRef, schedule]);
  useEffect(() => () => {
    if (pending.current !== null) cancelAnimationFrame(pending.current);
  }, []);

  /** The DM's live view moved (players following the DM get it on the next frame). */
  /** Sends a one-off message to the players screen(s), e.g. a ping (not while they see the loading screen). */
  const send = useCallback((m: SyncMessage) => {
    if (live.current.enabled && live.current.ready) transport.current?.send(m);
  }, []);
  return { connected, unsupported, scene, cameraMoved: schedule, send };
}
