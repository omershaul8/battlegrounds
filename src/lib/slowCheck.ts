/**
 * Spotting a browser that draws slowly (e.g. a work computer that runs websites on a remote server, or no graphics
 * acceleration): frames per second measured while the page is idle and visible.
 */

/** At or below this many frames per second the map visibly lags. */
export const SLOW_FPS = 35;
/** How long to count frames. */
export const MEASURE_MS = 3000;

export interface SlowVerdict {
  slow: boolean;
  fps: number;
}

/** Frames counted over `ms` milliseconds → frames per second, and whether that is slow. */
export function slowVerdict(frames: number, ms: number): SlowVerdict {
  const fps = ms > 0 ? Math.round((frames * 1000) / ms) : 0;
  return { slow: ms >= 1000 && fps > 0 && fps <= SLOW_FPS, fps };
}

/** The warning text. */
export function slowMessage(fps: number, software: boolean): string {
  return `This browser draws the map slowly (about ${fps} fps${software ? ', software graphics' : ''}). Panning and pinch may lag.`;
}

/**
 * Counts animation frames for `ms` while the tab stays visible (hidden tabs are slowed down by the browser, which would
 * look slow). Resolves null if the tab was hidden meanwhile.
 */
export function measureFps(ms = MEASURE_MS): Promise<SlowVerdict | null> {
  return new Promise((resolve) => {
    if (document.hidden) return resolve(null);
    let frames = 0;
    let start = 0;
    let hidden = false;
    const onVis = () => {
      if (document.hidden) hidden = true;
    };
    document.addEventListener('visibilitychange', onVis);
    const tick = (t: number) => {
      if (hidden) {
        document.removeEventListener('visibilitychange', onVis);
        return resolve(null);
      }
      if (!start) start = t;
      else frames++;
      if (t - start >= ms) {
        document.removeEventListener('visibilitychange', onVis);
        return resolve(slowVerdict(frames, t - start));
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
