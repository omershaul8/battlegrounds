import { GOOGLE_CLIENT_ID, GOOGLE_ORIGINS } from '../config';
import type { FetchFn } from './drive';
import type { FakeDrive } from './fakeDrive';

/**
 * Google sign-in with Google Identity Services (token model): the browser gets a short-lived access token (about an
 * hour) for the DM's Drive, limited to files this app made (`drive.file`). There is no server and no refresh token:
 * when the token runs out the DM presses Reconnect (Google usually doesn't ask again, just a quick pop-up).
 */

export interface GoogleUser {
  email: string;
  name: string;
  picture?: string;
}

const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.file';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const USER = 'battlegrounds:google';
const TOKEN = 'battlegrounds:googleToken';

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
  scope?: string;
}
interface TokenClient {
  requestAccessToken: (o?: { prompt?: string; hint?: string }) => void;
  callback: (r: TokenResponse) => void;
  error_callback?: (e: { type?: string; message?: string }) => void;
}
interface Gis {
  accounts: {
    oauth2: {
      initTokenClient: (o: Record<string, unknown>) => TokenClient;
      revoke: (token: string, done?: () => void) => void;
      hasGrantedAllScopes: (r: TokenResponse, ...scopes: string[]) => boolean;
    };
  };
}

/** Dev builds only: `?fakeDrive` signs in as a test account against an in-memory Drive (for browser tests). */
const fakeMode = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('fakeDrive');
let fake: FakeDrive | null = null;
async function fakeDrive(): Promise<FakeDrive> {
  if (!fake) {
    const { createFakeDrive } = await import('./fakeDrive');
    fake = createFakeDrive();
    (window as unknown as { __fakeDrive: FakeDrive }).__fakeDrive = fake;
  }
  return fake;
}

/** Why sign-in can't work here, or null when it can. */
export function signInBlocked(): string | null {
  if (fakeMode) return null;
  if (!GOOGLE_CLIENT_ID) return "Google sign-in isn't set up on this site yet.";
  let embedded = false;
  try {
    embedded = window.self !== window.top;
  } catch {
    embedded = true;
  }
  if (embedded || !GOOGLE_ORIGINS.includes(location.origin)) return 'Google sign-in works on the website, not in this preview.';
  return null;
}

/** The account last signed in on this browser (kept when the sign-in expires; cleared by Sign out). */
export function savedUser(): GoogleUser | null {
  try {
    const u = JSON.parse(localStorage.getItem(USER) ?? 'null') as GoogleUser | null;
    return u?.email ? u : null;
  } catch {
    return null;
  }
}

/** A token that is still good for at least a minute, or null. */
export function currentToken(): string | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(TOKEN) ?? 'null') as { token: string; exp: number; email: string } | null;
    if (!t || t.exp - 60_000 < Date.now() || t.email !== savedUser()?.email) return null;
    return t.token;
  } catch {
    return null;
  }
}

/** When the current token runs out (ms since 1970), or 0. */
export function tokenExpiry(): number {
  try {
    return (JSON.parse(sessionStorage.getItem(TOKEN) ?? 'null') as { exp: number } | null)?.exp ?? 0;
  } catch {
    return 0;
  }
}

let gis: Promise<Gis> | null = null;
function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts?.oauth2) return Promise.resolve(w.google);
  gis ??= new Promise<Gis>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (w.google?.accounts?.oauth2 ? resolve(w.google) : reject(new Error('Google sign-in did not load.')));
    s.onerror = () => {
      gis = null;
      reject(new Error("Couldn't reach Google. Check the internet connection."));
    };
    document.head.appendChild(s);
  });
  return gis;
}
/** Load Google's sign-in script early (on the welcome screen), so the click opens the pop-up straight away. */
export function preloadSignIn(): void {
  if (!signInBlocked() && !fakeMode) loadGis().catch(() => {});
}

function store(token: string, expiresIn: number, user: GoogleUser) {
  try {
    localStorage.setItem(USER, JSON.stringify(user));
    sessionStorage.setItem(TOKEN, JSON.stringify({ token, exp: Date.now() + expiresIn * 1000, email: user.email }));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Sign in (must be called from a click, or the browser blocks the pop-up). `hint` reconnects that account without
 * asking which one; `chooseAccount` always asks.
 */
export async function signIn(o: { hint?: string; chooseAccount?: boolean } = {}): Promise<GoogleUser> {
  if (fakeMode) {
    await fakeDrive();
    const user = { email: 'dm@example.com', name: 'Test DM' };
    store(`fake-${Date.now()}`, 3600, user);
    return user;
  }
  const blocked = signInBlocked();
  if (blocked) throw new Error(blocked);
  const g = await loadGis();
  const r = await new Promise<TokenResponse>((resolve, reject) => {
    const client = g.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPES,
      callback: resolve,
      error_callback: (e: { type?: string; message?: string }) =>
        reject(new Error(e.type === 'popup_closed' ? 'Sign-in was cancelled.' : e.type === 'popup_failed_to_open' ? 'The browser blocked the Google pop-up. Allow pop-ups for this site and try again.' : e.message || 'Google sign-in failed.')),
    });
    client.requestAccessToken({ prompt: o.chooseAccount ? 'select_account' : '', ...(o.hint && !o.chooseAccount ? { hint: o.hint } : {}) });
  });
  if (r.error || !r.access_token) throw new Error(r.error_description || r.error || 'Google sign-in failed.');
  if (!g.accounts.oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE)) {
    throw new Error('Battlegrounds needs permission to keep its files in your Google Drive. Sign in again and tick that box.');
  }
  const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${r.access_token}` } });
  if (!info.ok) throw new Error('Could not read your Google account details.');
  const p = (await info.json()) as { email?: string; name?: string; picture?: string };
  if (!p.email) throw new Error('Google did not share the account email.');
  const user: GoogleUser = { email: p.email, name: p.name || p.email, ...(p.picture ? { picture: p.picture } : {}) };
  store(r.access_token, Number(r.expires_in) || 3600, user);
  return user;
}

/** Sign out: forget the token and the account on this browser and tell Google to revoke the token. */
export function signOut(): void {
  const t = currentToken();
  try {
    sessionStorage.removeItem(TOKEN);
    localStorage.removeItem(USER);
  } catch {
    /* storage unavailable */
  }
  if (t && !fakeMode) loadGis().then((g) => g.accounts.oauth2.revoke(t)).catch(() => {});
}

/** fetch for Drive calls: the real one, or the in-memory Drive in `?fakeDrive` dev mode. */
export const driveFetch: FetchFn = async (url, init) => (fakeMode ? (await fakeDrive()).fetch(url, init) : fetch(url, init));
