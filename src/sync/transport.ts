import type { PlayerScene } from '../lib/playerView';
import type { Camera } from '../types';

/** Messages between the DM screen and players screens. */
export type SyncMessage =
  /** A players screen announcing itself; sent on open and then every few seconds. */
  | { type: 'hello'; screen: string }
  /** A players screen closing. */
  | { type: 'bye'; screen: string }
  /** The map image, sent when a players screen connects or the map changes. */
  | { type: 'map'; mapId: string; blob: Blob }
  /** What to draw. */
  | { type: 'scene'; mapId: string; scene: PlayerScene }
  /** Only the camera moved (the DM panned or zoomed): the last scene with this camera. */
  | { type: 'camera'; camera: Camera | null }
  /** The DM isn't ready to show anything: players see the loading screen. Sent instead of map and scene. */
  | { type: 'standby' }
  /** The DM screen is still there. */
  | { type: 'heartbeat' }
  /** The DM screen closed or left split-screen mode. `ended`: the DM ended a remote game for good. */
  | { type: 'dm-closed'; ended?: boolean }
  /** Remote play: "everyone look here" — players' screens pan there once. */
  | { type: 'look'; camera: Camera };

/** How screens talk. Phase 1 uses a BroadcastChannel; remote play will add a network transport. */
export interface Transport {
  send(msg: SyncMessage): void;
  subscribe(fn: (msg: SyncMessage) => void): () => void;
  close(): void;
}

export const HEARTBEAT_MS = 2000;
/** A screen not heard from for this long counts as gone. */
export const TIMEOUT_MS = 6000;
