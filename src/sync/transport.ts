import type { PlayerScene, SharedRoll } from '../lib/playerView';
import type { Camera, Ruler, Token } from '../types';
import type { MovementReach } from '../lib/renderScene';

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
  | { type: 'look'; camera: Camera }
  /**
   * Remote play, DM → one player: the token they move (null = none yet), whether they may move it now (else `note`
   * says why), and their own range when it isn't their turn (drawn fainter).
   */
  | {
      type: 'you'; tokenId: string | null; canMove: boolean; note?: string; reach?: MovementReach | null;
      /** In combat and their initiative isn't in yet: roll d20 + this bonus. */
      initiative?: { bonus: number } | null;
      /** False: the DM has hidden players' shared measurements. */
      shareRuler?: boolean;
      /** Their token as its card shows it (DM-only fields left out). */
      card?: Token | null;
    }
  /**
   * Remote play, player → DM: a change made on their token card (`checkpoint` alone = they started typing in a field:
   * one undo step for the DM).
   */
  | { type: 'token-edit'; tokenId: string; patch?: Partial<Token>; checkpoint?: boolean }
  /** Remote play, DM → one player: the DM removed them from the game (they may join again). */
  | { type: 'removed' }
  /** Remote play, player → DM: the measurement they show everyone (null = none now). */
  | { type: 'ruler'; ruler: Ruler | null }
  /** A ping: a pulse on the map for everyone for a few seconds (grid coordinates). The DM fills in `by` and `color`. */
  | { type: 'ping'; id: number; x: number; y: number; by?: string; color?: string }
  /** Remote play, player → DM: a dice roll the player chose to show everyone. */
  | { type: 'roll'; roll: SharedRoll }
  /** Remote play, player → DM: their initiative roll (fills their place in the turn order). */
  | { type: 'initiative'; tokenId: string; total: number; text: string }
  /** Remote play, player → DM: drag my token to this square. `start` begins a new move (one undo step for the DM). */
  | { type: 'move'; tokenId: string; x: number; y: number; start?: boolean };

/** How screens talk. Phase 1 uses a BroadcastChannel; remote play will add a network transport. */
export interface Transport {
  send(msg: SyncMessage): void;
  subscribe(fn: (msg: SyncMessage) => void): () => void;
  close(): void;
}

export const HEARTBEAT_MS = 2000;
/** A screen not heard from for this long counts as gone. */
export const TIMEOUT_MS = 6000;
