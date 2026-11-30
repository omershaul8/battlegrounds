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

export const DEFAULT_GRID: GridConfig = {
  cellSize: 50,
  offsetX: 0,
  offsetY: 0,
  visible: true,
  opacity: 0.6,
  color: '#ff3b3b',
};
