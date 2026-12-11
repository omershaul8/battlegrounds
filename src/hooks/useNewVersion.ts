import { useEffect, useState } from 'react';
import { APP_VERSION } from '../version';

/** "1.67" → 67, for comparing. */
const num = (v: string) => Number(v.split('.')[1] ?? 0);

/**
 * A newer site version, if the website has one: browsers can keep showing a page they saved earlier, so the page
 * checks `version.json` (never from the cache) when it opens, every 5 minutes, and when the tab comes back.
 * Null when up to date, or where there is no version.json (dev server, the artifact preview).
 */
export function useNewVersion(): string | null {
  const [newer, setNewer] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const check = async () => {
      try {
        const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) return;
        const { version } = (await r.json()) as { version?: string };
        if (live && version && num(version) > num(APP_VERSION)) setNewer(version);
      } catch {
        /* offline, or no version.json here */
      }
    };
    void check();
    const iv = setInterval(check, 5 * 60_000);
    const vis = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', vis);
    return () => {
      live = false;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  return newer;
}

/** Load the new version: a different address (?v=…) makes the browser fetch the page again instead of its saved copy. */
export function loadNewVersion(version: string): void {
  const u = new URL(location.href);
  u.searchParams.set('v', version.replace('.', ''));
  location.replace(u.toString());
}
