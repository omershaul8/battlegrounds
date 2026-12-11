import { combineDifficult, combineSteps, creatureRuleFor, trimToEndable } from '../../lib/creatures';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Camera, Cell, LightLevel, MapLight, Point, Ruler, Scenario, Template, Token, View, Wall } from '../../types';
import { screenToImage, imageToScreen } from '../../lib/gridMath';
import { cellAt, gridToImage, imageToGrid, snapAngle, snapHalf } from '../../lib/snap';
import { cellsInTemplate, handlePoint } from '../../lib/templates';
import { keepAbsoluteHeight, moveToken, tokenZAt, uid } from '../../lib/scenario';
import { groundAt, paintElevation } from '../../lib/elevation';
import { difficultAt, difficultCells } from '../../lib/areaEffects';
import { presetById, specFromPreset } from '../../lib/lighting';
import { HANDLE_R, cameraForView, drawScene, type MovementReach } from '../../lib/renderScene';
import { drawTag } from '../../lib/draw';
import { NO_FOG, brushCells, brushStroke, cellsInRect, paintFog } from '../../lib/fog';
import { stepPath } from '../../lib/distance';
import { snapWallPoint, stepRule, wallAt } from '../../lib/walls';
import { effectiveFog } from '../../lib/vision';
import { useViewport } from '../../hooks/useViewport';
import { useMapReady } from '../../hooks/useMapReady';
import { perfOn, perfTime } from '../../lib/perf';
import type { ScenarioStore } from '../../hooks/useScenario';

export type Tool = 'select' | 'ruler' | 'template' | 'fog' | 'walls' | 'elevation' | 'light';
export type WallMode = 'wall' | 'door' | 'height' | 'erase';
export type MeasureMode = 'squares' | 'tokens';
export type FogMode = 'reveal' | 'cover';
export type Selection = { kind: 'token'; id: string } | { kind: 'template'; id: string } | { kind: 'light'; id: string } | null;
export type LightMode = 'place' | 'paint';
export type PaintLight = LightLevel | 'clear';
export type { Ruler } from '../../types';
/** Settings for the next area drawn: shape, size, colour and any effects. */
export type TemplateDraft = Pick<Template, 'kind' | 'sizeFt' | 'color' | 'name' | 'caster' | 'tick' | 'damage' | 'movement'>;
export interface CombatApi {
  fit: () => void;
  zoomBy: (f: number) => void;
  /** Square at the middle of the visible area. */
  centerCell: () => Cell;
  /** Pan so a token's square area is on screen (centred), if it isn't already. */
  showCells: (x: number, y: number, size: number, force?: boolean) => void;
}

interface Props {
  image: HTMLImageElement;
  store: ScenarioStore;
  scenario: Scenario;
  tool: Tool;
  selection: Selection;
  onSelect: (s: Selection) => void;
  draft: TemplateDraft;
  onTemplateCreated: (t: Template) => void;
  ruler: Ruler | null;
  onRuler: (r: Ruler | null) => void;
  apiRef: React.MutableRefObject<CombatApi | null>;
  /** Split/remote mode: draw fog and hidden marks. */
  showFog: boolean;
  fogMode: FogMode;
  /** Fog brush diameter in squares. */
  fogBrush: number;
  wallMode: WallMode;
  /** Height for new walls (and the Set height mode); null = full height. */
  wallHeight: number | null;
  measureMode: MeasureMode;
  /** Elevation tool: height to paint (ft) and brush diameter in squares. */
  elevHeight: number;
  elevBrush: number;
  /** Ctrl-click with the elevation tool picks up the height under the pointer. */
  onPickHeight: (ft: number) => void;
  showElevation: boolean;
  /** Movement range of the creature whose turn it is. */
  reach: MovementReach | null;
  /** Light tool: place lights or paint light levels. */
  lightMode: LightMode;
  lightPreset: string;
  paintLight: PaintLight;
  lightBrush: number;
  /** Light level of each square for the overlay; null = don't draw it. */
  levels: Map<string, LightLevel> | null;
  /** Squares token vision sees right now, or null when vision is off. */
  visible: Set<string> | null;
  /** Reports the token under the pointer (for the players screen's conditions popup). */
  onHoverToken?: (id: string | null) => void;
  /** Reports what part of the map the DM is looking at. */
  onCamera?: (c: Camera) => void;
}

type Drag =
  | { kind: 'pan'; start: Point; view: View; moved: boolean }
  | { kind: 'token'; id: string; grab: Point }
  | { kind: 'tplMove'; id: string; startG: Point; origin: Point }
  | { kind: 'tplRotate'; id: string }
  | { kind: 'tplNew'; tpl: Template }
  | { kind: 'ruler'; a: Cell; from?: string }
  | { kind: 'elevPaint'; last: Cell; ft: number }
  | { kind: 'elevRect'; a: Cell; ft: number }
  | { kind: 'lightPaint'; last: Cell; level: PaintLight }
  | { kind: 'lightRect'; a: Cell; level: PaintLight }
  | { kind: 'lightMove'; id: string }
  | { kind: 'lightAim'; id: string }
  | { kind: 'fogPaint'; last: Cell; reveal: boolean }
  | { kind: 'fogRect'; a: Cell; reveal: boolean };


const ANGLE_STEP = 15;

export const PAINT_LABEL: Record<PaintLight, string> = { bright: 'Bright', dim: 'Dim', dark: 'Dark', magic: 'Magical darkness', clear: 'Clear (ambient)' };

/** Paint ground heights, keeping the same scenario object when nothing changes. */
/** Paint light levels ('clear' goes back to the ambient level). Same scenario object when nothing changes. */
function paintLightCells(s: Scenario, cells: Cell[], level: PaintLight): Scenario {
  let out: Record<string, LightLevel> | undefined;
  for (const c of cells) {
    const k = `${c.x},${c.y}`;
    const cur = (out ?? s.lightAreas)?.[k];
    if ((level === 'clear' && cur === undefined) || cur === level) continue;
    if (!out) out = { ...s.lightAreas };
    if (level === 'clear') delete out[k];
    else out[k] = level;
  }
  if (!out) return s;
  return { ...s, lightAreas: Object.keys(out).length ? out : undefined };
}

function mapLight(s: Scenario, id: string, fn: (l: MapLight) => MapLight): Scenario {
  return { ...s, lights: (s.lights ?? []).map((l) => (l.id === id ? fn(l) : l)) };
}

function paintElev(s: Scenario, cells: Cell[], ft: number): Scenario {
  const next = paintElevation(s.elevation, cells, ft);
  return next === s.elevation ? s : { ...s, elevation: next };
}

function drawTagAt(canvas: HTMLCanvasElement, text: string, x: number, y: number) {
  drawTag(canvas.getContext('2d')!, text, x, y, '700 12px system-ui, sans-serif');
}

/** Replace one token, returning the same scenario object when nothing changed. */
function mapToken(s: Scenario, id: string, fn: (t: Token) => Token): Scenario {
  let changed = false;
  const tokens = s.tokens.map((t) => {
    if (t.id !== id) return t;
    const n = fn(t);
    if (n !== t) changed = true;
    return n;
  });
  return changed ? { ...s, tokens } : s;
}

function mapTemplate(s: Scenario, id: string, fn: (t: Template) => Template): Scenario {
  let changed = false;
  const templates = s.templates.map((t) => {
    if (t.id !== id) return t;
    const n = fn(t);
    if (n.origin.x !== t.origin.x || n.origin.y !== t.origin.y || n.angle !== t.angle) changed = true;
    return changed ? n : t;
  });
  return changed ? { ...s, templates } : s;
}

export default function CombatCanvas(props: Props) {
  const { image, store, scenario, tool, selection, onSelect, draft, onTemplateCreated, ruler, onRuler, apiRef, showFog, fogMode, fogBrush, onCamera, wallMode, visible, onHoverToken } = props;
  const { wallHeight, measureMode, elevHeight, elevBrush, onPickHeight, showElevation, reach } = props;
  const { lightMode, lightPreset, paintLight, lightBrush, levels } = props;
  const lightPainting = tool === 'light' && lightMode === 'paint';
  const brushSize = tool === 'elevation' ? elevBrush : lightPainting ? lightBrush : fogBrush;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { view, setView, panTo, size, fit, zoomBy } = useViewport(canvasRef, image);
  const mapReady = useMapReady();
  const grid = scenario.grid;
  const [newTpl, setNewTpl] = useState<Template | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const [hoverToken, setHoverToken] = useState<string | null>(null);
  useEffect(() => onHoverToken?.(hoverToken), [hoverToken, onHoverToken]);
  const [fogRect, setFogRect] = useState<{ a: Cell; b: Cell; reveal: boolean } | null>(null);
  const [elevRect, setElevRect] = useState<{ a: Cell; b: Cell; ft: number } | null>(null);
  const [lightRect, setLightRect] = useState<{ a: Cell; b: Cell } | null>(null);
  /** Square under the pointer while the fog tool is active, for the brush outline. */
  const [brushAt, setBrushAt] = useState<Cell | null>(null);
  /** Walls tool: where the line being drawn continues from, and the corner under the pointer. */
  const [chainStart, setChainStart] = useState<Point | null>(null);
  const [wallHover, setWallHover] = useState<Point | null>(null);

  useEffect(() => {
    if (tool !== 'walls') {
      setChainStart(null);
      setWallHover(null);
    }
  }, [tool, wallMode]);
  const drag = useRef<Drag | null>(null);
  const imgCache = useRef(new Map<string, HTMLImageElement>());
  const [imgTick, setImgTick] = useState(0);

  const tplCells = useMemo(
    () => new Map(scenario.templates.map((t) => [t.id, cellsInTemplate(t)])),
    [scenario.templates],
  );
  const newTplCells = useMemo(() => (newTpl ? cellsInTemplate(newTpl) : []), [newTpl]);
  // Squares of difficult terrain (from areas with that effect): moving into them costs double.
  const difficult = useMemo(() => difficultCells(scenario.templates), [scenario.templates]);

  const toGrid = (p: Point) => imageToGrid(screenToImage(p, view), grid);
  const toScreen = (gp: Point) => imageToScreen(gridToImage(gp, grid), view);

  useEffect(() => {
    apiRef.current = {
      fit,
      zoomBy,
      centerCell: () => {
        const c = canvasRef.current!;
        return cellAt(imageToGrid(screenToImage({ x: c.clientWidth / 2, y: c.clientHeight / 2 }, view), grid));
      },
      showCells: (x, y, sz, force) => {
        const c = canvasRef.current!;
        const a = toScreen({ x, y });
        const b = toScreen({ x: x + sz, y: y + sz });
        const m = 40;
        const inside = a.x >= m && a.y >= m && b.x <= c.clientWidth - m && b.y <= c.clientHeight - m;
        if (inside && !force) return;
        const mid = toScreen({ x: x + sz / 2, y: y + sz / 2 });
        setView((v) => ({ ...v, x: v.x + c.clientWidth / 2 - mid.x, y: v.y + c.clientHeight / 2 - mid.y }));
      },
    };
  });

  // Load token portraits.
  useEffect(() => {
    for (const t of scenario.tokens) {
      if (t.image && !imgCache.current.has(t.image)) {
        const im = new Image();
        im.onload = () => setImgTick((n) => n + 1);
        im.src = t.image;
        imgCache.current.set(t.image, im);
      }
    }
  }, [scenario.tokens]);

  // ---------- drawing ----------
  useEffect(() => {
    if (size.w > 0 && size.h > 0) onCamera?.(cameraForView(view, size.w, size.h));
  }, [view, size, onCamera]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const fog = scenario.fog ? effectiveFog(scenario.fog, visible, levels) : undefined;
    const t0 = perfOn ? performance.now() : 0;
    drawScene(canvas, { ...scenario, fog, ruler, activeToken: scenario.combat?.turn ?? null, showElevation: showElevation || tool === 'elevation', reach, lightLevels: levels }, {
      image,
      view,
      size,
      audience: 'dm',
      showFog,
      tplCells,
      images: imgCache.current,
      selection,
      draft: newTpl,
      draftCells: newTplCells,
      hoverToken,
    });
    if (perfOn) perfTime('combat frame draw (all layers)', performance.now() - t0);
    if (tool === 'walls' && wallHover) {
      // Preview of the next wall segment.
      const ctx = canvas.getContext('2d')!;
      const h = toScreen(wallHover);
      ctx.save();
      ctx.strokeStyle = wallMode === 'door' ? '#f59e0b' : '#e879f9';
      ctx.fillStyle = ctx.strokeStyle;
      if (chainStart && wallMode !== 'erase') {
        const a = toScreen(chainStart);
        ctx.setLineDash([8, 6]);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(h.x, h.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(a.x, a.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (wallMode !== 'erase') {
        ctx.beginPath();
        ctx.arc(h.x, h.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if ((tool === 'fog' || tool === 'elevation' || lightPainting) && brushAt && !fogRect && !elevRect && !lightRect) {
      // Outline of the squares the brush will paint.
      const ctx = canvas.getContext('2d')!;
      const cs = grid.cellSize * view.scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(view.x, view.y, image.naturalWidth * view.scale, image.naturalHeight * view.scale);
      ctx.clip();
      ctx.fillStyle = tool === 'elevation' ? 'rgba(125, 211, 252, 0.22)' : fogMode === 'reveal' ? 'rgba(255, 216, 74, 0.16)' : 'rgba(8, 10, 16, 0.35)';
      ctx.strokeStyle = tool === 'elevation' ? '#7dd3fc' : '#ffd84a';
      ctx.lineWidth = 1.5;
      for (const c of brushCells(brushAt, brushSize)) {
        const p = toScreen(c);
        ctx.fillRect(p.x, p.y, cs, cs);
      }
      const r = (brushSize / 2) * cs;
      const center = toScreen({ x: brushAt.x + 0.5, y: brushAt.y + 0.5 });
      ctx.beginPath();
      if (brushSize <= 1) ctx.rect(center.x - cs / 2, center.y - cs / 2, cs, cs);
      else ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      if (tool === 'elevation') drawTagAt(canvas, `${elevHeight} ft`, center.x, center.y - Math.max(r, cs / 2) - 12);
      if (lightPainting) drawTagAt(canvas, PAINT_LABEL[paintLight], center.x, center.y - Math.max(r, cs / 2) - 12);
    }
    if (lightRect) {
      const ctx = canvas.getContext('2d')!;
      const a = toScreen({ x: Math.min(lightRect.a.x, lightRect.b.x), y: Math.min(lightRect.a.y, lightRect.b.y) });
      const b = toScreen({ x: Math.max(lightRect.a.x, lightRect.b.x) + 1, y: Math.max(lightRect.a.y, lightRect.b.y) + 1 });
      ctx.save();
      ctx.fillStyle = 'rgba(255, 214, 102, 0.18)';
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffd666';
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.restore();
      drawTagAt(canvas, PAINT_LABEL[paintLight], (a.x + b.x) / 2, a.y - 12);
    }
    if (elevRect) {
      const ctx = canvas.getContext('2d')!;
      const a = toScreen({ x: Math.min(elevRect.a.x, elevRect.b.x), y: Math.min(elevRect.a.y, elevRect.b.y) });
      const b = toScreen({ x: Math.max(elevRect.a.x, elevRect.b.x) + 1, y: Math.max(elevRect.a.y, elevRect.b.y) + 1 });
      ctx.save();
      ctx.fillStyle = 'rgba(125, 211, 252, 0.22)';
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#7dd3fc';
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.restore();
      drawTagAt(canvas, `${elevRect.ft} ft`, (a.x + b.x) / 2, a.y - 12);
    }
    if (fogRect) {
      // Preview of a rectangle reveal/cover.
      const ctx = canvas.getContext('2d')!;
      const a = toScreen({ x: Math.min(fogRect.a.x, fogRect.b.x), y: Math.min(fogRect.a.y, fogRect.b.y) });
      const b = toScreen({ x: Math.max(fogRect.a.x, fogRect.b.x) + 1, y: Math.max(fogRect.a.y, fogRect.b.y) + 1 });
      ctx.save();
      ctx.fillStyle = fogRect.reveal ? 'rgba(255, 216, 74, 0.18)' : 'rgba(8, 10, 16, 0.45)';
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffd84a';
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.restore();
    }
  }, [mapReady, image, view, grid, size, scenario, selection, tplCells, newTpl, newTplCells, ruler, imgTick, hoverToken, showFog, fogRect, elevRect, brushAt, brushSize, fogMode, tool, lightRect, paintLight, levels, visible, wallHover, chainStart, wallMode, elevHeight, showElevation, reach]);

  // ---------- interaction ----------
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const tokenAt = (g: Point): Token | undefined => {
    for (let i = scenario.tokens.length - 1; i >= 0; i--) {
      const t = scenario.tokens[i];
      if (g.x >= t.x && g.x < t.x + t.size && g.y >= t.y && g.y < t.y + t.size) return t;
    }
    return undefined;
  };

  const templateAt = (g: Point): Template | undefined => {
    const c = cellAt(g);
    for (let i = scenario.templates.length - 1; i >= 0; i--) {
      const t = scenario.templates[i];
      if (Math.hypot(g.x - t.origin.x, g.y - t.origin.y) < 0.4) return t;
      if ((tplCells.get(t.id) ?? []).some((k) => k.x === c.x && k.y === c.y)) return t;
    }
    return undefined;
  };

  const doorAt = (g: Point): Wall | undefined => {
    const tol = Math.max(0.15, 10 / (grid.cellSize * view.scale));
    return wallAt((scenario.walls ?? []).filter((w) => w.door), g, tol);
  };

  const selectedTemplate = selection?.kind === 'template' ? scenario.templates.find((t) => t.id === selection.id) : undefined;

  const handleAt = (p: Point): 'origin' | 'rotate' | null => {
    if (!selectedTemplate) return null;
    const near = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y) <= HANDLE_R + 4;
    if (near(toScreen(handlePoint(selectedTemplate)))) return 'rotate';
    if (near(toScreen(selectedTemplate.origin))) return 'origin';
    return null;
  };

  const angleFrom = (origin: Point, g: Point, free: boolean) => {
    const deg = (Math.atan2(g.y - origin.y, g.x - origin.x) * 180) / Math.PI;
    return free ? Math.round(((deg % 360) + 360) % 360) : snapAngle(deg, ANGLE_STEP);
  };

  const startPan = (p: Point) => {
    drag.current = { kind: 'pan', start: p, view, moved: false };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = local(e);
    const g = toGrid(p);
    (e.target as Element).setPointerCapture(e.pointerId);

    // Right-click ends a wall line; otherwise right/middle drag pans.
    if (e.button === 2 && tool === 'walls' && chainStart) {
      setChainStart(null);
      return;
    }
    if (e.button !== 0) return startPan(p);

    if (tool === 'walls') {
      const tol = Math.max(0.15, 10 / (grid.cellSize * view.scale)); // about 10 px, in squares
      const near = wallAt(scenario.walls, g, tol);
      if (wallMode === 'erase') {
        if (near) store.change((s) => ({ ...s, walls: (s.walls ?? []).filter((w) => w.id !== near.id) }));
        return;
      }
      if (wallMode === 'height') {
        if (near)
          store.change((s) => ({
            ...s,
            walls: (s.walls ?? []).map((w) => {
              if (w.id !== near.id) return w;
              const { height: _h, ...rest } = w;
              return wallHeight === null ? rest : { ...rest, height: wallHeight };
            }),
          }));
        return;
      }
      if (wallMode === 'door' && near && !chainStart) {
        store.change((s) => ({ ...s, walls: (s.walls ?? []).map((w) => (w.id === near.id ? { ...w, door: !w.door, open: false } : w)) }));
        return;
      }
      const pt = snapWallPoint(g, e.altKey);
      if (chainStart && pt.x === chainStart.x && pt.y === chainStart.y) {
        setChainStart(null); // clicking the last corner again ends the line
        return;
      }
      if (chainStart) {
        const wall: Wall = {
          id: uid(),
          a: chainStart,
          b: pt,
          ...(wallMode === 'door' ? { door: true, open: false } : {}),
          ...(wallHeight !== null ? { height: wallHeight } : {}),
        };
        store.change((s) => ({ ...s, walls: [...(s.walls ?? []), wall] }));
      }
      setChainStart(pt);
      return;
    }

    if (tool === 'ruler') {
      const a = cellAt(g);
      if (measureMode === 'tokens') {
        const from = tokenAt(g);
        if (!from) {
          onRuler(null);
          return;
        }
        onRuler({ a, b: a, from: from.id });
        drag.current = { kind: 'ruler', a, from: from.id };
        return;
      }
      onRuler({ a, b: a });
      drag.current = { kind: 'ruler', a };
      return;
    }

    if (tool === 'light') {
      const c = cellAt(g);
      if (lightMode === 'paint') {
        const level: PaintLight = e.altKey ? 'clear' : paintLight;
        store.checkpoint();
        if (e.shiftKey) {
          drag.current = { kind: 'lightRect', a: c, level };
          setLightRect({ a: c, b: c });
        } else {
          drag.current = { kind: 'lightPaint', last: c, level };
          store.update((s) => paintLightCells(s, brushCells(c, lightBrush), level));
        }
        return;
      }
      // Place mode: grab a light that is there (drag to move it), or drop a new one of the chosen kind.
      const there = (scenario.lights ?? []).find((l) => l.x === c.x && l.y === c.y);
      store.checkpoint();
      if (there) {
        onSelect({ kind: 'light', id: there.id });
        drag.current = { kind: there.angle !== undefined ? 'lightAim' : 'lightMove', id: there.id };
        return;
      }
      const preset = presetById(lightPreset);
      const light: MapLight = { id: uid(), x: c.x, y: c.y, on: true, ...specFromPreset(lightPreset, 0), ...(preset ? { name: preset.label } : {}) };
      store.update((s) => ({ ...s, lights: [...(s.lights ?? []), light] }));
      onSelect({ kind: 'light', id: light.id });
      // A cone (bullseye lantern) is aimed by dragging.
      drag.current = { kind: light.angle !== undefined ? 'lightAim' : 'lightMove', id: light.id };
      return;
    }

    if (tool === 'elevation') {
      const c = cellAt(g);
      if (e.ctrlKey || e.metaKey) {
        onPickHeight(groundAt(scenario.elevation, c));
        return;
      }
      const ft = e.altKey ? 0 : elevHeight; // Alt paints flat ground
      store.checkpoint();
      if (e.shiftKey) {
        drag.current = { kind: 'elevRect', a: c, ft };
        setElevRect({ a: c, b: c, ft });
      } else {
        drag.current = { kind: 'elevPaint', last: c, ft };
        store.update((s) => paintElev(s, brushCells(c, elevBrush), ft));
      }
      return;
    }

    if (tool === 'fog') {
      const c = cellAt(g);
      const reveal = fogMode === 'reveal' !== e.altKey; // Alt flips the mode for one stroke
      store.checkpoint();
      if (e.shiftKey) {
        drag.current = { kind: 'fogRect', a: c, reveal };
        setFogRect({ a: c, b: c, reveal });
      } else {
        drag.current = { kind: 'fogPaint', last: c, reveal };
        store.update((s) => ({ ...s, fog: paintFog(s.fog ?? NO_FOG, brushCells(c, fogBrush), reveal) }));
      }
      return;
    }

    if (tool === 'template') {
      const tpl: Template = {
        id: uid(),
        ...draft,
        origin: snapHalf(g),
        angle: draft.kind === 'cube' ? 45 : 0,
      };
      setNewTpl(tpl);
      drag.current = { kind: 'tplNew', tpl };
      return;
    }

    // Select tool.
    const handle = handleAt(p);
    if (handle && selectedTemplate) {
      store.checkpoint();
      drag.current =
        handle === 'rotate'
          ? { kind: 'tplRotate', id: selectedTemplate.id }
          : { kind: 'tplMove', id: selectedTemplate.id, startG: g, origin: selectedTemplate.origin };
      return;
    }
    const tok = tokenAt(g);
    if (tok) {
      store.checkpoint();
      onSelect({ kind: 'token', id: tok.id });
      drag.current = { kind: 'token', id: tok.id, grab: { x: g.x - tok.x, y: g.y - tok.y } };
      return;
    }
    const door = doorAt(g);
    if (door) {
      store.change((s) => ({ ...s, walls: (s.walls ?? []).map((w) => (w.id === door.id ? { ...w, open: !w.open } : w)) }));
      return;
    }
    const tpl = templateAt(g);
    if (tpl) {
      store.checkpoint();
      onSelect({ kind: 'template', id: tpl.id });
      drag.current = { kind: 'tplMove', id: tpl.id, startG: g, origin: tpl.origin };
      return;
    }
    startPan(p);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    const d = drag.current;
    if (!d) {
      const g = toGrid(p);
      setHoverToken(tokenAt(g)?.id ?? null);
      if (tool === 'fog' || tool === 'elevation' || lightPainting) {
        const c = cellAt(g);
        setBrushAt((b) => (b && b.x === c.x && b.y === c.y ? b : c));
      }
      if (tool === 'walls') {
        const h = snapWallPoint(g, e.altKey);
        setWallHover((w) => (w && w.x === h.x && w.y === h.y ? w : h));
      }
      if (tool === 'select') {
        setHoverCursor(handleAt(p) || (doorAt(g) && !tokenAt(g)) ? 'pointer' : tokenAt(g) || templateAt(g) ? 'move' : null);
      }
      return;
    }
    if (hoverToken) setHoverToken(null);
    const g = toGrid(p);
    switch (d.kind) {
      case 'pan': {
        const dx = p.x - d.start.x;
        const dy = p.y - d.start.y;
        if (Math.hypot(dx, dy) > 3) d.moved = true;
        panTo({ ...d.view, x: d.view.x + dx, y: d.view.y + dy });
        break;
      }
      case 'token': {
        const x = Math.round(g.x - d.grab.x);
        const y = Math.round(g.y - d.grab.y);
        store.update((s) =>
          mapToken(s, d.id, (t) => {
            // Walls and closed doors stop the token unless the DM turned that off; low walls can be climbed or flown over.
            const zAt = s.elevation ? tokenZAt(s.elevation, t) : undefined;
            // Other creatures block or slow it (see creatureRule) unless the DM turned that off.
            const creatures = creatureRuleFor(s, t, zAt);
            const rule = combineSteps(s.blockMovement !== false ? stepRule(s.walls, t, s.elevation, zAt) : undefined, creatures);
            let moved = moveToken(t, x, y, s.diagonalLimit, rule, zAt, combineDifficult(difficultAt(difficult, t.size), creatures?.isDifficult));
            // It can't stop in another creature's space (unless the DM allows it): it stays on the last free square.
            if (creatures && !s.endInOccupied && moved !== t) moved = trimToEndable(moved, creatures.canEnd);
            // Flying creatures keep their absolute height over terrain.
            return zAt && moved !== t ? keepAbsoluteHeight(moved, zAt, s.elevation) : moved;
          }),
        );
        break;
      }
      case 'tplMove': {
        const origin = snapHalf({ x: d.origin.x + g.x - d.startG.x, y: d.origin.y + g.y - d.startG.y });
        store.update((s) => mapTemplate(s, d.id, (t) => ({ ...t, origin })));
        break;
      }
      case 'tplRotate':
        store.update((s) =>
          mapTemplate(s, d.id, (t) => ({ ...t, angle: angleFrom(t.origin, g, e.shiftKey) })),
        );
        break;
      case 'tplNew': {
        const o = d.tpl.origin;
        if (Math.hypot(g.x - o.x, g.y - o.y) > 0.3) {
          d.tpl = { ...d.tpl, angle: angleFrom(o, g, e.shiftKey) };
          setNewTpl(d.tpl);
        }
        break;
      }
      case 'ruler': {
        if (d.from) {
          const over = tokenAt(g);
          onRuler({ a: d.a, b: cellAt(g), from: d.from, ...(over && over.id !== d.from ? { to: over.id } : {}) });
        } else onRuler({ a: d.a, b: cellAt(g) });
        break;
      }
      case 'elevPaint': {
        const c = cellAt(g);
        if (c.x === d.last.x && c.y === d.last.y) break;
        const cells = brushStroke(stepPath(d.last, c), elevBrush);
        d.last = c;
        setBrushAt(c);
        store.update((s) => paintElev(s, cells, d.ft));
        break;
      }
      case 'lightPaint': {
        const c = cellAt(g);
        if (c.x === d.last.x && c.y === d.last.y) break;
        const cells = brushStroke(stepPath(d.last, c), lightBrush);
        d.last = c;
        setBrushAt(c);
        store.update((s) => paintLightCells(s, cells, d.level));
        break;
      }
      case 'lightRect':
        setLightRect({ a: d.a, b: cellAt(g) });
        break;
      case 'lightMove': {
        const c = cellAt(g);
        store.update((s) => {
          const l = (s.lights ?? []).find((x) => x.id === d.id);
          return !l || (l.x === c.x && l.y === c.y) ? s : mapLight(s, d.id, (x) => ({ ...x, x: c.x, y: c.y }));
        });
        break;
      }
      case 'lightAim':
        store.update((s) => {
          const l = (s.lights ?? []).find((x) => x.id === d.id);
          if (!l) return s;
          const dx = g.x - (l.x + 0.5);
          const dy = g.y - (l.y + 0.5);
          if (Math.hypot(dx, dy) < 0.6) return s;
          const angle = Math.round((((Math.atan2(dy, dx) * 180) / Math.PI) % 360 + 360) % 360 / 15) * 15 % 360;
          return angle === l.angle ? s : mapLight(s, d.id, (x) => ({ ...x, angle }));
        });
        break;
      case 'elevRect':
        setElevRect({ a: d.a, b: cellAt(g), ft: d.ft });
        break;
      case 'fogPaint': {
        const c = cellAt(g);
        if (c.x === d.last.x && c.y === d.last.y) break;
        // Fill in skipped squares so fast strokes leave no gaps.
        const cells = brushStroke(stepPath(d.last, c), fogBrush);
        d.last = c;
        setBrushAt(c);
        store.update((s) => {
          const fog = s.fog ?? NO_FOG;
          const next = paintFog(fog, cells, d.reveal);
          return next === fog ? s : { ...s, fog: next };
        });
        break;
      }
      case 'fogRect':
        setFogRect({ a: d.a, b: cellAt(g), reveal: d.reveal });
        break;
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'pan' && !d.moved && tool === 'select') onSelect(null);
    if (d.kind === 'fogRect' && fogRect) {
      const cells = cellsInRect(fogRect.a, fogRect.b);
      store.update((s) => ({ ...s, fog: paintFog(s.fog ?? NO_FOG, cells, d.reveal) }));
      setFogRect(null);
    }
    if (d.kind === 'lightRect' && lightRect) {
      const cells = cellsInRect(lightRect.a, lightRect.b);
      store.update((s) => paintLightCells(s, cells, d.level));
      setLightRect(null);
    }
    if (d.kind === 'lightPaint' || d.kind === 'lightRect' || d.kind === 'lightMove' || d.kind === 'lightAim') store.settle();
    if (d.kind === 'elevRect' && elevRect) {
      const cells = cellsInRect(elevRect.a, elevRect.b);
      store.update((s) => paintElev(s, cells, d.ft));
      setElevRect(null);
    }
    if (d.kind === 'token' || d.kind === 'tplMove' || d.kind === 'tplRotate' || d.kind === 'fogPaint' || d.kind === 'fogRect' || d.kind === 'elevPaint' || d.kind === 'elevRect') store.settle();
    if (d.kind === 'tplNew') {
      setNewTpl(null);
      onTemplateCreated(d.tpl);
    }
  };

  const cursor =
    tool === 'ruler' || tool === 'template' || tool === 'fog' || tool === 'walls' || tool === 'elevation' || tool === 'light'
      ? 'crosshair'
      : drag.current?.kind === 'pan'
        ? 'grabbing'
        : hoverCursor ?? 'grab';

  return (
    <canvas
      ref={canvasRef}
      style={{ cursor }}
      data-testid="combat-canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => {
        setHoverToken(null);
        setBrushAt(null);
        setWallHover(null);
      }}
      onDoubleClick={() => tool === 'walls' && setChainStart(null)}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
