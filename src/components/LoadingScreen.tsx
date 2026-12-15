import { useEffect, useState, type ReactNode } from 'react';
import picture from '../assets/loading.webp';
import { nextTip } from '../lib/tips';
import { APP_VERSION } from '../version';

/** How long each tip stays before the next one fades in. */
export const TIP_MS = 20000;

interface Props {
  /** The main status line, e.g. "The DM is preparing the battlefield…". */
  status: ReactNode;
  /** Smaller help text under the status. */
  hint?: ReactNode;
  /** Show the animated dots (something is on its way). */
  busy?: boolean;
  /** Buttons under the text (e.g. Join again). */
  children?: ReactNode;
}

/** Full-screen loading screen for players: the picture, the title, a status line and a rotating tip. */
export default function LoadingScreen({ status, hint, busy = true, children }: Props) {
  const [tip, setTip] = useState(() => nextTip(null));
  const [shown, setShown] = useState(true);

  useEffect(() => {
    let fade: ReturnType<typeof setTimeout> | undefined;
    const every = setInterval(() => {
      setShown(false);
      fade = setTimeout(() => {
        setTip((t) => nextTip(t));
        setShown(true);
      }, 450);
    }, TIP_MS);
    return () => {
      clearInterval(every);
      if (fade) clearTimeout(fade);
    };
  }, []);

  return (
    <div className="loading-screen" data-testid="loading-screen" role="status">
      <img className="loading-art" src={picture} alt="" />
      <div className="loading-shade" aria-hidden="true" />
      <div className="loading-center">
        <h1 className="loading-title">Battlegrounds <span className="loading-version">v{APP_VERSION}</span></h1>
        <p className="loading-status">{status}</p>
        {busy && (
          <span className="loading-dots" aria-hidden="true">
            <i /><i /><i />
          </span>
        )}
        {hint && <p className="loading-hint">{hint}</p>}
        {children && <div className="loading-actions">{children}</div>}
      </div>
      <div className="loading-tip">
        <span className="tip-label">Tip</span>
        <span className={`tip-text${shown ? ' shown' : ''}`} data-testid="loading-tip">{tip}</span>
      </div>
    </div>
  );
}
