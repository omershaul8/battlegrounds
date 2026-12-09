/** Outline of a polyhedral die (d4 … d20, d100 as two d10s). */
export default function DieIcon({ sides, size = 30 }: { sides: number; size?: number }) {
  return (
    <svg className="die-icon" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      {sides === 4 && <polygon points="16,4 29,27 3,27" />}
      {sides === 6 && <rect x="6" y="6" width="20" height="20" rx="3" />}
      {sides === 8 && <polygon points="16,3 29,16 16,29 3,16" />}
      {sides === 10 && <polygon points="16,3 28,13 16,29 4,13" />}
      {sides === 12 && <polygon points="16,3 29,12 24,28 8,28 3,12" />}
      {sides === 20 && (
        <>
          <polygon points="16,2 28,9 28,23 16,30 4,23 4,9" />
          <polygon points="16,9 23,21 9,21" />
        </>
      )}
      {sides === 100 && (
        <>
          <polygon points="11,5 19,12 11,27 3,12" />
          <polygon points="21,5 29,12 21,27 13,12" />
        </>
      )}
    </svg>
  );
}
