import type { Cell, Camera, FogState, GridConfig, LightLevel, LightSpec, MapLight, Point, Ruler, RulerRule, Template, Token, View, Wall } from '../types';
import { imageToScreen } from './gridMath';
import { gridToImage } from './snap';
import { cubeSigns, handlePoint, templateDir } from './templates';
import { gridDistanceFt, pathDistanceFt, stepPathLimited } from './distance';
import { areaLines, areaShortLine, hasEffects } from './areaEffects';
import { elevationRegions, heightEdges, tokenZ, type ElevationRegion, type HeightEdge } from './elevation';
import { initials } from './scenario';
import { areaTemplate, type ShownMeasure } from './measures';
import { getIcon } from './tokenIcons';
import { describe as describeCondition, type ConditionView } from './conditions';
import { contrastText, drawGrid, drawMap, drawTag, prepareCanvas } from './draw';
import { fitView } from './gridMath';
import { cellKey, mapCellBounds } from './fog';

/** What to draw. The DM builds this from the scenario; the players screen receives it. */
export interface SceneData {
  grid: GridConfig;
  tokens: Token[];
  templates: Template[];
  rulerRule: RulerRule;
  diagonalLimit: number | null;
  fog?: FogState;
  ruler: Ruler | null;
  /** Players' measurements (shown to everyone, or a player's own): drawn in their colour, with their name. */
  measures?: ShownMeasure[];
  /** Only present on the DM screen. */
  walls?: Wall[];
  /** Creature whose turn it is (initiative), drawn with a gold double ring. */
  activeToken?: string | null;
  /** Ground heights in feet per square. */
  elevation?: Record<string, number>;
  /** Draw the elevation tint and labels (token heights are always shown). */
  showElevation?: boolean;
  climbCost?: boolean;
  /** Token height badges: absolute height, or height above the ground under them. Absent = absolute. */
  elevationMode?: 'absolute' | 'relative';
  /** Squares seen only in dim light (players screen): drawn with a light veil. */
  dimCells?: string[];
  /** Light level of each square (DM screen overlay); null/absent = daylight. */
  lightLevels?: Map<string, LightLevel> | null;
  /** Light sources placed on the map (DM screen). */
  lights?: MapLight[];
  /** Movement range of the creature whose turn it is: squares it can still reach and feet it has left. */
  reach?: MovementReach | null;
  /** Remote player's screen: their own token's range when it isn't their turn (drawn fainter). */
  ownReach?: MovementReach | null;
}

export interface MovementReach {
  tokenId: string;
  /** Squares ("x,y") its footprint can cover by moving. */
  cells: string[];
  movedFt: number;
  speedFt: number;
  /** DM-only: the squares when only creatures the players can see count as obstacles (stripped before sending). */
  playerCells?: string[];
  /** Drawn fainter: a remote player's own range while it isn't their turn (what they can do on their next turn). */
  faint?: boolean;
}

export type SceneSelection = { kind: 'token'; id: string } | { kind: 'template'; id: string } | { kind: 'light'; id: string } | null;

export interface RenderOptions {
  image: HTMLImageElement;
  view: View;
  size: { w: number; h: number };
  /** 'dm' shows hidden things faded and fog see-through; 'players' draws fog solid. */
  audience: 'dm' | 'players';
  /** Fog and hidden marks only matter when someone else is watching (split or remote mode). */
  showFog: boolean;
  tplCells: Map<string, Cell[]>;
  images: Map<string, HTMLImageElement>;
  selection?: SceneSelection;
  draft?: Template | null;
  draftCells?: Cell[];
  hoverToken?: string | null;
}

export const HANDLE_R = 7;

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

/** A small "hidden from players" mark: an eye with a slash. */
function drawHiddenMark(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#111';
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = Math.max(1.2, r * 0.14);
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.62, r * 0.36, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - r * 0.6, y + r * 0.6);
  ctx.lineTo(x + r * 0.6, y - r * 0.6);
  ctx.stroke();
  ctx.restore();
}

/**
 * Token height pill, "↑30 ft", with its right end at x (so it sits on the token's lower-left rim, clear of the
 * name tag below). Sky blue when the creature itself is off the ground (flying).
 */
function drawHeightBadge(ctx: CanvasRenderingContext2D, z: number, flying: boolean, right: number, y: number, h: number) {
  const text = `${z > 0 ? '↑' : '↓'}${Math.abs(z)} ft`;
  ctx.save();
  ctx.font = `800 ${h}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + h * 0.9;
  const x = right - w / 2;
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h * 0.8, w, h * 1.6, h * 0.8);
  ctx.fillStyle = flying ? '#7dd3fc' : '#111';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = flying ? '#0c4a6e' : '#fbbf24';
  ctx.stroke();
  ctx.fillStyle = flying ? '#0c2236' : '#fde68a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

/** A small multi-line box (area effects), kept inside the canvas. First line bold. */
function drawLabelBox(ctx: CanvasRenderingContext2D, lines: string[], x: number, y: number, color: string, faded: boolean, size: { w: number; h: number }) {
  ctx.save();
  const lineH = 16;
  const pad = 6;
  const widths = lines.map((l, i) => {
    ctx.font = `${i === 0 ? 700 : 600} 12px system-ui, sans-serif`;
    return ctx.measureText(l).width;
  });
  const w = Math.max(...widths) + pad * 2;
  const h = lines.length * lineH + pad * 2 - 2;
  const bx = Math.min(Math.max(4, x), size.w - w - 4);
  const by = Math.min(Math.max(4, y), size.h - h - 4);
  if (faded) ctx.globalAlpha = 0.6;
  ctx.fillStyle = 'rgba(12, 14, 20, 0.88)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.font = `${i === 0 ? 700 : 600} 12px system-ui, sans-serif`;
    ctx.fillText(l, bx + pad, by + pad + i * lineH + lineH / 2 - 1);
  });
  ctx.restore();
}

/** Fog over every unrevealed square of the map. Solid for players, see-through for the DM. */
function drawFog(ctx: CanvasRenderingContext2D, fog: FogState, o: RenderOptions, grid: GridConfig, toScreen: (p: Point) => Point, cs: number, dimCells?: string[]) {
  const { image, view } = o;
  const revealed = new Set(fog.revealed);
  const b = mapCellBounds(image.naturalWidth, image.naturalHeight, grid);
  const players = o.audience === 'players';
  const mx = view.x;
  const my = view.y;
  const mw = image.naturalWidth * view.scale;
  const mh = image.naturalHeight * view.scale;
  ctx.save();
  ctx.fillStyle = players ? '#0b0c10' : 'rgba(8, 10, 16, 0.55)';
  if (players) {
    // Nothing outside the map is revealed either (spell areas can reach past its edge).
    const { w, h } = o.size;
    // Each band overlaps the map by a pixel so no seam shows at fractional edges.
    ctx.fillRect(0, 0, w, Math.max(0, my + 1));
    ctx.fillRect(0, my + mh - 1, w, Math.max(0, h - my - mh + 1));
    ctx.fillRect(0, my, Math.max(0, mx + 1), mh);
    ctx.fillRect(mx + mw - 1, my, Math.max(0, w - mx - mw + 1), mh);
  } else {
    // The DM sees the map through the fog; keep the tint on the map itself.
    ctx.beginPath();
    ctx.rect(mx, my, mw, mh);
    ctx.clip();
  }
  // Three states with token vision: seen now (clear), explored earlier (veiled), never seen (dark).
  const explored = new Set(fog.vision ? fog.explored ?? [] : []);
  const unknown = new Path2D();
  const veiled = new Path2D();
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = b.x0; x <= b.x1; x++) {
      const k = cellKey({ x, y });
      if (revealed.has(k)) continue;
      const p = toScreen({ x, y });
      // Overlap by half a pixel so no seams show between fogged squares.
      (explored.has(k) ? veiled : unknown).rect(p.x - 0.5, p.y - 0.5, cs + 1, cs + 1);
    }
  }
  ctx.fill(unknown);
  ctx.fillStyle = players ? 'rgba(11, 12, 16, 0.65)' : 'rgba(8, 10, 16, 0.28)';
  ctx.fill(veiled);
  // Seen, but only in dim light: a lighter veil than the explored one.
  if (players && dimCells?.length) {
    const dim = new Path2D();
    for (const k of dimCells) {
      if (!revealed.has(k)) continue;
      const [x, y] = k.split(',').map(Number);
      const p = toScreen({ x, y });
      dim.rect(p.x - 0.5, p.y - 0.5, cs + 1, cs + 1);
    }
    ctx.fillStyle = 'rgba(14, 18, 34, 0.42)';
    ctx.fill(dim);
  }
  ctx.restore();
}

/** DM screen: how lit each square is (dark and dim tinted, magical darkness near black), and light markers. */
function drawLighting(ctx: CanvasRenderingContext2D, levels: Map<string, LightLevel>, toScreen: (p: Point) => Point, cs: number) {
  const paths: Record<'dim' | 'dark' | 'magic', Path2D> = { dim: new Path2D(), dark: new Path2D(), magic: new Path2D() };
  for (const [k, l] of levels) {
    if (l === 'bright') continue;
    const [x, y] = k.split(',').map(Number);
    const p = toScreen({ x, y });
    paths[l].rect(p.x - 0.25, p.y - 0.25, cs + 0.5, cs + 0.5);
  }
  ctx.save();
  ctx.fillStyle = 'rgba(10, 16, 44, 0.22)';
  ctx.fill(paths.dim);
  ctx.fillStyle = 'rgba(6, 10, 30, 0.5)';
  ctx.fill(paths.dark);
  ctx.fillStyle = 'rgba(12, 4, 24, 0.78)';
  ctx.fill(paths.magic);
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.55)';
  ctx.lineWidth = 1;
  ctx.stroke(paths.magic);
  ctx.restore();
}

/** Warm glow of a light on the players screen: strong over its bright radius, fading through its dim radius. */
function drawGlow(ctx: CanvasRenderingContext2D, at: Point, l: LightSpec, toScreen: (p: Point) => Point, cs: number) {
  const reach = l.bright + l.dim;
  if (!reach) return;
  const c = toScreen(at);
  const r = (reach / 5) * cs;
  const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
  const b = l.bright / reach;
  g.addColorStop(0, 'rgba(255, 196, 92, 0.26)');
  g.addColorStop(Math.max(0.01, b), 'rgba(255, 186, 80, 0.16)');
  g.addColorStop(1, 'rgba(255, 170, 60, 0)');
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  if (l.preset === 'bullseye-lantern' && l.angle !== undefined) {
    const a = (l.angle * Math.PI) / 180;
    const half = Math.atan(0.5);
    ctx.moveTo(c.x, c.y);
    ctx.arc(c.x, c.y, r, a - half, a + half);
    ctx.closePath();
  } else ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A light source on the map: a small sun (grey when off), with its bright and dim rings when selected. */
function drawLightMarker(ctx: CanvasRenderingContext2D, l: MapLight, toScreen: (p: Point) => Point, cs: number, selected: boolean) {
  const c = toScreen({ x: l.x + 0.5, y: l.y + 0.5 });
  const r = Math.max(6, Math.min(cs * 0.18, 11));
  ctx.save();
  if (selected) {
    const cone = l.angle !== undefined && l.preset === 'bullseye-lantern';
    for (const [ft, dash, color] of [[l.bright, [], 'rgba(255, 214, 102, 0.95)'], [l.bright + l.dim, [6, 5], 'rgba(255, 214, 102, 0.6)']] as const) {
      if (!ft) continue;
      const rr = (ft / 5) * cs;
      ctx.beginPath();
      if (cone) {
        const a = (l.angle! * Math.PI) / 180;
        const half = Math.atan(0.5);
        ctx.moveTo(c.x, c.y);
        ctx.arc(c.x, c.y, rr, a - half, a + half);
        ctx.closePath();
      } else ctx.arc(c.x, c.y, rr, 0, Math.PI * 2);
      ctx.setLineDash(dash as unknown as number[]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  const on = l.on;
  ctx.strokeStyle = on ? '#ffd666' : '#9ca3af';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(c.x + Math.cos(a) * r * 1.25, c.y + Math.sin(a) * r * 1.25);
    ctx.lineTo(c.x + Math.cos(a) * r * 1.75, c.y + Math.sin(a) * r * 1.75);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  ctx.fillStyle = on ? '#ffd666' : '#4b5563';
  ctx.fill();
  ctx.lineWidth = selected ? 3 : 1.5;
  ctx.strokeStyle = selected ? '#fff' : '#111';
  ctx.stroke();
  ctx.restore();
}

/** Walls and doors, for the DM only. */
function drawWalls(ctx: CanvasRenderingContext2D, walls: Wall[], toScreen: (p: Point) => Point, cs: number) {
  const width = Math.max(3, Math.min(7, cs * 0.09));
  ctx.save();
  ctx.lineCap = 'round';
  for (const w of walls) {
    const a = toScreen(w.a);
    const b = toScreen(w.b);
    if (w.door) {
      // Doors: amber; solid with a hinge mark when closed, dashed when open.
      ctx.strokeStyle = '#111';
      ctx.lineWidth = width + 3;
      ctx.setLineDash(w.open ? [width * 1.6, width * 1.4] : []);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.setLineDash([]);
      if (!w.open) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        ctx.fillStyle = '#111';
        ctx.beginPath();
        ctx.arc(mx, my, width * 0.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(mx, my, width * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const low = typeof w.height === 'number';
      const lw = low ? Math.max(2, width * 0.6) : width;
      ctx.strokeStyle = '#111';
      ctx.lineWidth = lw + 3;
      ctx.setLineDash(low ? [lw * 2.2, lw * 1.2] : []);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.strokeStyle = low ? '#f0abfc' : '#e879f9';
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
  // Height tags on low walls and doors, drawn last so lines don't cover them.
  for (const w of walls) {
    if (typeof w.height !== 'number' || cs < 14) continue;
    const a = toScreen(w.a);
    const b = toScreen(w.b);
    drawTag(ctx, `${w.height} ft`, (a.x + b.x) / 2, (a.y + b.y) / 2 - (w.door ? 14 : 0), '700 11px system-ui, sans-serif');
  }
}

/** Tint for a ground height: warm and stronger the higher, cool for pits. */
export function elevationColor(ft: number): string {
  if (ft < 0) {
    const k = Math.min(1, -ft / 30);
    return `hsla(212, 85%, ${55 - k * 15}%, ${0.22 + k * 0.2})`;
  }
  const k = Math.min(1, ft / 40);
  return `hsla(${48 - k * 48}, 95%, ${55 - k * 10}%, ${0.2 + k * 0.22})`;
}

const regionCache = new WeakMap<Record<string, number>, { regions: ElevationRegion[]; edges: HeightEdge[] }>();
function regionsFor(elev: Record<string, number>) {
  let r = regionCache.get(elev);
  if (!r) {
    r = { regions: elevationRegions(elev), edges: heightEdges(elev) };
    regionCache.set(elev, r);
  }
  return r;
}

/** Painted ground heights: a tint per height, outlines where the height changes, one label per region. */
function drawElevation(ctx: CanvasRenderingContext2D, elev: Record<string, number>, toScreen: (p: Point) => Point, cs: number) {
  const { regions, edges } = regionsFor(elev);
  ctx.save();
  const byHeight = new Map<number, Path2D>();
  for (const [k, ft] of Object.entries(elev)) {
    const [x, y] = k.split(',').map(Number);
    let path = byHeight.get(ft);
    if (!path) byHeight.set(ft, (path = new Path2D()));
    const p = toScreen({ x, y });
    path.rect(p.x - 0.25, p.y - 0.25, cs + 0.5, cs + 0.5);
  }
  for (const [ft, path] of byHeight) {
    ctx.fillStyle = elevationColor(ft);
    ctx.fill(path);
  }
  ctx.lineCap = 'round';
  const outline = new Path2D();
  for (const e of edges) {
    const a = toScreen(e.a);
    const b = toScreen(e.b);
    outline.moveTo(a.x, a.y);
    outline.lineTo(b.x, b.y);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.lineWidth = Math.max(2, Math.min(4, cs * 0.06)) + 2;
  ctx.stroke(outline);
  ctx.strokeStyle = 'rgba(255, 236, 190, 0.95)';
  ctx.lineWidth = Math.max(1.5, Math.min(3, cs * 0.045));
  ctx.stroke(outline);
  ctx.restore();
  if (cs < 12) return;
  for (const r of regions) {
    const p = toScreen({ x: r.label.x + 0.5, y: r.label.y + 0.25 });
    drawTag(ctx, `${r.ft > 0 ? '' : '−'}${Math.abs(r.ft)} ft`, p.x, p.y, '700 11px system-ui, sans-serif');
  }
}

/** Screen view that shows `camera` inside a viewport of size w×h (letterboxed). */
export function viewForCamera(camera: Camera | null, image: HTMLImageElement, w: number, h: number): View {
  if (!camera) return fitView(image.naturalWidth, image.naturalHeight, w, h);
  const scale = Math.min(w / camera.w, h / camera.h);
  return { scale, x: w / 2 - camera.cx * scale, y: h / 2 - camera.cy * scale };
}

/** The part of the map a viewport shows, in image pixels. */
export function cameraForView(view: View, w: number, h: number): Camera {
  return { cx: (w / 2 - view.x) / view.scale, cy: (h / 2 - view.y) / view.scale, w: w / view.scale, h: h / view.scale };
}

export function drawScene(canvas: HTMLCanvasElement, scene: SceneData, opt: RenderOptions): void {
  const { image, view } = opt;
  const ctx = prepareCanvas(canvas, opt.size.w, opt.size.h);
  const grid = scene.grid;
  const toScreen = (gp: Point) => imageToScreen(gridToImage(gp, grid), view);
  drawMap(ctx, image, view);
  drawGrid(ctx, image, view, grid);
  const cs = grid.cellSize * view.scale; // screen pixels per square
  const sel = opt.selection ?? null;

  const markHidden = opt.audience === 'dm' && opt.showFog;
  if (scene.elevation && scene.showElevation !== false) drawElevation(ctx, scene.elevation, toScreen, cs);

  const drawTemplate = (t: Template, cells: Cell[], selected: boolean) => {
    const hidden = markHidden && !!t.hidden;
    ctx.save();
    ctx.fillStyle = t.color;
    ctx.globalAlpha = hidden ? 0.14 : 0.28;
    for (const c of cells) {
      const p = toScreen(c);
      ctx.fillRect(p.x, p.y, cs, cs);
    }
    if (t.movement?.kind === 'difficult' && cells.length) {
      // Difficult terrain: diagonal hatching over the covered squares.
      ctx.save();
      const clip = new Path2D();
      for (const c of cells) {
        const p = toScreen(c);
        clip.rect(p.x, p.y, cs, cs);
      }
      ctx.clip(clip);
      const xs = cells.map((c) => c.x);
      const ys = cells.map((c) => c.y);
      const a = toScreen({ x: Math.min(...xs), y: Math.min(...ys) });
      const b = toScreen({ x: Math.max(...xs) + 1, y: Math.max(...ys) + 1 });
      const gap = Math.max(6, cs / 4);
      ctx.strokeStyle = t.color;
      ctx.globalAlpha = hidden ? 0.3 : 0.65;
      ctx.lineWidth = Math.max(1, cs / 30);
      ctx.beginPath();
      for (let k = a.x - (b.y - a.y); k < b.x; k += gap) {
        ctx.moveTo(k, b.y);
        ctx.lineTo(k + (b.y - a.y), a.y);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = hidden ? 0.7 : 0.95;
    ctx.strokeStyle = t.color;
    ctx.lineWidth = selected ? 3 : 2;
    if (hidden) ctx.setLineDash([6, 5]);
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
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    if (hidden) drawHiddenMark(ctx, o.x + 14, o.y + 14, 9);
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

  for (const t of scene.templates) {
    drawTemplate(t, opt.tplCells.get(t.id) ?? [], sel?.kind === 'template' && sel.id === t.id);
  }
  if (opt.draft) drawTemplate(opt.draft, opt.draftCells ?? [], true);

  // Movement range of the creature whose turn it is: a green wash with an outline, under trails and tokens.
  // A remote player's own range off-turn is drawn the same way, fainter.
  const drawReach = (r: MovementReach) => {
    const set = new Set(r.cells);
    const fill = new Path2D();
    const edge = new Path2D();
    for (const k of set) {
      const [x, y] = k.split(',').map(Number);
      const p = toScreen({ x, y });
      fill.rect(p.x, p.y, cs, cs);
      const side = (nx: number, ny: number, a: Point, b: Point) => {
        if (set.has(`${x + nx},${y + ny}`)) return;
        const pa = toScreen(a);
        const pb = toScreen(b);
        edge.moveTo(pa.x, pa.y);
        edge.lineTo(pb.x, pb.y);
      };
      side(1, 0, { x: x + 1, y }, { x: x + 1, y: y + 1 });
      side(-1, 0, { x, y }, { x, y: y + 1 });
      side(0, 1, { x, y: y + 1 }, { x: x + 1, y: y + 1 });
      side(0, -1, { x, y }, { x: x + 1, y });
    }
    ctx.save();
    ctx.fillStyle = r.faint ? 'rgba(74, 222, 128, 0.07)' : 'rgba(74, 222, 128, 0.16)';
    ctx.fill(fill);
    ctx.strokeStyle = r.faint ? 'rgba(74, 222, 128, 0.45)' : 'rgba(74, 222, 128, 0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash(r.faint ? [3, 5] : [6, 4]);
    ctx.stroke(edge);
    ctx.restore();
  };
  if (scene.ownReach?.cells.length && scene.ownReach.tokenId !== scene.reach?.tokenId) drawReach(scene.ownReach);
  if (scene.reach?.cells.length) drawReach(scene.reach);

  // Movement trails.
  for (const t of scene.tokens) {
    if (t.trail.length < 2) continue;
    const half = t.size / 2;
    ctx.save();
    if (markHidden && t.hidden) ctx.globalAlpha = 0.4;
    const s = toScreen({ x: t.start.x + half, y: t.start.y + half });
    ctx.globalAlpha *= 0.55;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = t.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s.x, s.y, (t.size * cs) / 2 * 0.85, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = markHidden && t.hidden ? 0.4 : 0.9;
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

  // Fog goes over the map, areas and trails but under tokens, so the DM can still see and move them.
  // Players screen: the glow of carried lights, and of placed lights a party member has stood in. Under the fog,
  // so it shows only where players can see.
  if (opt.audience === 'players') {
    for (const l of scene.lights ?? []) if (l.on && l.entered) drawGlow(ctx, { x: l.x + 0.5, y: l.y + 0.5 }, l, toScreen, cs);
    for (const t of scene.tokens) if (t.light) drawGlow(ctx, { x: t.x + t.size / 2, y: t.y + t.size / 2 }, t.light, toScreen, cs);
  }
  // Light (DM screen): tint under the fog, so fogged squares still show how dark they are.
  if (opt.audience === 'dm' && scene.lightLevels) drawLighting(ctx, scene.lightLevels, toScreen, cs);
  if (opt.showFog && scene.fog?.enabled) drawFog(ctx, scene.fog, opt, grid, toScreen, cs, scene.dimCells);
  // Light sources over the fog: players see a burning light from afar (playerView decides which they get).
  for (const l of scene.lights ?? []) drawLightMarker(ctx, l, toScreen, cs, sel?.kind === 'light' && sel.id === l.id);
  if (opt.audience === 'dm' && scene.walls?.length) drawWalls(ctx, scene.walls, toScreen, cs);

  // Players' planned spell areas and range rings, in their colour: over the fog (a spell can be aimed into the
  // unknown), under the tokens.
  for (const m of scene.measures ?? []) {
    if ('area' in m.measure) {
      const t = areaTemplate(m.measure.area, m.color);
      drawTemplate(t, (m.cells ?? []).map((k) => {
        const [x, y] = k.split(',').map(Number);
        return { x, y };
      }), false);
    } else if ('range' in m.measure && m.cells?.length) {
      const set = new Set(m.cells);
      const fill = new Path2D();
      const edge = new Path2D();
      for (const k of set) {
        const [x, y] = k.split(',').map(Number);
        const p = toScreen({ x, y });
        fill.rect(p.x, p.y, cs, cs);
        const side = (nx: number, ny: number, a: Point, b: Point) => {
          if (set.has(`${x + nx},${y + ny}`)) return;
          const pa = toScreen(a);
          const pb = toScreen(b);
          edge.moveTo(pa.x, pa.y);
          edge.lineTo(pb.x, pb.y);
        };
        side(1, 0, { x: x + 1, y }, { x: x + 1, y: y + 1 });
        side(-1, 0, { x, y }, { x, y: y + 1 });
        side(0, 1, { x, y: y + 1 }, { x: x + 1, y: y + 1 });
        side(0, -1, { x, y }, { x: x + 1, y });
      }
      ctx.save();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = m.color;
      ctx.fill(fill);
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 4]);
      ctx.stroke(edge);
      ctx.restore();
    }
  }

  // Tokens. Name and distance tags are drawn afterwards so neighbours never cover them.
  const tags: [string, number, number, string?][] = [];
  for (const t of scene.tokens) {
    const c = toScreen({ x: t.x + t.size / 2, y: t.y + t.size / 2 });
    const r = ((t.size * cs) / 2) * 0.88;
    const selected = sel?.kind === 'token' && sel.id === t.id;
    const hidden = markHidden && !!t.hidden;
    if (scene.activeToken === t.id) {
      // Whose turn it is: a glowing double ring just outside the token.
      ctx.save();
      ctx.strokeStyle = '#ffd84a';
      ctx.shadowColor = 'rgba(255, 216, 74, 0.8)';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 3;
      for (const extra of [8, 13]) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, r + extra, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save();
    if (hidden) ctx.globalAlpha = 0.45;
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.fillStyle = t.color;
    ctx.fill();
    ctx.shadowBlur = 0;
    const im = t.image ? opt.images.get(t.image) : undefined;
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
    if (hidden) drawHiddenMark(ctx, c.x + r * 0.72, c.y + r * 0.72, Math.max(8, Math.min(r * 0.34, 12)));
    const z = scene.elevationMode === 'relative' ? t.elevation ?? 0 : tokenZ(scene.elevation, t);
    if (z !== 0) drawHeightBadge(ctx, z, !!t.elevation, c.x - r * 0.2, c.y + r * 0.6, Math.max(11, Math.min(r * 0.42, 18)));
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
    const tagY = c.y - r - (conds.length ? br + 12 : 12);
    if (scene.reach && scene.reach.tokenId === t.id) {
      // Whose turn it is, with a speed: feet moved out of feet available.
      tags.push([`${scene.reach.movedFt} / ${scene.reach.speedFt} ft`, c.x, tagY, '700 12px system-ui, sans-serif']);
    } else if (t.trail.length > 1) {
      tags.push([`${pathDistanceFt(t.trail, scene.rulerRule, { climbing: scene.climbCost !== false, climbFree: t.climbSpeed })} ft`, c.x, tagY, '700 12px system-ui, sans-serif']);
    }
  }
  for (const [text, x, y, font] of tags) drawTag(ctx, text, x, y, font);

  // Area effects: a label on each area listing its active effects and their time left.
  const labelled = [...scene.templates, ...(opt.draft ? [opt.draft] : [])];
  // Players don't see labels of areas whose origin is still under fog.
  const seen = opt.audience === 'players' && scene.fog?.enabled ? new Set(scene.fog.revealed) : null;
  for (const t of labelled) {
    if (!hasEffects(t) && !t.name?.trim()) continue;
    if (seen && !seen.has(cellKey({ x: Math.floor(t.origin.x), y: Math.floor(t.origin.y) }))) continue;
    const lines = cs >= 22 ? areaLines(t) : [areaShortLine(t)];
    if (!lines.length) continue;
    const o = toScreen(t.origin);
    drawLabelBox(ctx, lines, o.x + 10, o.y + 10, t.color, markHidden && !!t.hidden, opt.size);
  }

  // Ruler.
  const ruler = scene.ruler;
  if (ruler && (ruler.from || ruler.to)) {
    // Token to token: a straight line between the two creatures (or to the pointer while dragging).
    const center = (id: string | undefined, c: Cell) => {
      const t = id ? scene.tokens.find((x) => x.id === id) : undefined;
      return toScreen(t ? { x: t.x + t.size / 2, y: t.y + t.size / 2 } : { x: c.x + 0.5, y: c.y + 0.5 });
    };
    drawTokenLine(ctx, center(ruler.from, ruler.a), center(ruler.to, ruler.b), '#7dd3fc', [ruler.label, ruler.cover].filter(Boolean).join(' · '));
  } else if (ruler) {
    drawSquareRuler(ctx, ruler, '#ffd84a', ruler.label ?? `${gridDistanceFt(ruler.a, ruler.b, scene.rulerRule, scene.diagonalLimit)} ft`, scene.diagonalLimit, cs, toScreen);
  }
  // Players' measurements on top: area and range labels, then rulers (squares, or token to token), in their colour.
  for (const m of scene.measures ?? []) {
    if ('area' in m.measure) {
      const o = toScreen(m.measure.area.origin);
      drawTag(ctx, `${m.by} · ${m.label}`, o.x, o.y - 16, '700 13px system-ui, sans-serif');
      continue;
    }
    if ('range' in m.measure) {
      // Above the ring's top row, kept on screen.
      let top = Infinity;
      let x0 = Infinity;
      let x1 = -Infinity;
      for (const k of m.cells ?? []) {
        const [x, y] = k.split(',').map(Number);
        if (y < top) {
          top = y;
          x0 = x;
          x1 = x;
        } else if (y === top) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
        }
      }
      if (top !== Infinity) {
        const p = toScreen({ x: (x0 + x1 + 1) / 2, y: top });
        drawTag(ctx, `${m.by} · ${m.label}`, p.x, Math.max(p.y + 14, 16), '700 13px system-ui, sans-serif');
      }
      continue;
    }
    const r = m.measure.ruler;
    const text = `${m.by} · ${m.label}`;
    if (r.from) {
      const center = (id: string | undefined, c: Cell) => {
        const t = id ? scene.tokens.find((x) => x.id === id) : undefined;
        return toScreen(t ? { x: t.x + t.size / 2, y: t.y + t.size / 2 } : { x: c.x + 0.5, y: c.y + 0.5 });
      };
      drawTokenLine(ctx, center(r.from, r.a), center(r.to, r.b), m.color, text);
    } else drawSquareRuler(ctx, r, m.color, text, scene.diagonalLimit, cs, toScreen);
  }

  // Condition names for the hovered token, or else the selected one.
  const popupId = opt.hoverToken ?? (sel?.kind === 'token' ? sel.id : null);
  const pt = popupId ? scene.tokens.find((t) => t.id === popupId) : undefined;
  if (pt?.conditions?.length) {
    const c = toScreen({ x: pt.x + pt.size / 2, y: pt.y + pt.size / 2 });
    drawConditionPopup(ctx, pt.conditions.map(describeCondition), c.x, c.y, ((pt.size * cs) / 2) * 0.88, opt.size.w, opt.size.h);
  }
}

/** A square-to-square measurement: the walked route's squares, its line, the end dots and the distance tag. */
function drawSquareRuler(
  ctx: CanvasRenderingContext2D,
  ruler: Ruler,
  color: string,
  text: string,
  diagonalLimit: number | null,
  cs: number,
  toScreen: (p: { x: number; y: number }) => { x: number; y: number },
): void {
  const half = 0.5;
  const route = [ruler.a, ...stepPathLimited(ruler.a, ruler.b, diagonalLimit)];
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.22;
  for (const c of route) {
    const p = toScreen(c);
    ctx.fillRect(p.x, p.y, cs, cs);
  }
  ctx.globalAlpha = 1;
  const a = toScreen({ x: ruler.a.x + half, y: ruler.a.y + half });
  const b = toScreen({ x: ruler.b.x + half, y: ruler.b.y + half });
  ctx.strokeStyle = color;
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
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
  drawTag(ctx, text, b.x, b.y - 20, '700 14px system-ui, sans-serif');
}

/** A token-to-token measurement: a straight line between the two creatures, end dots and the label. */
function drawTokenLine(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, color: string, text: string): void {
  ctx.save();
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
  if (text) drawTag(ctx, text, (a.x + b.x) / 2, (a.y + b.y) / 2 - 16, '700 14px system-ui, sans-serif');
}
