/**
 * "Reduce visual effects": no frosted-glass blur, shadows or animations. On some computers (no graphics acceleration,
 * high display scaling) the browser redoes the blur behind the floating panels on every frame the map moves.
 */
const KEY = 'battlegrounds:lite';

export function liteOn(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
}

/** Apply the saved choice (call once at start). */
export function applyLite(on = liteOn()): void {
  document.documentElement.classList.toggle('lite', on);
}

export function setLite(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
  applyLite(on);
}
