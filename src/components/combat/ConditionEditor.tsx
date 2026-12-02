import { useState } from 'react';
import type { TokenCondition } from '../../types';
import {
  CONDITIONS, CUSTOM_COLORS, EXHAUSTION_ID, EXHAUSTION_MAX, addCustomCondition, describe, exhaustionLevel, hasCondition,
  removeCondition, setExhaustion, setRounds, toggleCondition, describeBase, type ConditionView,
} from '../../lib/conditions';
import { contrastText } from '../../lib/draw';

export function ConditionGlyph({ view, size = 20 }: { view: ConditionView; size?: number }) {
  const fg = contrastText(view.color);
  return (
    <span className="glyph cond" style={{ background: view.color, width: size, height: size }} aria-hidden="true">
      {view.path ? (
        <svg viewBox="0 0 512 512" width={size * 0.72} height={size * 0.72}><path d={view.path} fill={fg} /></svg>
      ) : (
        <span style={{ color: fg, fontSize: size * 0.55 }}>{view.text}</span>
      )}
    </span>
  );
}

interface Props {
  value: TokenCondition[] | undefined;
  /** Undoable change. */
  onChange: (next: TokenCondition[]) => void;
}

export default function ConditionEditor({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customColor, setCustomColor] = useState(CUSTOM_COLORS[0]);
  const list = value ?? [];
  const exhaustion = exhaustionLevel(list);

  const addCustom = () => {
    if (!customName.trim()) return;
    onChange(addCustomCondition(list, customName, customColor));
    setCustomName('');
  };

  return (
    <div className="conditions">
      {list.length === 0 ? (
        <p className="hint">No conditions.</p>
      ) : (
        <ul className="chips">
          {list.map((c) => {
            const v = describe(c);
            return (
              <li key={c.id} className="chip">
                <ConditionGlyph view={v} />
                {c.id === EXHAUSTION_ID ? (
                  <>
                    <span>Exhaustion</span>
                    <button type="button" className="mini" aria-label="Lower exhaustion" onClick={() => onChange(setExhaustion(list, exhaustion - 1))}>−</button>
                    <strong aria-label="Exhaustion level">{exhaustion}</strong>
                    <button type="button" className="mini" aria-label="Raise exhaustion" disabled={exhaustion >= EXHAUSTION_MAX}
                      onClick={() => onChange(setExhaustion(list, exhaustion + 1))}>+</button>
                  </>
                ) : (
                  <span>{describeBase(c).label}</span>
                )}
                <input className="rounds" type="number" min={1} step={1} placeholder="∞" value={c.rounds ?? ''}
                  title="Rounds left; counts down at the start of this creature's turns. Leave blank to keep it until removed."
                  aria-label={`Rounds left for ${describeBase(c).label}`}
                  onChange={(ev) => onChange(setRounds(list, c.id, ev.target.value ? Number(ev.target.value) : undefined))} />
                <button type="button" className="mini x" aria-label={`Remove ${v.label}`} onClick={() => onChange(removeCondition(list, c.id))}>×</button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" id="add-condition" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Done' : 'Add condition'}
      </button>
      {open && (
        <div className="cond-picker">
          {(['Conditions', 'Extras'] as const).map((g) => (
            <div key={g}>
              <h3>{g === 'Conditions' ? 'Conditions (5e)' : 'Extras'}</h3>
              <div className="cond-grid">
                {CONDITIONS.filter((c) => c.group === g).map((c) => {
                  const on = hasCondition(list, c.id);
                  return (
                    <button type="button" key={c.id} className={`cond-opt${on ? ' on' : ''}`} aria-pressed={on}
                      onClick={() => onChange(toggleCondition(list, c.id))}>
                      <ConditionGlyph view={{ label: c.name, color: c.color, path: c.path }} size={18} />
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <form className="custom-cond" onSubmit={(e) => { e.preventDefault(); addCustom(); }}>
            <h3>Custom</h3>
            <input id="custom-condition" placeholder="e.g. Hexed, Marked, Raging" maxLength={30} value={customName}
              aria-label="Custom condition name" onChange={(e) => setCustomName(e.target.value)} />
            <div className="swatches" role="radiogroup" aria-label="Custom condition color">
              {CUSTOM_COLORS.map((c) => (
                <button type="button" key={c} role="radio" aria-checked={customColor === c} aria-label={`Color ${c}`}
                  className={`swatch small${customColor === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setCustomColor(c)} />
              ))}
            </div>
            <button type="submit" disabled={!customName.trim()}>Add custom condition</button>
          </form>
        </div>
      )}
    </div>
  );
}
