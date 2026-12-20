import { perfCount } from '../lib/perf';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CombatCanvas, { type CombatApi, type FogMode, type LightMode, type MeasureMode, type PaintLight, type Ruler, type Selection, type TemplateDraft, type Tool, type WallMode } from '../components/combat/CombatCanvas';
import { coverFromWalls, COVER_LABEL } from '../lib/cover';
import { setTokenElevation } from '../lib/scenario';
import { exploreFog, visibility } from '../lib/vision';
import { lightLevels, lightsEnteredBy } from '../lib/lighting';
import { isParty, nextTurn, playerInitiative, prevTurn, skipHidden } from '../lib/initiative';
import InitiativePanel from '../components/combat/InitiativePanel';
import { PlayersSettings, PlayersStrip } from '../components/combat/PlayersPanel';
import SettingsDrawer, { type SettingsTab } from '../components/combat/SettingsDrawer';
import { usePlayersBroadcast } from '../hooks/usePlayersBroadcast';
import { useRemoteRoom } from '../hooks/useRemoteRoom';
import { assignToken, assignedTokens, dragTokenTo, mainToken, moveBlockReason, nextTurnReach, ownsToken, unassignToken } from '../lib/playerMoves';
import { ownPlayerReach, type SharedMeasure } from '../lib/playerView';
import { exploreFogBy, eyeTokens, privateViewsOn, tokenSight, viewerFor, type Viewer } from '../lib/privateView';
import { squareRuler } from '../lib/rulerLabel';
import { cleanMeasure, shownMeasure, tokenRulerLabel, type ShownMeasure } from '../lib/measures';
import { applyPlayerEdit, cardToken } from '../lib/playerCard';
import RoomNotices, { type RoomNotice } from '../components/combat/RoomNotices';
import type { OwnToken, SyncMessage } from '../sync/transport';
import { PING_MS, type Ping } from '../components/PingLayer';
import type { Mode } from '../lib/settings';
import { BRUSH_SIZES, NO_FOG, mapCellBounds } from '../lib/fog';

function stepBrush(n: number, dir: 1 | -1): number {
  const i = BRUSH_SIZES.indexOf(n as (typeof BRUSH_SIZES)[number]);
  return BRUSH_SIZES[Math.min(BRUSH_SIZES.length - 1, Math.max(0, (i < 0 ? 1 : i) + dir))];
}
import CombatSidebar, { AREA_COLORS } from '../components/combat/CombatSidebar';
import ToolBar from '../components/combat/ToolBar';
import DiceTray from '../components/combat/DiceTray';
import type { ScenarioStore } from '../hooks/useScenario';
import { DEFAULT_PLAYERS, type Camera, type Scenario, type Template } from '../types';
import { areasAt } from '../lib/areaEffects';
import { effectiveSpeed, movedFt, reachableCells, reachFootprint } from '../lib/reach';
import type { MovementReach } from '../lib/renderScene';
import { toPlayerRoll, tokensPlayersSee, type SharedRoll } from '../lib/playerView';
import RollCards, { ROLL_SHOW_MS } from '../components/RollCards';
import { downloadText, safeName } from '../lib/download';
import { blobToDataUrl, exportScenario } from '../lib/scenarioIO';

interface Props {
  image: HTMLImageElement;
  scenario: Scenario;
  store: ScenarioStore;
  onImport: (file: File) => void;
  importStatus: string;
  mode: Mode;
  /** Remote play: the campaign's room code (absent = none yet) and how to save a new one. */
  roomCode?: string;
  onRoomCode?: (code: string) => void;
  /** Remote play: the campaign's room password (absent = none) and how to save it. */
  roomPassword?: string;
  onRoomPassword?: (password: string | undefined) => void;
}

function fileName(name: string) {
  return `${safeName(name)}.battlegrounds.json`;
}

export default function CombatPage({ image, scenario, store, onImport, importStatus, mode, roomCode, onRoomCode, roomPassword, onRoomPassword }: Props) {
  perfCount('combat page renders');
  // "split" = someone else is watching: a second window (split screen) or players' own devices (remote).
  const remoteMode = mode === 'remote';
  const split = mode === 'split' || remoteMode;
  const roomCodeFallback = useRef<string | undefined>(undefined);
  // Without a campaign to keep it in, the password lives only while this page is open.
  const [passwordFallback, setPasswordFallback] = useState<string | undefined>(undefined);
  const password = onRoomPassword ? roomPassword : passwordFallback;
  const setPassword = onRoomPassword ?? setPasswordFallback;
  const room = useRemoteRoom(remoteMode, roomCode ?? roomCodeFallback.current, (c) => {
    roomCodeFallback.current = c;
    onRoomCode?.(c);
  }, password);
  const [tool, setTool] = useState<Tool>('select');
  const [selection, setSelection] = useState<Selection>(null);
  const [draft, setDraft] = useState<TemplateDraft>({ kind: 'circle', sizeFt: 20, color: AREA_COLORS[0] });
  const [ruler, setRuler] = useState<Ruler | null>(null);
  const [mapDataUrl, setMapDataUrl] = useState('');
  const [status, setStatus] = useState('');
  const [diceOpen, setDiceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Players see the loading screen until the DM shows the map; again after opening another scenario.
  const [playersReady, setPlayersReady] = useState(false);
  const mapBlob = scenario.map.blob;
  const firstMap = useRef(mapBlob);
  useEffect(() => {
    if (firstMap.current !== mapBlob) setPlayersReady(false);
    firstMap.current = mapBlob;
  }, [mapBlob]);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('rules');
  const [panelWidth, setPanelWidth] = useState(loadPanelWidth);
  const [diceRequest, setDiceRequest] = useState<{ id: number; formula: string; who: string; tokenId?: string } | null>(null);
  const rollInTray = (formula: string, who: string, tokenId?: string) => {
    setDiceOpen(true);
    setDiceRequest({ id: Date.now() + Math.random(), formula, who, tokenId });
  };
  // Dice rolls shown on the players screen (the last few), and whether every roll is shared.
  const [sharedRolls, setSharedRolls] = useState<SharedRoll[]>([]);
  const [shareAllRolls, setShareAllRolls] = useState(false);
  // A shared roll is sent for a few seconds only, so a players screen that reconnects later doesn't show it again.
  useEffect(() => {
    if (!sharedRolls.length) return;
    const t = setTimeout(() => setSharedRolls((l) => l.filter((r) => Date.now() - r.id < ROLL_SHOW_MS)), ROLL_SHOW_MS);
    return () => clearTimeout(t);
  }, [sharedRolls]);
  /** Damaging areas the creature whose turn just started stands in. */
  const [reminder, setReminder] = useState<{ tokenId: string; name: string; areas: Template[] } | null>(null);
  const api = useRef<CombatApi | null>(null);
  const [fogMode, setFogMode] = useState<FogMode>('reveal');
  const [fogBrush, setFogBrush] = useState<number>(3);
  /** The DM's view, kept in a ref: panning must not re-render the whole page on every frame. */
  const dmCamera = useRef<Camera | null>(null);
  const [pinned, setPinned] = useState<Camera | null>(null);
  const followDm = (scenario.players ?? DEFAULT_PLAYERS).followDm;
  const [wallMode, setWallMode] = useState<WallMode>('wall');
  const [wallHeight, setWallHeight] = useState<number | null>(null);
  const [measureMode, setMeasureMode] = useState<MeasureMode>('squares');
  const [elevHeight, setElevHeight] = useState(10);
  const [elevBrush, setElevBrush] = useState<number>(1);
  const [showElevation, setShowElevation] = useState(true);
  const [lightMode, setLightMode] = useState<LightMode>('place');
  const [lightPreset, setLightPreset] = useState('torch');
  const [paintLight, setPaintLight] = useState<PaintLight>('dark');
  const [lightBrush, setLightBrush] = useState<number>(3);
  const [showLighting, setShowLighting] = useState(true);

  // The ruler's text, worked out here because it needs heights and walls (which players never get).
  const shownRuler = useMemo<Ruler | null>(() => {
    if (!ruler) return null;
    const elev = scenario.elevation;
    if (ruler.from) {
      const a = scenario.tokens.find((t) => t.id === ruler.from);
      const label = tokenRulerLabel(ruler, scenario.tokens, elev, scenario.rulerRule);
      if (!a || label === null) return null;
      const b = ruler.to ? scenario.tokens.find((t) => t.id === ruler.to) : undefined;
      // Cover stays with the DM.
      const cover = b && scenario.walls?.length ? COVER_LABEL[coverFromWalls(a, b, scenario.walls, elev)] : undefined;
      return { ...ruler, label, ...(cover ? { cover } : {}) };
    }
    // Walking the route on foot: ground height changes are climbed; difficult terrain costs double.
    return squareRuler(ruler, scenario);
  }, [ruler, scenario.tokens, scenario.elevation, scenario.walls, scenario.rulerRule, scenario.diagonalLimit, scenario.climbCost, scenario.templates]);

  // Token vision: what the party sees right now, and everything it has seen so far.
  const fog = scenario.fog ?? NO_FOG;
  const visionOn = split && fog.enabled && !!fog.vision;
  const bounds = useMemo(() => mapCellBounds(image.naturalWidth, image.naturalHeight, scenario.grid), [image, scenario.grid]);
  // Light: how lit each square is (null = daylight everywhere), and what the party can see in it.
  const levels = useMemo(
    () => lightLevels(scenario, bounds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scenario.tokens, scenario.lights, scenario.walls, scenario.elevation, scenario.ambientLight, scenario.lightAreas, bounds],
  );
  const vis = useMemo(
    () => (visionOn ? visibility(scenario, bounds, levels) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visionOn, scenario.tokens, scenario.walls, scenario.elevation, levels, bounds],
  );
  const visible = vis?.visible ?? null;
  useEffect(() => {
    if (!visible) return;
    store.update((s) => {
      const f = s.fog ?? NO_FOG;
      const next = exploreFog(f, visible);
      return next === f ? s : { ...s, fog: next };
    });
  }, [visible, store]);

  // Private views (remote play): each player sees what their own token sees and remembers what it has seen.
  const privateOn = privateViewsOn(scenario, remoteMode);
  // The token each player is working with (they tell us), which decides which of their characters they see through.
  const [selectedBy, setSelectedBy] = useState<Record<string, string>>({});
  const sights = useMemo(() => {
    const out = new Map<string, ReturnType<typeof tokenSight>>();
    if (!privateOn) return out;
    for (const p of room.players) {
      for (const t of assignedTokens(scenario, p.name)) if (!out.has(t.id)) out.set(t.id, tokenSight(scenario, t, bounds, levels));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privateOn, room.players, scenario.tokens, scenario.walls, scenario.elevation, scenario.lights, scenario.players?.assign, levels, bounds]);
  useEffect(() => {
    if (!sights.size) return;
    const seen = new Map([...sights].map(([id, v]) => [id, v.visible]));
    store.update((s) => {
      const f = s.fog ?? NO_FOG;
      const next = exploreFogBy(f, seen);
      return next === f ? s : { ...s, fog: next };
    });
  }, [sights, store]);
  const viewers = useMemo(() => {
    if (!privateOn) return null;
    const m = new Map<string, Viewer>();
    for (const p of room.players) {
      const mine = assignedTokens(scenario, p.name);
      m.set(p.uid, viewerFor(scenario, mine, eyeTokens(mine, selectedBy[p.uid] ?? null), sights));
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privateOn, room.players, sights, scenario.fog?.exploredBy, scenario.players, selectedBy]);

  // Movement range of the creature whose turn it is, when it has a speed: what it can still reach this turn.
  const reach = useMemo<MovementReach | null>(() => {
    const id = scenario.combat?.turn;
    const t = id ? scenario.tokens.find((x) => x.id === id) : undefined;
    const speed = t ? effectiveSpeed(t, scenario.templates) : null;
    if (!t || speed === null) return null;
    const moved = movedFt(scenario, t);
    const cells = reachableCells(scenario, t, speed - moved, bounds);
    const out: MovementReach = { tokenId: t.id, cells: [...reachFootprint(cells, t.size)], movedFt: moved, speedFt: speed };
    // Players' copy: creatures they can't see must not bend the range (that would give them away).
    if (split && scenario.creaturesBlock !== false) {
      const seen = tokensPlayersSee(scenario, visible, levels);
      if (scenario.tokens.some((o) => o.id !== t.id && !seen.includes(o))) {
        out.playerCells = [...reachFootprint(reachableCells(scenario, t, speed - moved, bounds, seen), t.size)];
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario.combat?.turn, scenario.tokens, scenario.templates, scenario.walls, scenario.elevation, scenario.rulerRule, scenario.diagonalLimit, scenario.climbCost, scenario.blockMovement, scenario.creaturesBlock, scenario.creatureRules, scenario.endInOccupied, scenario.fog, bounds, split, visible, levels]);

  // With private views, the active creature's range as each player may see it: creatures that player can't see
  // must not bend it.
  const reachFor = useMemo(() => {
    if (!viewers || !reach) return null;
    const out = new Map<string, MovementReach | null>();
    const t = scenario.tokens.find((x) => x.id === reach.tokenId);
    const speed = t ? effectiveSpeed(t, scenario.templates) : null;
    const byKey = new Map<string, MovementReach>();
    for (const [uid, v] of viewers) {
      if (!t || speed === null || scenario.creaturesBlock === false) {
        out.set(uid, reach);
        continue;
      }
      const seen = tokensPlayersSee(scenario, null, levels, v);
      const hiddenOnes = scenario.tokens.filter((o) => o.id !== t.id && !seen.includes(o));
      if (!hiddenOnes.length) {
        out.set(uid, { ...reach, playerCells: undefined });
        continue;
      }
      const key = hiddenOnes.map((o) => o.id).join(',');
      let r = byKey.get(key);
      if (!r) {
        r = { ...reach, playerCells: [...reachFootprint(reachableCells(scenario, t, speed - reach.movedFt, bounds, seen), t.size)] };
        byKey.set(key, r);
      }
      out.set(uid, r);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewers, reach, levels, bounds]);

  // Players' measurements shown to everyone (remote play), by player uid; the DM can hide them all.
  const playerRulersOn = remoteMode && scenario.players?.playerRulers !== false;
  const [playerMeasures, setPlayerMeasures] = useState<Map<string, SharedMeasure>>(() => new Map());
  const dropRuler = useCallback((uid: string) => setPlayerMeasures((m) => {
    if (!m.has(uid)) return m;
    const n = new Map(m);
    n.delete(uid);
    return n;
  }), []);
  // Sent to players (each screen labels them itself), and drawn here with the DM's knowledge.
  const sharedMeasures = useMemo(() => (playerRulersOn ? [...playerMeasures.values()] : []), [playerRulersOn, playerMeasures]);
  const shownPlayerMeasures = useMemo(
    () => sharedMeasures.map((m) => shownMeasure(m.by, m.color, m.measure, scenario)).filter((m): m is ShownMeasure => !!m),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sharedMeasures, scenario.tokens, scenario.elevation, scenario.templates, scenario.rulerRule, scenario.diagonalLimit, scenario.climbCost],
  );

  // Players joining and leaving: small notices over the map.
  const [notices, setNotices] = useState<RoomNotice[]>([]);
  useEffect(() => {
    const host = room.host;
    if (!host) return;
    return host.onPlayerEvent((e) => {
      if (e.kind === 'left' || e.kind === 'lost') dropRuler(e.player.uid);
      const noToken = e.kind === 'joined' && !assignedTokens(latestScenario.current, e.player.name).length;
      const n: RoomNotice = { id: Date.now() + Math.random(), kind: e.kind, name: e.player.name, ...(noToken ? { noToken } : {}) };
      setNotices((l) => [...l, n].slice(-3));
      setTimeout(() => setNotices((l) => l.filter((x) => x !== n)), 5000);
    });
  }, [room.host, dropRuler]);

  // The conditions popup follows what the DM is pointing at, or else the selected token.
  const [dmHover, setDmHover] = useState<string | null>(null);
  const focus = dmHover ?? (selection?.kind === 'token' ? selection.id : null);
  const { connected, unsupported, scene: playerScene, cameraMoved, send: sendPlayers } = usePlayersBroadcast(split, scenario, shownRuler, followDm ? dmCamera : pinned, visible, focus, reach, vis?.dim ?? null, levels, playersReady, sharedRolls, room.host, { viewers, reachFor, measures: sharedMeasures });

  // Pings: press and hold on the map (the DM here, players on their screens). Everyone sees them for a few seconds.
  const [pings, setPings] = useState<Ping[]>([]);
  const showPing = useCallback((p: Ping) => {
    setPings((list) => [...list.filter((x) => Date.now() - x.id < PING_MS), p].slice(-8));
    setTimeout(() => setPings((list) => list.filter((x) => x !== p)), PING_MS);
  }, []);
  const pingFrom = useCallback((x: number, y: number, by: string, color: string, id?: number) => {
    // A player's own id is kept, so their screen (which shows it at once) doesn't show it twice.
    const p: Ping = { id: typeof id === 'number' && Number.isFinite(id) ? id : Date.now() + Math.random(), x, y, by, color };
    showPing(p);
    sendPlayers({ type: 'ping', ...p });
  }, [showPing, sendPlayers]);
  const onDmPing = useCallback((x: number, y: number) => pingFrom(x, y, 'DM', '#facc15'), [pingFrom]);

  // Remote players move their own token: at once, with the DM-drag rules (the DM doesn't approve anything). In combat
  // only on their own turn (moveBlockReason).
  const latestScenario = useRef(scenario);
  latestScenario.current = scenario;
  const pingRef = useRef(pingFrom);
  pingRef.current = pingFrom;
  const rulersOnRef = useRef(playerRulersOn);
  rulersOnRef.current = playerRulersOn;
  const selectedRef = useRef(selectedBy);
  selectedRef.current = selectedBy;
  /** The token a player is working with: the one they selected, else their main one. */
  const workingToken = (s: Scenario, uid: string, name: string) => {
    const mine = assignedTokens(s, name);
    return mine.find((t) => t.id === selectedRef.current[uid]) ?? mainToken(mine);
  };
  useEffect(() => {
    const host = room.host;
    if (!host) return;
    return host.onPlayerMessage((m, from) => {
      if (m.type === 'ping') {
        if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
        const t = workingToken(latestScenario.current, from.uid, from.name);
        pingRef.current(m.x, m.y, from.name, t && !t.hidden ? t.color : '#2dd4bf', m.id);
        return;
      }
      if (m.type === 'roll') {
        // A roll the player showed everyone: on the DM's screen and every player's (as the player's name or token).
        const r = m.roll;
        if (!r?.result || !Number.isFinite(r.result.total)) return;
        const mine = r.tokenId ? ownsToken(latestScenario.current, from.name, r.tokenId) : null;
        const roll: SharedRoll = { id: Date.now() + Math.random(), result: r.result, by: from.name, ...(mine ? { tokenId: mine.id } : {}) };
        setSharedRolls((list) => [...list, roll].slice(-3));
        return;
      }
      if (m.type === 'measure') {
        // A measurement the player shows everyone: checked, then shown here and to the other players.
        const sc = latestScenario.current;
        const measure = rulersOnRef.current && m.measure
          ? cleanMeasure(m.measure, new Set(sc.tokens.map((t) => t.id)), new Set(assignedTokens(sc, from.name).map((t) => t.id)))
          : null;
        if (!measure) {
          dropRuler(from.uid);
          return;
        }
        const t = workingToken(sc, from.uid, from.name);
        setPlayerMeasures((map) => new Map(map).set(from.uid, { by: from.name, color: t && !t.hidden ? t.color : '#2dd4bf', measure }));
        return;
      }
      if (m.type === 'token-edit') {
        // A change on their own token's card: checked, then applied like the DM's own edits.
        if (m.checkpoint) {
          if (ownsToken(latestScenario.current, from.name, m.tokenId)) store.checkpoint();
          return;
        }
        if (!m.patch || typeof m.patch !== 'object') return;
        const patch = m.patch as Record<string, unknown>;
        store.update((s) => applyPlayerEdit(s, from.name, m.tokenId, patch));
        return;
      }
      if (m.type === 'select') {
        if (typeof m.tokenId !== 'string' || !ownsToken(latestScenario.current, from.name, m.tokenId)) return;
        setSelectedBy((sel) => (sel[from.uid] === m.tokenId ? sel : { ...sel, [from.uid]: m.tokenId }));
        return;
      }
      if (m.type === 'initiative') {
        if (!ownsToken(latestScenario.current, from.name, m.tokenId)) return;
        store.change((s) => playerInitiative(s, m.tokenId, m.total, m.text));
        return;
      }
      if (m.type !== 'move' || !Number.isFinite(m.x) || !Number.isFinite(m.y)) return;
      if (moveBlockReason(latestScenario.current, from.name, m.tokenId)) return;
      if (m.start) store.checkpoint();
      const x = Math.round(m.x);
      const y = Math.round(m.y);
      store.update((s) => (moveBlockReason(s, from.name, m.tokenId) ? s : dragTokenTo(s, m.tokenId, x, y)));
    });
  }, [room.host, store, dropRuler]);

  // What each remote player is told about their tokens: which they are, whether they may move each now, and (when it
  // isn't that token's turn) a fainter range of what a full turn can reach.
  const youFor = useMemo(() => {
    const out = new Map<string, Extract<SyncMessage, { type: 'you' }>>();
    if (!remoteMode) return out;
    const partySeen = scenario.creaturesBlock !== false ? tokensPlayersSee(scenario, visible, levels) : undefined;
    const rulers = scenario.players?.playerRulers !== false ? {} : { shareRuler: false };
    for (const p of room.players) {
      const viewer = viewers?.get(p.uid) ?? null;
      const seen = viewer && partySeen ? tokensPlayersSee(scenario, null, levels, viewer) : partySeen;
      const tokens: OwnToken[] = assignedTokens(scenario, p.name).map((t) => {
        const why = moveBlockReason(scenario, p.name, t.id);
        let ownReach = null;
        if (playersReady && scenario.combat?.turn !== t.id) {
          const r = nextTurnReach(scenario, t, bounds, seen);
          if (r) ownReach = ownPlayerReach(scenario, r, visible, levels, viewer);
        }
        const entry = scenario.combat?.order.find((e) => e.tokenId === t.id);
        const initiative = entry && entry.value === null && !t.hidden ? { bonus: t.initBonus ?? 0 } : null;
        return { id: t.id, canMove: !why, ...(why ? { note: why } : {}), reach: ownReach, initiative, card: cardToken(t) };
      });
      out.set(p.uid, { type: 'you', tokens, ...rulers });
    }
    return out;
  }, [remoteMode, room.players, scenario, visible, levels, bounds, playersReady, viewers]);
  const sentYou = useRef(new Map<string, string>());
  useEffect(() => {
    const host = room.host;
    if (!host) return;
    for (const p of room.players) {
      // A player who is (re)connecting gets it again once linked.
      if (p.status === 'connecting') {
        sentYou.current.delete(p.uid);
        continue;
      }
      const m = youFor.get(p.uid);
      if (!m) continue;
      const key = JSON.stringify(m);
      if (sentYou.current.get(p.uid) === key) continue;
      sentYou.current.set(p.uid, key);
      host.sendTo(p.uid, m);
    }
  }, [youFor, room.host, room.players]);

  const onDmCamera = useCallback((c: Camera) => {
    dmCamera.current = c;
    cameraMoved();
  }, [cameraMoved]);

  // Remember every creature that has appeared on a connected players screen, so the turn strip keeps its name
  // later. Nothing counts while no players screen is open (e.g. while the DM prepares the map).
  useEffect(() => {
    if (!split || connected === 0 || !playersReady) return;
    const shown = new Set(playerScene.tokens.map((t) => t.id));
    if (!scenario.tokens.some((t) => shown.has(t.id) && !t.discovered)) return;
    store.update((s) => ({ ...s, tokens: s.tokens.map((t) => (shown.has(t.id) && !t.discovered ? { ...t, discovered: true } : t)) }));
  }, [split, connected, playersReady, playerScene, scenario.tokens, store]);

  // A placed light's glow shows on the players screen once a party member has stood in its light
  // (only counted while a players screen is open, like discovering creatures).
  useEffect(() => {
    if (!split || connected === 0 || !playersReady || !scenario.lights?.length) return;
    const entered = lightsEnteredBy(scenario);
    if (!entered.size) return;
    store.update((s) => ({ ...s, lights: (s.lights ?? []).map((l) => (entered.has(l.id) ? { ...l, entered: true } : l)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [split, connected, playersReady, scenario.tokens, scenario.lights, scenario.walls, store]);

  // The fog tool only exists when someone else is watching.
  useEffect(() => {
    if (!split && tool === 'fog') setTool('select');
  }, [split, tool]);

  // Initiative: advance, then select the creature whose turn it is and bring it into view.
  const focusToken = (id: string, force = false) => {
    const t = scenario.tokens.find((x) => x.id === id);
    if (!t) return;
    setSelection({ kind: 'token', id });
    api.current?.showCells(t.x, t.y, t.size, force);
  };
  const goTurn = (dir: 1 | -1) => {
    // Split screen: creatures hidden from players wait in the order without getting turns.
    const skip = split ? skipHidden : undefined;
    const next = dir > 0 ? nextTurn(scenario, skip) : prevTurn(scenario, skip);
    if (next === scenario) return;
    store.change(() => next);
    const id = next.combat?.turn;
    setReminder(null);
    if (id) {
      const t = next.tokens.find((x) => x.id === id)!;
      setSelection({ kind: 'token', id });
      api.current?.showCells(t.x, t.y, t.size);
      // Starting a turn inside a damaging area: remind the DM, with the roll one click away.
      const hurting = dir > 0 ? areasAt(next.templates, t).filter((a) => a.damage) : [];
      if (hurting.length) setReminder({ tokenId: t.id, name: t.name, areas: hurting });
    }
  };
  const activeName = scenario.combat?.turn ? scenario.tokens.find((t) => t.id === scenario.combat!.turn)?.name : undefined;
  const turnLabel = scenario.combat ? `Round ${scenario.combat.round}${activeName ? ` · ${activeName}` : ''}` : null;

  const chooseTool = (t: Tool) => {
    // Picking the fog tool turns fog on, starting with everything covered.
    if (t === 'fog' && !scenario.fog?.enabled) store.change((s) => ({ ...s, fog: { ...(s.fog ?? NO_FOG), enabled: true } }));
    setTool(t);
  };

  useEffect(() => {
    if (tool !== 'ruler') setRuler(null);
    // The area panel edits the selected area; drawing a new one must edit the draft instead.
    if (tool === 'template') setSelection((s) => (s?.kind === 'template' ? null : s));
  }, [tool]);

  useEffect(() => {
    let live = true;
    blobToDataUrl(scenario.map.blob).then((u) => live && setMapDataUrl(u));
    return () => {
      live = false;
    };
  }, [scenario.map.blob]);

  useEffect(() => setStatus(importStatus), [importStatus]);

  // Drop the selection if its item disappears (undo, delete, import).
  useEffect(() => {
    if (!selection) return;
    const list: { id: string }[] = selection.kind === 'token' ? scenario.tokens : selection.kind === 'light' ? scenario.lights ?? [] : scenario.templates;
    if (!list.some((x) => x.id === selection.id)) setSelection(null);
  }, [scenario, selection]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ignore keys while typing; checkboxes and buttons keep focus after a click but don't take text.
      const el = e.target as HTMLElement;
      const typing =
        !!el.closest('textarea, select, [contenteditable="true"]') ||
        (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range', 'color'].includes(el.type));
      if (typing) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
      } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        store.change((s) =>
          selection.kind === 'token'
            ? { ...s, tokens: s.tokens.filter((t) => t.id !== selection.id) }
            : selection.kind === 'light'
              ? { ...s, lights: (s.lights ?? []).filter((l) => l.id !== selection.id) }
              : { ...s, templates: s.templates.filter((t) => t.id !== selection.id) },
        );
        setSelection(null);
      } else if (e.key === 'Escape') {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        setSelection(null);
        setTool('select');
      } else if (!mod && !e.altKey) {
        // Single-letter shortcuts. preventDefault stops the key from also being typed into
        // a field that gets focus as a result (the dice tray focuses its formula box).
        const k = e.key.toLowerCase();
        const action =
          k === 'd' ? () => setDiceOpen((o) => !o)
          : k === 's' ? () => setSettingsOpen((o) => !o)
          : k === 'v' ? () => setTool('select')
          : k === 'r' ? () => setTool('ruler')
          : k === 'a' ? () => setTool('template')
          : k === 'f' && split ? () => chooseTool('fog')
          : k === 'w' ? () => setTool('walls')
          : k === 'e' ? () => setTool('elevation')
          : k === 'l' ? () => setTool('light')
          : k === 'n' && scenario.combat ? () => goTurn(1)
          : (k === '[' || k === ']') && tool === 'fog' ? () => setFogBrush((n) => stepBrush(n, k === ']' ? 1 : -1))
          : (k === '[' || k === ']') && tool === 'elevation' ? () => setElevBrush((n) => stepBrush(n, k === ']' ? 1 : -1))
          : (k === '[' || k === ']') && tool === 'light' ? () => setLightBrush((n) => stepBrush(n, k === ']' ? 1 : -1))
          : (e.key === 'PageUp' || e.key === 'PageDown') && selection?.kind === 'token'
            ? () => {
                const id = selection.id;
                const d = e.key === 'PageUp' ? 5 : -5;
                store.change((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === id ? setTokenElevation(t, (t.elevation ?? 0) + d, s.elevation) : t)) }));
              }
          : null;
        if (action) {
          e.preventDefault();
          action();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, selection, split, scenario.fog?.enabled, tool, scenario, settingsOpen]);

  const json = () => exportScenario(scenario, mapDataUrl);

  const onExport = () => {
    if (!mapDataUrl) return setStatus('Still preparing the map image, try again in a moment.');
    const name = fileName(scenario.name);
    downloadText(name, json());
    setStatus(`Saved ${name}. If nothing downloaded, use Copy JSON and paste it into a .json file.`);
  };

  const onCopy = () => {
    if (!mapDataUrl) return setStatus('Still preparing the map image, try again in a moment.');
    navigator.clipboard
      .writeText(json())
      .then(() => setStatus('Copied the scenario JSON. Paste it into a file ending in .json to keep it.'))
      .catch(() => setStatus('This browser blocked copying. Try Save file instead.'));
  };

  return (
    <div className="main" style={{ '--panel-w': `${panelWidth}px` } as React.CSSProperties}>
      <div className={`stage${settingsOpen ? ' drawer-open' : ''}`}>
        <CombatCanvas
          image={image}
          pings={pings}
          onPing={split ? onDmPing : undefined}
          store={store}
          scenario={scenario}
          tool={tool}
          selection={selection}
          onSelect={setSelection}
          draft={draft}
          onTemplateCreated={(t) => {
            store.change((s) => ({ ...s, templates: [...s.templates, t] }));
            setSelection({ kind: 'template', id: t.id });
            setTool('select');
          }}
          ruler={shownRuler}
          onRuler={setRuler}
          measures={shownPlayerMeasures}
          wallHeight={wallHeight}
          measureMode={measureMode}
          elevHeight={elevHeight}
          elevBrush={elevBrush}
          onPickHeight={setElevHeight}
          showElevation={showElevation}
          reach={reach}
          lightMode={lightMode}
          lightPreset={lightPreset}
          paintLight={paintLight}
          lightBrush={lightBrush}
          levels={showLighting || tool === 'light' ? levels : null}
          apiRef={api}
          showFog={split}
          fogMode={fogMode}
          fogBrush={fogBrush}
          onCamera={onDmCamera}
          wallMode={wallMode}
          visible={visible}
          onHoverToken={setDmHover}
        />
        <ToolBar
          tool={tool}
          onTool={chooseTool}
          split={split}
          fogMode={fogMode}
          onFogMode={setFogMode}
          fogBrush={fogBrush}
          onFogBrush={setFogBrush}
          wallMode={wallMode}
          onWallMode={setWallMode}
          wallHeight={wallHeight}
          onWallHeight={setWallHeight}
          measureMode={measureMode}
          onMeasureMode={(m) => {
            setMeasureMode(m);
            setRuler(null);
          }}
          elevHeight={elevHeight}
          onElevHeight={setElevHeight}
          elevBrush={elevBrush}
          onElevBrush={setElevBrush}
          lightMode={lightMode}
          onLightMode={setLightMode}
          lightPreset={lightPreset}
          onLightPreset={setLightPreset}
          paintLight={paintLight}
          onPaintLight={setPaintLight}
          lightBrush={lightBrush}
          onLightBrush={setLightBrush}
          turnLabel={turnLabel}
          onNextTurn={() => goTurn(1)}
          onUndo={store.undo}
          onRedo={store.redo}
          canUndo={store.canUndo}
          canRedo={store.canRedo}
          onZoom={(f) => api.current?.zoomBy(f)}
          onFit={() => api.current?.fit()}
          diceOpen={diceOpen}
          onDice={() => setDiceOpen((o) => !o)}
          settingsOpen={settingsOpen}
          onSettings={() => setSettingsOpen((o) => !o)}
        />
        {shownRuler?.label && (
          <p className="sr" role="status" data-testid="ruler-text">
            {[shownRuler.label, shownRuler.cover].filter(Boolean).join(' · ')}
          </p>
        )}
        {reminder && (
          <div className="turn-reminder" role="status" data-testid="area-reminder">
            <span>
              <strong>{reminder.name}</strong> starts its turn in{' '}
              {reminder.areas.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && ', '}
                  {a.name?.trim() || `${a.sizeFt} ft ${a.kind}`}: {a.damage!.dice} {a.damage!.type}{' '}
                  <button className="mini" onClick={() => rollInTray(a.damage!.dice, `${reminder.name} · ${a.name?.trim() || 'area'} (${a.damage!.type})`, reminder.tokenId)}>Roll</button>
                </span>
              ))}
            </span>
            <button className="mini x" aria-label="Dismiss" onClick={() => setReminder(null)}>×</button>
          </div>
        )}
        {remoteMode && <RoomNotices notices={notices} />}
        {/* Rolls remote players showed everyone. */}
        <RollCards rolls={sharedRolls.filter((r) => r.by).map((r) => toPlayerRoll(r, scenario.tokens))} />
        {diceOpen && (
          <DiceTray
            request={diceRequest}
            who={selection?.kind === 'token' ? scenario.tokens.find((t) => t.id === selection.id)?.name : undefined}
            whoId={selection?.kind === 'token' ? selection.id : undefined}
            onClose={() => setDiceOpen(false)}
            split={split}
            shareAll={shareAllRolls}
            onShareAll={setShareAllRolls}
            onShare={(r) => setSharedRolls((list) => [...list.filter((x) => x.id !== r.id), r].slice(-3))}
          />
        )}
        {settingsOpen && (
          <SettingsDrawer
            scenario={scenario}
            store={store}
            tab={settingsTab}
            onTab={setSettingsTab}
            onClose={() => setSettingsOpen(false)}
            playersSettings={split ? <PlayersSettings scenario={scenario} store={store} image={image} remote={remoteMode} /> : undefined}
            onExport={onExport}
            onCopy={onCopy}
            onImport={onImport}
            status={status}
            showElevation={showElevation}
            onShowElevation={setShowElevation}
            showLighting={showLighting}
            onShowLighting={setShowLighting}
            centerCell={() => api.current?.centerCell() ?? { x: 0, y: 0 }}
          />
        )}
      </div>
      <div className="panel-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize the sidebar"
        onPointerDown={(e) => {
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          const right = el.parentElement!.getBoundingClientRect().right;
          let w = panelWidth;
          const move = (ev: PointerEvent) => {
            w = clampPanel(right - ev.clientX);
            setPanelWidth(w);
          };
          const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            savePanelWidth(w);
          };
          el.addEventListener('pointermove', move);
          el.addEventListener('pointerup', up);
        }} />
      <CombatSidebar
        scenario={scenario}
        store={store}
        tool={tool}
        selection={selection}
        onSelect={setSelection}
        draft={draft}
        onDraft={setDraft}
        centerCell={() => api.current?.centerCell() ?? { x: 0, y: 0 }}
        onExport={onExport}
        onCopy={onCopy}
        onImport={onImport}
        status={status}
        split={split}
        showElevation={showElevation}
        onShowElevation={setShowElevation}
        onRoll={(formula, label) => rollInTray(formula, label)}
        showLighting={showLighting}
        onShowLighting={setShowLighting}
        initiativePanel={
          <InitiativePanel
            scenario={scenario}
            store={store}
            selection={selection}
            onSelect={setSelection}
            onFocusToken={(id) => focusToken(id, true)}
            onNext={() => goTurn(1)}
            onPrev={() => goTurn(-1)}
            split={split}
          />
        }
        playersPanel={
          split ? (
            <PlayersStrip
              scenario={scenario}
              store={store}
              connected={connected}
              unsupported={unsupported}
              pinned={pinned}
              onShowView={() => setPinned(dmCamera.current)}
              onShowWholeMap={() => setPinned(null)}
              ready={playersReady}
              onReady={setPlayersReady}
              remote={remoteMode ? {
                state: room.state,
                players: room.players,
                onEnd: room.endGame,
                onNew: room.newGame,
                onRetry: room.retry,
                onLook: () => dmCamera.current && room.look(dmCamera.current),
                onNewCode: room.newCode,
                password,
                onPassword: setPassword,
                // Party members first in the list of tokens a player can be given.
                tokens: [...scenario.tokens.filter(isParty), ...scenario.tokens.filter((t) => !isParty(t))].map((t) => ({ id: t.id, name: t.name, color: t.color, icon: t.icon })),
                tokensOf: (name) => assignedTokens(scenario, name).map((t) => t.id),
                onAssign: (name, id) => store.change((s) => assignToken(s, name, id)),
                onUnassign: (name, id) => store.change((s) => unassignToken(s, name, id)),
                playersMove: scenario.players?.playersMove !== false,
                onPlayersMove: (on) => store.change((s) => ({ ...s, players: { ...DEFAULT_PLAYERS, ...s.players, playersMove: on } })),
                onRemove: (uid) => {
                  room.host?.remove(uid);
                  dropRuler(uid);
                },
              } : null}
            />
          ) : null
        }
      />
    </div>
  );
}

const PANEL_KEY = 'battlegrounds:sidebarWidth';
const clampPanel = (w: number) => Math.round(Math.min(560, Math.max(260, w)));
function loadPanelWidth(): number {
  try {
    const n = Number(localStorage.getItem(PANEL_KEY));
    return n ? clampPanel(n) : 340;
  } catch {
    return 340;
  }
}
function savePanelWidth(w: number) {
  try {
    localStorage.setItem(PANEL_KEY, String(w));
  } catch {
    /* private mode: the width just isn't remembered */
  }
}
