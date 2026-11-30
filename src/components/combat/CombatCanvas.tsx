import { useEffect, useMemo, useRef, useState } from 'react';
import type { Cell, Point, Scenario, Template, TemplateKind, Token, View } from '../../types';
import { imageToScreen, screenToImage } from '../../lib/gridMath';
import { cellAt, gridToImage, imageToGrid, snapAngle, snapHalf } from '../../lib/snap';
import { cellsInTemplate, cubeSigns, handlePoint, templateDir } from '../../lib/templates';
import { gridDistanceFt, pathDistanceFt, stepPathLimited } from '../../lib/distance';
import { initials, moveToken, uid } from '../../lib/scenario';
import { getIcon } from '../../lib/tokenIcons';
import { describe as describeCondition, type ConditionView } from '../../lib/conditions';
import { contrastText, drawGrid, drawMap, drawTag, prepareCanvas } from '../../lib/draw';
import { useViewport } from '../../hooks/useViewport';
import type { ScenarioStore } from '../../hooks/useScenario';

export type Tool = 'select' | 'ruler' | 'template';
export type Selection = { kind: 'token'; id: string } | { kind: 'template'; id: string } | null;
export interface Ruler {
  a: Cell;
  b: Cell;
}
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
}

type Drag =
  | { kind: 'pan'; start: Point; view: View; moved: boolean }
  | { kind: 'token'; id: string; grab: Point }
  | { kind: 'tplMove'; id: string; startG: Point; origin: Point }
  | { kind: 'tplRotate'; id: string }
  | { kind: 'tplNew'; tpl: Template }
  | { kind: 'ruler'; a: Cell };

const HANDLE_R = 7;

const conditionPaths = new Map<string, Path2D>();
function cachedPath(d: string): Path2D {
  let p = conditionPaths.get(d);
  if (!p) {
    p = new Path2D(d);
    conditionPaths.set(d, p);
  }
  return p;
}

/** One round condition badge: colored disc with an icon, or with text (exhaustion level, custom initial). */
function drawBadge(ctx: CanvasRenderingContext2D, v: ConditionView | { label: string; color: string; text: string }, x: number, y: number, br: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, br, 0, Math.PI * 2);
  ctx.fillStyle = v.color;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#111';
  ctx.stroke();
  const fg = contrastText(v.color);
  if ('path' in v && v.path) {
    const s = br * 1.45;
    ctx.translate(x - s / 2, y - s / 2);
    ctx.scale(s / 512, s / 512);
    ctx.fillStyle = fg;
    ctx.fill(cachedPath(v.path));
  } else if (v.text) {
    ctx.fillStyle = fg;
    ctx.font = `800 ${br * (v.text.length > 1 ? 0.9 : 1.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(v.text, x, y + 0.5);
  }
  ctx.restore();
}

/** List of a token's conditions next to it, kept inside the canvas. */
function drawConditionPopup(ctx: CanvasRenderingContext2D, views: ConditionView[], cx: number, cy: number, r: number, w: number, h: number) {
  ctx.save();
  ctx.font = '600 12px system-ui, sans-serif';
  const rowH = 20;
  const pad = 8;
  const width = Math.max(...views.map((v) => ctx.measureText(v.label).width)) + pad * 2 + 22;
  const height = views.length * rowH + pad * 2 - 4;
  let x = cx + r + 12;
  if (x + width > w - 4) x = cx - r - 12 - width;
  const y = Math.min(Math.max(4, cy - r), h - height - 4);
  ctx.fillStyle = 'rgba(12, 14, 20, 0.92)';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 6);
  ctx.fill();
  ctx.stroke();
  views.forEach((v, i) => {
    const ry = y + pad + i * rowH + 6;
    drawBadge(ctx, v, x + pad + 7, ry, 8);
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(v.label, x + pad + 20, ry + 0.5);
  });
  ctx.restore();
}

const iconPaths = new Map<string, Path2D>();
function iconPath(id: string): Path2D | undefined {
  const icon = getIcon(id);
  if (!icon) return undefined;
  let p = iconPaths.get(id);
  if (!p) {
    p = new Path2D(icon.path);
    iconPaths.set(id, p);
  }
  return p;
}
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
  const { image, store, scenario, tool, selection, onSelect, draft, onTemplateCreated, ruler, onRuler, apiRef } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { view, setView, size, fit, zoomBy } = useViewport(canvasRef, image);
  const grid = scenario.grid;
  const [newTpl, setNewTpl] = useState<Template | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const [hoverToken, setHoverToken] = useState<string | null>(null);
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
    const ctx = prepareCanvas(canvasRef.current!, size.w, size.h);
    drawMap(ctx, image, view);
    drawGrid(ctx, image, view, grid);
    const cs = grid.cellSize * view.scale; // screen pixels per square
    const sel = selection;

    const drawTemplate = (t: Template, cells: Cell[], selected: boolean) => {
      ctx.save();
      ctx.fillStyle = t.color;
      ctx.globalAlpha = 0.28;
      for (const c of cells) {
        const p = toScreen(c);
        ctx.fillRect(p.x, p.y, cs, cs);
      }
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = t.color;
      ctx.lineWidth = selected ? 3 : 2;
      const o = toScreen(t.origin);
      const n = (t.sizeFt / 5) * cs;
      const d = templateDir(t);
      const px = -d.y;
      const py = d.x;
      ctx.beginPath();
      if (t.kind === 'circle') ctx.arc(o.x, o.y, n, 0, Math.PI * 2);
      else if (t.kind === 'cube') {
        const { sx, sy } = cubeSigns(t);
        ctx.rect(o.x, o.y, sx * n, sy * n);
      } else if (t.kind === 'cone') {
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(o.x + d.x * n + (px * n) / 2, o.y + d.y * n + (py * n) / 2);
        ctx.lineTo(o.x + d.x * n - (px * n) / 2, o.y + d.y * n - (py * n) / 2);
        ctx.closePath();
      } else {
        const w = cs / 2;
        ctx.moveTo(o.x + px * w, o.y + py * w);
        ctx.lineTo(o.x + px * w + d.x * n, o.y + py * w + d.y * n);
        ctx.lineTo(o.x - px * w + d.x * n, o.y - py * w + d.y * n);
        ctx.lineTo(o.x - px * w, o.y - py * w);
        ctx.closePath();
      }
      ctx.stroke();
      if (selected) {
        const h = toScreen(handlePoint(t));
        for (const [p, fill] of [[o, '#fff'], [h, t.color]] as const) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, HANDLE_R, 0, Math.PI * 2);
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#111';
          ctx.stroke();
        }
        drawTag(ctx, `${t.sizeFt} ft ${t.kind}`, o.x, o.y - HANDLE_R - 14);
      }
      ctx.restore();
    };

    for (const t of scenario.templates) {
      drawTemplate(t, tplCells.get(t.id) ?? [], sel?.kind === 'template' && sel.id === t.id);
    }
    if (newTpl) drawTemplate(newTpl, newTplCells, true);

    // Movement trails.
    for (const t of scenario.tokens) {
      if (t.trail.length < 2) continue;
      const half = t.size / 2;
      ctx.save();
      const s = toScreen({ x: t.start.x + half, y: t.start.y + half });
      ctx.globalAlpha = 0.55;
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, (t.size * cs) / 2 * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = Math.max(2, Math.min(5, cs * 0.08));
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      t.trail.forEach((c, i) => {
        const p = toScreen({ x: c.x + half, y: c.y + half });
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Tokens. Name and distance tags are drawn afterwards so neighbours never cover them.
    const tags: [string, number, number, string?][] = [];
    for (const t of scenario.tokens) {
      const c = toScreen({ x: t.x + t.size / 2, y: t.y + t.size / 2 });
      const r = ((t.size * cs) / 2) * 0.88;
      const selected = sel?.kind === 'token' && sel.id === t.id;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fillStyle = t.color;
      ctx.fill();
      ctx.shadowBlur = 0;
      const im = t.image ? imgCache.current.get(t.image) : undefined;
      if (im && im.complete && im.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(c.x, c.y, r * 0.9, 0, Math.PI * 2);
        ctx.clip();
        const k = Math.max((2 * r) / im.naturalWidth, (2 * r) / im.naturalHeight);
        ctx.drawImage(im, c.x - (im.naturalWidth * k) / 2, c.y - (im.naturalHeight * k) / 2, im.naturalWidth * k, im.naturalHeight * k);
        ctx.restore();
      } else if (t.icon && iconPath(t.icon)) {
        const side = r * 1.3;
        ctx.save();
        ctx.translate(c.x - side / 2, c.y - side / 2);
        ctx.scale(side / 512, side / 512);
        ctx.fillStyle = contrastText(t.color);
        ctx.fill(iconPath(t.icon)!);
        ctx.restore();
      } else {
        const text = t.label || initials(t.name);
        ctx.fillStyle = contrastText(t.color);
        ctx.font = `700 ${Math.max(8, Math.min(r * 0.8, 40))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, c.x, c.y + 1);
      }
      ctx.lineWidth = selected ? 3 : 2;
      ctx.strokeStyle = selected ? '#ffd84a' : 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.stroke();
      if (selected) {
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, r + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      if (t.label && (t.icon || t.image)) {
        const br = Math.max(8, Math.min(r * 0.38, 14));
        const bx = c.x - r * 0.72;
        const by = c.y - r * 0.72;
        ctx.save();
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = '#111';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = t.color;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${br * (t.label.length > 1 ? 0.95 : 1.25)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.label, bx, by + 0.5);
        ctx.restore();
      }
      // Condition badges run clockwise around the rim from the top; overflow collapses into "+N".
      const conds = t.conditions ?? [];
      const br = Math.max(7, Math.min(r * 0.3, 13));
      if (conds.length) {
        const step = (2 * br + 2) / r;
        const fit = Math.max(3, Math.floor((Math.PI * 0.85) / step) + 1);
        const shown = conds.length > fit ? conds.slice(0, fit - 1) : conds;
        shown.forEach((k, i) => {
          const a = -Math.PI / 2 + i * step;
          drawBadge(ctx, describeCondition(k), c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, br);
        });
        if (shown.length < conds.length) {
          const a = -Math.PI / 2 + shown.length * step;
          drawBadge(ctx, { label: '', color: '#1f2937', text: `+${conds.length - shown.length}` }, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, br);
        }
      }
      if (cs >= 18) tags.push([t.name, c.x, c.y + r + 12]);
      if (t.trail.length > 1) {
        tags.push([`${pathDistanceFt(t.trail, scenario.rulerRule)} ft`, c.x, c.y - r - (conds.length ? br + 12 : 12), '700 12px system-ui, sans-serif']);
      }
    }
    for (const [text, x, y, font] of tags) drawTag(ctx, text, x, y, font);

    // Ruler.
    if (ruler) {
      const half = 0.5;
      const route = [ruler.a, ...stepPathLimited(ruler.a, ruler.b, scenario.diagonalLimit)];
      ctx.save();
      ctx.fillStyle = '#ffd84a';
      ctx.globalAlpha = 0.22;
      for (const c of route) {
        const p = toScreen(c);
        ctx.fillRect(p.x, p.y, cs, cs);
      }
      ctx.globalAlpha = 1;
      const a = toScreen({ x: ruler.a.x + half, y: ruler.a.y + half });
      const b = toScreen({ x: ruler.b.x + half, y: ruler.b.y + half });
      ctx.strokeStyle = '#ffd84a';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      // Follow the walked route so an L-shaped detour is visible.
      ctx.beginPath();
      route.forEach((c, i) => {
        const p = toScreen({ x: c.x + half, y: c.y + half });
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      for (const p of [a, b]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd84a';
        ctx.fill();
      }
      ctx.restore();
      drawTag(ctx, `${gridDistanceFt(ruler.a, ruler.b, scenario.rulerRule, scenario.diagonalLimit)} ft`, b.x, b.y - 20, '700 14px system-ui, sans-serif');
    }

    // Condition names for the hovered token, or else the selected one.
    const popupId = hoverToken ?? (sel?.kind === 'token' ? sel.id : null);
    const pt = popupId ? scenario.tokens.find((t) => t.id === popupId) : undefined;
    if (pt?.conditions?.length) {
      const c = toScreen({ x: pt.x + pt.size / 2, y: pt.y + pt.size / 2 });
      drawConditionPopup(ctx, pt.conditions.map(describeCondition), c.x, c.y, ((pt.size * cs) / 2) * 0.88, size.w, size.h);
    }
  }, [image, view, grid, size, scenario, selection, tplCells, newTpl, newTplCells, ruler, imgTick, hoverToken]);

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
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'pan' && !d.moved && tool === 'select') onSelect(null);
    if (d.kind === 'token' || d.kind === 'tplMove' || d.kind === 'tplRotate') store.settle();
    if (d.kind === 'tplNew') {
      setNewTpl(null);
      onTemplateCreated(d.tpl);
    }
  };

  const cursor =
    tool === 'ruler' || tool === 'template'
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
      onPointerLeave={() => setHoverToken(null)}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
