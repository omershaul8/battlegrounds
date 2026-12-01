import { useState } from 'react';
import { ICON_GROUPS, TOKEN_ICONS, getIcon } from '../../lib/tokenIcons';
import { contrastText } from '../../lib/draw';

/** A token-like disc showing the icon (or "Aa" for initials) in the token's color. */
export function TokenGlyph({ icon, color, size = 22 }: { icon?: string; color: string; size?: number }) {
  const def = getIcon(icon);
  const fg = contrastText(color);
  return (
    <span className="glyph" style={{ background: color, width: size, height: size }} aria-hidden="true">
      {def ? (
        <svg viewBox="0 0 512 512" width={size * 0.68} height={size * 0.68}>
          <path d={def.path} fill={fg} />
        </svg>
      ) : (
        <span style={{ color: fg, fontSize: size * 0.42 }}>Aa</span>
      )}
    </span>
  );
}

interface Props {
  id: string;
  value?: string;
  color: string;
  onChange: (icon: string | undefined) => void;
}

export default function IconPicker({ id, value, color, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const current = getIcon(value);
  const pick = (icon: string | undefined) => {
    onChange(icon);
    setOpen(false);
    setQuery('');
  };
  const q = query.trim().toLowerCase();
  const matches = q ? TOKEN_ICONS.filter((i) => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)) : TOKEN_ICONS;
  return (
    <div className="icon-picker">
      <button type="button" id={id} className="icon-current" aria-expanded={open} aria-controls={`${id}-grid`} onClick={() => setOpen(!open)}>
        <TokenGlyph icon={value} color={color} size={26} />
        <span className="grow">{current ? current.label : 'Initials only'}</span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="icon-groups" id={`${id}-grid`}>
          <input id={`${id}-search`} type="search" placeholder="Search shapes, e.g. dragon" autoFocus value={query}
            aria-label="Search shapes" onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (matches[0]) pick(matches[0].id);
              } else if (e.key === 'Escape') {
                setOpen(false);
                setQuery('');
              }
            }} />
          {!q && (
            <div className="icon-grid">
              <button type="button" className={`icon-opt${!value ? ' on' : ''}`} title="Initials only" aria-label="Initials only" aria-pressed={!value} onClick={() => pick(undefined)}>
                <TokenGlyph color={color} size={30} />
              </button>
            </div>
          )}
          {q && matches.length === 0 && <p className="hint">No shapes match “{query.trim()}”.</p>}
          {ICON_GROUPS.filter((g) => matches.some((i) => i.group === g)).map((g) => (
            <div key={g}>
              <h3>{g}</h3>
              <div className="icon-grid">
                {matches.filter((i) => i.group === g).map((i) => (
                  <button type="button" key={i.id} className={`icon-opt${value === i.id ? ' on' : ''}`} title={i.label} aria-label={i.label}
                    aria-pressed={value === i.id} onClick={() => pick(i.id)}>
                    <TokenGlyph icon={i.id} color={color} size={30} />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
