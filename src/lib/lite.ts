import { softwareRendering } from './gpu';

/**
 * Light mode, for computers without graphics acceleration (the browser draws everything on the processor):
 * - no frosted-glass blur, shadows or animations (the browser would redo the blur under the panels on every frame);
 * - map canvases use plain processor drawing (`willReadFrequently`) instead of the slow emulated graphics card;
 * - maps drawn at 1 canvas pixel per screen pixel (not 1.5× / 2× on scaled displays): about half the pixels.
 * On automatically when software rendering is detected; the DM's own choice (checkbox) wins.
 */
const KEY = 'battlegrounds:lite';

/** The DM's choice: true / false, or null = automatic. */
function choice(): boolean | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === null ? null : v !== 'off';
  } catch {
    return null;
  }
}

let cached: boolean | null = null;
export function liteOn(): boolean {
  if (cached === null) {
    const c = choice();
    cached = c ?? (typeof document !== 'undefined' && softwareRendering());
  }
  return cached;
}
/** Why light mode is on or off, for the readout. */
export function liteReason(): string {
  const c = choice();
  return c === null ? (liteOn() ? 'on (automatic: no graphics acceleration)' : 'off (automatic)') : c ? 'on (your choice)' : 'off (your choice)';
}

/** Apply the CSS part (call once at start). */
export function applyLite(): void {
  document.documentElement.classList.toggle('lite', liteOn());
}

/** Change it: canvases pick their drawing mode when made, so the page reloads. */
export function setLite(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : 'off');
  } catch {
    /* storage unavailable */
  }
  location.reload();
}

/** Canvas pixels per screen pixel for map canvases. */
export function canvasRatio(): number {
  return liteOn() ? 1 : window.devicePixelRatio || 1;
}

/** 2D context options for map canvases. */
export const ctxOptions = (): CanvasRenderingContext2DSettings => (liteOn() ? { willReadFrequently: true } : {});
