import { MODES, type Mode } from '../lib/settings';

interface Props {
  current: Mode | null;
  onChoose: (m: Mode) => void;
}

function ModeArt({ mode }: { mode: Mode }) {
  // Small line drawings of the table setup for each mode.
  const screen = (x: number, y: number, w: number, h: number, label?: string) => (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="3" className="art-screen" />
      <rect x={x + 4} y={y + 4} width={w - 8} height={h - 8} rx="1.5" className="art-map" />
      {label && <text x={x + w / 2} y={y + h + 11} className="art-label">{label}</text>}
    </g>
  );
  return (
    <svg viewBox="0 0 160 76" className="mode-art" aria-hidden="true">
      {mode === 'local' && screen(45, 6, 70, 46, 'Everyone')}
      {mode === 'split' && (
        <>
          {screen(10, 14, 56, 38, 'DM')}
          {screen(84, 6, 66, 46, 'Players (TV)')}
          <path d="M68 33 h14" className="art-link" />
        </>
      )}
      {mode === 'remote' && (
        <>
          {screen(8, 12, 56, 40, 'DM')}
          <rect x="92" y="8" width="18" height="30" rx="3" className="art-screen" />
          <rect x="116" y="14" width="18" height="30" rx="3" className="art-screen" />
          <rect x="140" y="8" width="16" height="28" rx="3" className="art-screen" />
          <text x="124" y="63" className="art-label">Players' devices</text>
          <path d="M66 32 q12 -14 24 -6" className="art-link" />
        </>
      )}
    </svg>
  );
}

export default function StartPage({ current, onChoose }: Props) {
  return (
    <div className="start">
      <div className="start-inner">
        <h2>How are you playing today?</h2>
        <p className="hint">You can change this later from the top bar. Your map and tokens stay the same.</p>
        <div className="mode-cards">
          {MODES.map((m) => (
            <button
              type="button"
              key={m.id}
              className={`mode-card${current === m.id ? ' on' : ''}`}
              disabled={!m.available}
              aria-pressed={current === m.id}
              onClick={() => onChoose(m.id)}
            >
              <ModeArt mode={m.id} />
              <span className="mode-title">
                {m.title}
                {!m.available && <span className="soon">Coming next</span>}
                {current === m.id && <span className="current">Current</span>}
              </span>
              <span className="mode-summary">{m.summary}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
