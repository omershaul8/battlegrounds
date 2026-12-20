/**
 * Room passwords. A player never writes the password itself to the database: they write a fingerprint of it
 * (SHA-256 of the room code, their own user id and the password), which the DM's browser works out again and compares.
 * Tying it to the player's id means a fingerprint copied from one player is no use to anyone else.
 */
export async function roomKey(code: string, uid: string, password: string): Promise<string> {
  const data = new TextEncoder().encode(`battlegrounds-room:${code}:${uid}:${password}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Passwords are compared as typed, without spaces around them. */
export const cleanPassword = (p: string | null | undefined) => (p ?? '').trim().slice(0, 64);
