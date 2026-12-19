/**
 * Direct browser-to-browser links (WebRTC data channels). The introduction (offer/answer) travels through the room in
 * the database; we wait for all connection candidates before sending, so each side writes just once.
 * Tests use `fakeRtc()`, which links in memory and can pretend the network blocks direct links.
 */

import { netFromSdp, type NetInfo, type NetKind } from './netCheck';

/** A two-way text pipe (a data channel, or the relay through the database). */
export interface Pipe {
  send(text: string): void;
  onMessage(fn: (text: string) => void): void;
  onClose(fn: () => void): void;
  /** Bytes waiting to go out (backpressure). */
  buffered(): number;
  close(): void;
  readonly kind: 'direct' | 'relay';
}

export interface OfferSide {
  sdp: string;
  /** What this side's network looks like (from its own candidates). */
  net: NetInfo;
  /** How the link check is going (RTCIceConnectionState). */
  ice(): string;
  accept(answerSdp: string): Promise<void>;
  open: Promise<Pipe>;
  close(): void;
}
export interface AnswerSide {
  sdp: string;
  net: NetInfo;
  ice(): string;
  open: Promise<Pipe>;
  close(): void;
}
export interface Rtc {
  offer(): Promise<OfferSide>;
  answer(offerSdp: string): Promise<AnswerSide>;
}

const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const GATHER_MS = 3000;

function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      clearTimeout(t);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    // Good enough after a few seconds: the candidates found so far usually include the working one.
    const t = setTimeout(done, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function channelPipe(pc: RTCPeerConnection, ch: RTCDataChannel): Promise<Pipe> {
  return new Promise((resolve, reject) => {
    const closeFns: (() => void)[] = [];
    let closed = false;
    const fireClose = () => {
      if (closed) return;
      closed = true;
      closeFns.forEach((f) => f());
    };
    const pipe: Pipe = {
      kind: 'direct',
      send: (t) => {
        if (ch.readyState === 'open') ch.send(t);
      },
      onMessage: (fn) => {
        ch.onmessage = (e) => fn(String(e.data));
      },
      onClose: (fn) => void closeFns.push(fn),
      buffered: () => ch.bufferedAmount,
      close: () => {
        try {
          ch.close();
        } catch {
          /* already closed */
        }
        pc.close();
        fireClose();
      },
    };
    ch.onopen = () => resolve(pipe);
    ch.onclose = () => {
      fireClose();
      reject(new Error('closed'));
    };
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        fireClose();
        reject(new Error(pc.connectionState));
      }
    });
  });
}

/** Real WebRTC, or null where the browser has none. */
export function browserRtc(): Rtc | null {
  if (typeof RTCPeerConnection === 'undefined') return null;
  return {
    async offer() {
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const ch = pc.createDataChannel('battlegrounds', { ordered: true });
      const open = channelPipe(pc, ch);
      open.catch(() => {});
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      const sdp = pc.localDescription!.sdp;
      return {
        sdp,
        net: netFromSdp(sdp),
        ice: () => pc.iceConnectionState,
        accept: (sdp) => pc.setRemoteDescription({ type: 'answer', sdp }),
        open,
        close: () => pc.close(),
      };
    },
    async answer(offerSdp) {
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const open = new Promise<Pipe>((resolve, reject) => {
        pc.ondatachannel = (e) => channelPipe(pc, e.channel).then(resolve, reject);
        pc.addEventListener('connectionstatechange', () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') reject(new Error(pc.connectionState));
        });
      });
      open.catch(() => {});
      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      const sdp = pc.localDescription!.sdp;
      return { sdp, net: netFromSdp(sdp), ice: () => pc.iceConnectionState, open, close: () => pc.close() };
    },
  };
}

/** Two pipes joined in memory. */
export function pipePair(kind: Pipe['kind'] = 'direct'): [Pipe, Pipe] {
  const make = () => ({ msg: [] as ((t: string) => void)[], close: [] as (() => void)[], closed: false });
  const a = make();
  const b = make();
  const side = (me: typeof a, other: typeof a): Pipe => ({
    kind,
    send: (t) => {
      if (!me.closed && !other.closed) queueMicrotask(() => other.msg.forEach((f) => f(t)));
    },
    onMessage: (fn) => void me.msg.push(fn),
    onClose: (fn) => void me.close.push(fn),
    buffered: () => 0,
    close: () => {
      for (const s of [me, other]) {
        if (s.closed) continue;
        s.closed = true;
        s.close.forEach((f) => f());
      }
    },
  });
  return [side(a, b), side(b, a)];
}

/**
 * In-memory WebRTC for tests. `blocked` = the network never lets a direct link through (can be changed later);
 * `delayMs` = links take this long to open; `offerNet` / `answerNet` = what each side's network looks like.
 */
export function fakeRtc(
  opts: { blocked?: boolean; delayMs?: number; offerNet?: NetKind; answerNet?: NetKind } = {},
): Rtc & { blocked: boolean; delayMs: number } {
  const pending = new Map<string, { resolve: (p: Pipe) => void; peer?: (p: Pipe) => void; state: string }>();
  let n = 0;
  const net = (kind: NetKind = 'open'): NetInfo => ({ kind, host: kind === 'none' ? 0 : 1, pub: kind === 'open' || kind === 'strict' ? 1 : 0 });
  const rtc = {
    blocked: !!opts.blocked,
    delayMs: opts.delayMs ?? 0,
    async offer(): Promise<OfferSide> {
      const sdp = `fake-offer-${n++}`;
      let resolve!: (p: Pipe) => void;
      const open = new Promise<Pipe>((r) => (resolve = r));
      const e = { resolve, state: 'new' } as { resolve: (p: Pipe) => void; peer?: (p: Pipe) => void; state: string };
      pending.set(sdp, e);
      return {
        sdp,
        net: net(opts.offerNet),
        ice: () => e.state,
        accept: async () => {
          if (!pending.has(sdp)) return;
          e.state = 'checking';
          if (rtc.blocked) {
            setTimeout(() => {
              if (e.state === 'checking') e.state = 'failed';
            }, rtc.delayMs + 20);
            return;
          }
          setTimeout(() => {
            if (!pending.has(sdp)) return;
            e.state = 'connected';
            const [mine, theirs] = pipePair();
            e.resolve(mine);
            e.peer?.(theirs);
          }, rtc.delayMs);
        },
        open,
        close: () => {
          pending.delete(sdp);
          e.state = 'closed';
        },
      };
    },
    async answer(offerSdp: string): Promise<AnswerSide> {
      let resolve!: (p: Pipe) => void;
      const open = new Promise<Pipe>((r) => (resolve = r));
      const e = pending.get(offerSdp);
      if (e) e.peer = resolve;
      return { sdp: `answer-to-${offerSdp}`, net: net(opts.answerNet), ice: () => e?.state ?? 'new', open, close: () => {} };
    },
  };
  return rtc;
}
