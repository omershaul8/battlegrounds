import type { LightSpec, MapLight } from '../../types';
import { LIGHT_PRESETS, lightRangeLabel, presetById, specFromPreset } from '../../lib/lighting';

interface PickerProps {
  id: string;
  value: LightSpec | undefined;
  onChange: (v: LightSpec | undefined) => void;
  /** Offer "No light" (for tokens). */
  allowNone?: boolean;
  trackEdit: { onFocus: () => void; onBlur: () => void };
}

/** Choose a light source from the rules' catalog (or custom ranges), plus a cone's direction. */
export function LightPicker({ id, value, onChange, allowNone, trackEdit }: PickerProps) {
  const preset = presetById(value?.preset);
  return (
    <div className="stack light-picker">
      <select id={id} aria-label="Light source" value={value ? value.preset : ''}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) onChange(undefined);
          else if (v === 'custom') onChange({ preset: 'custom', bright: value?.bright ?? 20, dim: value?.dim ?? 20 });
          else onChange(specFromPreset(v, value?.angle));
        }}>
        {allowNone && <option value="">No light</option>}
        {(['Equipment', 'Spells', 'Scenery'] as const).map((g) => (
          <optgroup key={g} label={g === 'Scenery' ? "Scenery (DM's choice)" : g}>
            {LIGHT_PRESETS.filter((p) => p.group === g).map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </optgroup>
        ))}
        <option value="custom">Custom</option>
      </select>
      {value && (
        <>
          <div className="row">
            <label>Bright (ft)
              <input id={`${id}-bright`} type="number" min={0} step={5} value={value.bright} {...trackEdit}
                onChange={(e) => { const n = parseFloat(e.target.value); if (n >= 0) onChange({ ...value, preset: 'custom', bright: n }); }} />
            </label>
            <label>+ Dim (ft)
              <input id={`${id}-dim`} type="number" min={0} step={5} value={value.dim} {...trackEdit}
                onChange={(e) => { const n = parseFloat(e.target.value); if (n >= 0) onChange({ ...value, preset: 'custom', dim: n }); }} />
            </label>
          </div>
          {value.angle !== undefined && (
            <label>Pointing (degrees, 0 = east, 90 = south)
              <input id={`${id}-angle`} type="number" step={15} value={value.angle} {...trackEdit}
                onChange={(e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) onChange({ ...value, angle: ((n % 360) + 360) % 360 }); }} />
            </label>
          )}
          <p className="hint">
            {preset ? `${preset.label}: ${lightRangeLabel(value)} (${preset.source}).` : `Custom: ${lightRangeLabel(value)}.`}
          </p>
        </>
      )}
    </div>
  );
}

interface CardProps {
  light: MapLight;
  onChange: (patch: Partial<MapLight>, record?: boolean) => void;
  onDelete: () => void;
  trackEdit: { onFocus: () => void; onBlur: () => void };
}

/** The selected light placed on the map. */
export default function LightCard({ light, onChange, onDelete, trackEdit }: CardProps) {
  return (
    <section className="card">
      <h2>Selected light</h2>
      <label>Name
        <input id="light-name" value={light.name ?? ''} placeholder="e.g. Brazier by the door" {...trackEdit}
          onChange={(e) => onChange({ name: e.target.value || undefined })} />
      </label>
      <label className="check">
        <input id="light-on" type="checkbox" checked={light.on} onChange={(e) => onChange({ on: e.target.checked }, true)} />
        Lit
      </label>
      <LightPicker id="light-kind" value={light} trackEdit={trackEdit}
        onChange={(v) => v && onChange({ preset: v.preset, bright: v.bright, dim: v.dim, angle: v.angle }, true)} />
      <p className="hint">
        {light.entered
          ? 'A party member has been in its light, so the players screen shows its glow. '
          : 'Players see the light itself from afar; its glow shows on their screen once a party member stands in its light. '}
        {light.entered && <button type="button" className="mini" onClick={() => onChange({ entered: undefined }, true)}>Hide glow again</button>}
      </p>
      <p className="hint">Drag the light with the Light tool to move it{light.angle !== undefined ? ' or to aim its cone' : ''}. Walls block its light.</p>
      <button className="danger" onClick={onDelete}>Delete light</button>
    </section>
  );
}
