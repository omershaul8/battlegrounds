import type { SyncMessage } from './transport';

/**
 * Remote play sends messages as text frames (over a WebRTC data channel or the Firebase relay). Most messages are one
 * frame; a map picture, and any long message, is split into pieces small enough for both.
 */
export const CHUNK_BYTES = 48 * 1024; // 64 KB once in base64
/**
 * Longer messages (a scene on a big map carries long lists of squares) are cut into pieces of this many characters:
 * browsers refuse a single data-channel message over 64–256 KB, and a character can take up to 3 bytes.
 */
export const TEXT_PIECE = 16 * 1024;

type Frame =
  /** A message; `p` = its scene's square lists are packed (see packCells). */
  | { k: 'm'; m: SyncMessage; p?: 1 }
  | { k: 'mh'; id: string; type: string; n: number; size: number }
  | { k: 'mc'; id: string; i: number; d: string }
  /** A piece of a long message (`n` pieces, sent in order). */
  | { k: 'tp'; id: string; i: number; n: number; d: string };

let pieceId = 0;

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

/**
 * Square lists ("x,y" keys) as rows of runs: "y:x0-x1,x2;y2:…". A scene on a big map lists tens of thousands of
 * squares (revealed, explored, dim); as runs that is a few hundred characters.
 */
export function packCells(keys: string[]): string {
  const rows = new Map<number, number[]>();
  for (const k of keys) {
    const i = k.indexOf(',');
    const x = Number(k.slice(0, i));
    const y = Number(k.slice(i + 1));
    if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
    const r = rows.get(y);
    if (r) r.push(x);
    else rows.set(y, [x]);
  }
  const out: string[] = [];
  for (const [y, xs] of rows) {
    xs.sort((a, b) => a - b);
    const runs: string[] = [];
    let a = xs[0];
    let b = a;
    for (let i = 1; i <= xs.length; i++) {
      const x = xs[i];
      if (x === b || x === b + 1) {
        b = x;
        continue;
      }
      runs.push(a === b ? `${a}` : `${a}-${b}`);
      a = b = x;
    }
    out.push(`${y}:${runs.join(',')}`);
  }
  return out.join(';');
}

export function unpackCells(packed: string): string[] {
  const out: string[] = [];
  if (!packed) return out;
  for (const row of packed.split(';')) {
    const [ys, runs] = row.split(':');
    const y = Number(ys);
    if (!Number.isInteger(y) || !runs) continue;
    for (const run of runs.split(',')) {
      const dash = run.indexOf('-', 1);
      const a = Number(dash < 0 ? run : run.slice(0, dash));
      const b = dash < 0 ? a : Number(run.slice(dash + 1));
      if (!Number.isInteger(a) || !Number.isInteger(b) || b < a || b - a > 100_000) continue;
      for (let x = a; x <= b; x++) out.push(`${x},${y}`);
    }
  }
  return out;
}

type Scene = Extract<SyncMessage, { type: 'scene' }>;

/** A scene with its square lists packed (the lists become strings). */
function packScene(m: Scene): Scene {
  const sc = m.scene;
  const fog = sc.fog as typeof sc.fog & Record<string, unknown>;
  return {
    ...m,
    scene: {
      ...sc,
      fog: { ...fog, revealed: packCells(fog.revealed) as unknown as string[], ...(fog.explored ? { explored: packCells(fog.explored) as unknown as string[] } : {}) },
      ...(sc.dimCells ? { dimCells: packCells(sc.dimCells) as unknown as string[] } : {}),
    },
  };
}

function unpackScene(m: Scene): Scene {
  const sc = m.scene;
  const str = (v: unknown) => (typeof v === 'string' ? unpackCells(v) : Array.isArray(v) ? (v as string[]) : []);
  return {
    ...m,
    scene: {
      ...sc,
      fog: { ...sc.fog, revealed: str(sc.fog?.revealed), ...(sc.fog?.explored !== undefined ? { explored: str(sc.fog.explored) } : {}) },
      ...(sc.dimCells !== undefined ? { dimCells: str(sc.dimCells) } : {}),
    },
  };
}

/** A message as frames. `map` messages are async (the picture is read); a long message is cut into pieces. */
export function encode(m: SyncMessage, piece = TEXT_PIECE): string[] | Promise<string[]> {
  if (m.type === 'map') return mapToFrames(m.mapId, m.blob);
  const whole = JSON.stringify((m.type === 'scene' && m.scene?.fog ? { k: 'm', m: packScene(m), p: 1 } : { k: 'm', m }) satisfies Frame);
  if (whole.length <= piece) return [whole];
  const id = `${Date.now().toString(36)}${(pieceId++).toString(36)}`;
  const n = Math.ceil(whole.length / piece);
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(JSON.stringify({ k: 'tp', id, i, n, d: whole.slice(i * piece, (i + 1) * piece) } satisfies Frame));
  return out;
}

/** The message a frame carries (packed square lists unpacked). */
function open(f: Extract<Frame, { k: 'm' }>): SyncMessage {
  return f.p && f.m?.type === 'scene' && f.m.scene ? unpackScene(f.m) : f.m;
}

/** Puts frames back together into messages. Pieces of a map that was replaced before it finished are dropped. */
export class Decoder {
  private map: { id: string; type: string; parts: (Uint8Array | undefined)[]; got: number } | null = null;
  private text: { id: string; parts: string[]; got: number } | null = null;

  /** Returns the message the frame completes, if any. Unknown or broken frames are ignored. */
  push(text: string): SyncMessage | null {
    let f: Frame;
    try {
      f = JSON.parse(text) as Frame;
    } catch {
      return null;
    }
    if (f.k === 'm') return open(f);
    if (f.k === 'tp') {
      if (!this.text || this.text.id !== f.id) {
        if (!Number.isInteger(f.n) || f.n < 1 || f.n > 10_000) return null;
        this.text = { id: f.id, parts: new Array(f.n), got: 0 };
      }
      const t = this.text;
      if (f.i < 0 || f.i >= t.parts.length || t.parts[f.i] !== undefined || typeof f.d !== 'string') return null;
      t.parts[f.i] = f.d;
      t.got++;
      if (t.got < t.parts.length) return null;
      this.text = null;
      try {
        const whole = JSON.parse(t.parts.join('')) as Frame;
        return whole.k === 'm' ? open(whole) : null;
      } catch {
        return null;
      }
    }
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
