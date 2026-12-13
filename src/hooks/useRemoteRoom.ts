import { useCallback, useEffect, useState } from 'react';
import { RoomHost, type RoomPlayer } from '../sync/room';
import { roomDb, roomRtc } from '../sync/connect';
import { prepareMapForPlayers } from '../sync/mapPrep';
import { RoomError } from '../sync/signalDb';
import type { Camera } from '../types';

const CODE_KEY = 'battlegrounds:roomCode';

function savedCode(): string | undefined {
  try {
    return sessionStorage.getItem(CODE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}
function saveCode(code: string | null): void {
  try {
    if (code) sessionStorage.setItem(CODE_KEY, code);
    else sessionStorage.removeItem(CODE_KEY);
  } catch {
    /* the code just isn't kept over a reload */
  }
}

export type RoomState =
  | { status: 'off' }
  | { status: 'starting' }
  | { status: 'open'; code: string }
  | { status: 'ended' }
  | { status: 'error'; message: string };

/**
 * The DM's remote game room while the combat page is open in remote mode. The code is kept for this tab, so reloading
 * the page reopens the same room and players reconnect by themselves.
 */
export function useRemoteRoom(enabled: boolean) {
  const [host, setHost] = useState<RoomHost | null>(null);
  const [state, setState] = useState<RoomState>({ status: 'off' });
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [run, setRun] = useState(0);
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    if (!enabled || ended) return;
    let cancelled = false;
    let h: RoomHost | null = null;
    let off = () => {};
    setState({ status: 'starting' });
    roomDb()
      .then(async (db) => {
        if (cancelled) return;
        h = new RoomHost(db, roomRtc(), savedCode(), prepareMapForPlayers);
        // The database waits quietly while it can't connect; don't leave the DM looking at "Opening…" forever.
        const code = await Promise.race([
          h.open(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new RoomError(
            'Can\u2019t reach the game server. Check the internet connection (a work or school network may block it).', 'unreachable')), 20000)),
        ]);
        if (cancelled) return h.close();
        saveCode(code);
        off = h.onPlayers(setPlayers);
        setHost(h);
        setState({ status: 'open', code });
      })
      .catch((e) => {
        h?.close();
        if (cancelled) return;
        const message = e instanceof RoomError ? e.message : `Couldn’t open a game room: ${String((e as Error)?.message ?? e)}`;
        setState({ status: 'error', message });
      });
    return () => {
      cancelled = true;
      off();
      h?.close();
      setHost(null);
      setPlayers([]);
    };
  }, [enabled, ended, run]);

  /** Ends the game for everyone; a new game gets a new code. */
  const endGame = useCallback(() => {
    host?.close(true);
    saveCode(null);
    setEnded(true);
    setState({ status: 'ended' });
  }, [host]);

  const newGame = useCallback(() => {
    saveCode(null);
    setEnded(false);
    setRun((n) => n + 1);
  }, []);

  const retry = useCallback(() => setRun((n) => n + 1), []);

  /** "Everyone look here": players' screens pan to this view once. */
  const look = useCallback((camera: Camera) => host?.send({ type: 'look', camera }), [host]);

  return { host, state, players, endGame, newGame, retry, look };
}
