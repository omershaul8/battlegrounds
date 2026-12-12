import type { SyncMessage } from './transport';

/**
 * Remote play sends messages as text frames (over a WebRTC data channel or the Firebase relay). Most messages are one
 * frame; a map picture is split into pieces small enough for both.
 */
export const CHUNK_BYTES = 48 * 1024; // 64 KB once in base64

type Frame =
  | { k: 'm'; m: SyncMessage }
  | { k: 'mh'; id: string; type: string; n: number; size: number }
  | { k: 'mc'; id: string; i: number; d: string };

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const mapFrames = new WeakMap<Blob, Map<string, Promise<string[]>>>();

/** The frames for a map picture (made once per picture and reused for every player). */
export function mapToFrames(mapId: string, blob: Blob, chunk = CHUNK_BYTES): Promise<string[]> {
  let byId = mapFrames.get(blob);
  if (!byId) mapFrames.set(blob, (byId = new Map()));
  let p = byId.get(mapId);
  if (!p) {
    p = blob.arrayBuffer().then((buf) => {
      const bytes = new Uint8Array(buf);
      const n = Math.max(1, Math.ceil(bytes.length / chunk));
      const frames: string[] = [JSON.stringify({ k: 'mh', id: mapId, type: blob.type, n, size: bytes.length } satisfies Frame)];
      for (let i = 0; i < n; i++) {
        frames.push(JSON.stringify({ k: 'mc', id: mapId, i, d: bytesToBase64(bytes.subarray(i * chunk, (i + 1) * chunk)) } satisfies Frame));
      }
      return frames;
    });
    byId.set(mapId, p);
  }
  return p;
}

/** A message as frames. `map` messages are async (the picture is read); everything else is one frame. */
export function encode(m: SyncMessage): string[] | Promise<string[]> {
  if (m.type === 'map') return mapToFrames(m.mapId, m.blob);
  return [JSON.stringify({ k: 'm', m } satisfies Frame)];
}

/** Puts frames back together into messages. Pieces of a map that was replaced before it finished are dropped. */
export class Decoder {
  private map: { id: string; type: string; parts: (Uint8Array | undefined)[]; got: number } | null = null;

  /** Returns the message the frame completes, if any. Unknown or broken frames are ignored. */
  push(text: string): SyncMessage | null {
    let f: Frame;
    try {
      f = JSON.parse(text) as Frame;
    } catch {
      return null;
    }
    if (f.k === 'm') return f.m;
    if (f.k === 'mh') {
      this.map = { id: f.id, type: f.type, parts: new Array(f.n), got: 0 };
      return null;
    }
    if (f.k === 'mc' && this.map && f.id === this.map.id && !this.map.parts[f.i]) {
      this.map.parts[f.i] = base64ToBytes(f.d);
      this.map.got++;
      if (this.map.got === this.map.parts.length) {
        const { id, type, parts } = this.map;
        this.map = null;
        return { type: 'map', mapId: id, blob: new Blob(parts as BlobPart[], { type }) };
      }
    }
    return null;
  }

  /** How much of a map being received has arrived (0–1), or null when none is coming. */
  progress(): number | null {
    return this.map ? this.map.got / this.map.parts.length : null;
  }
}
