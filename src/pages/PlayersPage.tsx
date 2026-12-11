import { useEffect, useMemo, useRef, useState } from 'react';
import type { Point, View } from '../types';
import type { PlayerScene } from '../lib/playerView';
import { cellsInTemplate } from '../lib/templates';
import { drawScene, viewForCamera } from '../lib/renderScene';
import { useViewport } from '../hooks/useViewport';
import { useMapReady } from '../hooks/useMapReady';
import { createLocalChannel } from '../sync/localChannel';
import { HEARTBEAT_MS, TIMEOUT_MS } from '../sync/transport';
import { uid } from '../lib/scenario';
import TurnStrip from '../components/TurnStrip';
import LoadingScreen from '../components/LoadingScreen';
import PerfOverlay from '../components/PerfOverlay';
import { perfOn, perfTime } from '../lib/perf';
import { registerMapFile } from '../lib/draw';
import RollCards from '../components/RollCards';

type Status = 'waiting' | 'standby' | 'live' | 'lost' | 'unsupported';

function PlayersCanvas({ image, scene }: { image: HTMLImageElement; scene: PlayerScene }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const local = useViewport(canvasRef, image);
  const mapReady = useMapReady();
  const images = useRef(new Map<string, HTMLImageElement>());
  const [imgTick, setImgTick] = useState(0);
  const drag = useRef<{ start: Point; view: View } | null>(null);
  /** Token under a mouse on the players screen itself, if anyone uses one there. */
  const [hover, setHover] = useState<string | null>(null);
  const following = !!scene.camera;
  const tplCells = useMemo(() => new Map(scene.templates.map((t) => [t.id, cellsInTemplate(t)])), [scene.templates]);

  useEffect(() => {
    for (const t of scene.tokens) {
      if (t.image && !images.current.has(t.image)) {
        const im = new Image();
        im.onload = () => setImgTick((n) => n + 1);
        im.src = t.image;
        images.current.set(t.image, im);
      }
    }
  }, [scene.tokens]);

  // When the DM stops sharing a view, start from the whole map.
  useEffect(() => {
    if (!following) local.fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [following]);

  const { w, h } = local.size;
  const view = following ? viewForCamera(scene.camera, image, w, h) : local.view;

  useEffect(() => {
    if (w === 0 || h === 0) return;
    const t0 = perfOn ? performance.now() : 0;
    drawScene(canvasRef.current!, { ...scene, activeToken: scene.initiative?.active ?? null }, {
      image,
      view,
      size: local.size,
      audience: 'players',
      showFog: true,
      tplCells,
      images: images.current,
      // Popup for a token hovered here, or else the one the DM is looking at.
      hoverToken: hover ?? scene.focusToken ?? null,
    });
    if (perfOn) perfTime('players frame draw', performance.now() - t0);
  }, [mapReady, scene, image, view.x, view.y, view.scale, w, h, tplCells, imgTick, hover]);

  const tokenUnder = (clientX: number, clientY: number): string | null => {
    const r = canvasRef.current!.getBoundingClientRect();
    const ix = (clientX - r.left - view.x) / view.scale;
    const iy = (clientY - r.top - view.y) / view.scale;
    const gx = (ix - scene.grid.offsetX) / scene.grid.cellSize;
    const gy = (iy - scene.grid.offsetY) / scene.grid.cellSize;
    for (let i = scene.tokens.length - 1; i >= 0; i--) {
      const t = scene.tokens[i];
      if (gx >= t.x && gx < t.x + t.size && gy >= t.y && gy < t.y + t.size) return t.id;
    }
    return null;
  };

  return (
    <canvas
      ref={canvasRef}
      data-testid="players-canvas"
      style={{ cursor: following ? 'default' : 'grab' }}
      onPointerDown={(e) => {
        if (following) return;
        (e.target as Element).setPointerCapture(e.pointerId);
        drag.current = { start: { x: e.clientX, y: e.clientY }, view: local.view };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) setHover(tokenUnder(e.clientX, e.clientY));
        if (!d || following) return;
        local.panTo({ ...d.view, x: d.view.x + e.clientX - d.start.x, y: d.view.y + e.clientY - d.start.y });
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onPointerLeave={() => setHover(null)}
    />
  );
}

/** The players screen: shows only what the DM screen sends. Never reads the DM's saved data. */
export default function PlayersPage() {
  const [status, setStatus] = useState<Status>('waiting');
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const on = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const [scene, setScene] = useState<PlayerScene | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const mapId = useRef<string | null>(null);
  const lastHeard = useRef(0);

  useEffect(() => {
    document.title = 'Battlegrounds – Players';
    const t = createLocalChannel();
    if (!t) {
      setStatus('unsupported');
      return;
    }
    const screen = uid();
    let objectUrl: string | null = null;
    const off = t.subscribe((m) => {
      if (m.type === 'hello' || m.type === 'bye') return;
      lastHeard.current = Date.now();
      if (m.type === 'dm-closed') {
        setStatus('lost');
        return;
      }
      if (m.type === 'standby') {
        setStatus('standby');
        return;
      }
      if (m.type === 'map' && m.mapId !== mapId.current) {
        mapId.current = m.mapId;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = URL.createObjectURL(m.blob);
        const img = new Image();
        const file = m.blob;
        img.onload = () => {
          registerMapFile(img, file);
          img.decode().catch(() => {}).then(() => setImage(img));
        };
        img.src = objectUrl;
      } else if (m.type === 'scene') {
        setScene(m.scene);
        setStatus('live');
      } else if (m.type === 'camera') {
        setScene((sc) => (sc ? { ...sc, camera: m.camera } : sc));
      } else if (m.type === 'heartbeat') {
        // A DM screen that came back answers our next periodic hello with the full state.
        setStatus((s) => (s === 'lost' ? 'waiting' : s));
      }
    });
    t.send({ type: 'hello', screen });
    const ping = setInterval(() => {
      t.send({ type: 'hello', screen });
      if (lastHeard.current && Date.now() - lastHeard.current > TIMEOUT_MS) setStatus('lost');
    }, HEARTBEAT_MS);
    const onUnload = () => t.send({ type: 'bye', screen });
    window.addEventListener('pagehide', onUnload);
    return () => {
      window.removeEventListener('pagehide', onUnload);
      clearInterval(ping);
      off();
      t.send({ type: 'bye', screen });
      t.close();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fullscreen = () => {
    const el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };

  // The map shows only while the DM screen is there and ready; otherwise the loading screen.
  const ready = status === 'live' && scene && image;

  return (
    <div className="players-page">
      {perfOn && <PerfOverlay />}
      {ready && <PlayersCanvas image={image} scene={scene} />}
      {!ready && (
        status === 'unsupported' ? (
          <LoadingScreen busy={false} status="This browser can't link two windows."
            hint="Try a current version of Chrome, Edge, Firefox or Safari." />
        ) : status === 'lost' ? (
          <LoadingScreen status="Lost connection to the DM — reconnecting…"
            hint="This screen comes back by itself when the DM screen is open again in split-screen mode." />
        ) : status === 'standby' || (status === 'live' && (!scene || !image)) ? (
          <LoadingScreen status="The DM is preparing the battlefield…" />
        ) : (
          <LoadingScreen status="Waiting for the DM screen…"
            hint="Open Battlegrounds in split-screen mode in another window of this browser. This screen updates by itself." />
        )
      )}
      {ready && status === 'live' && <span className="players-badge">Players view</span>}
      {ready && scene.initiative && scene.initiative.entries.length > 0 && <TurnStrip initiative={scene.initiative} />}
      {ready && <RollCards rolls={scene.rolls} />}
      {/* Controls hide in full screen so the TV only shows the map. */}
      {!isFullscreen && (
        <div className="players-controls">
          <button type="button" onClick={() => (window.location.hash = 'combat')} title="Switch this window back to the DM screen">
            Back to DM screen
          </button>
          <button type="button" onClick={fullscreen} title="Full screen">Full screen</button>
        </div>
      )}
    </div>
  );
}
