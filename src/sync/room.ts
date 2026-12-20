import type { SyncMessage, Transport } from './transport';
import { HEARTBEAT_MS, TIMEOUT_MS } from './transport';
import { RoomError, type SignalDb } from './signalDb';
import type { Pipe, Rtc, OfferSide } from './rtc';
import { cleanNet, cleanWhy, hopeless, netDetails, relayReason, type LinkWhy, type NetInfo } from './netCheck';
import { Decoder, encode } from './wire';
import { newRoomCode } from './roomCode';
import { cleanPassword, roomKey } from './roomKey';

/**
 * Remote play. The DM's browser hosts the game (`RoomHost`); players' browsers (`RoomGuest`) meet it in the database
 * room `rooms/<code>`, then link to it directly. If no direct link forms in time, that player's messages go through
 * the database instead (the relay).
 *
 * rooms/<code>: owner (DM uid), open, createdAt,
 *   signal/<player uid>: { name, sid, key?, offer?, answer?: {sid, sdp, net}, relay?, full?, denied? }
 *     key: the password's fingerprint (`roomKey`) when the room has one; denied: 'password' (none given) | 'wrong'
 *   relay/<player uid>/toPlayer|toDm/<push id>: frame text
 */

export const MAX_PLAYERS = 12;
export const DIRECT_WAIT_MS = 8000;
/** After a player moves to the relay, the direct link keeps trying this much longer (it may just be slow to form). */
export const BACKGROUND_MS = 60_000;
/** A player on the relay tries a direct link again this often. */
export const RETRY_MS = 180_000;
/** The DM gives up on one try at a direct link after this long. */
const ATTEMPT_MS = DIRECT_WAIT_MS + BACKGROUND_MS + 10_000;
const NO_NET: NetInfo = { kind: 'none', host: 0, pub: 0 };
/** The relay sends scene and camera updates at most this often. */
export const RELAY_GAP_MS = 200;
const BACKLOG = 1 << 20;

export type PeerStatus = 'connecting' | 'direct' | 'relay';
export interface RoomPlayer {
  uid: string;
  name: string;
  status: PeerStatus;
  /** On the relay: why there is no direct link (reported by the player), and what each side's network looks like. */
  why?: LinkWhy;
  details?: string;
}

/** Comings and goings, for the DM's notices. `back`: linked again soon after losing the link. */
export interface RoomEvent {
  kind: 'joined' | 'left' | 'lost' | 'back';
  player: RoomPlayer;
}
/** A player who lost the link and links again within this time is "back" rather than newly joined. */
export const BACK_MS = 120_000;

const room = (code: string) => `rooms/${code}`;

/** Text frames through the database: pushed to one list, read (and removed) from the other. */
export function relayPipe(db: SignalDb, base: string, out: string, inbox: string): Pipe {
  const msgFns: ((t: string) => void)[] = [];
  const closeFns: (() => void)[] = [];
  let closed = false;
  // Frames that arrive before anyone listens wait for the first listener.
  const early: string[] = [];
  const off = db.onChildAdded(`${base}/${inbox}`, (key, value) => {
    if (closed) return;
    void db.remove(`${base}/${inbox}/${key}`);
    if (typeof value !== 'string') return;
    if (msgFns.length) msgFns.forEach((f) => f(value));
    else early.push(value);
  });
  return {
    kind: 'relay',
    send: (t) => {
      if (!closed) void db.push(`${base}/${out}`, t).catch(() => {});
    },
    onMessage: (fn) => {
      msgFns.push(fn);
      early.splice(0).forEach((t) => fn(t));
    },
    onClose: (fn) => void closeFns.push(fn),
    buffered: () => 0,
    close: () => {
      if (closed) return;
      closed = true;
      off();
      closeFns.forEach((f) => f());
    },
  };
}

type Outgoing = SyncMessage | Promise<SyncMessage>;

/**
 * Sends messages over one pipe in order. Scene and camera updates replace ones still waiting, so a slow link
 * (or the relay, which is throttled) always catches up with the latest state instead of falling behind.
 */
export class Outbox {
  private queue: Outgoing[] = [];
  private busy = false;
  private lastPaced = 0;
  private closed = false;

  constructor(
    private pipe: Pipe,
    private gapMs = 0,
  ) {}

  send(m: Outgoing): void {
    if (this.closed) return;
    if (!(m instanceof Promise)) {
      if (m.type === 'scene') this.queue = this.queue.filter((q) => q instanceof Promise || (q.type !== 'scene' && q.type !== 'camera'));
      else if (m.type === 'camera') this.queue = this.queue.filter((q) => q instanceof Promise || q.type !== 'camera');
      else if (m.type === 'heartbeat' && this.queue.some((q) => !(q instanceof Promise) && q.type === 'heartbeat')) return;
      else if (m.type === 'you') this.queue = this.queue.filter((q) => q instanceof Promise || q.type !== 'you');
      else if (m.type === 'measure') this.queue = this.queue.filter((q) => q instanceof Promise || q.type !== 'measure');
      else if (m.type === 'select') this.queue = this.queue.filter((q) => q instanceof Promise || q.type !== 'select');
      // A drag sends a square at a time; only the latest one still waiting matters (not the one that starts it).
      else if (m.type === 'move' && !m.start) this.queue = this.queue.filter((q) => q instanceof Promise || q.type !== 'move' || !!q.start);
    }
    this.queue.push(m);
    void this.pump();
  }

  close(): void {
    this.closed = true;
    this.queue = [];
  }

  private wait(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && !this.closed) {
        if (this.pipe.buffered() > BACKLOG) {
          await this.wait(50);
          continue;
        }
        const head = this.queue[0];
        const paced = !(head instanceof Promise) && (head.type === 'scene' || head.type === 'camera' || head.type === 'measure' || (head.type === 'move' && !head.start));
        if (paced && this.gapMs) {
          const left = this.lastPaced + this.gapMs - Date.now();
          if (left > 0) {
            await this.wait(left);
            continue; // a newer update may have replaced it meanwhile
          }
          this.lastPaced = Date.now();
        }
        this.queue.shift();
        const m = await head;
        const frames = await encode(m);
        for (const f of frames) {
          if (this.closed) return;
          while (this.pipe.buffered() > BACKLOG * 4) await this.wait(30);
          this.pipe.send(f);
        }
      }
    } finally {
      this.busy = false;
    }
  }
}

/**
 * Listens to a pipe and turns frames back into messages. `onFrame` hears every frame: a big map arrives in many
 * pieces over many seconds, and each piece shows the other side is still there.
 */
function readPipe(pipe: Pipe, fn: (m: SyncMessage) => void, onFrame?: () => void): void {
  const dec = new Decoder();
  pipe.onMessage((t) => {
    onFrame?.();
    const m = dec.push(t);
    if (m) fn(m);
  });
}

interface Peer {
  uid: string;
  name: string;
  sid: string;
  status: PeerStatus;
  pipe: Pipe | null;
  out: Outbox | null;
  /** Direct-link tries still going (each can be stopped). */
  tries: Set<() => void>;
  /** The last offer answered (the entry is read again on every change). */
  answered?: string;
  why?: LinkWhy;
  details?: string;
  lastHeard: number;
}

interface SignalEntry {
  name?: string;
  sid?: string;
  key?: string;
  offer?: string;
  relay?: boolean;
  denied?: string;
}

const stopTries = (p: Peer) => [...p.tries].forEach((f) => f());

/** Turns a map picture into the one sent to players (smaller if possible). Injected so tests skip the canvas. */
export type MapPrep = (blob: Blob) => Promise<Blob>;

/**
 * The DM side: owns the room, answers players, and sends every player the latest state. Works as the `Transport`
 * that `usePlayersBroadcast` writes to (sends go to every connected player); a player who connects later gets the
 * current state replayed.
 */
export class RoomHost implements Transport {
  code: string;
  private peers = new Map<string, Peer>();
  private subs = new Set<(m: SyncMessage) => void>();
  private playerSubs = new Set<(m: SyncMessage, from: RoomPlayer) => void>();
  private peerSubs = new Set<(p: RoomPlayer[]) => void>();
  private eventSubs = new Set<(e: RoomEvent) => void>();
  /** Players announced as here (joined and not left or lost since). */
  private present = new Set<string>();
  /** When each player lost the link. */
  private lostAt = new Map<string, number>();
  /** Scenes for one player only (each player sees what their own character sees). */
  private ownScenes = new Map<string, Extract<SyncMessage, { type: 'scene' }>>();
  private offs: (() => void)[] = [];
  private state: { standby: boolean; map: Promise<SyncMessage> | null; scene: Extract<SyncMessage, { type: 'scene' }> | null } = {
    standby: true,
    map: null,
    scene: null,
  };
  private closed = false;
  private beat: ReturnType<typeof setInterval> | null = null;
  private claimedAt = 0;
  /** The room's password ('' = none). Players already in keep playing when it changes. */
  private password = '';
  /** Each player's attempt already judged (so it is checked once). */
  private judged = new Map<string, string>();
  /** Players whose attempt (sid) gave the right password. */
  private passed = new Map<string, string>();
  private lastSignals: Record<string, SignalEntry> = {};

  constructor(
    private db: SignalDb,
    private rtc: Rtc | null,
    code?: string,
    private prepMap: MapPrep = async (b) => b,
    /** The code is the campaign's own: never switch to another one if it's taken. */
    private fixed = false,
  ) {
    this.code = code ?? newRoomCode();
  }

  /** Claims the room (a new code if this one is taken, unless it's fixed) and starts answering players. */
  async open(): Promise<string> {
    for (let tries = 0; ; tries++) {
      try {
        await this.claim();
        break;
      } catch (e) {
        if (this.fixed && (e as Error)?.message === 'taken') {
          throw new RoomError('This game is already open in another window or on another device. Close it there, or press New code.', 'taken');
        }
        if (this.fixed || tries >= 4) throw e;
        this.code = newRoomCode();
      }
    }
    let wasDown = false;
    let offSignals = this.listenSignals();
    // If this browser's link to the database drops, the server removes the room; put it back when we're back. (The
    // database also cancels our listener when the room goes, so listen again.)
    this.offs.push(
      this.db.onConnected((c) => {
        if (!c) wasDown = true;
        else if (wasDown && !this.closed) {
          wasDown = false;
          void this.claim().then(() => {
            offSignals();
            if (!this.closed) offSignals = this.listenSignals();
          }, () => {});
        }
      }),
    );
    this.offs.push(() => offSignals());
    this.beat = setInterval(() => this.checkAlive(), HEARTBEAT_MS);
    return this.code;
  }

  private listenSignals(): () => void {
    return this.db.onValue(`${room(this.code)}/signal`, (v) => this.onSignals((v ?? {}) as Record<string, SignalEntry>));
  }

  private async claim(): Promise<void> {
    const path = room(this.code);
    const owner = await this.db.get(`${path}/owner`);
    if (owner && owner !== this.db.uid) throw new Error('taken');
    // createdAt also marks this host's own claim: a closing host only removes the room if it is still its own (the
    // same code may already be open again, e.g. "Start a new game" with a campaign's fixed code).
    this.claimedAt = Date.now() + Math.random();
    await this.db.update(path, { owner: this.db.uid, open: true, createdAt: this.claimedAt });
    await this.db.onDisconnectRemove(path);
  }

  /** Sets or removes ('' / undefined) the room's password. */
  setPassword(password: string | undefined): void {
    const p = cleanPassword(password);
    if (p === this.password) return;
    this.password = p;
    this.judged.clear();
    this.passed.clear();
    if (!this.closed) this.onSignals(this.lastSignals);
  }

  /** Checks a new player's password fingerprint; lets them in (`passed`) or tells them it is missing or wrong. */
  private judge(uid: string, e: SignalEntry): void {
    const pw = this.password;
    const mark = `${e.sid}|${e.key ?? ''}|${pw}`;
    if (this.judged.get(uid) === mark) return;
    this.judged.set(uid, mark);
    const deny = (why: 'password' | 'wrong') => void this.db.update(`${room(this.code)}/signal/${uid}`, { denied: why }).catch(() => {});
    if (!e.key) return deny('password');
    void roomKey(this.code, uid, pw).then((k) => {
      if (this.closed || pw !== this.password) return;
      if (k !== e.key) return deny('wrong');
      this.passed.set(uid, e.sid!);
      this.onSignals(this.lastSignals);
    });
  }

  private onSignals(all: Record<string, SignalEntry>): void {
    if (this.closed) return;
    this.lastSignals = all;
    for (const [uid, e] of Object.entries(all)) {
      if (!e?.sid || e.denied) continue;
      const known = this.peers.get(uid);
      if (!known || known.sid !== e.sid) {
        if (this.password && this.passed.get(uid) !== e.sid) {
          this.judge(uid, e);
          continue;
        }
        if (known) this.drop(uid, false);
        if (this.peers.size >= MAX_PLAYERS) {
          void this.db.update(`${room(this.code)}/signal/${uid}`, { full: true });
          continue;
        }
        const peer: Peer = { uid, name: cleanName(e.name), sid: e.sid, status: 'connecting', pipe: null, out: null, tries: new Set(), lastHeard: Date.now() };
        this.peers.set(uid, peer);
        this.emitPeers();
        if (e.relay) this.useRelay(peer);
        if (e.offer) this.answerEntry(peer, e.offer);
      } else {
        if (e.relay && known.status === 'connecting') this.useRelay(known);
        if (e.offer && known.status !== 'direct') this.answerEntry(known, e.offer);
      }
    }
    // A player whose entry vanished left the database: that ends a relay link (direct links say goodbye themselves).
    // A player who just linked directly also removes its entry, possibly before our side of the link has opened.
    for (const [uid, p] of this.peers) {
      if (all[uid] || p.status === 'direct') continue;
      if (p.tries.size) {
        setTimeout(() => {
          if (this.peers.get(uid) === p && p.status !== 'direct') this.drop(uid, true, true, 'lost');
        }, DIRECT_WAIT_MS);
      } else this.drop(uid, true, true, 'lost');
    }
  }

  /** Answers the offer in a player's entry (once per offer). */
  private answerEntry(peer: Peer, offer: string): void {
    if (peer.answered === offer) return;
    peer.answered = offer;
    void this.tryDirect(peer, offer, (sdp, net) =>
      this.db.update(`${room(this.code)}/signal/${peer.uid}`, { answer: { sid: peer.sid, sdp, net } }),
    );
  }

  /**
   * One try at a direct link: answers the player's offer through `reply`, then waits for the link. It keeps going
   * while the player uses the relay, and the player moves over to it when it opens.
   */
  private async tryDirect(peer: Peer, offer: string, reply: (sdp: string, net: NetInfo) => Promise<void> | void): Promise<void> {
    if (!this.rtc) {
      // The player hears at once that this browser can't link directly, and uses the relay.
      await Promise.resolve(reply('', NO_NET)).catch(() => {});
      return;
    }
    let side: { close(): void } | null = null;
    let over = false;
    const end = () => {
      over = true;
      clearTimeout(timer);
      peer.tries.delete(stop);
    };
    const stop = () => {
      side?.close();
      end();
    };
    const timer = setTimeout(stop, ATTEMPT_MS);
    peer.tries.add(stop);
    const mine = () => this.peers.get(peer.uid) === peer && !this.closed;
    try {
      const a = await this.rtc.answer(offer);
      side = a;
      if (over || !mine()) return stop();
      await reply(a.sdp, a.net);
      const pipe = await a.open;
      end();
      if (!mine() || peer.status === 'direct') return pipe.close();
      this.attach(peer, pipe, 'direct');
    } catch {
      end(); // no direct link this time: the player stays on (or moves to) the relay
    }
  }

  private useRelay(peer: Peer): void {
    const pipe = relayPipe(this.db, `${room(this.code)}/relay/${peer.uid}`, 'toPlayer', 'toDm');
    this.attach(peer, pipe, 'relay');
  }

  private attach(peer: Peer, pipe: Pipe, status: PeerStatus): void {
    const old = peer.pipe;
    const oldOut = peer.out;
    // The new pipe goes in first, so closing the old one isn't taken as losing the player.
    peer.pipe = pipe;
    peer.status = status;
    peer.lastHeard = Date.now();
    peer.out = new Outbox(pipe, status === 'relay' ? RELAY_GAP_MS : 0);
    oldOut?.close();
    old?.close();
    if (status === 'direct') {
      peer.why = undefined;
      peer.details = undefined;
      // Moved over from the relay: clear what is left of it.
      if (old?.kind === 'relay') void this.db.remove(`${room(this.code)}/relay/${peer.uid}`).catch(() => {});
    }
    readPipe(pipe, (m) => {
      if (m.type === 'bye') this.drop(peer.uid, true, true, 'left');
      else if (m.type === 'link') {
        if (peer.status !== 'relay') return;
        peer.why = cleanWhy(m.why) ?? undefined;
        peer.details = netDetails(cleanNet(m.dm), cleanNet(m.player));
        this.emitPeers();
      } else if (m.type === 'rtc-offer') {
        if (peer.status !== 'relay' || peer.pipe !== pipe || typeof m.sdp !== 'string' || m.sdp.length > 20000) return;
        const id = m.id;
        void this.tryDirect(peer, m.sdp, (sdp, net) => {
          if (peer.pipe === pipe) peer.out?.send({ type: 'rtc-answer', id, sdp, net });
        });
      } else if (m.type === 'rtc-answer') {
        /* players don't send these */
      } else if (m.type !== 'hello') {
        this.subs.forEach((f) => f(m));
        const from = { uid: peer.uid, name: peer.name, status: peer.status };
        this.playerSubs.forEach((f) => f(m, from));
      }
    }, () => {
      peer.lastHeard = Date.now();
    });
    pipe.onClose(() => {
      if (this.peers.get(peer.uid) === peer && peer.pipe === pipe) this.drop(peer.uid, true, false, 'lost');
    });
    this.replay(peer.uid, peer.out);
    this.emitPeers();
    if (!this.present.has(peer.uid)) {
      this.present.add(peer.uid);
      const lost = this.lostAt.get(peer.uid);
      this.lostAt.delete(peer.uid);
      this.emitEvent(lost !== undefined && Date.now() - lost < BACK_MS ? 'back' : 'joined', peer);
    }
  }

  private replay(uid: string, out: Outbox): void {
    const { standby, map } = this.state;
    const scene = this.ownScenes.get(uid) ?? this.state.scene;
    if (standby || !map) out.send({ type: 'standby' });
    else {
      out.send(map);
      if (scene) out.send(scene);
    }
  }

  private emitEvent(kind: RoomEvent['kind'], p: Peer): void {
    const e: RoomEvent = { kind, player: { uid: p.uid, name: p.name, status: p.status } };
    this.eventSubs.forEach((f) => f(e));
  }

  /** Players joining, leaving, losing the link and coming back. */
  onPlayerEvent(fn: (e: RoomEvent) => void): () => void {
    this.eventSubs.add(fn);
    return () => this.eventSubs.delete(fn);
  }

  /** Removes a player from the game (they are told, and may join again with the link). */
  remove(uid: string): void {
    const p = this.peers.get(uid);
    if (!p || this.closed) return;
    this.peers.delete(uid);
    this.present.delete(uid);
    this.ownScenes.delete(uid);
    p.out?.send({ type: 'removed' });
    // Give the message a moment to leave before closing the link.
    setTimeout(() => {
      p.out?.close();
      p.pipe?.close();
      stopTries(p);
      if (p.status === 'relay') void this.db.remove(`${room(this.code)}/relay/${uid}`).catch(() => {});
    }, 300);
    void this.db.remove(`${room(this.code)}/signal/${uid}`).catch(() => {});
    this.emitPeers();
  }

  /**
   * Sends one player their own scene (what their character sees), kept for them when they reconnect; null goes back
   * to the scene everyone gets. Scenes sent to all no longer reach a player with their own.
   */
  sendScene(uid: string, m: Extract<SyncMessage, { type: 'scene' }> | null): void {
    if (this.closed) return;
    if (m) this.ownScenes.set(uid, m);
    else this.ownScenes.delete(uid);
    const out = m ?? this.state.scene;
    if (out && !this.state.standby) this.peers.get(uid)?.out?.send(out);
  }

  private checkAlive(): void {
    const now = Date.now();
    // Direct links ping us; the relay is watched through the database instead.
    for (const [uid, p] of this.peers) if (p.status === 'direct' && now - p.lastHeard > TIMEOUT_MS + HEARTBEAT_MS) this.drop(uid, true, true, 'lost');
  }

  /** `why`: tell the DM (a linked player left or lost the link); none = quietly (e.g. they are linking again). */
  private drop(uid: string, emit = true, closePipe = true, why: 'left' | 'lost' | null = null): void {
    const p = this.peers.get(uid);
    if (!p) return;
    this.peers.delete(uid);
    if (why && this.present.has(uid)) {
      this.present.delete(uid);
      if (why === 'lost') this.lostAt.set(uid, Date.now());
      else this.ownScenes.delete(uid);
      this.emitEvent(why, p);
    }
    p.out?.close();
    if (closePipe) p.pipe?.close();
    stopTries(p);
    if (p.status === 'relay') void this.db.remove(`${room(this.code)}/relay/${uid}`).catch(() => {});
    if (emit) this.emitPeers();
  }

  private emitPeers(): void {
    const list = this.players();
    this.peerSubs.forEach((f) => f(list));
  }

  players(): RoomPlayer[] {
    return [...this.peers.values()].map((p) => {
      const r: RoomPlayer = { uid: p.uid, name: p.name, status: p.status };
      if (p.status === 'relay' && p.why) {
        r.why = p.why;
        r.details = p.details;
      }
      return r;
    });
  }

  /** Messages from players (e.g. moving their token), with who sent them. */
  onPlayerMessage(fn: (m: SyncMessage, from: RoomPlayer) => void): () => void {
    this.playerSubs.add(fn);
    return () => this.playerSubs.delete(fn);
  }

  /** Sends to one player only (e.g. which token is theirs). */
  sendTo(uid: string, m: SyncMessage): void {
    if (!this.closed) this.peers.get(uid)?.out?.send(m);
  }

  onPlayers(fn: (p: RoomPlayer[]) => void): () => void {
    this.peerSubs.add(fn);
    fn(this.players());
    return () => this.peerSubs.delete(fn);
  }

  // Transport

  send(m: SyncMessage): void {
    if (this.closed) return;
    let out: Outgoing = m;
    if (m.type === 'map') {
      const prepared = this.prepMap(m.blob).then((blob) => ({ ...m, blob }) as SyncMessage, () => m);
      this.state.map = prepared;
      this.state.standby = false;
      out = prepared;
    } else if (m.type === 'scene') {
      this.state.scene = m;
      this.state.standby = false;
    } else if (m.type === 'camera') {
      if (this.state.scene) this.state.scene = { ...this.state.scene, scene: { ...this.state.scene.scene, camera: m.camera } };
      for (const [uid, sc] of this.ownScenes) this.ownScenes.set(uid, { ...sc, scene: { ...sc.scene, camera: m.camera } });
    } else if (m.type === 'standby') {
      this.state.standby = true;
    } else if (m.type === 'hello' || m.type === 'bye') return;
    for (const p of this.peers.values()) {
      if (!p.out) continue;
      if (m.type === 'heartbeat' && p.status === 'relay') continue;
      if (m.type === 'scene' && this.ownScenes.has(p.uid)) continue;
      p.out.send(out);
    }
  }

  subscribe(fn: (m: SyncMessage) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  /** Leaves the room. `ended`: the DM ended the game (players are told it's over, not to wait). */
  close(ended = false): void {
    if (this.closed) return;
    for (const p of this.peers.values()) p.out?.send({ type: 'dm-closed', ended });
    this.closed = true;
    if (this.beat) clearInterval(this.beat);
    this.offs.forEach((f) => f());
    // Give the goodbye a moment to leave before closing the links.
    const peers = [...this.peers.values()];
    const path = room(this.code);
    setTimeout(() => {
      peers.forEach((p) => {
        p.out?.close();
        p.pipe?.close();
        stopTries(p);
      });
      void this.db.get(`${path}/createdAt`).then((at) => {
        if (at !== this.claimedAt) return; // someone (maybe this browser again) has reopened it since
        void this.db.remove(path).catch(() => {});
        void this.db.cancelOnDisconnect(path).catch(() => {});
      }, () => {});
    }, 300);
    this.peers.clear();
    this.emitPeers();
  }
}

function cleanName(n: unknown): string {
  const s = typeof n === 'string' ? n.trim().slice(0, 40) : '';
  return s || 'Player';
}

export type GuestStatus =
  /** Looking for the game. */
  | 'joining'
  /** No game with this code right now (wrong code, or the DM hasn't started yet / is reconnecting). Keeps watching. */
  | 'waiting-dm'
  | 'direct'
  | 'relay'
  /** Lost the link; trying again. */
  | 'reconnecting'
  /** The DM ended the game. */
  | 'ended'
  /** The game already has the most players. */
  | 'full'
  /** The DM removed this player (they may join again). */
  | 'removed'
  /** The game has a password: ask the player for it (`usePassword`). */
  | 'password'
  /** The password given was wrong. */
  | 'wrong-password'
  /** Can't use remote play here (not set up, unreachable). */
  | 'error';

export interface GuestOptions {
  /** Skip the direct link (testing the relay). */
  forceRelay?: boolean;
  directWaitMs?: number;
  backgroundMs?: number;
  retryMs?: number;
  /** The room's password, if the player already knows it. */
  password?: string;
}

/** One try at a direct link, from the player's side. */
interface Try {
  offer: OfferSide;
  answered: boolean;
  dm: NetInfo | null;
}

/** A player's side: finds the room, links to the DM (directly, else through the relay) and stays linked. */
export class RoomGuest implements Transport {
  status: GuestStatus = 'joining';
  private subs = new Set<(m: SyncMessage) => void>();
  private statusSubs = new Set<(s: GuestStatus) => void>();
  private pipe: Pipe | null = null;
  private out: Outbox | null = null;
  private offs: (() => void)[] = [];
  private attemptOffs: (() => void)[] = [];
  private closed = false;
  private attempt = 0;
  private lastHeard = 0;
  private beat: ReturnType<typeof setInterval> | null = null;
  private sid = '';
  /** On the relay: why there is no direct link. */
  why: LinkWhy | null = null;
  private whySubs = new Set<(w: LinkWhy | null) => void>();
  private retry: (Try & { id: number }) | null = null;
  private tryIds = 0;

  constructor(
    private db: SignalDb,
    private rtc: Rtc | null,
    readonly code: string,
    readonly name: string,
    private opts: GuestOptions = {},
  ) {}

  private set(s: GuestStatus): void {
    // A second wrong password is news too.
    if (this.status === s && s !== 'wrong-password') return;
    this.status = s;
    this.statusSubs.forEach((f) => f(s));
  }

  onStatus(fn: (s: GuestStatus) => void): () => void {
    this.statusSubs.add(fn);
    fn(this.status);
    return () => this.statusSubs.delete(fn);
  }

  /** Why this player is on the relay (null when linked directly or not known). */
  onWhy(fn: (w: LinkWhy | null) => void): () => void {
    this.whySubs.add(fn);
    fn(this.why);
    return () => this.whySubs.delete(fn);
  }

  private setWhy(w: LinkWhy | null, t?: Try | null, player?: NetInfo | null): void {
    if (this.why !== w) {
      this.why = w;
      this.whySubs.forEach((f) => f(w));
    }
    if (w && this.status === 'relay') this.out?.send({ type: 'link', why: w, player: player ?? t?.offer.net ?? null, dm: t?.dm ?? null });
  }

  private reason(t: Try, final: boolean): LinkWhy {
    return relayReason({ player: t.offer.net, dm: t.dm, answered: t.answered, final });
  }

  /** Starts joining; status changes report progress. */
  start(): void {
    this.beat = setInterval(() => this.tick(), HEARTBEAT_MS);
    this.offs.push(
      this.db.onValue(`${room(this.code)}/owner`, (owner) => {
        if (this.closed || this.status === 'ended' || this.status === 'full' || this.status === 'removed' || this.needsPassword()) return;
        if (!owner) {
          // No room: wrong code, or the DM is away. A direct link may still be fine (we're offline from the database
          // while linked directly, so this only fires while we're online).
          if (this.status !== 'direct') {
            this.dropLink();
            this.set('waiting-dm');
          }
        } else if (this.status === 'waiting-dm' || this.status === 'joining') void this.connect();
      }),
    );
  }

  private needsPassword(): boolean {
    return this.status === 'password' || this.status === 'wrong-password';
  }

  /** The password the player typed: tries joining again with it. */
  usePassword(password: string): void {
    this.opts = { ...this.opts, password: cleanPassword(password) };
    if (!this.closed) void this.connect();
  }

  private tick(): void {
    if (this.status === 'direct') {
      this.out?.send({ type: 'hello', screen: this.db.uid });
      if (Date.now() - this.lastHeard > TIMEOUT_MS) void this.reconnect();
    }
  }

  private dropLink(): void {
    this.attemptOffs.forEach((f) => f());
    this.attemptOffs = [];
    this.out?.close();
    this.out = null;
    const p = this.pipe;
    this.pipe = null;
    p?.close();
  }

  private async reconnect(): Promise<void> {
    if (this.closed) return;
    this.dropLink();
    this.set('reconnecting');
    this.db.goOnline();
    // The room watcher reconnects if the room is there; check now too.
    const owner = await this.db.get(`${room(this.code)}/owner`).catch(() => null);
    if (owner) void this.connect();
    else this.set('waiting-dm');
  }

  private async connect(): Promise<void> {
    if (this.closed) return;
    const attempt = ++this.attempt;
    this.dropLink();
    if (this.status !== 'reconnecting') this.set('joining');
    this.db.goOnline();
    const base = `${room(this.code)}/signal/${this.db.uid}`;
    this.sid = Math.random().toString(36).slice(2, 10);
    const stale = () => attempt !== this.attempt || this.closed;
    const password = cleanPassword(this.opts.password);
    try {
      const key = password ? await roomKey(this.code, this.db.uid, password) : null;
      if (stale()) return;
      await this.db.remove(`${room(this.code)}/relay/${this.db.uid}`);
      await this.db.set(base, { name: this.name.slice(0, 40), sid: this.sid, at: Date.now(), ...(key ? { key } : {}) });
      await this.db.onDisconnectRemove(base);
    } catch {
      if (!stale()) this.set('waiting-dm');
      return;
    }
    if (stale()) return;
    this.attemptOffs.push(
      this.db.onValue(`${base}/full`, (v) => {
        if (v === true && !stale()) {
          this.dropLink();
          this.set('full');
        }
      }),
      this.db.onValue(`${base}/denied`, (v) => {
        if ((v !== 'password' && v !== 'wrong') || stale()) return;
        this.attempt++; // this attempt is over
        this.dropLink();
        void this.db.remove(base).catch(() => {});
        this.set(v === 'wrong' && password ? 'wrong-password' : 'password');
      }),
    );
    if (this.opts.forceRelay) return this.useRelay(base, attempt);
    if (!this.rtc) {
      this.useRelay(base, attempt);
      return this.setWhy('player-off', null, { kind: 'none', host: 0, pub: 0 });
    }
    let offer: OfferSide;
    try {
      offer = await this.rtc.offer();
    } catch {
      this.useRelay(base, attempt);
      return this.setWhy('player-off', null, { kind: 'none', host: 0, pub: 0 });
    }
    if (stale()) return offer.close();
    const t: Try = { offer, answered: false, dm: null };
    const waitMs = this.opts.directWaitMs ?? DIRECT_WAIT_MS;
    const bgMs = this.opts.backgroundMs ?? BACKGROUND_MS;
    const timers: ReturnType<typeof setTimeout>[] = [];
    this.attemptOffs.push(() => {
      timers.forEach(clearTimeout);
      if (this.status !== 'direct') offer.close();
    });
    // The relay now; the direct link keeps trying for a while, and the player moves over if it opens.
    const toRelay = () => {
      if (stale() || this.pipe) return;
      this.useRelay(base, attempt);
      const why = this.reason(t, false);
      this.setWhy(why, t);
      if (hopeless(why)) return offer.close();
      timers.push(
        setTimeout(() => {
          if (stale() || this.status !== 'relay') return;
          offer.close();
          this.setWhy(this.reason(t, true), t);
          this.scheduleRetry(attempt);
        }, bgMs),
      );
    };
    this.attemptOffs.push(
      this.db.onValue(`${base}/answer`, (a) => {
        const ans = a as { sid?: string; sdp?: string; net?: unknown } | null;
        if (t.answered || !ans || typeof ans.sdp !== 'string' || ans.sid !== this.sid || stale()) return;
        t.answered = true;
        t.dm = cleanNet(ans.net);
        if (!ans.sdp) {
          // The DM's browser can't link directly: no point waiting.
          t.dm ??= { kind: 'none', host: 0, pub: 0 };
          if (this.status === 'relay') this.setWhy(this.reason(t, true), t);
          else toRelay();
          return;
        }
        void offer.accept(ans.sdp).catch(() => {});
      }),
    );
    timers.push(setTimeout(toRelay, waitMs));
    void this.db.update(base, { offer: offer.sdp }).catch(() => {});
    offer.open.then(
      (pipe) => {
        if (stale() || this.status === 'direct') return pipe.close();
        this.goDirect(pipe, base);
      },
      () => {},
    );
  }

  /** A direct link opened (at first, or later while on the relay). */
  private goDirect(pipe: Pipe, base: string): void {
    const old = this.pipe;
    this.out?.close();
    this.attach(pipe, 'direct');
    old?.close();
    this.retry = null;
    this.setWhy(null);
    // Linked: leave the database (it only counts connections that stay), until we need it again.
    const relay = `${room(this.code)}/relay/${this.db.uid}`;
    void this.db
      .cancelOnDisconnect(base)
      .then(() => this.db.remove(base))
      .then(() => (old?.kind === 'relay' ? this.db.remove(relay) : undefined))
      .catch(() => {})
      .finally(() => {
        if (this.status === 'direct') this.db.goOffline();
      });
  }

  /** On the relay: try a direct link again later (the offer and answer go through the relay itself). */
  private scheduleRetry(attempt: number): void {
    if (!this.rtc || hopeless(this.why)) return;
    const rtc = this.rtc;
    const stale = () => attempt !== this.attempt || this.closed || this.status !== 'relay';
    const base = `${room(this.code)}/signal/${this.db.uid}`;
    const timer = setTimeout(async () => {
      if (stale()) return;
      let offer: OfferSide;
      try {
        offer = await rtc.offer();
      } catch {
        return;
      }
      if (stale()) return offer.close();
      const id = ++this.tryIds;
      const t = { id, offer, answered: false, dm: null };
      this.retry = t;
      this.out?.send({ type: 'rtc-offer', id, sdp: offer.sdp });
      const done = setTimeout(() => {
        if (this.retry === t) this.retry = null;
        if (stale()) return;
        offer.close();
        // Keep the reason shown unless this try learned something new.
        if (t.answered) this.setWhy(this.reason(t, true), t);
        this.scheduleRetry(attempt);
      }, (this.opts.directWaitMs ?? DIRECT_WAIT_MS) + (this.opts.backgroundMs ?? BACKGROUND_MS));
      this.attemptOffs.push(() => {
        clearTimeout(done);
        if (this.status !== 'direct') offer.close();
      });
      offer.open.then(
        (pipe) => {
          if (stale()) return pipe.close();
          clearTimeout(done);
          this.goDirect(pipe, base);
        },
        () => {},
      );
    }, this.opts.retryMs ?? RETRY_MS);
    this.attemptOffs.push(() => clearTimeout(timer));
  }

  private onRetryAnswer(m: Extract<SyncMessage, { type: 'rtc-answer' }>): void {
    const t = this.retry;
    if (!t || t.id !== m.id || t.answered || typeof m.sdp !== 'string') return;
    t.answered = true;
    t.dm = cleanNet(m.net);
    if (!m.sdp) {
      this.retry = null;
      t.offer.close();
      t.dm ??= { kind: 'none', host: 0, pub: 0 };
      this.setWhy(this.reason(t, true), t);
      return;
    }
    void t.offer.accept(m.sdp).catch(() => {});
  }

  private useRelay(base: string, attempt: number): void {
    if (attempt !== this.attempt || this.closed) return;
    const pipe = relayPipe(this.db, `${room(this.code)}/relay/${this.db.uid}`, 'toDm', 'toPlayer');
    this.attach(pipe, 'relay');
    void this.db.update(base, { relay: true }).catch(() => {});
    // If our link to the database drops, the server removes our entry and the DM lets us go: link again once back.
    let wasDown = false;
    this.attemptOffs.push(
      this.db.onConnected((c) => {
        if (!c) wasDown = true;
        else if (wasDown && attempt === this.attempt && !this.closed && this.status === 'relay') {
          wasDown = false;
          void this.reconnect();
        }
      }),
    );
  }

  private attach(pipe: Pipe, status: 'direct' | 'relay'): void {
    this.pipe = pipe;
    this.out = new Outbox(pipe, status === 'relay' ? RELAY_GAP_MS : 0);
    this.lastHeard = Date.now();
    readPipe(pipe, (m) => {
      if (m.type === 'rtc-answer') return this.onRetryAnswer(m);
      if (m.type === 'removed') {
        this.dropLink();
        this.set('removed');
        this.db.goOnline();
        void this.db.remove(`${room(this.code)}/signal/${this.db.uid}`).catch(() => {});
        return;
      }
      if (m.type === 'dm-closed') {
        if (m.ended) {
          this.dropLink();
          this.set('ended');
          this.db.goOnline();
        } else void this.reconnect();
      }
      this.subs.forEach((f) => f(m));
    }, () => {
      this.lastHeard = Date.now();
    });
    pipe.onClose(() => {
      if (this.pipe === pipe && this.status !== 'ended' && this.status !== 'removed') void this.reconnect();
    });
    this.set(status);
  }

  // Transport

  send(m: SyncMessage): void {
    this.out?.send(m);
  }

  subscribe(fn: (m: SyncMessage) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  close(): void {
    if (this.closed) return;
    this.out?.send({ type: 'bye', screen: this.db.uid });
    this.closed = true;
    if (this.beat) clearInterval(this.beat);
    this.offs.forEach((f) => f());
    const pipe = this.pipe;
    this.attemptOffs.forEach((f) => f());
    this.db.goOnline();
    // Give the goodbye a moment to arrive first (else the DM sees the entry go and thinks the link was lost).
    setTimeout(() => {
      pipe?.close();
      void this.db.remove(`${room(this.code)}/signal/${this.db.uid}`).catch(() => {});
    }, 200);
  }
}
