import { useEffect, useState } from 'react';
import { measureFps, slowMessage, type SlowVerdict } from '../lib/slowCheck';
import { browserName, rendererName, softwareRendering } from '../lib/gpu';

const OFF_KEY = 'battlegrounds:slowWarning';
const turnedOff = () => {
  try {
    return localStorage.getItem(OFF_KEY) === 'off';
  } catch {
    return false;
  }
};

/**
 * DM screen: measures the frame rate once, shortly after a map page opens, and warns when the browser draws slowly.
 * "Don't show again" is remembered on this computer; ✕ hides it until the page is opened again.
 */
export default function SlowWarning({ active }: { active: boolean }) {
  const [verdict, setVerdict] = useState<SlowVerdict | null>(null);
  const [closed, setClosed] = useState(turnedOff);
  const [details, setDetails] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!active || checked || closed) return;
    let cancelled = false;
    // Let the map page settle first (loading the map makes the first frames slow anyway).
    const run = () => {
      setTimeout(() => {
        void measureFps().then((v) => {
          if (cancelled) return;
          if (!v) return void document.addEventListener('visibilitychange', onVisible, { once: true }); // tab was hidden: try later
          setChecked(true);
          if (v.slow) setVerdict(v);
        });
      }, 2000);
    };
    const onVisible = () => {
      if (!document.hidden && !cancelled) run();
      else document.addEventListener('visibilitychange', onVisible, { once: true });
    };
    if (document.hidden) document.addEventListener('visibilitychange', onVisible, { once: true });
    else run();
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, checked, closed]);

  if (!verdict || closed || !active) return null;
  const software = softwareRendering();
  return (
    <div className="slow-warning" role="alert" id="slow-warning">
      <span className="slow-text">⚠ {slowMessage(verdict.fps, software)}</span>
      <button type="button" className="linkish" aria-expanded={details} onClick={() => setDetails((d) => !d)}>Details</button>
      <button type="button" className="small" id="slow-warning-off" onClick={() => {
        try {
          localStorage.setItem(OFF_KEY, 'off');
        } catch {
          /* not remembered */
        }
        setClosed(true);
      }}>Don't show again</button>
      <button type="button" className="mini x" aria-label="Close" onClick={() => setClosed(true)}>×</button>
      {details && (
        <span className="slow-details">
          Measured {verdict.fps} frames per second · graphics: {rendererName()} · browser: {browserName()}
        </span>
      )}
    </div>
  );
}
