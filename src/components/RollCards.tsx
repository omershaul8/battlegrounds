import { useEffect, useRef, useState } from 'react';
import type { PlayerRoll } from '../lib/playerView';

/** How long a shared roll stays on the players screen. */
export const ROLL_SHOW_MS = 8000;

/** Players screen: dice rolls the DM shared, as cards at the bottom-right that fade after a few seconds. */
export default function RollCards({ rolls }: { rolls: PlayerRoll[] | undefined }) {
  const [shown, setShown] = useState<{ roll: PlayerRoll; leaving: boolean }[]>([]);
  const seen = useRef(new Set<number>());

  useEffect(() => {
    const fresh = (rolls ?? []).filter((r) => !seen.current.has(r.id));
    if (!fresh.length) return;
    for (const r of fresh) seen.current.add(r.id);
    setShown((list) => [...list, ...fresh.map((roll) => ({ roll, leaving: false }))].slice(-3));
    for (const r of fresh) {
      setTimeout(() => setShown((list) => list.map((x) => (x.roll.id === r.id ? { ...x, leaving: true } : x))), ROLL_SHOW_MS - 400);
      setTimeout(() => setShown((list) => list.filter((x) => x.roll.id !== r.id)), ROLL_SHOW_MS);
    }
  }, [rolls]);

  if (!shown.length) return null;
  return (
    <div className="roll-cards" aria-live="polite">
      {shown.map(({ roll, leaving }) => (
        <div key={roll.id} data-testid="roll-card"
          className={`roll-card${leaving ? ' leaving' : ''}${roll.natural === 20 ? ' nat20' : roll.natural === 1 ? ' nat1' : ''}`}>
          <span className="rc-total">{roll.total}</span>
          <span className="rc-detail">
            <span className="rc-who"><strong>{roll.who}</strong> · {roll.formula}</span>
            <span className="dice-chips">
              {roll.dice.map((d, i) => (
                <span key={i} className={`dchip${d.kept ? '' : ' dropped'}${d.sides === 20 && d.kept && d.value === 20 ? ' crit' : ''}${d.sides === 20 && d.kept && d.value === 1 ? ' fumble' : ''}`}>{d.value}</span>
              ))}
              {roll.mod !== 0 && <span className="dchip mod">{roll.mod > 0 ? `+${roll.mod}` : `−${-roll.mod}`}</span>}
              {roll.natural === 20 && <span className="rc-nat">Natural 20!</span>}
              {roll.natural === 1 && <span className="rc-nat">Natural 1</span>}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
