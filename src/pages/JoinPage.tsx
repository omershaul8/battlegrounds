import { useEffect, useState } from 'react';
import PlayersPage from './PlayersPage';
import picture from '../assets/loading.webp';
import { RoomGuest } from '../sync/room';
import { forceRelay, roomDb, roomRtc } from '../sync/connect';
import { formatRoomCode, parseRoomCode } from '../sync/roomCode';
import { RoomError } from '../sync/signalDb';
import { APP_VERSION } from '../version';

const NAME_KEY = 'battlegrounds:playerName';

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

/** `#join/<code>`: a player types their name and joins the DM's game from their own device. */
export default function JoinPage() {
  const fromHash = window.location.hash.replace(/^#\/?join\/?/, '');
  const [code, setCode] = useState(() => (parseRoomCode(fromHash) ? formatRoomCode(parseRoomCode(fromHash)!) : fromHash));
  const [name, setName] = useState(savedName);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [guest, setGuest] = useState<RoomGuest | null>(null);

  useEffect(() => {
    document.title = 'Battlegrounds – Join a game';
  }, []);

  useEffect(() => {
    if (!guest) return;
    const leave = () => guest.close();
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [guest]);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = parseRoomCode(code);
    const n = name.trim().slice(0, 40);
    if (!c) return setError('That doesn’t look like a room code. It has 8 letters and numbers: ask your DM for it.');
    if (!n) return setError('Type your name, so the DM knows who joined.');
    setError('');
    setBusy(true);
    try {
      localStorage.setItem(NAME_KEY, n);
    } catch {
      /* not remembered */
    }
    try {
      const db = await roomDb();
      const g = new RoomGuest(db, roomRtc(), c, n, { forceRelay });
      g.start();
      history.replaceState(null, '', `#join/${formatRoomCode(c)}`);
      setGuest(g);
    } catch (err) {
      setError(err instanceof RoomError ? err.message : `Couldn’t join: ${String((err as Error)?.message ?? err)}`);
    } finally {
      setBusy(false);
    }
  };

  if (guest) return <PlayersPage guest={guest} onLeave={() => setGuest(null)} />;

  return (
    <div className="join-page" style={{ backgroundImage: `linear-gradient(rgba(7,11,20,.55), rgba(7,11,20,.8)), url(${picture})` }}>
      <form className="join-card" onSubmit={join}>
        <h1>Join a game</h1>
        <p>Battlegrounds v{APP_VERSION} · your DM gives you the room code or a link.</p>
        <label>
          Room code
          <input id="join-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code from your DM" autoComplete="off" spellCheck={false} />
        </label>
        <label>
          Your name
          <input id="join-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="e.g. Ana (Thalia)" autoFocus={!!code} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" id="join-go" className="primary" disabled={busy}>{busy ? 'Joining…' : 'Join'}</button>
      </form>
    </div>
  );
}
