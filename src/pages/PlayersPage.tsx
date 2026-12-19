import { whyText, type LinkWhy } from '../sync/netCheck';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Camera, Point, TemplateKind, View } from '../types';
import type { PlayerScene } from '../lib/playerView';
import { AREA_KINDS, areaCaught, shownMeasure, type PlayerMeasure, type ShownMeasure } from '../lib/measures';
import { snapAngle, snapHalf } from '../lib/snap';
import TokenCard from '../components/combat/TokenCard';
import { foldState } from '../components/combat/Group';
import { TokenGlyph } from '../components/combat/IconPicker';
import type { Token } from '../types';
import { cellsInTemplate } from '../lib/templates';
import { drawScene, viewForCamera } from '../lib/renderScene';
import { fitView } from '../lib/gridMath';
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
import DiceTray from '../components/combat/DiceTray';
import { isParty, rollInitiative } from '../lib/initiative';
import PingLayer, { PING_MS, holdToPing, type Ping } from '../components/PingLayer';
import type { GuestStatus, RoomGuest } from '../sync/room';
import type { OwnToken } from '../sync/transport';
import type { SyncMessage } from '../sync/transport';
import { formatRoomCode } from '../sync/roomCode';
import { fakeRoom } from '../sync/connect';

type Status = 'waiting' | 'standby' | 'live' | 'lost' | 'unsupported';

interface CanvasProps {
  image: HTMLImageElement;
  scene: PlayerScene;
  /** Use the DM's view when the DM shares one (split screen: always; remote: the player's choice). */
  followDm?: boolean;
  /** Remote: the player moved the map themselves, which stops following the DM. */
  onUnfollow?: () => void;
  /** Remote: "everyone look here" from the DM (n changes each time). */
  look?: { camera: Camera; n: number } | null;
  /** "Fit": the whole map as large as the screen allows (n changes each time it's pressed). */
  fitN?: number;
  /** Remote: the player's own tokens (from the DM); each may be dragged when its `canMove`. */
  mine?: OwnToken[];
  /** Remote: the token they are working with (its off-turn range is drawn). */
  selected?: string | null;
  /** Remote: they pressed one of their tokens. */
  onSelect?: (tokenId: string) => void;
  /** Remote: dragging their token to a square (`start` = a new move). */
  onMove?: (tokenId: string, x: number, y: number, start: boolean) => void;
  /** Remote: why they can't move right now ("Wait for your turn."). */
  onNote?: (text: string) => void;
  /** Pings to show, and (remote) where this player pings by pressing and holding. */
  pings?: Ping[];
  onPing?: (x: number, y: number) => void;
  /** Remote: the measuring tool in use (squares, token and area turn a drag into measuring), or null when off. */
  measureTool?: MeasureTool | null;
  /** Remote: the shape and size a spell-area drag places. */
  areaOpts?: { kind: TemplateKind; sizeFt: number };
  /** Remote: this player's own measurement (drawn in their colour). */
  myMeasure?: PlayerMeasure | null;
  myColor?: string;
  /** Remote: measuring (`done` when the finger or button is released). */
  onMeasure?: (m: PlayerMeasure, done: boolean) => void;
  /** Remote: this player's name (their own shared measurement isn't drawn twice). */
  myName?: string;
}

function PlayersCanvas({ image, scene, followDm = true, onUnfollow, look, fitN = 0, mine = [], selected = null, onSelect, onMove, onNote, pings = [], onPing, measureTool = null, areaOpts = { kind: 'circle', sizeFt: 20 }, myMeasure = null, myColor = '#2dd4bf', onMeasure, myName }: CanvasProps) {
  const measure = measureTool !== null && measureTool !== 'range';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const local = useViewport(canvasRef, image);
  const mapReady = useMapReady();
  const images = useRef(new Map<string, HTMLImageElement>());
  const [imgTick, setImgTick] = useState(0);
  const drag = useRef<{ start: Point; view: View } | null>(null);
  /** Measuring: the measurement being dragged out. */
  const rulerDrag = useRef<PlayerMeasure | null>(null);
  /** Dragging their own token: where it was grabbed, and the last square sent. */
  const tokenDrag = useRef<{ id: string; grab: Point; last: Point | null } | null>(null);
  /** Shown at once while dragging, until the DM's next picture (with the rules applied) arrives. */
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
  /** Token under a mouse on the players screen itself, if anyone uses one there. */
  const [hover, setHover] = useState<string | null>(null);
  const following = followDm && !!scene.camera;
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ d: number; mid: Point; view: View } | null>(null);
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

  useEffect(() => {
    if (!tokenDrag.current) setDragPos(null);
  }, [scene]);

  const { w, h } = local.size;
  const view = following ? viewForCamera(scene.camera, image, w, h) : local.view;
  const shown = useRef(view);
  shown.current = view;

  // When the DM stops sharing a view: the TV starts from the whole map; a remote player keeps what they were seeing.
  const wasFollowing = useRef(following);
  useEffect(() => {
    if (wasFollowing.current && !following) {
      if (onUnfollow) local.setView(shown.current);
      else local.fit();
    }
    wasFollowing.current = following;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [following]);

  // "Everyone look here".
  useEffect(() => {
    if (!look || w === 0) return;
    local.setView(viewForCamera(look.camera, image, w, h));
    onUnfollow?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look?.n]);

  // "Fit": the whole map, edge to edge (no margin), centred.
  useEffect(() => {
    if (!fitN || w === 0) return;
    local.setView(fitView(image.naturalWidth, image.naturalHeight, w, h, 0));
    onUnfollow?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitN]);

  /** A remote player taking the map: keep the current picture and stop following. Returns whether they may move it. */
  const takeOver = (): boolean => {
    if (!following) return true;
    if (!onUnfollow) return false;
    local.setView(shown.current);
    onUnfollow();
    return true;
  };

  useEffect(() => {
    if (w === 0 || h === 0) return;
    const t0 = perfOn ? performance.now() : 0;
    const tokens = dragPos ? scene.tokens.map((t) => (t.id === dragPos.id ? { ...t, x: dragPos.x, y: dragPos.y } : t)) : scene.tokens;
    // Other players' shown measurements, then this player's own (labelled with what this screen knows).
    const world = { ...scene, tokens };
    const measures = [
      ...(scene.measures ?? []).filter((m) => m.by !== myName).map((m) => shownMeasure(m.by, m.color, m.measure, world)),
      ...(myMeasure ? [shownMeasure('You', myColor, myMeasure, world)] : []),
    ].filter((m): m is ShownMeasure => !!m);
    const own = mine.find((t) => t.id === selected);
    drawScene(canvasRef.current!, { ...scene, tokens, measures, ownReach: own?.reach ?? null, activeToken: scene.initiative?.active ?? null }, {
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
  }, [mapReady, scene, image, view.x, view.y, view.scale, w, h, tplCells, imgTick, hover, dragPos, mine, selected, myMeasure, myColor, myName]);

  // Press and hold: ping that spot (cancels the press's drag).
  const pingRef = useRef({ onPing, gridAt: (_x: number, _y: number): Point => ({ x: 0, y: 0 }) });
  const hold = useMemo(
    () =>
      holdToPing((cx, cy) => {
        const { onPing: op, gridAt: ga } = pingRef.current;
        if (!op) return;
        tokenDrag.current = null;
        drag.current = null;
        rulerDrag.current = null;
        setDragPos(null);
        const g = ga(cx, cy);
        op(g.x, g.y);
      }),
    [],
  );

  const gridAt = (clientX: number, clientY: number): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    const ix = (clientX - r.left - view.x) / view.scale;
    const iy = (clientY - r.top - view.y) / view.scale;
    return { x: (ix - scene.grid.offsetX) / scene.grid.cellSize, y: (iy - scene.grid.offsetY) / scene.grid.cellSize };
  };
  pingRef.current = { onPing, gridAt };
  const tokenUnder = (clientX: number, clientY: number): string | null => {
    const { x: gx, y: gy } = gridAt(clientX, clientY);
    for (let i = scene.tokens.length - 1; i >= 0; i--) {
      const t = scene.tokens[i];
      if (gx >= t.x && gx < t.x + t.size && gy >= t.y && gy < t.y + t.size) return t.id;
    }
    return null;
  };

  /** The measurement a press starts with the current tool (null: this press doesn't measure). */
  const startMeasure = (clientX: number, clientY: number): PlayerMeasure | null => {
    const g = gridAt(clientX, clientY);
    const c = { x: Math.floor(g.x), y: Math.floor(g.y) };
    if (measureTool === 'squares') return { ruler: { a: c, b: c } };
    if (measureTool === 'token') {
      const from = tokenUnder(clientX, clientY);
      return from ? { ruler: { a: c, b: c, from } } : null;
    }
    if (measureTool === 'area') return { area: { kind: areaOpts.kind, sizeFt: areaOpts.sizeFt, origin: snapHalf(g), angle: areaOpts.kind === 'cube' ? 45 : 0 } };
    return null;
  };
  /** The measurement as the finger moves (the same object when nothing changed). */
  const moveMeasure = (m: PlayerMeasure, clientX: number, clientY: number): PlayerMeasure => {
    const g = gridAt(clientX, clientY);
    if ('ruler' in m) {
      const b = { x: Math.floor(g.x), y: Math.floor(g.y) };
      const r = m.ruler;
      const over = r.from ? tokenUnder(clientX, clientY) : null;
      const to = over && over !== r.from ? over : undefined;
      if (b.x === r.b.x && b.y === r.b.y && to === r.to) return m;
      const { to: _to, ...rest } = r;
      return { ruler: { ...rest, b, ...(to ? { to } : {}) } };
    }
    if ('area' in m) {
      const o = m.area.origin;
      if (Math.hypot(g.x - o.x, g.y - o.y) < 0.3) return m;
      const angle = snapAngle((Math.atan2(g.y - o.y, g.x - o.x) * 180) / Math.PI, 15);
      return angle === m.area.angle ? m : { area: { ...m.area, angle } };
    }
    return m;
  };

  const toLocal = (e: { clientX: number; clientY: number }): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchInfo = () => {
    const [a, b] = [...pointers.current.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  return (
    <>
    <PingLayer pings={pings} view={view} grid={scene.grid} />
    <canvas
      ref={canvasRef}
      data-testid="players-canvas"
      style={{
        cursor: measure ? 'crosshair'
          // Over their own token (or dragging it) when they may move it.
          : mine.some((o) => o.canMove && (o.id === hover || o.id === dragPos?.id)) ? 'move'
          : following && !onUnfollow ? 'default' : 'grab',
      }}
      onWheelCapture={() => {
        takeOver();
      }}
      onPointerDown={(e) => {
        if (onPing && pointers.current.size === 0 && !tokenDrag.current) hold.down(e);
        else hold.cancel();
        // Measuring: a one-finger drag measures (a second finger still zooms).
        const started = measure && onMeasure && pointers.current.size === 0 ? startMeasure(e.clientX, e.clientY) : null;
        if (started) {
          rulerDrag.current = started;
          (e.target as Element).setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, toLocal(e));
          onMeasure!(started, false);
          return;
        }
        // Their own token: drag it (it doesn't stop following the DM's view).
        const under = pointers.current.size === 0 ? tokenUnder(e.clientX, e.clientY) : null;
        const own = under ? mine.find((o) => o.id === under) : undefined;
        if (own) {
          onSelect?.(own.id);
          if (own.canMove) {
            const t = scene.tokens.find((o) => o.id === own.id)!;
            const g = gridAt(e.clientX, e.clientY);
            (e.target as Element).setPointerCapture(e.pointerId);
            tokenDrag.current = { id: t.id, grab: { x: g.x - t.x, y: g.y - t.y }, last: null };
            return;
          }
          if (own.note) onNote?.(own.note);
        }
        if (!takeOver()) return;
        (e.target as Element).setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, toLocal(e));
        const v = following ? shown.current : local.view;
        if (pointers.current.size === 2) {
          // Two fingers: pinch to zoom (and move).
          drag.current = null;
          rulerDrag.current = null;
          pinch.current = { ...pinchInfo(), view: v };
        } else if (pointers.current.size === 1) {
          drag.current = { start: { x: e.clientX, y: e.clientY }, view: v };
        }
      }}
      onPointerMove={(e) => {
        hold.move(e);
        const td = tokenDrag.current;
        if (td) {
          const g = gridAt(e.clientX, e.clientY);
          const x = Math.round(g.x - td.grab.x);
          const y = Math.round(g.y - td.grab.y);
          if (td.last ? td.last.x === x && td.last.y === y : scene.tokens.some((o) => o.id === td.id && o.x === x && o.y === y)) return;
          onMove?.(td.id, x, y, !td.last);
          td.last = { x, y };
          setDragPos({ id: td.id, x, y });
          return;
        }
        if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, toLocal(e));
        const rd = rulerDrag.current;
        if (rd && pointers.current.size === 1) {
          const next = moveMeasure(rd, e.clientX, e.clientY);
          if (next !== rd) {
            rulerDrag.current = next;
            onMeasure?.(next, false);
          }
          return;
        }
        if (measure && pointers.current.size < 2 && !pinch.current) {
          if (!drag.current) setHover(tokenUnder(e.clientX, e.clientY));
          return;
        }
        const p = pinch.current;
        if (p && pointers.current.size >= 2) {
          const { d, mid } = pinchInfo();
          const scale = Math.min(40, Math.max(0.02, p.view.scale * (d / p.d)));
          const ix = (p.mid.x - p.view.x) / p.view.scale;
          const iy = (p.mid.y - p.view.y) / p.view.scale;
          local.panTo({ scale, x: mid.x - ix * scale, y: mid.y - iy * scale });
          return;
        }
        const d = drag.current;
        if (!d) setHover(tokenUnder(e.clientX, e.clientY));
        if (!d || following) return;
        local.panTo({ ...d.view, x: d.view.x + e.clientX - d.start.x, y: d.view.y + e.clientY - d.start.y });
      }}
      onPointerUp={(e) => {
        hold.up();
        pointers.current.delete(e.pointerId);
        if (tokenDrag.current) {
          // Keep showing it where it was dropped until the DM's picture comes back (or briefly, if nothing changed).
          tokenDrag.current = null;
          setTimeout(() => setDragPos(null), 1500);
          return;
        }
        const rd = rulerDrag.current;
        if (rd) {
          rulerDrag.current = null;
          onMeasure?.(rd, true);
        }
        pointers.current.delete(e.pointerId);
        pinch.current = null;
        drag.current = null;
      }}
      onPointerCancel={(e) => {
        hold.cancel();
        pointers.current.delete(e.pointerId);
        if (tokenDrag.current) {
          tokenDrag.current = null;
          setTimeout(() => setDragPos(null), 1500);
          return;
        }
        const rd = rulerDrag.current;
        if (rd) {
          rulerDrag.current = null;
          onMeasure?.(rd, true);
        }
        pointers.current.delete(e.pointerId);
        pinch.current = null;
        drag.current = null;
      }}
      onPointerLeave={() => setHover(null)}
    />
    </>
  );
}

const CARD_KEY = 'battlegrounds:playerCard';

/**
 * Remote play: the player's own token card (the DM's card without the DM-only settings), folded to a chip in the
 * bottom-left corner. Changes go to the DM's app, which checks and applies them; they show here at once.
 */
function PlayerCard({ card, all, onPick, scene, onEdit, onCheckpoint }: {
  card: Token;
  /** All the player's tokens (a tab each when there are several). */
  all: Token[];
  onPick: (tokenId: string) => void;
  scene: PlayerScene;
  onEdit: (patch: Partial<Token>) => void;
  onCheckpoint: () => void;
}) {
  const [open, setOpenState] = useState(() => {
    try {
      return localStorage.getItem(CARD_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setOpen = (o: boolean) => {
    setOpenState(o);
    try {
      localStorage.setItem(CARD_KEY, o ? '1' : '0');
    } catch {
      /* not remembered */
    }
  };
  const [groups, setGroups] = useState<Record<string, boolean>>({});
  // Changes not yet confirmed by the DM, shown meanwhile (dropped once the DM's copy has them, or after a moment).
  const [pending, setPending] = useState<Partial<Token>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setPending((p) => {
      const left = Object.fromEntries(Object.entries(p).filter(([k, v]) => JSON.stringify(card[k as keyof Token]) !== JSON.stringify(v)));
      return Object.keys(left).length === Object.keys(p).length ? p : left;
    });
  }, [card]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const edit = (patch: Partial<Token>) => {
    setPending((p) => ({ ...p, ...patch }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setPending({}), 2500);
    onEdit(patch);
  };
  const token = { ...card, ...pending } as Token;
  if (!open) {
    return (
      <button type="button" id="player-card-chip" className="player-card-chip" onClick={() => setOpen(true)} title="Show your token's card">
        <TokenGlyph icon={token.icon} color={token.color} size={20} />
        <span>{token.name || 'Your token'}</span>
        {all.length > 1 && <span className="more">+{all.length - 1}</span>}
        <span className="caret" aria-hidden="true">▸</span>
      </button>
    );
  }
  return (
    <div className="panel player-card" id="player-card">
      {all.length > 1 && (
        <div className="player-card-tabs" role="tablist" aria-label="Your tokens">
          {all.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === card.id} className={t.id === card.id ? 'active' : ''}
              onClick={() => onPick(t.id)} title={t.name}>
              <TokenGlyph icon={t.icon} color={t.color} size={16} />
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      )}
      <TokenCard token={token} world={scene} split player change={edit} edit={edit}
        setElevation={(ft) => edit({ elevation: ft })}
        trackEdit={{ onFocus: onCheckpoint, onBlur: () => {} }}
        folds={foldState(groups, setGroups)} onClose={() => setOpen(false)} />
    </div>
  );
}

/** Remote play: what the room connection is doing, for the player. */
function remoteScreen(status: GuestStatus, code: string, everLive: boolean): { status: string; hint?: string; busy?: boolean } | null {
  switch (status) {
    case 'joining':
      return { status: 'Joining the game…', hint: 'If this takes more than a few seconds, check the internet connection. A work or school network may block it.' };
    case 'waiting-dm':
      return everLive
        ? { status: 'Lost the DM — waiting for them to come back…', hint: 'This screen reconnects by itself when the DM\u2019s game is open again.' }
        : { status: `No game with code ${formatRoomCode(code)} is open right now`, hint: 'If the DM is still starting it, this screen joins by itself. Otherwise check the code with your DM.' };
    case 'reconnecting':
      return everLive ? null : { status: 'Connecting to the DM…' };
    case 'ended':
      return { status: 'The DM ended the game.', hint: 'Thanks for playing!', busy: false };
    case 'full':
      return { status: 'This game is full.', hint: 'Ask your DM — a game takes up to 12 players.', busy: false };
    case 'removed':
      return { status: 'The DM removed you from the game.', hint: 'If that was a mistake, you can join again.', busy: false };
    default:
      return null;
  }
}

/**
 * The players screen: shows only what the DM screen sends. Never reads the DM's saved data.
 * Split screen: a second window of this browser. Remote play: `guest` links it to the DM's computer.
 */
export default function PlayersPage({ guest, onLeave }: { guest?: RoomGuest | null; onLeave?: () => void } = {}) {
  const remote = !!guest;
  const [status, setStatus] = useState<Status>('waiting');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [guestStatus, setGuestStatus] = useState<GuestStatus>(guest?.status ?? 'joining');
  const [everLive, setEverLive] = useState(false);
  const [followDm, setFollowDm] = useState(true);
  const [look, setLook] = useState<{ camera: Camera; n: number } | null>(null);
  const [fitN, setFitN] = useState(0);
  const [you, setYou] = useState<Extract<SyncMessage, { type: 'you' }> | null>(null);
  // The player's tokens, and the one they are working with (their card, dice, pings; which character they see through).
  const mine = useMemo(() => you?.tokens ?? [], [you]);
  const [picked, setPicked] = useState<string | null>(null);
  const current = mine.find((t) => t.id === picked) ?? mine.find((t) => isParty(t.card)) ?? mine[0] ?? null;
  const currentId = current?.id ?? null;
  /** Roll initiative for the selected token if its place is empty, else for the first of theirs that needs one. */
  const rollFor = current?.initiative ? current : mine.find((t) => t.initiative) ?? null;
  // Tell the DM which token they're working with (it decides which of their characters they see through), again
  // after linking up again.
  const linkedNow = guestStatus === 'direct' || guestStatus === 'relay';
  useEffect(() => {
    if (guest && linkedNow && currentId) guest.send({ type: 'select', tokenId: currentId });
  }, [guest, linkedNow, currentId]);
  const [pings, setPings] = useState<Ping[]>([]);
  const [diceOpen, setDiceOpen] = useState(false);
  /** Rolls stay on this screen unless the player shows them (or turns on Show everyone). */
  const [shareAll, setShareAll] = useState(false);
  // Measuring: the Measure tool, this player's measurement, and whether it is shown to everyone (remembered).
  const [measure, setMeasure] = useState(false);
  const [prefs, setPrefsState] = useState(loadMeasurePrefs);
  const setPrefs = (patch: Partial<MeasurePrefs>) => setPrefsState((p) => {
    const next = { ...p, ...patch };
    saveMeasurePrefs(next);
    return next;
  });
  const [dragged, setDragged] = useState<PlayerMeasure | null>(null);
  // The Range tool's ring needs no gesture: it follows the selected token.
  const myMeasure: PlayerMeasure | null = !measure ? null
    : prefs.tool === 'range' ? (currentId ? { range: { tokenId: currentId, ft: prefs.rangeFt } } : null)
    : dragged;
  const [shareRuler, setShareRulerState] = useState(loadShareRuler);
  const setShareRuler = (on: boolean) => {
    setShareRulerState(on);
    saveShareRuler(on);
  };
  const rulersAllowed = you?.shareRuler !== false;
  const sharing = remote && measure && shareRuler && rulersAllowed;
  const rulerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sentRuler = useRef<string | null>(null);
  /** Sends this player's measurement to everyone (or takes it away). */
  const shareMine = (m: PlayerMeasure | null) => {
    if (!guest) return;
    if (m) {
      const key = JSON.stringify(m);
      if (sentRuler.current === key) return;
      guest.send({ type: 'measure', measure: m });
      sentRuler.current = key;
    } else if (sentRuler.current) {
      guest.send({ type: 'measure', measure: null });
      sentRuler.current = null;
    }
  };
  const onMeasure = (m: PlayerMeasure, done: boolean) => {
    setDragged(m);
    if (rulerTimer.current) clearTimeout(rulerTimer.current);
    if (!sharing) return;
    shareMine(m);
    // The shared copy goes away a few seconds after letting go; this screen keeps it until the next one.
    if (done) rulerTimer.current = setTimeout(() => shareMine(null), 5000);
  };
  // A new tool starts clean; measuring stopped, sharing off or not allowed: take the shared one away. The range ring
  // is shared for as long as it shows.
  useEffect(() => {
    setDragged(null);
  }, [measure, prefs.tool]);
  const rangeKey = prefs.tool === 'range' && myMeasure ? JSON.stringify(myMeasure) : '';
  useEffect(() => {
    if (rulerTimer.current) clearTimeout(rulerTimer.current);
    if (sharing && rangeKey) shareMine(JSON.parse(rangeKey) as PlayerMeasure);
    else shareMine(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing, prefs.tool, rangeKey]);
  const showPing = (p: Ping) => {
    setPings((list) => (list.some((x) => x.id === p.id) ? list : [...list.filter((x) => Date.now() - x.id < PING_MS), p].slice(-8)));
    setTimeout(() => setPings((list) => list.filter((x) => x.id !== p.id)), PING_MS);
  };
  const showPingRef = useRef(showPing);
  showPingRef.current = showPing;
  const [note, setNote] = useState<{ text: string; n: number } | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 2500);
    return () => clearTimeout(t);
  }, [note]);
  const [relaySince, setRelaySince] = useState(0);
  const [relayOpen, setRelayOpen] = useState(false);
  const [relayWhy, setRelayWhy] = useState<LinkWhy | null>(null);
  const [, setNow] = useState(0);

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
    if (!guest) return;
    return guest.onStatus((st) => {
      setGuestStatus(st);
      if (st === 'relay') setRelaySince(Date.now());
    });
  }, [guest]);
  useEffect(() => (guest ? guest.onWhy(setRelayWhy) : undefined), [guest]);

  // In full screen the relay notice shows only for a few seconds after the relay starts.
  useEffect(() => {
    if (!relaySince) return;
    const t = setTimeout(() => setNow(Date.now()), 5100);
    return () => clearTimeout(t);
  }, [relaySince]);

  useEffect(() => {
    document.title = 'Battlegrounds – Players';
    const t = guest ?? createLocalChannel();
    if (!t) {
      setStatus('unsupported');
      return;
    }
    const screen = uid();
    let objectUrl: string | null = null;
    const off = t.subscribe((m) => {
      if (m.type === 'hello' || m.type === 'bye') return;
      // Dev `?fakeRoom` test hook: what reached this player.
      if (fakeRoom && m.type !== 'map') ((window as unknown as { __playerMsgs?: unknown[] }).__playerMsgs ??= []).push(m);
      lastHeard.current = Date.now();
      if (m.type === 'dm-closed') {
        // Remote: the room connection reports what happens next (reconnecting, or the game ended).
        if (!guest) setStatus('lost');
        return;
      }
      if (m.type === 'standby') {
        setStatus('standby');
        return;
      }
      if (m.type === 'ping') {
        if (Number.isFinite(m.x) && Number.isFinite(m.y)) showPingRef.current({ id: m.id, x: m.x, y: m.y, by: m.by ?? 'DM', color: m.color ?? '#facc15' });
        return;
      }
      if (m.type === 'you') {
        setYou(m);
        return;
      }
      if (m.type === 'look') {
        setLook((l) => ({ camera: m.camera, n: (l?.n ?? 0) + 1 }));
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
        setEverLive(true);
      } else if (m.type === 'camera') {
        setScene((sc) => (sc ? { ...sc, camera: m.camera } : sc));
      } else if (m.type === 'heartbeat') {
        // A DM screen that came back answers our next periodic hello with the full state.
        setStatus((s) => (s === 'lost' ? 'waiting' : s));
      }
    });
    if (guest) {
      return () => {
        off();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }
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
  }, [guest]);

  const canFullscreen = typeof document.documentElement.requestFullscreen === 'function';
  const fullscreen = () => {
    const el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
  };

  const linked = !remote || guestStatus === 'direct' || guestStatus === 'relay' || (guestStatus === 'reconnecting' && everLive);
  const remoteNote = remote ? remoteScreen(guestStatus, guest!.code, everLive) : null;
  // The map shows only while the DM screen is there and ready; otherwise the loading screen.
  const ready = linked && !remoteNote && status === 'live' && scene && image;
  const relay = remote && guestStatus === 'relay';
  const showRelay = relay && (!isFullscreen || Date.now() - relaySince < 5000);
  const dmSharing = !!scene?.camera;
  // Spell area: who it would catch (of the creatures this player sees).
  const caught = myMeasure && 'area' in myMeasure && scene ? areaCaught(myMeasure.area, scene.tokens) : null;

  return (
    <div className={`players-page${remote && !isFullscreen ? ' with-controls' : ''}${remote && measure && !isFullscreen ? ' measuring' : ''}`}>
      {perfOn && <PerfOverlay />}
      {ready && (
        <PlayersCanvas image={image} scene={scene} followDm={remote ? followDm : true}
          onUnfollow={remote ? () => setFollowDm(false) : undefined} look={remote ? look : null} fitN={fitN}
          mine={remote ? mine : []} selected={currentId} onSelect={setPicked}
          onMove={(tokenId, x, y, start) => guest?.send({ type: 'move', tokenId, x, y, ...(start ? { start } : {}) })}
          onNote={(text) => setNote((n) => ({ text, n: (n?.n ?? 0) + 1 }))}
          pings={pings}
          measureTool={remote && measure ? prefs.tool : null}
          areaOpts={{ kind: prefs.kind, sizeFt: prefs.sizeFt }}
          myMeasure={myMeasure}
          myColor={current?.card.color ?? '#2dd4bf'}
          myName={guest?.name}
          onMeasure={remote ? onMeasure : undefined}
          onPing={remote ? (x, y) => {
            const id = Date.now() + Math.random();
            showPing({ id, x, y, by: guest!.name, color: current?.card.color ?? '#2dd4bf' });
            guest!.send({ type: 'ping', id, x, y });
          } : undefined} />
      )}
      {!ready && (
        remoteNote ? (
          <LoadingScreen status={remoteNote.status} hint={remoteNote.hint} busy={remoteNote.busy}>
            {guestStatus === 'removed' && (
              <button type="button" id="join-again" className="primary" onClick={() => { guest!.close(); onLeave?.(); }}>Join again</button>
            )}
          </LoadingScreen>
        ) : status === 'unsupported' ? (
          <LoadingScreen busy={false} status="This browser can't link two windows."
            hint="Try a current version of Chrome, Edge, Firefox or Safari." />
        ) : status === 'lost' ? (
          <LoadingScreen status="Lost connection to the DM — reconnecting…"
            hint="This screen comes back by itself when the DM screen is open again in split-screen mode." />
        ) : status === 'standby' || (status === 'live' && (!scene || !image)) ? (
          <LoadingScreen status="The DM is preparing the battlefield…" />
        ) : remote ? (
          <LoadingScreen status="Connected — waiting for the DM…" />
        ) : (
          <LoadingScreen status="Waiting for the DM screen…"
            hint="Open Battlegrounds in split-screen mode in another window of this browser. This screen updates by itself." />
        )
      )}
      {ready && status === 'live' && (
        remote && guestStatus === 'reconnecting'
          ? <span className="players-badge lost" role="status">Reconnecting…</span>
          : <span className="players-badge">{remote ? [guest!.name, current?.card.name].filter(Boolean).join(' · ') : 'Players view'}</span>
      )}
      {ready && scene.initiative && scene.initiative.entries.length > 0 && <TurnStrip initiative={scene.initiative} />}
      {ready && <RollCards rolls={scene.rolls} />}
      {note && <div className="players-note" role="status" key={note.n}>{note.text}</div>}
      {remote && ready && rollFor?.initiative && (
        <button type="button" id="roll-initiative" className="players-init primary" onClick={() => {
          const r = rollInitiative(rollFor.initiative!.bonus);
          guest!.send({ type: 'initiative', tokenId: rollFor.id, total: r.total, text: r.text });
          if (shareAll) guest!.send({ type: 'roll', roll: { id: Date.now(), tokenId: rollFor.id, result: r.result } });
          setNote((n) => ({ text: `Initiative${mine.length > 1 ? ` for ${rollFor.card.name}` : ''}: ${r.total} (${r.text})`, n: (n?.n ?? 0) + 1 }));
        }}>
          Roll initiative{mine.length > 1 ? ` for ${rollFor.card.name}` : ''} · d20{rollFor.initiative.bonus ? (rollFor.initiative.bonus > 0 ? ` + ${rollFor.initiative.bonus}` : ` − ${-rollFor.initiative.bonus}`) : ''}
        </button>
      )}
      {remote && ready && diceOpen && (
        <DiceTray player split
          who={current?.card.name}
          whoId={currentId ?? undefined}
          onClose={() => setDiceOpen(false)}
          shareAll={shareAll} onShareAll={setShareAll}
          onShare={(r) => guest!.send({ type: 'roll', roll: r })} />
      )}
      {remote && ready && current && (
        <div className={`player-card-dock${showRelay ? ' above-relay' : ''}`}>
          <PlayerCard key={current.id} card={current.card} all={mine.map((t) => t.card)} onPick={setPicked} scene={scene}
            // Removed values go as null (undefined would vanish on the way).
            onEdit={(patch) => guest!.send({ type: 'token-edit', tokenId: current.id, patch: Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined ? null : v])) as Partial<Token> })}
            onCheckpoint={() => guest!.send({ type: 'token-edit', tokenId: current.id, checkpoint: true })} />
        </div>
      )}
      {showRelay && (
        <button type="button" id="relay-chip" className={`relay-chip${relayOpen ? ' open' : ''}`} aria-expanded={relayOpen}
          onClick={() => setRelayOpen((o) => !o)}
          title="No direct link to the DM's computer yet, so updates go through a relay server.">
          <span className="relay-dot" aria-hidden="true" />
          Connected via relay · {relayWhy === 'trying' ? 'trying a direct link' : 'may be slower'}
          {relayOpen && (
            <span className="relay-more">
              {relayWhy ? `${whyText(relayWhy, 'player')} ` : ''}
              Updates go through a relay server instead of straight to the DM&rsquo;s computer. Everything still works;
              moves may just show up a little later.{relayWhy && relayWhy !== 'dm-off' && relayWhy !== 'player-off' ? ' A direct link is tried again every few minutes.' : ''}
            </span>
          )}
        </button>
      )}
      {remote && ready && measure && !isFullscreen && (
        <div className="players-measure-bar" id="players-measure-bar" role="toolbar" aria-label="Measuring tools">
          <div className="measure-tools" role="radiogroup" aria-label="Tool">
            {(['squares', 'token', 'area', 'range'] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={prefs.tool === t} id={`measure-${t}`}
                className={prefs.tool === t ? 'active' : ''} onClick={() => setPrefs({ tool: t })}
                title={TOOL_HINT[t]}>
                {TOOL_LABEL[t]}
              </button>
            ))}
          </div>
          {prefs.tool === 'area' && (
            <div className="measure-opts">
              <select id="measure-area-kind" aria-label="Shape" value={prefs.kind} onChange={(e) => setPrefs({ kind: e.target.value as TemplateKind })}>
                {AREA_KINDS.map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}
              </select>
              <input id="measure-area-size" type="number" min={5} max={500} step={5} list="measure-sizes" aria-label="Size in feet" value={prefs.sizeFt}
                onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 5 && n <= 500) setPrefs({ sizeFt: n }); }} />
              <span className="unit">ft</span>
            </div>
          )}
          {prefs.tool === 'range' && (
            <div className="measure-opts">
              <input id="measure-range" type="number" min={5} max={1000} step={5} list="measure-ranges" aria-label="Range in feet" value={prefs.rangeFt}
                onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 5 && n <= 1000) setPrefs({ rangeFt: n }); }} />
              <span className="unit">ft{current ? ` from ${current.card.name}` : ''}</span>
            </div>
          )}
          {prefs.tool === 'range' && !current && (
            <span className="measure-hint" id="measure-range-note">The ring goes around your token: ask the DM to give you one</span>
          )}
          {rulersAllowed ? (
            <label className="check players-share" title="Other players and the DM see your measurement">
              <input id="players-ruler-share" type="checkbox" checked={shareRuler} onChange={(e) => setShareRuler(e.target.checked)} />
              Show everyone
            </label>
          ) : (
            <span className="players-share-note" id="players-ruler-hidden">The DM has hidden shared measurements</span>
          )}
          {caught && (
            <span className="measure-caught" id="measure-caught">{caught.length ? `Caught: ${caught.map((t) => t.name).join(', ')}` : 'No one caught'}</span>
          )}
          {prefs.tool === 'token' && !myMeasure && <span className="measure-hint">Drag from a creature to another</span>}
          {prefs.tool === 'area' && !myMeasure && <span className="measure-hint">Press where it starts; drag to aim</span>}
          <datalist id="measure-sizes">{[5, 10, 15, 20, 30, 40, 60].map((n) => <option key={n} value={n} />)}</datalist>
          <datalist id="measure-ranges">{[5, 10, 15, 30, 60, 90, 120].map((n) => <option key={n} value={n} />)}</datalist>
        </div>
      )}
      {/* Controls hide in full screen so the TV only shows the map. */}
      {!isFullscreen && (
        <div className="players-controls">
          {remote && ready && (
            <button type="button" id="dice-button" aria-pressed={diceOpen} className={diceOpen ? 'active' : ''} onClick={() => setDiceOpen((o) => !o)} title="Roll dice (only you see them unless you show everyone)">
              Dice
            </button>
          )}
          {remote && ready && (
            <button type="button" id="players-measure" aria-pressed={measure} className={measure ? 'active' : ''} onClick={() => setMeasure((m) => !m)}
              title="Measure distances, plan a spell area, or see a range around your token">
              Measure
            </button>
          )}
          {remote && ready && (
            <button type="button" id="follow-dm" aria-pressed={followDm && dmSharing} className={followDm && dmSharing ? 'active' : ''}
              disabled={!dmSharing} onClick={() => setFollowDm((f) => !f)}
              title={dmSharing ? 'Show what the DM is looking at. Moving the map yourself stops following.' : 'The DM isn\u2019t sharing a view right now'}>
              Follow DM
            </button>
          )}
          {ready && (remote || !dmSharing) && (
            <button type="button" id="players-fit" onClick={() => setFitN((n) => n + 1)} title="Show the whole map, as large as the screen allows">
              Fit
            </button>
          )}
          {remote ? (
            <button type="button" onClick={() => { guest!.close(); onLeave?.(); }} title="Leave the game">Leave</button>
          ) : (
            <button type="button" onClick={() => (window.location.hash = 'combat')} title="Switch this window back to the DM screen">
              Back to DM screen
            </button>
          )}
          {/* iPhones have no full-screen mode for web pages. */}
          {canFullscreen && <button type="button" onClick={fullscreen} title="Full screen">Full screen</button>}
        </div>
      )}
    </div>
  );
}

const TOOL_LABEL: Record<MeasureTool, string> = { squares: 'Squares', token: 'Token', area: 'Area', range: 'Range' };
const TOOL_HINT: Record<MeasureTool, string> = {
  squares: 'Drag from one square to another',
  token: 'Drag from one creature to another: distance with sizes and heights',
  area: 'Plan a spell area: press where it starts, drag to aim a cone or line',
  range: 'A ring around your token: everything within that many feet',
};

/** The players' measuring tools. */
export type MeasureTool = 'squares' | 'token' | 'area' | 'range';
interface MeasurePrefs {
  tool: MeasureTool;
  kind: TemplateKind;
  sizeFt: number;
  rangeFt: number;
}
const MEASURE_KEY = 'battlegrounds:measureTool';
const DEFAULT_MEASURE: MeasurePrefs = { tool: 'squares', kind: 'circle', sizeFt: 20, rangeFt: 30 };
function loadMeasurePrefs(): MeasurePrefs {
  try {
    const v = JSON.parse(localStorage.getItem(MEASURE_KEY) ?? 'null') as Partial<MeasurePrefs> | null;
    const out = { ...DEFAULT_MEASURE, ...v };
    if (!['squares', 'token', 'area', 'range'].includes(out.tool)) out.tool = 'squares';
    if (!AREA_KINDS.includes(out.kind)) out.kind = 'circle';
    if (!(out.sizeFt >= 5 && out.sizeFt <= 500)) out.sizeFt = 20;
    if (!(out.rangeFt >= 5 && out.rangeFt <= 1000)) out.rangeFt = 30;
    return out;
  } catch {
    return DEFAULT_MEASURE;
  }
}
function saveMeasurePrefs(p: MeasurePrefs): void {
  try {
    localStorage.setItem(MEASURE_KEY, JSON.stringify(p));
  } catch {
    /* not remembered */
  }
}

const SHARE_RULER_KEY = 'battlegrounds:shareRuler';
function loadShareRuler(): boolean {
  try {
    return localStorage.getItem(SHARE_RULER_KEY) === '1';
  } catch {
    return false;
  }
}
function saveShareRuler(on: boolean): void {
  try {
    localStorage.setItem(SHARE_RULER_KEY, on ? '1' : '0');
  } catch {
    /* private mode: not remembered */
  }
}
