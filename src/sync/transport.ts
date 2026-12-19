import type { PlayerScene, SharedRoll } from '../lib/playerView';
import type { Camera, Token } from '../types';
import type { MovementReach } from '../lib/renderScene';
import type { PlayerMeasure } from '../lib/measures';
import type { LinkWhy, NetInfo } from './netCheck';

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
  /** Remote play, DM → one player: the tokens they control (none yet = empty), and whether shared measuring is allowed. */
  | {
      type: 'you'; tokens: OwnToken[];
      /** False: the DM has hidden players' shared measurements. */
      shareRuler?: boolean;
    }
  /** Remote play, player → DM: the token they are working with now (decides which character they see through). */
  | { type: 'select'; tokenId: string }
  /**
   * Remote play, player → DM: a change made on their token card (`checkpoint` alone = they started typing in a field:
   * one undo step for the DM).
   */
  | { type: 'token-edit'; tokenId: string; patch?: Partial<Token>; checkpoint?: boolean }
  /** Remote play, DM → one player: the DM removed them from the game (they may join again). */
  | { type: 'removed' }
  /** Remote play, player → DM: the measurement they show everyone (null = none now). */
  | { type: 'measure'; measure: PlayerMeasure | null }
  /** A ping: a pulse on the map for everyone for a few seconds (grid coordinates). The DM fills in `by` and `color`. */
  | { type: 'ping'; id: number; x: number; y: number; by?: string; color?: string }
  /** Remote play, player → DM: a dice roll the player chose to show everyone. */
  | { type: 'roll'; roll: SharedRoll }
  /** Remote play, player → DM: their initiative roll (fills their place in the turn order). */
  | { type: 'initiative'; tokenId: string; total: number; text: string }
  /** Remote play, player → DM: drag my token to this square. `start` begins a new move (one undo step for the DM). */
  | { type: 'move'; tokenId: string; x: number; y: number; start?: boolean }
  /** Player → DM (remote, on the relay): why there is no direct link, and what each side's network looks like. */
  | { type: 'link'; why: LinkWhy | null; player: NetInfo | null; dm: NetInfo | null }
  /** Player → DM over the relay: another try at a direct link. */
  | { type: 'rtc-offer'; id: number; sdp: string }
  /** DM → player over the relay: the answer to that try (sdp '' = the DM's browser can't link directly). */
  | { type: 'rtc-answer'; id: number; sdp: string; net: NetInfo | null };

/** One of a remote player's tokens, as the DM tells them about it. */
export interface OwnToken {
  id: string;
  /** They may move it now; else `note` says why. */
  canMove: boolean;
  note?: string;
  /** Its range when it can't move now (drawn fainter). */
  reach?: MovementReach | null;
  /** In combat and its initiative isn't in yet: roll d20 + this bonus. */
  initiative?: { bonus: number } | null;
  /** The token as its card shows it (DM-only fields left out). */
  card: Token;
}

/** How screens talk. Phase 1 uses a BroadcastChannel; remote play will add a network transport. */
export interface Transport {
  send(msg: SyncMessage): void;
  subscribe(fn: (msg: SyncMessage) => void): () => void;
  close(): void;
}

export const HEARTBEAT_MS = 2000;
/** A screen not heard from for this long counts as gone. */
export const TIMEOUT_MS = 6000;
