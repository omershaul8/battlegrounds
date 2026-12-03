import { DAMAGE_TYPES, type DamageType, type Template, type Token } from '../../types';
import { DiceError, parseDice } from '../../lib/dice';
import DurationInput from './DurationInput';

type Effects = Pick<Template, 'name' | 'caster' | 'tick' | 'damage' | 'movement'>;

interface Props {
  /** Changes key: remounts duration fields when another area is shown. */
  areaKey: string;
  value: Effects;
  /** `record` false for typing (the caller checkpoints on focus), true for single changes. */
  onChange: (patch: Partial<Effects>, record?: boolean) => void;
  tokens: Token[];
  /** Roll the area's damage in the dice tray. */
  onRoll?: (formula: string, label: string) => void;
  trackEdit: { onFocus: () => void; onBlur: () => void };
}

function diceError(text: string): string {
  try {
    parseDice(text);
    return '';
  } catch (e) {
    return e instanceof DiceError ? e.message : 'Not a dice formula.';
  }
}

/** Name, damage, movement limit, caster and when durations count down, for a spell area. */
export default function AreaEffectsEditor({ areaKey, value, onChange, tokens, onRoll, trackEdit }: Props) {
  const { damage, movement } = value;
  const err = damage ? diceError(damage.dice) : '';
  const timed = damage?.rounds !== undefined || movement?.rounds !== undefined;
  return (
    <div className="area-effects stack">
      <label>Name
        <input id="area-name" placeholder="e.g. Spike Growth" value={value.name ?? ''} {...trackEdit} onChange={(e) => onChange({ name: e.target.value || undefined })} />
      </label>

      <fieldset className="effect">
        <legend>
          <label className="check">
            <input id="area-damage" type="checkbox" checked={!!damage}
              onChange={(e) => onChange({ damage: e.target.checked ? { dice: '2d6', type: 'fire' } : undefined }, true)} />
            Damage
          </label>
        </legend>
        {damage && (
          <>
            <div className="row">
              <input id="area-damage-dice" aria-label="Damage dice" placeholder="2d6" value={damage.dice} {...trackEdit}
                aria-invalid={!!err} onChange={(e) => onChange({ damage: { ...damage, dice: e.target.value } })} />
              <select id="area-damage-type" aria-label="Damage type" value={damage.type} onChange={(e) => onChange({ damage: { ...damage, type: e.target.value as DamageType } }, true)}>
                {DAMAGE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            {err && <p className="hint error">{err}</p>}
            <DurationInput key={`${areaKey}-d`} id="area-damage-duration" value={damage.rounds}
              onChange={(rounds) => onChange({ damage: { ...damage, rounds } }, true)} />
            {onRoll && (
              <button type="button" disabled={!!err} onClick={() => onRoll(damage.dice, `${value.name?.trim() || 'Area'} (${damage.type})`)}>
                Roll damage
              </button>
            )}
          </>
        )}
      </fieldset>

      <fieldset className="effect">
        <legend>
          <label className="check">
            <input id="area-movement" type="checkbox" checked={!!movement}
              onChange={(e) => onChange({ movement: e.target.checked ? { kind: 'difficult' } : undefined }, true)} />
            Movement limit
          </label>
        </legend>
        {movement && (
          <>
            <div className="seg" role="radiogroup" aria-label="Movement limit">
              {([['difficult', 'Difficult terrain'], ['speed', 'Speed reduction']] as const).map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={movement.kind === k} className={movement.kind === k ? 'active' : ''}
                  onClick={() => onChange({ movement: { ...movement, kind: k } }, true)}>
                  {label}
                </button>
              ))}
            </div>
            {movement.kind === 'speed' ? (
              <input id="area-speed-note" aria-label="Speed reduction" placeholder="e.g. −10 ft, halved, 0" value={movement.note ?? ''} {...trackEdit}
                onChange={(e) => onChange({ movement: { ...movement, note: e.target.value || undefined } })} />
            ) : (
              <p className="hint">Every foot moved inside costs 1 extra foot (counted on trails automatically).</p>
            )}
            <DurationInput key={`${areaKey}-m`} id="area-movement-duration" value={movement.rounds}
              onChange={(rounds) => onChange({ movement: { ...movement, rounds } }, true)} />
          </>
        )}
      </fieldset>

      {timed && (
        <>
          <label>Caster
            <select id="area-caster" value={value.caster ?? ''} onChange={(e) => onChange({ caster: e.target.value || undefined }, true)}>
              <option value="">None (counts by round)</option>
              {tokens.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <div className="field">
            <span>Durations count down at the</span>
            <div className="seg small" role="radiogroup" aria-label="Count down at">
              {([['start', 'Start of turn'], ['end', 'End of turn']] as const).map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={(value.tick ?? 'start') === k} className={(value.tick ?? 'start') === k ? 'active' : ''}
                  onClick={() => onChange({ tick: k === 'start' ? undefined : 'end' }, true)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="hint">
              {value.caster ? 'of the caster' : 'of each round'}, while initiative runs. When every timed effect has ended, the area is removed.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
