/**
 * Why a player ended up on the relay. Each side of a direct link lists the addresses it can be reached at
 * ("candidates"); what is in that list says a lot about the network:
 * - nothing at all: the browser has direct links turned off (a privacy setting, an extension, some VPNs);
 * - only local addresses: the address lookup (STUN) never answered, so the network blocks this kind of traffic;
 * - the public address shows up with different ports for the same local socket: a strict router (symmetric NAT) that
 *   gives every destination a new port, so the other side can't aim at it;
 * - a normal public address: the network itself looks fine.
 * These are hints, not proof; the details go to the DM's list so a real game tells us what is going on.
 */

export type NetKind = 'open' | 'strict' | 'local' | 'none';

export interface NetInfo {
  kind: NetKind;
  /** Local addresses (host candidates). */
  host: number;
  /** Public addresses found through the address lookup (server-reflexive candidates). */
  pub: number;
}

interface Cand {
  foundation: string;
  component: string;
  protocol: string;
  address: string;
  port: string;
  type: string;
  raddr?: string;
  rport?: string;
}

function parse(line: string): Cand | null {
  const i = line.indexOf('candidate:');
  if (i < 0) return null;
  const p = line.slice(i + 'candidate:'.length).trim().split(/\s+/);
  if (p.length < 8 || p[6] !== 'typ') return null;
  const c: Cand = { foundation: p[0], component: p[1], protocol: p[2].toLowerCase(), address: p[4], port: p[5], type: p[7] };
  for (let k = 8; k + 1 < p.length; k += 2) {
    if (p[k] === 'raddr') c.raddr = p[k + 1];
    else if (p[k] === 'rport') c.rport = p[k + 1];
  }
  return c;
}

/** Reads the candidates in a session description (or a list of candidate lines). */
export function netFromSdp(sdp: string): NetInfo {
  const all = sdp.split(/\r?\n/).map(parse).filter((c): c is Cand => !!c);
  const udp = all.filter((c) => c.component === '1' && c.protocol === 'udp');
  const host = udp.filter((c) => c.type === 'host').length;
  const pubs = udp.filter((c) => c.type === 'srflx');
  let kind: NetKind;
  if (all.length === 0) kind = 'none';
  else if (pubs.length === 0) kind = 'local';
  else {
    // Same local socket (Firefox names it; Chrome hides it, but one socket's candidates share a foundation), same
    // public address, different ports: the router picked a new port for each lookup server.
    const groups = new Map<string, Set<string>>();
    for (const c of pubs) {
      const base = c.rport && c.rport !== '0' && c.raddr && c.raddr !== '0.0.0.0' ? `${c.raddr}:${c.rport}` : `f${c.foundation}`;
      const key = `${base}|${c.address}`;
      const ports = groups.get(key) ?? new Set<string>();
      ports.add(c.port);
      groups.set(key, ports);
    }
    kind = [...groups.values()].some((s) => s.size > 1) ? 'strict' : 'open';
  }
  return { kind, host, pub: pubs.length };
}

/** Checks a NetInfo that came over the network. */
export function cleanNet(v: unknown): NetInfo | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const kinds: NetKind[] = ['open', 'strict', 'local', 'none'];
  if (!kinds.includes(o.kind as NetKind)) return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(99, Math.round(x))) : 0);
  return { kind: o.kind as NetKind, host: n(o.host), pub: n(o.pub) };
}

/**
 * Why a player is on the relay.
 * - `trying`: no link yet, still trying in the background;
 * - `dm-off` / `player-off`: that browser has direct links turned off;
 * - `dm-local` / `player-local`: that network blocks the address lookup;
 * - `dm-strict` / `player-strict` / `both-strict`: strict router(s);
 * - `failed`: both networks look fine but the two never reached each other (firewall, antivirus, VPN);
 * - `no-reply`: the DM's browser never answered the request.
 */
export type LinkWhy =
  | 'trying'
  | 'dm-off'
  | 'player-off'
  | 'dm-local'
  | 'player-local'
  | 'dm-strict'
  | 'player-strict'
  | 'both-strict'
  | 'failed'
  | 'no-reply';

const WHYS: LinkWhy[] = ['trying', 'dm-off', 'player-off', 'dm-local', 'player-local', 'dm-strict', 'player-strict', 'both-strict', 'failed', 'no-reply'];

export function cleanWhy(v: unknown): LinkWhy | null {
  return WHYS.includes(v as LinkWhy) ? (v as LinkWhy) : null;
}

/**
 * Works out the reason from what each side found. `final`: the attempt is over (else it is still going in the
 * background, and a reason only shows if one side's network already explains it).
 */
export function relayReason(o: { player: NetInfo | null; dm: NetInfo | null; answered: boolean; final: boolean }): LinkWhy {
  const { player, dm } = o;
  if (player?.kind === 'none') return 'player-off';
  if (dm?.kind === 'none') return 'dm-off';
  if (!o.answered) return o.final ? 'no-reply' : 'trying';
  if (dm?.kind === 'local') return 'dm-local';
  if (player?.kind === 'local') return 'player-local';
  if (dm?.kind === 'strict' && player?.kind === 'strict') return 'both-strict';
  if (dm?.kind === 'strict') return 'dm-strict';
  if (player?.kind === 'strict') return 'player-strict';
  return o.final ? 'failed' : 'trying';
}

/** Retrying is pointless when a browser has direct links turned off. */
export const hopeless = (why: LinkWhy | null) => why === 'dm-off' || why === 'player-off';

/** The reason in words, for the DM's list ('dm') or the player's own notice ('player'). */
export function whyText(why: LinkWhy, viewer: 'dm' | 'player'): string {
  const me = viewer === 'dm' ? 'dm' : 'player';
  const mine = (side: 'dm' | 'player') => side === me;
  const your = (side: 'dm' | 'player') => (mine(side) ? 'Your' : viewer === 'dm' ? 'Their' : "The DM's");
  const yours = (side: 'dm' | 'player') => (mine(side) ? 'your' : viewer === 'dm' ? 'their' : "the DM's");
  switch (why) {
    case 'trying':
      return 'Still trying a direct link…';
    case 'dm-off':
    case 'player-off': {
      const side = why === 'dm-off' ? 'dm' : 'player';
      return `Direct links are turned off in ${yours(side)} browser (a VPN, privacy setting or extension).`;
    }
    case 'dm-local':
    case 'player-local': {
      const side = why === 'dm-local' ? 'dm' : 'player';
      return `${your(side)} network blocks direct links (the address lookup never answered).`;
    }
    case 'dm-strict':
    case 'player-strict': {
      const side = why === 'dm-strict' ? 'dm' : 'player';
      return `${your(side)} router looks strict (it changes ports for every link), so direct links can't get in.`;
    }
    case 'both-strict':
      return 'Both routers look strict (they change ports for every link), so direct links can\u2019t get in.';
    case 'failed':
      return 'Both networks look fine, but the link was blocked, often by a firewall, antivirus or VPN.';
    case 'no-reply':
      return viewer === 'dm' ? 'Your browser didn\u2019t answer their request for a direct link.' : 'The DM\u2019s browser didn\u2019t answer the request for a direct link.';
  }
}

const KIND_TEXT: Record<NetKind, string> = {
  open: 'public address found',
  strict: 'public address changes port (strict router)',
  local: 'no public address (lookup blocked)',
  none: 'no addresses (direct links off)',
};

/** One line of details for the DM: what each side found. */
export function netDetails(dm: NetInfo | null, player: NetInfo | null): string {
  const side = (n: NetInfo | null) => (n ? `${KIND_TEXT[n.kind]}; ${n.host} local, ${n.pub} public` : 'unknown');
  return `DM: ${side(dm)} · Player: ${side(player)}`;
}
