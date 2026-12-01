import type { SyncMessage, Transport } from './transport';

/** Windows of this app in the same browser. Returns null where BroadcastChannel is unavailable. */
export function createLocalChannel(name = 'battlegrounds'): Transport | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  const ch = new BroadcastChannel(name);
  const listeners = new Set<(m: SyncMessage) => void>();
  ch.onmessage = (e: MessageEvent<SyncMessage>) => listeners.forEach((fn) => fn(e.data));
  return {
    send: (m) => ch.postMessage(m),
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    close: () => {
      listeners.clear();
      ch.close();
    },
  };
}
