import { describe, expect, it } from 'vitest';
import { cleanNet, netDetails, netFromSdp, relayReason, whyText, type NetInfo } from './netCheck';

const sdp = (...cands: string[]) => ['v=0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', ...cands.map((c) => `a=candidate:${c}`)].join('\r\n');
const host = (f = '1', port = 50000) => `${f} 1 udp 2122260223 4b1c-uuid.local ${port} typ host generation 0`;
const pub = (f: string, port: number, ip = '203.0.113.5', raddr = '0.0.0.0', rport = 0) =>
  `${f} 1 udp 1686052607 ${ip} ${port} typ srflx raddr ${raddr} rport ${rport} generation 0`;

describe('reading what a network looks like', () => {
  it('no candidates at all: direct links are turned off', () => {
    expect(netFromSdp(sdp()).kind).toBe('none');
  });

  it('only local addresses: the address lookup never answered', () => {
    expect(netFromSdp(sdp(host(), host('2', 50001))).kind).toBe('local');
    // TCP host candidates alone are still "local".
    expect(netFromSdp(sdp('9 1 tcp 1518280447 4b1c-uuid.local 9 typ host tcptype active')).kind).toBe('local');
  });

  it('a public address: open (the same address and port from both lookup servers shows once)', () => {
    const n = netFromSdp(sdp(host('1'), pub('7', 61000)));
    expect(n).toEqual({ kind: 'open', host: 1, pub: 1 });
  });

  it('the same local socket gets a different public port per lookup server: strict', () => {
    // Chrome hides the local socket but the candidates share a foundation.
    expect(netFromSdp(sdp(host('1'), pub('7', 61000), pub('7', 61007))).kind).toBe('strict');
    // Firefox names the local socket.
    expect(netFromSdp(sdp(pub('1', 61000, '203.0.113.5', '192.168.1.4', 50000), pub('2', 61010, '203.0.113.5', '192.168.1.4', 50000))).kind).toBe('strict');
  });

  it('two local sockets (two adapters) with their own public ports are not strict', () => {
    expect(netFromSdp(sdp(host('1'), host('2', 50001), pub('7', 61000), pub('8', 61001))).kind).toBe('open');
    expect(netFromSdp(sdp(pub('1', 61000, '203.0.113.5', '192.168.1.4', 50000), pub('2', 61010, '203.0.113.5', '10.0.0.2', 50002))).kind).toBe('open');
  });

  it('checks what arrives over the network', () => {
    expect(cleanNet({ kind: 'open', host: 2, pub: 1 })).toEqual({ kind: 'open', host: 2, pub: 1 });
    expect(cleanNet({ kind: 'weird' })).toBeNull();
    expect(cleanNet(null)).toBeNull();
    expect(cleanNet({ kind: 'local', host: -3, pub: 'x' })).toEqual({ kind: 'local', host: 0, pub: 0 });
  });
});

describe('why a player is on the relay', () => {
  const n = (kind: NetInfo['kind']): NetInfo => ({ kind, host: 1, pub: kind === 'open' || kind === 'strict' ? 1 : 0 });
  const r = (player: NetInfo | null, dm: NetInfo | null, answered: boolean, final: boolean) => relayReason({ player, dm, answered, final });

  it('a browser with direct links off explains it at once', () => {
    expect(r(n('none'), null, false, false)).toBe('player-off');
    expect(r(n('open'), n('none'), true, false)).toBe('dm-off');
  });

  it('no answer from the DM: still trying, then "no reply"', () => {
    expect(r(n('open'), null, false, false)).toBe('trying');
    expect(r(n('open'), null, false, true)).toBe('no-reply');
  });

  it('a blocked lookup or a strict router is named', () => {
    expect(r(n('open'), n('local'), true, false)).toBe('dm-local');
    expect(r(n('local'), n('open'), true, false)).toBe('player-local');
    expect(r(n('strict'), n('open'), true, false)).toBe('player-strict');
    expect(r(n('open'), n('strict'), true, false)).toBe('dm-strict');
    expect(r(n('strict'), n('strict'), true, false)).toBe('both-strict');
  });

  it('both networks fine: still trying, then "failed"', () => {
    expect(r(n('open'), n('open'), true, false)).toBe('trying');
    expect(r(n('open'), n('open'), true, true)).toBe('failed');
  });

  it('says it from each side', () => {
    expect(whyText('dm-strict', 'dm')).toMatch(/^Your router/);
    expect(whyText('dm-strict', 'player')).toMatch(/^The DM's router/);
    expect(whyText('player-local', 'dm')).toMatch(/^Their network/);
    expect(whyText('player-local', 'player')).toMatch(/^Your network/);
    expect(whyText('player-off', 'dm')).toContain('their browser');
    expect(netDetails(n('open'), null)).toBe('DM: public address found; 1 local, 1 public · Player: unknown');
  });
});
