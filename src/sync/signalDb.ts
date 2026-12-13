import { initializeApp } from 'firebase/app';
import { initializeAuth, browserSessionPersistence, signInAnonymously } from 'firebase/auth';
import * as db from 'firebase/database';
import { FIREBASE } from '../config';

/**
 * The small part of the Firebase Realtime Database that remote play uses: the meeting point where a player and the
 * DM introduce their browsers, and the relay for players whose network blocks direct links. Tests and `?fakeRoom`
 * use the in-memory version in `fakeDb.ts`.
 */
export interface SignalDb {
  /** This browser tab's anonymous user id. */
  readonly uid: string;
  get(path: string): Promise<unknown>;
  set(path: string, value: unknown): Promise<void>;
  update(path: string, values: Record<string, unknown>): Promise<void>;
  remove(path: string): Promise<void>;
  /** Adds a child with a new time-ordered key; returns the key. */
  push(path: string, value: unknown): Promise<string>;
  /** Called now with the current value and again on every change. */
  onValue(path: string, fn: (value: unknown) => void): () => void;
  /** Called for every existing child, then for each new one. */
  onChildAdded(path: string, fn: (key: string, value: unknown) => void): () => void;
  /** What the server does if this browser disconnects. */
  onDisconnectRemove(path: string): Promise<void>;
  onDisconnectSet(path: string, value: unknown): Promise<void>;
  cancelOnDisconnect(path: string): Promise<void>;
  /** Whether this browser is connected to the database right now. */
  onConnected(fn: (connected: boolean) => void): () => void;
  goOffline(): void;
  goOnline(): void;
}

export class RoomError extends Error {
  constructor(
    message: string,
    readonly code: 'not-set-up' | 'unreachable' | 'denied' | 'not-found' | 'ended' | 'taken',
  ) {
    super(message);
  }
}

let firebase: Promise<SignalDb> | null = null;

/** Firebase, signed in anonymously (one id per tab). Made once per page. */
export function firebaseDb(): Promise<SignalDb> {
  if (!firebase) {
    firebase = connectFirebase().catch((e) => {
      firebase = null;
      throw e;
    });
  }
  return firebase;
}

async function connectFirebase(): Promise<SignalDb> {
  if (!FIREBASE.apiKey || !FIREBASE.databaseURL) throw new RoomError('Remote play isn’t set up on this site yet.', 'not-set-up');
  const app = initializeApp(FIREBASE, 'battlegrounds');
  // Session persistence: each tab is its own player, so a DM can test with a second tab of the same browser.
  const auth = initializeAuth(app, { persistence: browserSessionPersistence });
  let user;
  try {
    user = (await signInAnonymously(auth)).user;
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/network/i.test(msg)) throw new RoomError('Can’t reach the game server. Check the internet connection.', 'unreachable');
    throw new RoomError(`Can’t start remote play: ${msg}`, 'denied');
  }
  const database = db.getDatabase(app);
  const r = (p: string) => db.ref(database, p);
  return {
    uid: user.uid,
    get: async (p) => (await db.get(r(p))).val(),
    set: (p, v) => db.set(r(p), v),
    update: (p, v) => db.update(r(p), v),
    remove: (p) => db.remove(r(p)),
    push: async (p, v) => (await db.push(r(p), v)).key!,
    onValue: (p, fn) => db.onValue(r(p), (s) => fn(s.val()), () => fn(null)),
    onChildAdded: (p, fn) => db.onChildAdded(r(p), (s) => fn(s.key!, s.val())),
    onDisconnectRemove: (p) => db.onDisconnect(r(p)).remove(),
    onDisconnectSet: (p, v) => db.onDisconnect(r(p)).set(v),
    cancelOnDisconnect: (p) => db.onDisconnect(r(p)).cancel(),
    onConnected: (fn) => db.onValue(r('.info/connected'), (s) => fn(s.val() === true)),
    goOffline: () => db.goOffline(database),
    goOnline: () => db.goOnline(database),
  };
}
