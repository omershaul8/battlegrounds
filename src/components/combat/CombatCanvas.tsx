import { useEffect, useMemo, useRef, useState } from 'react';
import type { Camera, Cell, Point, Ruler, Scenario, Template, TemplateKind, Token, View } from '../../types';
import { screenToImage, imageToScreen } from '../../lib/gridMath';
import { cellAt, gridToImage, imageToGrid, snapAngle, snapHalf } from '../../lib/snap';
import { cellsInTemplate, handlePoint } from '../../lib/templates';
import { moveToken, uid } from '../../lib/scenario';
import { HANDLE_R, cameraForView, drawScene } from '../../lib/renderScene';
import { NO_FOG, brushCells, brushStroke, cellsInRect, paintFog } from '../../lib/fog';
import { stepPath } from '../../lib/distance';
import { useViewport } from '../../hooks/useViewport';
import type { ScenarioStore } from '../../hooks/useScenario';

export type Tool = 'select' | 'ruler' | 'template' | 'fog';
export type FogMode = 'reveal' | 'cover';
export type Selection = { kind: 'token'; id: string } | { kind: 'template'; id: string } | null;
export type { Ruler } from '../../types';
export interface TemplateDraft {
  kind: TemplateKind;
  sizeFt: number;
  color: string;
}
export interface CombatApi {
  fit: () => void;
  zoomBy: (f: number) => void;
  /** Square at the middle of the visible area. */
  centerCell: () => Cell;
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
  /** Reports what part of the map the DM is looking at. */
  onCamera?: (c: Camera) => void;
}

type Drag =
  | { kind: 'pan'; start: Point; view: View; moved: boolean }
  | { kind: 'token'; id: string; grab: Point }
  | { kind: 'tplMove'; id: string; startG: Point; origin: Point }
  | { kind: 'tplRotate'; id: string }
  | { kind: 'tplNew'; tpl: Template }
  | { kind: 'ruler'; a: Cell }
  | { kind: 'fogPaint'; last: Cell; reveal: boolean }
  | { kind: 'fogRect'; a: Cell; reveal: boolean };


const ANGLE_STEP = 15;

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
  const { image, store, scenario, tool, selection, onSelect, draft, onTemplateCreated, ruler, onRuler, apiRef, showFog, fogMode, fogBrush, onCamera } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { view, setView, size, fit, zoomBy } = useViewport(canvasRef, image);
  const grid = scenario.grid;
  const [newTpl, setNewTpl] = useState<Template | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const [hoverToken, setHoverToken] = useState<string | null>(null);
  const [fogRect, setFogRect] = useState<{ a: Cell; b: Cell; reveal: boolean } | null>(null);
  /** Square under the pointer while the fog tool is active, for the brush outline. */
  const [brushAt, setBrushAt] = useState<Cell | null>(null);
  const drag = useRef<Drag | null>(null);
  const imgCache = useRef(new Map<string, HTMLImageElement>());
  const [imgTick, setImgTick] = useState(0);

  const tplCells = useMemo(
    () => new Map(scenario.templates.map((t) => [t.id, cellsInTemplate(t)])),
    [scenario.templates],
  );
  const newTplCells = useMemo(() => (newTpl ? cellsInTemplate(newTpl) : []), [newTpl]);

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
    drawScene(canvas, { ...scenario, ruler }, {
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
    if (tool === 'fog' && brushAt && !fogRect) {
      // Outline of the squares the brush will paint.
      const ctx = canvas.getContext('2d')!;
      const cs = grid.cellSize * view.scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(view.x, view.y, image.naturalWidth * view.scale, image.naturalHeight * view.scale);
      ctx.clip();
      ctx.fillStyle = fogMode === 'reveal' ? 'rgba(255, 216, 74, 0.16)' : 'rgba(8, 10, 16, 0.35)';
      ctx.strokeStyle = '#ffd84a';
      ctx.lineWidth = 1.5;
      for (const c of brushCells(brushAt, fogBrush)) {
        const p = toScreen(c);
        ctx.fillRect(p.x, p.y, cs, cs);
      }
      const r = (fogBrush / 2) * cs;
      const center = toScreen({ x: brushAt.x + 0.5, y: brushAt.y + 0.5 });
      ctx.beginPath();
      if (fogBrush <= 1) ctx.rect(center.x - cs / 2, center.y - cs / 2, cs, cs);
      else ctx.arc(center.x, center.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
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
  }, [image, view, grid, size, scenario, selection, tplCells, newTpl, newTplCells, ruler, imgTick, hoverToken, showFog, fogRect, brushAt, fogBrush, fogMode, tool]);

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

    if (e.button !== 0) return startPan(p);

    if (tool === 'ruler') {
      const a = cellAt(g);
      onRuler({ a, b: a });
      drag.current = { kind: 'ruler', a };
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
        kind: draft.kind,
        sizeFt: draft.sizeFt,
        color: draft.color,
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
      if (tool === 'fog') {
        const c = cellAt(g);
        setBrushAt((b) => (b && b.x === c.x && b.y === c.y ? b : c));
      }
      if (tool === 'select') setHoverCursor(handleAt(p) ? 'pointer' : tokenAt(g) || templateAt(g) ? 'move' : null);
      return;
    }
    if (hoverToken) setHoverToken(null);
    const g = toGrid(p);
    switch (d.kind) {
      case 'pan': {
        const dx = p.x - d.start.x;
        const dy = p.y - d.start.y;
        if (Math.hypot(dx, dy) > 3) d.moved = true;
        setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy });
        break;
      }
      case 'token': {
        const x = Math.round(g.x - d.grab.x);
        const y = Math.round(g.y - d.grab.y);
        store.update((s) => mapToken(s, d.id, (t) => moveToken(t, x, y, s.diagonalLimit)));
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
      case 'ruler':
        onRuler({ a: d.a, b: cellAt(g) });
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
    if (d.kind === 'token' || d.kind === 'tplMove' || d.kind === 'tplRotate' || d.kind === 'fogPaint' || d.kind === 'fogRect') store.settle();
    if (d.kind === 'tplNew') {
      setNewTpl(null);
      onTemplateCreated(d.tpl);
    }
  };

  const cursor =
    tool === 'ruler' || tool === 'template' || tool === 'fog'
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
      }}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
