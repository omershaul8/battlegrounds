/** Loading-screen tips. Some are funny, many are pointless on purpose. */
export const TIPS: readonly string[] = [
  'The dice can smell fear. Roll with confidence.',
  'Doors are just walls that believe in themselves.',
  'If the DM smiles before describing a room, do not enter the room.',
  'This tip intentionally left blank.',
  'Mimics are 90% furniture and 100% teeth.',
  'A goblin with a torch is still a goblin, just better lit.',
  'Splitting the party is a great way to meet new monsters.',
  'The bard cannot seduce the dragon. The bard will try anyway.',
  "Ten-foot poles are exactly ten feet long. You're welcome.",
  'Loading tips do not grant Inspiration. We asked.',
  'The rogue is not checking for traps. The rogue is checking your pockets.',
  'Squares are 5 feet wide. Circles are not invited.',
  'Water is wet. Plan accordingly.',
  'The number 7 is not on a d4. Please stop looking for it.',
  'Every room has at least one floor. Usually.',
  'If you are reading this, the loading screen is working.',
  "Elves are tall. Halflings are not. That's all.",
  'Remember to blink.',
  'This is a tip. It is not a very good one.',
  'Swords are pointy at one end. Find out which.',
];

/** A random tip, never the same as `prev`. */
export function nextTip(prev: string | null, random: () => number = Math.random): string {
  const pool = prev === null ? TIPS : TIPS.filter((t) => t !== prev);
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
}
