import type { PlayerInitiative } from '../lib/playerView';
import { TokenGlyph } from './combat/IconPicker';

/** Turn order for the players screen: who acts now and who is next. No numbers. */
export default function TurnStrip({ initiative }: { initiative: PlayerInitiative }) {
  const { entries } = initiative;
  const activeIdx = entries.findIndex((e) => e.active);
  const nextIdx = activeIdx >= 0 && entries.length > 1 ? (activeIdx + 1) % entries.length : -1;
  return (
    <div className="turn-strip" role="status" aria-label="Turn order">
      <span className="turn-round">Round {initiative.round}</span>
      <ol>
        {entries.map((e, i) => (
          <li key={e.id ?? `unknown-${i}`} className={`${e.active ? 'active' : ''}${i === nextIdx ? ' next' : ''}`}>
            {e.id ? <TokenGlyph icon={e.icon} color={e.color} size={20} /> : <span className="glyph unknown" aria-hidden="true">?</span>}
            <span>{e.name}</span>
            {e.active && <span className="tag">Now</span>}
            {i === nextIdx && <span className="tag">Next</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
