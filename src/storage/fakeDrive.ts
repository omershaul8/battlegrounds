import type { DriveFile, FetchFn } from './drive';

/**
 * An in-memory stand-in for the Google Drive REST API: just the requests `Drive` makes. Used by the unit tests and,
 * in dev builds only, by `?fakeDrive` for browser tests (the real Google can't be reached from the test sandbox).
 */
export interface FakeDrive {
  fetch: FetchFn;
  files: Map<string, DriveFile & { content?: Blob; mimeType?: string }>;
  /** Fail the next n requests as if the network were down. */
  failNext: number;
  /** Answer every request with 401 (token expired). */
  expired: boolean;
  /** Requests made, as "METHOD path". */
  calls: string[];
  /** Is this file, or a folder it is in, in the trash? */
  isTrashed: (id: string) => boolean;
  text: (id: string) => Promise<string>;
}

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function createFakeDrive(): FakeDrive {
  const files: FakeDrive['files'] = new Map();
  const sessions = new Map<string, { id?: string; meta: Record<string, unknown> }>();
  let seq = 0;
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const now = () => new Date((clock += 1000)).toISOString();

  const isTrashed = (id: string): boolean => {
    const f = files.get(id);
    if (!f) return false;
    return !!f.trashed || (f.parents ?? []).some(isTrashed);
  };
  const view = (f: DriveFile): DriveFile => {
    const { id, name, version, modifiedTime, parents, appProperties } = f;
    return { id, name, version, modifiedTime, parents, appProperties, trashed: isTrashed(f.id) };
  };
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

  const matches = (f: DriveFile, clause: string) => {
    const c = clause.trim();
    let m: RegExpExecArray | null;
    if (c === 'trashed=false' || c === 'trashed = false') return !isTrashed(f.id);
    if ((m = /^appProperties has \{ key='([^']+)' and value='([^']*)' \}$/.exec(c))) return f.appProperties?.[m[1]] === m[2];
    if ((m = /^'([^']+)' in parents$/.exec(c))) return (f.parents ?? []).includes(m[1]);
    return false;
  };
  // "a and b" inside appProperties has { … } must not be split: protect it first.
  const query = (q: string) => {
    const props: string[] = [];
    const flat = q.replace(/appProperties has \{[^}]*\}/g, (s) => `@${props.push(s) - 1}@`);
    return [...files.values()].filter((f) =>
      flat.split(' and ').every((part) => matches(f, part.replace(/@(\d+)@/g, (_, i) => props[Number(i)]))));
  };

  const write = (id: string | undefined, meta: Record<string, unknown>, content?: Blob) => {
    const old = id ? files.get(id) : undefined;
    if (id && !old) return json({ error: 'not found' }, 404);
    const f = {
      ...(old ?? { id: `f${++seq}`, name: 'Untitled', version: '0' }),
      ...(meta as Partial<DriveFile>),
      ...(content ? { content } : {}),
    } as DriveFile & { content?: Blob };
    f.version = String(Number(old?.version ?? '0') + 1);
    f.modifiedTime = now();
    files.set(f.id, f);
    return json(view(f));
  };

  const fake: FakeDrive = {
    files,
    failNext: 0,
    expired: false,
    calls: [],
    isTrashed,
    text: async (id) => (await files.get(id)?.content?.text()) ?? '',
    fetch: async (url, init = {}) => {
      const method = (init.method ?? 'GET').toUpperCase();
      const u = new URL(url);
      fake.calls.push(`${method} ${u.pathname}${u.searchParams.get('uploadType') ? `?${u.searchParams.get('uploadType')}` : ''}`);
      if (fake.failNext > 0) {
        fake.failNext--;
        throw new TypeError('Failed to fetch');
      }
      if (fake.expired) return json({ error: 'expired' }, 401);

      if (u.hostname === 'fake.upload') {
        const s = sessions.get(u.pathname);
        if (!s) return json({ error: 'no session' }, 404);
        sessions.delete(u.pathname);
        return write(s.id, s.meta, init.body as Blob);
      }
      const m = /\/(upload\/)?drive\/v3\/files(?:\/([^/?]+))?$/.exec(u.pathname);
      if (!m) return json({ error: 'bad path' }, 400);
      const upload = !!m[1];
      const id = m[2] ? decodeURIComponent(m[2]) : undefined;

      if (method === 'GET' && !id) return json({ files: query(u.searchParams.get('q') ?? '').map(view) });
      if (method === 'GET' && id) {
        const f = files.get(id);
        if (!f) return json({ error: 'not found' }, 404);
        if (u.searchParams.get('alt') === 'media') return new Response(f.content ?? new Blob([]), { status: 200 });
        return json(view(f));
      }
      if (!upload) return write(id, JSON.parse(String(init.body ?? '{}')));
      if (u.searchParams.get('uploadType') === 'resumable') {
        const key = `/session/${++seq}`;
        sessions.set(key, { id, meta: JSON.parse(String(init.body ?? '{}')) });
        return json({}, 200, { Location: `https://fake.upload${key}` });
      }
      // multipart/related: JSON metadata part, then the content part
      const type = String((init.headers as Record<string, string>)['Content-Type'] ?? '');
      const boundary = /boundary=(\S+)/.exec(type)?.[1] ?? '';
      const raw = latin1(new Uint8Array(await (init.body as Blob).arrayBuffer()));
      const parts = raw.split(`--${boundary}`).slice(1, -1).map((p) => p.replace(/^\r\n/, '').replace(/\r\n$/, ''));
      const split = (p: string) => {
        const i = p.indexOf('\r\n\r\n');
        return { head: p.slice(0, i), body: p.slice(i + 4) };
      };
      const meta = JSON.parse(new TextDecoder().decode(bytesOf(split(parts[0]).body)));
      const c = split(parts[1]);
      const ctype = /Content-Type: (.+)/.exec(c.head)?.[1] ?? '';
      return write(id, meta, new Blob([bytesOf(c.body)], { type: ctype }));
    },
  };
  return fake;
}
