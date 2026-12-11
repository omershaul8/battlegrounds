import { useEffect, useRef, useState } from 'react';
import type { Cloud } from '../hooks/useCloud';
import { timeAgo } from '../lib/campaigns';

/** The Google "G". */
export function GoogleG({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/**
 * Top bar: where the open campaign is saved and how that's going. `local` = the campaign on screen is kept in this
 * browser only.
 */
export function DriveBadge({ cloud, local }: { cloud: Cloud; local?: boolean }) {
  const [err, setErr] = useState('');
  const [, setNow] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!cloud.user) return null;
  if (local) return <span className="drive-badge local" id="drive-badge" data-state="local" title="This campaign is saved in this browser only. Use “Upload to Drive” on the campaigns page to keep it in Google Drive.">Saved in this browser</span>;
  const { state, at, message } = cloud.status;
  const reconnect = async () => {
    setErr('');
    try {
      await cloud.reconnect();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Sign-in failed.');
    }
  };
  if (state === 'reconnect') {
    return (
      <span className="drive-badge warn" id="drive-badge" data-state={state}>
        <span>Signed out of Google{cloud.queue.hasPending ? ' · changes waiting' : ''}</span>
        <button type="button" className="small" id="drive-reconnect" onClick={reconnect}>Reconnect</button>
        {err && <span className="drive-err" role="alert">{err}</span>}
      </span>
    );
  }
  const label =
    state === 'saving' ? 'Saving to Drive…'
    : state === 'pending' ? 'Saving to Drive soon…'
    : state === 'offline' ? 'Offline – will retry'
    : state === 'error' ? "Couldn't save to Drive"
    : '✓ Saved to Drive';
  const title = state === 'saved' && at ? `Saved to your Google Drive ${timeAgo(at)}` : message || label;
  return (
    <span className={`drive-badge ${state === 'offline' || state === 'error' ? 'warn' : state === 'saved' ? 'ok' : ''}`} id="drive-badge" data-state={state} title={title} aria-live="polite">
      <span>{label}</span>
      {(state === 'offline' || state === 'error') && (
        <button type="button" className="small" onClick={() => void cloud.queue.flush()}>Retry now</button>
      )}
    </span>
  );
}

/** Campaigns page: the signed-in account with Sign out, or "Local only" with Sign in. */
export function AccountChip({ cloud, onSignIn, onSignOut }: { cloud: Cloud; onSignIn: () => Promise<void>; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const u = cloud.user;
  if (!u) {
    return (
      <div className="account">
        <span className="account-chip" title="Campaigns are saved in this browser only">
          <span className="dot" aria-hidden="true" /> Local only
        </span>
        {!cloud.blocked && (
          <button type="button" className="google-small" id="account-sign-in"
            onClick={() => { setErr(''); onSignIn().catch((e) => setErr(e instanceof Error ? e.message : 'Sign-in failed.')); }}>
            <GoogleG size={16} /> Sign in
          </button>
        )}
        {err && <p className="account-err" role="alert">{err}</p>}
      </div>
    );
  }
  return (
    <div className="account" ref={box}>
      <button type="button" className="account-chip signed-in" id="account-chip" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {u.picture ? <img src={u.picture} alt="" referrerPolicy="no-referrer" /> : <span className="avatar" aria-hidden="true">{u.name.slice(0, 1).toUpperCase()}</span>}
        {u.name}
      </button>
      {open && (
        <div className="menu account-menu" role="menu">
          <p className="hint">Signed in as <strong>{u.email}</strong>. Campaigns are kept in the “Battlegrounds” folder of your Google Drive.</p>
          <button type="button" role="menuitem" id="sign-out" onClick={() => { setOpen(false); onSignOut(); }}>Sign out</button>
        </div>
      )}
    </div>
  );
}
