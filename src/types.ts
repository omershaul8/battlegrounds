export interface GridConfig {
  /** Pixels (in map-image space) per 5 ft square. */
  cellSize: number;
  offsetX: number;
  offsetY: number;
  visible: boolean;
  opacity: number;
  color: string;
}

export interface View {
  /** Screen position of the image origin. */
  x: number;
  y: number;
  /** Screen pixels per image pixel. */
  scale: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Integer grid square coordinates. Square (x, y) spans grid units [x, x+1) × [y, y+1). */
export interface Cell {
  x: number;
  y: number;
}

export type RulerRule = '5-5-5' | '5-10-5';

/** Footprint in squares: 1 = Tiny/Small/Medium, 2 = Large, 3 = Huge, 4 = Gargantuan. */
export type TokenSize = 1 | 2 | 3 | 4;

export interface Token {
  id: string;
  name: string;
  /** Short text drawn on the token (1–3 chars). Empty means use initials. */
  label: string;
  color: string;
  /** Optional portrait as a data URL. Takes precedence over `icon`. */
  image?: string;
  /** Optional creature silhouette id from TOKEN_ICONS. */
  icon?: string;
  /** Active status conditions, in the order they were added. */
  conditions?: TokenCondition[];
  size: TokenSize;
  /** Top-left square of the footprint. */
  x: number;
  y: number;
  /** Where the token stood when the current turn started. */
  start: Cell;
  /** Top-left positions visited this turn, starting with `start`. */
  trail: Cell[];
}

/**
 * A condition on a token. `id` is a catalog id (see CONDITIONS) or starts with "custom:".
 * `level` is used by Exhaustion (1–6); `name` and `color` by custom conditions.
 */
export interface TokenCondition {
  id: string;
  level?: number;
  name?: string;
  color?: string;
}

export type TemplateKind = 'circle' | 'cone' | 'line' | 'cube';

export interface Template {
  id: string;
  kind: TemplateKind;
  /** Origin in grid units, snapped to half squares. */
  origin: Point;
  sizeFt: number;
  /** Direction in degrees, 0 = east, 90 = south (screen coordinates). */
  angle: number;
  color: string;
}

export interface Scenario {
  name: string;
  map: { name: string; blob: Blob };
  grid: GridConfig;
  tokens: Token[];
  templates: Template[];
  rulerRule: RulerRule;
  /** Diagonal steps a token may take per turn; further diagonals are walked as L-shapes. null = no limit. */
  diagonalLimit: number | null;
}

export const DEFAULT_DIAGONAL_LIMIT = 1;

export const DEFAULT_GRID: GridConfig = {
  cellSize: 50,
  offsetX: 0,
  offsetY: 0,
  visible: true,
  opacity: 0.6,
  color: '#ff3b3b',
};
