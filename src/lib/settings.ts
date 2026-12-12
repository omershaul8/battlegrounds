/** App-wide settings kept in this browser (not part of a scenario). */

export type Mode = 'local' | 'split' | 'remote';

export const MODES: { id: Mode; title: string; summary: string; available: boolean }[] = [
  { id: 'local', title: 'One screen', summary: 'Everyone looks at the same screen. What you see is what the table sees.', available: true },
  { id: 'split', title: 'Split screen', summary: 'You get a DM screen; a second window on a TV or monitor shows only what you reveal.', available: true },
  { id: 'remote', title: 'Remote players', summary: 'Players join from their own phones, tablets or computers with a room code or link.', available: true },
];

const KEY = 'battlegrounds:mode';

export function loadMode(): Mode | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'local' || v === 'split' || v === 'remote' ? v : null;
  } catch {
    return null;
  }
}

export function saveMode(m: Mode): void {
  try {
    localStorage.setItem(KEY, m);
  } catch {
    /* storage unavailable: the choice lasts for this visit */
  }
}

export function modeTitle(m: Mode): string {
  return MODES.find((x) => x.id === m)?.title ?? m;
}
