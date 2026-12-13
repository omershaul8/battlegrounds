import type { GridConfig, View } from '../types';

/** How long a ping stays on screen. */
export const PING_MS = 3000;
/** Press and hold this long (without moving) to ping. */
export const HOLD_MS = 550;
/** Moving further than this (px) cancels the hold. */
export const HOLD_SLOP = 8;

export interface Ping {
  id: number;
  /** Grid coordinates (fractions allowed: where the finger was). */
  x: number;
  y: number;
  by: string;
  color: string;
}

/**
 * Press and hold: calls `fire` with the pointer event's position if the pointer stays down and still for HOLD_MS.
 * Returns handlers to call from the canvas's own pointer handlers.
 */
export function holdToPing(fire: (clientX: number, clientY: number) => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number } | null = null;
  let fired = false;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    start = null;
  };
  return {
    down(e: { clientX: number; clientY: number; isPrimary?: boolean }) {
      cancel();
      fired = false;
      if (e.isPrimary === false) return;
      start = { x: e.clientX, y: e.clientY };
      const at = start;
      timer = setTimeout(() => {
        timer = null;
        fired = true;
        fire(at.x, at.y);
      }, HOLD_MS);
    },
    move(e: { clientX: number; clientY: number }) {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > HOLD_SLOP) cancel();
    },
    /** A second finger or a gesture: not a hold. */
    cancel,
    up: cancel,
    /** Whether the last press became a ping (so the press shouldn't also act as a click or drag). */
    fired: () => fired,
  };
}

/** Pulsing rings with a name, drawn over a map canvas at the pinged squares. */
export default function PingLayer({ pings, view, grid, left = 0, top = 0 }: { pings: Ping[]; view: View; grid: GridConfig; left?: number; top?: number }) {
  if (!pings.length) return null;
  return (
    <div className="ping-layer" style={{ left, top }} aria-hidden="true">
      {pings.map((p) => {
        const x = view.x + (grid.offsetX + p.x * grid.cellSize) * view.scale;
        const y = view.y + (grid.offsetY + p.y * grid.cellSize) * view.scale;
        return (
          <div key={p.id} className="ping" data-testid="ping" style={{ left: x, top: y, ['--ping' as string]: p.color }}>
            <span className="ping-ring" />
            <span className="ping-ring second" />
            <span className="ping-dot" />
            <span className="ping-name">{p.by}</span>
          </div>
        );
      })}
    </div>
  );
}
