import { useCallback, useEffect, useRef, useState } from 'react';
import { newRoomCode } from '../sync/roomCode';
import { RoomHost, type RoomPlayer } from '../sync/room';
import { roomDb, roomRtc } from '../sync/connect';
import { prepareMapForPlayers } from '../sync/mapPrep';
import { RoomError } from '../sync/signalDb';
import type { Camera } from '../types';

export type RoomState =
  | { status: 'off' }
  | { status: 'starting' }
  | { status: 'open'; code: string }
  | { status: 'ended' }
  | { status: 'error'; message: string };

/**
 * The DM's remote game room while the combat page is open in remote mode. Each campaign keeps its own code
 * (`code`, saved with `onCode`), so the link players have works every session, and reloading the page reopens the
 * same room (players reconnect by themselves). "New code" makes a fresh one if the link shouldn't work anymore.
 */
export function useRemoteRoom(enabled: boolean, code: string | undefined, onCode: (code: string) => void, password?: string) {
  const [host, setHost] = useState<RoomHost | null>(null);
  const [state, setState] = useState<RoomState>({ status: 'off' });
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [run, setRun] = useState(0);
  const [ended, setEnded] = useState(false);
  /** Switching to a new code ends the old room for its players (their link no longer works). */
  const endOld = useRef(false);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const passwordRef = useRef(password);
  passwordRef.current = password;
  // The password applies to players joining from now on (those already in stay).
  useEffect(() => host?.setPassword(password), [host, password]);
  // A campaign without a code yet gets one (saved with the campaign).
  useEffect(() => {
    if (enabled && !code) onCodeRef.current(newRoomCode());
  }, [enabled, code]);

  useEffect(() => {
    if (!enabled || ended || !code) return;
    let cancelled = false;
    let h: RoomHost | null = null;
    let off = () => {};
    setState({ status: 'starting' });
    roomDb()
      .then(async (db) => {
        if (cancelled) return;
        h = new RoomHost(db, roomRtc(), code, prepareMapForPlayers, true);
        h.setPassword(passwordRef.current); // before anyone can join
        // The database waits quietly while it can't connect; don't leave the DM looking at "Opening…" forever.
        const opened = await Promise.race([
          h.open(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new RoomError(
            'Can\u2019t reach the game server. Check the internet connection (a work or school network may block it).', 'unreachable')), 20000)),
        ]);
        if (cancelled) return h.close();
        off = h.onPlayers(setPlayers);
        setHost(h);
        setState({ status: 'open', code: opened });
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
      h?.close(endOld.current);
      endOld.current = false;
      setHost(null);
      setPlayers([]);
    };
  }, [enabled, ended, run, code]);

  /** Ends the game for everyone (the campaign keeps its code for next time). */
  const endGame = useCallback(() => {
    host?.close(true);
    setEnded(true);
    setState({ status: 'ended' });
  }, [host]);

  const newGame = useCallback(() => {
    setEnded(false);
    setRun((n) => n + 1);
  }, []);

  /** A fresh code: the old link stops working (players need the new one). */
  const newCode = useCallback(() => {
    endOld.current = true;
    setEnded(false);
    onCodeRef.current(newRoomCode());
  }, []);

  const retry = useCallback(() => setRun((n) => n + 1), []);

  /** "Everyone look here": players' screens pan to this view once. */
  const look = useCallback((camera: Camera) => host?.send({ type: 'look', camera }), [host]);

  return { host, state, players, endGame, newGame, retry, look, newCode };
}
