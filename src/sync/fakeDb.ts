import type { SignalDb } from './signalDb';

/**
 * An in-memory stand-in for the Firebase Realtime Database, for tests and for trying remote play locally with
 * `?fakeRoom` (dev builds only). `fakeServer()` is one database; `fakeServer().client()` is one browser tab.
 * `crossTabServer()` mirrors writes between tabs of this browser with a BroadcastChannel.
 */

type Tree = Record<string, unknown>;
type Op = { kind: 'set'; path: string; value: unknown };

const parts = (p: string) => p.split('/').filter(Boolean);
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

function read(tree: Tree, path: string): unknown {
  let cur: unknown = tree;
  for (const k of parts(path)) {
    if (!cur || typeof cur !== 'object') return null;
    cur = (cur as Tree)[k];
  }
  return cur === undefined ? null : cur;
}

/** Writes value (null removes) and prunes empty parents, like Firebase. */
function write(tree: Tree, path: string, value: unknown): void {
  const ks = parts(path);
  const stack: Tree[] = [tree];
  let cur = tree;
  for (const k of ks.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') {
      if (value === null) return;
      cur[k] = {};
    }
    cur = cur[k] as Tree;
    stack.push(cur);
  }
  const last = ks[ks.length - 1];
  if (value === null || value === undefined || (typeof value === 'object' && Object.keys(value as object).length === 0)) delete cur[last];
  else cur[last] = clone(value);
  for (let i = stack.length - 1; i > 0; i--) {
    if (Object.keys(stack[i]).length === 0) delete stack[i - 1][ks[i - 1]];
    else break;
  }
}

let pushCounter = 0;
function pushKey(): string {
  // Time-ordered like Firebase push ids.
  return `${Date.now().toString(36).padStart(9, '0')}${(pushCounter++).toString(36).padStart(5, '0')}${Math.random().toString(36).slice(2, 6)}`;
}

export interface FakeServer {
  tree: Tree;
  client(uid?: string): FakeClient;
  /** Applied by a client (or arriving from another tab). */
  apply(op: Op, fromOtherTab?: boolean): void;
  listeners: Set<() => void>;
}

export interface FakeClient extends SignalDb {
  /** Drops this client's connection: runs its disconnect actions (tests). */
  disconnect(): void;
  /** Whether it's online. */
  readonly online: boolean;
}

export function fakeServer(broadcast?: (op: Op) => void): FakeServer {
  const server: FakeServer = {
    tree: {},
    listeners: new Set(),
    apply(op, fromOtherTab) {
      write(server.tree, op.path, op.value);
      if (!fromOtherTab) broadcast?.(op);
      for (const l of [...server.listeners]) l();
    },
    client: (uid) => makeClient(server, uid ?? `u${Math.random().toString(36).slice(2, 10)}`),
  };
  return server;
}

function makeClient(server: FakeServer, uid: string): FakeClient {
  let online = true;
  const onDisc = new Map<string, unknown>();
  const connWatchers = new Set<(c: boolean) => void>();
  const watchers = new Set<() => void>();
  const later = (fn: () => void) => queueMicrotask(fn);
  const op = (path: string, value: unknown) => {
    if (!online) return Promise.resolve(); // a real client queues; tests don't need that
    server.apply({ kind: 'set', path, value });
    return Promise.resolve();
  };
  const watch = (fn: () => void) => {
    const run = () => {
      if (online) fn();
    };
    server.listeners.add(run);
    watchers.add(run);
    return () => {
      server.listeners.delete(run);
      watchers.delete(run);
    };
  };
  const runDisconnect = () => {
    for (const [p, v] of onDisc) server.apply({ kind: 'set', path: p, value: v });
    onDisc.clear();
  };
  const client: FakeClient = {
    uid,
    get online() {
      return online;
    },
    get: async (p) => clone(read(server.tree, p)),
    set: (p, v) => op(p, v),
    update: async (p, values) => {
      for (const [k, v] of Object.entries(values)) await op(`${p}/${k}`, v);
    },
    remove: (p) => op(p, null),
    push: async (p, v) => {
      const key = pushKey();
      await op(`${p}/${key}`, v);
      return key;
    },
    onValue(p, fn) {
      let last: string | undefined;
      const check = () => {
        const v = read(server.tree, p);
        const s = JSON.stringify(v);
        if (s === last) return;
        last = s;
        const copy = clone(v);
        later(() => fn(copy));
      };
      const off = watch(check);
      check();
      return () => {
        off();
      };
    },
    onChildAdded(p, fn) {
      const seen = new Set<string>();
      const check = () => {
        const v = read(server.tree, p);
        const keys = v && typeof v === 'object' ? Object.keys(v as Tree).sort() : [];
        for (const k of [...seen]) if (!keys.includes(k)) seen.delete(k);
        for (const k of keys) {
          if (seen.has(k)) continue;
          seen.add(k);
          const copy = clone((v as Tree)[k]);
          later(() => fn(k, copy));
        }
      };
      const off = watch(check);
      check();
      return off;
    },
    onDisconnectRemove: async (p) => {
      onDisc.set(p, null);
    },
    onDisconnectSet: async (p, v) => {
      onDisc.set(p, clone(v));
    },
    cancelOnDisconnect: async (p) => {
      for (const k of [...onDisc.keys()]) if (k === p || k.startsWith(`${p}/`)) onDisc.delete(k);
    },
    onConnected(fn) {
      connWatchers.add(fn);
      later(() => fn(online));
      return () => connWatchers.delete(fn);
    },
    goOffline() {
      if (!online) return;
      runDisconnect();
      online = false;
      connWatchers.forEach((f) => later(() => f(false)));
    },
    goOnline() {
      if (online) return;
      online = true;
      connWatchers.forEach((f) => later(() => f(true)));
      watchers.forEach((w) => w());
    },
    disconnect() {
      runDisconnect();
    },
  };
  return client;
}

/** One fake database shared by this browser's tabs (dev `?fakeRoom`). */
export function crossTabServer(name = 'battlegrounds:fakeRoomDb'): FakeServer {
  const ch = new BroadcastChannel(name);
  type Msg = { kind: 'op'; op: Op } | { kind: 'sync-req' } | { kind: 'snapshot'; tree: Tree };
  const server = fakeServer((op) => ch.postMessage({ kind: 'op', op } satisfies Msg));
  let synced = false;
  ch.onmessage = (e: MessageEvent<Msg>) => {
    const m = e.data;
    if (m.kind === 'op') server.apply(m.op, true);
    else if (m.kind === 'sync-req') {
      if (Object.keys(server.tree).length) ch.postMessage({ kind: 'snapshot', tree: server.tree } satisfies Msg);
    } else if (m.kind === 'snapshot' && !synced) {
      synced = true;
      for (const [k, v] of Object.entries(m.tree)) server.apply({ kind: 'set', path: k, value: v }, true);
    }
  };
  ch.postMessage({ kind: 'sync-req' } satisfies Msg);
  return server;
}
