import { useState } from 'react';
import { ROUNDS_PER_MINUTE, minutesToRounds, roundsLabel } from '../../lib/areaEffects';

interface Props {
  id: string;
  /** Rounds left; undefined = until removed. */
  value: number | undefined;
  onChange: (rounds: number | undefined) => void;
}

type Unit = 'until' | 'rounds' | 'minutes';

/** Duration in rounds or minutes (1 minute = 10 rounds of 6 seconds), or until removed. */
export default function DurationInput({ id, value, onChange }: Props) {
  const [unit, setUnit] = useState<Unit>(value === undefined ? 'until' : value % ROUNDS_PER_MINUTE === 0 ? 'minutes' : 'rounds');
  const shown = unit === 'until' ? 'until' : value === undefined ? (unit === 'minutes' ? 1 : 1) : unit === 'minutes' ? value / ROUNDS_PER_MINUTE : value;
  const pick = (u: Unit) => {
    setUnit(u);
    if (u === 'until') onChange(undefined);
    else if (value === undefined) onChange(u === 'minutes' ? ROUNDS_PER_MINUTE : 1);
  };
  return (
    <div className="duration">
      <div className="row">
        <select id={`${id}-unit`} aria-label="Duration unit" value={unit} onChange={(e) => pick(e.target.value as Unit)}>
          <option value="until">Until removed</option>
          <option value="rounds">Rounds</option>
          <option value="minutes">Minutes</option>
        </select>
        {unit !== 'until' && (
          <input id={`${id}-value`} type="number" min={unit === 'minutes' ? 0.1 : 1} step={unit === 'minutes' ? 0.1 : 1} aria-label={`Duration in ${unit}`}
            value={shown}
            onChange={(e) => {
              const n = parseFloat(e.target.value);
              if (!(n > 0)) return;
              onChange(unit === 'minutes' ? minutesToRounds(n) : Math.max(1, Math.round(n)));
            }} />
        )}
      </div>
      <p className="hint">
        {value === undefined ? 'Lasts until you remove it.' : `${roundsLabel(value)} left.`} 1 minute = 10 rounds (a round is 6 seconds).
      </p>
    </div>
  );
}
