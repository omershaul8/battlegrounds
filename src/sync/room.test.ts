import { describe, expect, it } from 'vitest';
import { formatRoomCode, newRoomCode, parseRoomCode } from './roomCode';
import { Decoder, encode, mapToFrames, packCells, unpackCells } from './wire';
import { fakeServer } from './fakeDb';
import { fakeRtc } from './rtc';
import { MAX_PLAYERS, RoomGuest, RoomHost, type GuestStatus, type RoomEvent } from './room';
import type { SyncMessage } from './transport';
import type { PlayerScene } from '../lib/playerView';

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out');
    await wait(5);
  }
}
const scene = (n: number) => ({ type: 'scene', mapId: 'm1', scene: { n, camera: null } as unknown as PlayerScene }) as SyncMessage;

describe('room codes', () => {
  it('makes 8-character codes from the safe alphabet and reads them back however typed', () => {
    const c = newRoomCode();
    expect(c).toMatch(/^[A-HJKMNP-TV-Z2-9]{8}$/);
    expect(formatRoomCode('WXYZK7QM')).toBe('WXYZ-K7QM');
    expect(parseRoomCode('wxyz-k7qm')).toBe('WXYZK7QM');
    expect(parseRoomCode(' WXYZ K7QM ')).toBe('WXYZK7QM');
    expect(parseRoomCode('https://x.io/battlegrounds/#join/WXYZ-K7QM')).toBe('WXYZK7QM');
    expect(parseRoomCode('WXYZ-K7Q')).toBeNull();
    expect(parseRoomCode('WOLF-K7QM')).toBeNull(); // O is never used
  });
});

describe('wire frames', () => {
  it('sends ordinary messages as one frame', () => {
    const d = new Decoder();
    const frames = encode({ type: 'camera', camera: null }) as string[];
    expect(frames).toHaveLength(1);
    expect(d.push(frames[0])).toEqual({ type: 'camera', camera: null });
  });

  it('cuts a long message into pieces and puts it back together', () => {
    // A token card with a big picture.
    const m = { type: 'you', tokens: [{ id: 't', canMove: true, card: { id: 't', image: 'data:image/webp;base64,' + 'A"b'.repeat(60_000) } }] } as unknown as SyncMessage;
    const frames = encode(m) as string[];
    expect(frames.length).toBeGreaterThan(5);
    expect(Math.max(...frames.map((f) => f.length))).toBeLessThan(40_000); // quotes are escaped inside a piece
    const d = new Decoder();
    let out: SyncMessage | null = null;
    frames.forEach((f, i) => {
      const r = d.push(f);
      if (i < frames.length - 1) expect(r).toBeNull();
      else out = r;
    });
    expect(out).toEqual(m);
  });

  it('sends a scene\'s square lists as runs, and gets the same squares back', () => {
    const all = Array.from({ length: 43_200 }, (_, i) => `${i % 240},${Math.floor(i / 240)}`);
    expect(unpackCells(packCells(all)).sort()).toEqual([...all].sort());
    expect(unpackCells(packCells(['3,1', '1,1', '2,1', '7,1', '-2,4']))).toEqual(['1,1', '2,1', '3,1', '7,1', '-2,4']);
    const m = { type: 'scene', mapId: 'm1', scene: { fog: { enabled: true, vision: true, revealed: all, explored: all.slice(0, 500) }, dimCells: ['5,5'], camera: null } } as unknown as SyncMessage;
    const frames = encode(m) as string[];
    expect(frames).toHaveLength(1);
    expect(frames[0].length).toBeLessThan(3000);
    const back = new Decoder().push(frames[0]) as Extract<SyncMessage, { type: 'scene' }>;
    expect(back.scene.fog.revealed.sort()).toEqual([...all].sort());
    expect(back.scene.fog.explored?.length).toBe(500);
    expect(back.scene.dimCells).toEqual(['5,5']);
  });

  it('splits a map into pieces and puts it back together', async () => {
    const bytes = new Uint8Array(10_000).map((_, i) => i % 251);
    const blob = new Blob([bytes], { type: 'image/png' });
    const frames = await mapToFrames('m9', blob, 3000);
    expect(frames).toHaveLength(1 + 4);
    const d = new Decoder();
    let out: SyncMessage | null = null;
    for (const f of frames) out = d.push(f) ?? out;
    expect(out?.type).toBe('map');
    const m = out as Extract<SyncMessage, { type: 'map' }>;
    expect(m.mapId).toBe('m9');
    expect(m.blob.type).toBe('image/png');
    expect(new Uint8Array(await m.blob.arrayBuffer())).toEqual(bytes);
    expect(d.push('not json')).toBeNull();
  });
});

function setup(opts: Parameters<typeof fakeRtc>[0] & { backgroundMs?: number; retryMs?: number; directWaitMs?: number; dmRtc?: boolean; password?: string } = {}) {
  const server = fakeServer();
  const rtc = fakeRtc(opts);
  const host = new RoomHost(server.client('dm'), opts.dmRtc === false ? null : rtc);
  const join = (name: string, uid = name, forceRelay = false, code = host.code) => {
    const db = server.client(uid);
    const g = new RoomGuest(db, rtc, code, name, {
      forceRelay,
      directWaitMs: opts.directWaitMs ?? 50,
      backgroundMs: opts.backgroundMs,
      retryMs: opts.retryMs,
      password: opts.password,
    });
    const got: SyncMessage[] = [];
    const statuses: GuestStatus[] = [];
    g.subscribe((m) => got.push(m));
    g.onStatus((s) => statuses.push(s));
    g.start();
    return { g, db, got, statuses };
  };
  return { server, rtc, host, join };
}

describe('remote room', () => {
  it('a player links directly, leaves the database, and gets the current state', async () => {
    const { host, join } = setup();
    await host.open();
    host.send({ type: 'map', mapId: 'm1', blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }) });
    host.send(scene(1));
    const p = join('Ana');
    await until(() => p.g.status === 'direct');
    await until(() => p.got.some((m) => m.type === 'scene'));
    expect(p.got.map((m) => m.type)).toEqual(['map', 'scene']);
    await until(() => !p.db.online);
    expect(host.players()).toEqual([{ uid: 'Ana', name: 'Ana', status: 'direct' }]);
    // Later updates arrive over the direct link while the player is offline from the database.
    host.send(scene(2));
    await until(() => p.got.filter((m) => m.type === 'scene').length === 2);
    host.close();
  });

  it('a player whose network blocks direct links uses the relay', async () => {
    const { host, join } = setup({ blocked: true });
    await host.open();
    host.send({ type: 'standby' });
    const p = join('Bo');
    await until(() => p.g.status === 'relay', 2000);
    await until(() => host.players()[0]?.status === 'relay');
    await until(() => p.got.some((m) => m.type === 'standby'));
    expect(p.db.online).toBe(true);
    // The relay sends only the latest of quick scene updates.
    for (let i = 0; i < 10; i++) host.send(scene(i));
    await wait(600);
    const scenes = p.got.filter((m) => m.type === 'scene') as Extract<SyncMessage, { type: 'scene' }>[];
    expect(scenes.length).toBeLessThan(4);
    expect((scenes[scenes.length - 1].scene as unknown as { n: number }).n).toBe(9);
    host.close();
  });

  it('waits for a game that is not there yet, then joins', async () => {
    const { host, join } = setup();
    const p = join('Cy');
    await until(() => p.g.status === 'waiting-dm');
    await host.open();
    await until(() => p.g.status === 'direct');
    host.close();
  });

  it('tells players when the DM ends the game, and drops a player who leaves', async () => {
    const { host, join } = setup({ blocked: true });
    await host.open();
    const a = join('A', 'a', true);
    const b = join('B', 'b', true);
    await until(() => host.players().length === 2 && host.players().every((p) => p.status === 'relay'));
    b.g.close();
    await until(() => host.players().length === 1);
    host.close(true);
    await until(() => a.g.status === 'ended');
  });

  it('turns away players beyond the limit', async () => {
    const { host, join } = setup({ blocked: true });
    await host.open();
    const ps = Array.from({ length: MAX_PLAYERS + 1 }, (_, i) => join(`P${i}`, `p${i}`, true));
    await until(() => ps.some((p) => p.g.status === 'full'));
    expect(host.players()).toHaveLength(MAX_PLAYERS);
    host.close();
  });

  it('a relayed player reconnects when the DM comes back after dropping off', async () => {
    const { server, rtc, join } = setup({ blocked: true });
    const dmDb = server.client('dm2');
    const host = new RoomHost(dmDb, rtc);
    await host.open();
    const p = join('Di', 'di', true, host.code);
    await until(() => p.g.status === 'relay');
    dmDb.goOffline(); // the server removes the room
    await until(() => p.g.status === 'waiting-dm');
    dmDb.goOnline();
    await until(() => p.g.status === 'relay');
    await until(() => host.players().length === 1);
    host.close();
  });

  it('sends to one player only, and passes a player\'s moves to the DM with who sent them', async () => {
    const { host, join } = setup({ blocked: true });
    await host.open();
    const a = join('Ana', 'a', true);
    const b = join('Bo', 'b', true);
    await until(() => host.players().filter((p) => p.status === 'relay').length === 2);
    host.sendTo('a', { type: 'you', tokens: [] });
    await until(() => a.got.some((m) => m.type === 'you'));
    await wait(300);
    expect(b.got.some((m) => m.type === 'you')).toBe(false);
    const moves: [string, string][] = [];
    host.onPlayerMessage((m, from) => {
      if (m.type === 'move') moves.push([from.name, `${m.x},${m.y}${m.start ? ' start' : ''}`]);
    });
    a.g.send({ type: 'move', tokenId: 'thalia', x: 3, y: 2, start: true });
    for (let x = 4; x <= 9; x++) a.g.send({ type: 'move', tokenId: 'thalia', x, y: 2 });
    await until(() => moves.some(([, w]) => w === '9,2'));
    // The start always arrives; quick in-between squares may be skipped, the last one never is.
    expect(moves[0]).toEqual(['Ana', '3,2 start']);
    expect(moves[moves.length - 1]).toEqual(['Ana', '9,2']);
    host.close();
  });

  it('keeps a campaign\'s fixed code: a second window can\'t take it, and it never switches to another code', async () => {
    const { server, rtc } = setup();
    const first = new RoomHost(server.client('dm-a'), rtc, 'WXYZK7QM', undefined, true);
    expect(await first.open()).toBe('WXYZK7QM');
    const second = new RoomHost(server.client('dm-b'), rtc, 'WXYZK7QM', undefined, true);
    await expect(second.open()).rejects.toThrow(/already open/);
    first.close();
    await wait(400);
    expect(await new RoomHost(server.client('dm-c'), rtc, 'WXYZK7QM', undefined, true).open()).toBe('WXYZK7QM');
  });

  it('tells the DM who joins, leaves, loses the link and comes back', async () => {
    const { host, join } = setup({ blocked: true });
    await host.open();
    const events: string[] = [];
    host.onPlayerEvent((e: RoomEvent) => events.push(`${e.player.name} ${e.kind}`));
    const a = join('Ana', 'a', true);
    const b = join('Bo', 'b', true);
    await until(() => events.length === 2);
    expect(events.sort()).toEqual(['Ana joined', 'Bo joined']);
    b.g.close();
    await until(() => events.includes('Bo left'));
    // Ana's link drops (her entry leaves the database), then she links again.
    a.db.goOffline();
    await until(() => events.includes('Ana lost'));
    a.db.goOnline();
    await until(() => events.includes('Ana back'));
    host.close();
  });

  it('removes a player: they are told, not reconnected, and may join again', async () => {
    const { host, join } = setup({ blocked: true });
    await host.open();
    host.send({ type: 'map', mapId: 'm1', blob: new Blob([new Uint8Array([1])], { type: 'image/png' }) });
    host.send(scene(1));
    const events: string[] = [];
    host.onPlayerEvent((e) => events.push(`${e.player.name} ${e.kind}`));
    const a = join('Wrong name', 'a', true);
    await until(() => host.players().length === 1 && host.players()[0].status === 'relay');
    host.remove('a');
    await until(() => a.g.status === 'removed');
    expect(host.players()).toHaveLength(0);
    await wait(400);
    expect(a.g.status).toBe('removed');
    expect(host.players()).toHaveLength(0);
    a.g.close();
    const again = join('Ana', 'a', true);
    await until(() => host.players().length === 1 && again.g.status === 'relay');
    expect(host.players()[0].name).toBe('Ana');
    expect(events.filter((e) => e.endsWith('joined'))).toEqual(['Wrong name joined', 'Ana joined']);
    host.close();
  });

  it('sends a player their own scene, keeps it for when they reconnect, and moves its camera', async () => {
    const { server, rtc, join } = setup({ blocked: true });
    const dmDb = server.client('dm3');
    const host = new RoomHost(dmDb, rtc);
    await host.open();
    host.send({ type: 'map', mapId: 'm1', blob: new Blob([new Uint8Array([1])], { type: 'image/png' }) });
    host.send(scene(1));
    const a = join('Ana', 'a', true, host.code);
    const b = join('Bo', 'b', true, host.code);
    await until(() => host.players().filter((p) => p.status === 'relay').length === 2);
    const n = (got: SyncMessage[]) => got.filter((m) => m.type === 'scene').map((m) => (m as unknown as { scene: { n: number } }).scene.n);
    await until(() => n(a.got).includes(1) && n(b.got).includes(1));
    host.sendScene('a', scene(100) as Extract<SyncMessage, { type: 'scene' }>);
    await until(() => n(a.got).includes(100));
    host.send(scene(2)); // for everyone else
    await until(() => n(b.got).includes(2));
    await wait(300);
    expect(n(a.got)).not.toContain(2);
    expect(n(b.got)).not.toContain(100);
    host.send({ type: 'camera', camera: { cx: 1, cy: 2, w: 3, h: 4 } });
    // Ana drops and comes back: she gets her own scene again, with the camera.
    a.got.length = 0;
    a.db.goOffline();
    await until(() => host.players().length === 1);
    a.db.goOnline();
    await until(() => a.got.some((m) => m.type === 'scene'));
    const sc = a.got.find((m) => m.type === 'scene') as unknown as { scene: { n: number; camera: unknown } };
    expect(sc.scene.n).toBe(100);
    expect(sc.scene.camera).toEqual({ cx: 1, cy: 2, w: 3, h: 4 });
    // Back to the shared scene.
    host.sendScene('a', null);
    await until(() => n(a.got).includes(2));
    host.close();
  });

  it('a slow direct link: the player starts on the relay and moves over when the link opens', async () => {
    const { host, join, server } = setup({ delayMs: 300 });
    await host.open();
    const events: RoomEvent[] = [];
    host.onPlayerEvent((e) => events.push(e));
    host.send({ type: 'map', mapId: 'm1', blob: new Blob([new Uint8Array([1])], { type: 'image/png' }) });
    host.send(scene(1));
    const p = join('Ana');
    const whys: (string | null)[] = [];
    p.g.onWhy((w) => whys.push(w));
    await until(() => p.g.status === 'relay');
    expect(p.g.why).toBe('trying');
    await until(() => host.players()[0]?.why === 'trying');
    await until(() => p.g.status === 'direct', 2000);
    await until(() => host.players()[0]?.status === 'direct');
    expect(host.players()[0].why).toBeUndefined();
    expect(p.g.why).toBeNull();
    expect(whys).toEqual([null, 'trying', null]);
    // The player left the database, and the relay's leftovers are gone.
    await until(() => !p.db.online);
    const at = (path: string) => path.split('/').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], server.tree);
    await until(() => at(`rooms/${host.code}/signal/Ana`) === undefined);
    await until(() => at(`rooms/${host.code}/relay/Ana`) === undefined);
    // Still the same player: joined once, never lost.
    await wait(100);
    expect(events.map((e) => e.kind)).toEqual(['joined']);
    expect(host.players()).toHaveLength(1);
    p.got.length = 0;
    host.send(scene(7));
    await until(() => p.got.some((m) => m.type === 'scene' && (m.scene as unknown as { n: number }).n === 7));
    host.close();
  });

  it('a blocked link: the reason turns from "trying" to "failed", and a later try links directly', async () => {
    const { host, join, rtc } = setup({ blocked: true, backgroundMs: 150, retryMs: 200 });
    await host.open();
    host.send({ type: 'standby' });
    const p = join('Bo');
    await until(() => p.g.status === 'relay');
    await until(() => host.players()[0]?.why === 'failed', 2000);
    expect(p.g.why).toBe('failed');
    expect(host.players()[0].details).toContain('public address found');
    // The network lets direct links through now: the next try (offer and answer through the relay) links.
    rtc.blocked = false;
    await until(() => p.g.status === 'direct', 3000);
    await until(() => host.players()[0]?.status === 'direct');
    expect(p.g.why).toBeNull();
    host.close();
  });

  it('reports a strict router at once, and that the DM\'s browser has direct links off', async () => {
    const a = setup({ blocked: true, answerNet: 'strict' });
    await a.host.open();
    const p = a.join('Cy');
    await until(() => a.host.players()[0]?.why === 'dm-strict');
    expect(p.g.why).toBe('dm-strict');
    a.host.close();

    const b = setup({ dmRtc: false, directWaitMs: 5000 });
    await b.host.open();
    const q = b.join('Di');
    // No waiting for the timer: the DM's answer says there is nothing to link to.
    await until(() => q.g.status === 'relay', 1000);
    await until(() => b.host.players()[0]?.why === 'dm-off');
    expect(q.g.why).toBe('dm-off');
    b.host.close();
  });

  it('a room with a password: no password or a wrong one is turned away, the right one gets in', async () => {
    const { host, join, server } = setup();
    await host.open();
    host.setPassword('  dragon42 ');
    host.send({ type: 'standby' });
    const p = join('Ana');
    await until(() => p.g.status === 'password');
    expect(host.players()).toEqual([]);
    // The player's entry is gone, and nothing about the password was ever written.
    const at = (path: string) => path.split('/').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], server.tree);
    await until(() => at(`rooms/${host.code}/signal/Ana`) === undefined);
    expect(JSON.stringify(server.tree)).not.toContain('dragon42');
    const seen: string[] = [];
    p.g.onStatus((s) => seen.push(s));
    p.g.usePassword('dragon');
    await until(() => p.g.status === 'wrong-password');
    p.g.usePassword('dragon');
    await until(() => seen.filter((s) => s === 'wrong-password').length === 2);
    expect(host.players()).toEqual([]);
    p.g.usePassword('dragon42');
    await until(() => p.g.status === 'direct');
    await until(() => p.got.some((m) => m.type === 'standby'));
    expect(host.players().map((x) => x.name)).toEqual(['Ana']);
    // A player who knew it from the start goes straight in; changing it doesn't throw out players already in.
    const q = join('Bo');
    await until(() => q.g.status === 'password');
    host.setPassword('newpass');
    await wait(100);
    expect(p.g.status).toBe('direct');
    q.g.usePassword('newpass');
    await until(() => q.g.status === 'direct');
    // No password any more: anyone with the code joins.
    host.setPassword(undefined);
    const r = join('Cy');
    await until(() => r.g.status === 'direct');
    host.close();
  });

  it('a player who already knows the password joins without being asked', async () => {
    const { host, join } = setup({ password: 'dragon42' });
    await host.open();
    host.setPassword('dragon42');
    const p = join('Ana');
    await until(() => p.g.status === 'direct');
    expect(p.statuses).not.toContain('password');
    host.close();
  });
});
