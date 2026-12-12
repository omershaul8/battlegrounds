/** Room codes for remote play: 8 characters from an alphabet without look-alikes, shown as "WOLF-K7QM". */

const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no 0/O, 1/I/L, U

export function newRoomCode(random: (n: number) => number = cryptoInt): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[random(ALPHABET.length)];
  return s;
}

function cryptoInt(n: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % n;
}

/** "WOLFK7QM" → "WOLF-K7QM". */
export function formatRoomCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** What someone typed or pasted (a code, with or without the dash, any case, or a whole join link) → the code, or null. */
export function parseRoomCode(input: string): string | null {
  const fromLink = input.match(/#join\/([^/?#\s]+)/i);
  const raw = (fromLink ? fromLink[1] : input).toUpperCase().replace(/[\s-]/g, '');
  if (raw.length !== 8) return null;
  for (const ch of raw) if (!ALPHABET.includes(ch)) return null;
  return raw;
}

/** The link players open to join. */
export function joinLink(code: string, base = window.location.href): string {
  const url = new URL(base);
  url.search = '';
  url.hash = `join/${formatRoomCode(code)}`;
  return url.toString();
}
