import { useRef } from 'react';
import type { CreatureSize, Scenario, Token, TokenSide } from '../../types';
import { snap5, tokenGround } from '../../lib/elevation';
import { countDiagonals, pathDistanceFt } from '../../lib/distance';
import { isParty } from '../../lib/initiative';
import { TokenGlyph } from './IconPicker';
import IconPicker from './IconPicker';
import ConditionEditor from './ConditionEditor';
import { describe as describeCondition } from '../../lib/conditions';
import { areasAt, effectsSummary } from '../../lib/areaEffects';
import { effectiveSpeed } from '../../lib/reach';
import { LightPicker } from './LightCard';
import Group, { type foldState } from './Group';
import { presetById } from '../../lib/lighting';
import { CREATURE_SIZES, PALETTE, SIDE_NAMES, sideOf, sizeOf, squaresFor } from '../../lib/creatures';

/** What the card needs to know about the scene (the DM's scenario, or what a player's screen got). */
export type CardWorld = Pick<Scenario, 'templates' | 'rulerRule' | 'diagonalLimit' | 'climbCost' | 'elevation' | 'elevationMode'>;

interface Props {
  token: Token;
  world: CardWorld;
  /** Split/remote mode: vision and players-screen controls. */
  split: boolean;
  /** A player's own token on their screen: no DM-only parts (players screen settings, duplicate, delete, trail). */
  player?: boolean;
  /** A change that is one undo step. */
  change: (patch: Partial<Token>) => void;
  /** Typing in a text field (the undo step is taken on focus). */
  edit: (patch: Partial<Token>) => void;
  /** Feet above the ground; `record` = its own undo step. */
  setElevation: (ft: number, record?: boolean) => void;
  trackEdit: { onFocus: () => void; onBlur: () => void };
  folds: ReturnType<typeof foldState>;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onClearTrail?: () => void;
  onAddToInitiative?: () => void;
  /** Header extra (e.g. a fold button on the players screen). */
  onClose?: () => void;
}

function readPortrait(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 256;
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/webp', 0.85));
    };
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = url;
  });
}

const SENSES = [
  ['darkvision', 'Darkvision', [30, 60, 90, 120]],
  ['blindsight', 'Blindsight', [10, 30, 60]],
  ['magicSight', "Devil's Sight / Truesight", [60, 120]],
] as const;

const SENSE_SHORT = { darkvision: 'darkvision', blindsight: 'blindsight', magicSight: "devil's sight" } as const;

/** One-line summaries shown on the token card's folded groups. */
function basicsSummary(t: Token): string {
  const size = CREATURE_SIZES.find((c) => c.id === sizeOf(t))!.label.replace(/ \(.*\)$/, '');
  return [size, SIDE_NAMES[sideOf(t)], isParty(t) ? 'party member' : ''].filter(Boolean).join(' · ');
}

function visionSummary(t: Token, split: boolean): string {
  const parts: string[] = [];
  if (split && t.vision?.on) parts.push(`sees ${t.vision.rangeFt ? `${t.vision.rangeFt} ft` : 'unlimited'}`);
  if (t.light) parts.push(presetById(t.light.preset)?.label.replace(/ \(.*\)$/, '') ?? 'light');
  for (const [k, ft] of Object.entries(t.senses ?? {})) if (ft) parts.push(`${SENSE_SHORT[k as keyof typeof SENSE_SHORT]} ${ft}`);
  return parts.join(' · ') || 'none';
}

function playersSummary(t: Token): string {
  if (t.hidden) return 'hidden';
  return [t.playerName?.trim() ? `seen as "${t.playerName.trim()}"` : 'visible', t.secretConditions ? 'conditions hidden' : ''].filter(Boolean).join(' · ');
}

/** The selected token's card: the DM's sidebar, and a player's own token on their screen. */
export default function TokenCard(p: Props) {
  const { token, world: scenario, change: changeToken, edit: editToken, setElevation, trackEdit, folds } = p;
  const portraitInput = useRef<HTMLInputElement>(null);
  const rule = scenario.rulerRule;
  const setSense = (key: 'darkvision' | 'blindsight' | 'magicSight', v: string) => {
    const senses = { ...token.senses };
    if (v) senses[key] = Number(v);
    else delete senses[key];
    changeToken({ senses: Object.keys(senses).length ? senses : undefined });
  };
  const inAreas = areasAt(scenario.templates, token);
  const moved = (t: Token) => pathDistanceFt(t.trail, rule, { climbing: scenario.climbCost !== false, climbFree: t.climbSpeed });
  const movementSummary = (t: Token) => {
    const v = effectiveSpeed(t, scenario.templates);
    const m = moved(t);
    return [v !== null ? `${v} ft` : 'no speed', m ? `moved ${m}` : '', t.elevation ? `↑${t.elevation} ft` : ''].filter(Boolean).join(' · ');
  };
  const ground = tokenGround(scenario.elevation, token);
  const absolute = scenario.elevationMode !== 'relative';

  return (
    <section className="card token-card" data-testid="token-card">
      <div className="card-head">
        <TokenGlyph icon={token.icon} color={token.color} size={28} />
        <span className="card-title" title={token.name}>{token.name || 'Unnamed'}</span>
        <span className={`side-pill side-${sideOf(token)}`}>{SIDE_NAMES[sideOf(token)]}</span>
        {p.onDuplicate && <button type="button" className="icon-btn" aria-label="Duplicate" title="Duplicate" onClick={p.onDuplicate}>⧉</button>}
        {p.onDelete && <button type="button" className="icon-btn danger" aria-label="Delete token" title="Delete token" onClick={p.onDelete}>🗑</button>}
        {p.onClose && <button type="button" className="icon-btn" aria-label="Fold the card" title="Fold the card" onClick={p.onClose}>▾</button>}
      </div>

      <Group id="g-basics" title="Basics" summary={basicsSummary(token)} open={folds.isOpen('basics', true)} onToggle={folds.toggle('basics', true)}>
        <label>Name
          <input id="token-name" value={token.name} {...trackEdit} onChange={(e) => editToken({ name: e.target.value })} />
        </label>
        <div className="row">
          <label>Label
            <input id="token-label" maxLength={3} placeholder="auto" value={token.label} {...trackEdit} onChange={(e) => editToken({ label: e.target.value })} />
          </label>
          <label>Color
            <input id="token-color" type="color" value={token.color} onChange={(e) => changeToken({ color: e.target.value })} />
          </label>
          <label>Side
            <select id="token-side" value={sideOf(token)} title="Who can move through whom: allies pass each other, enemies block"
              onChange={(e) => {
                const side = e.target.value as TokenSide;
                // A token still in its side's palette colour follows the new side's colour.
                const swatch = PALETTE.find((x) => x.color === token.color);
                changeToken({ side, ...(swatch ? { color: PALETTE.find((x) => x.side === side)!.color } : {}) });
              }}>
              {(Object.keys(SIDE_NAMES) as TokenSide[]).map((k) => <option key={k} value={k}>{SIDE_NAMES[k]}</option>)}
            </select>
          </label>
        </div>
        <label>Size
          <select id="token-size" value={sizeOf(token)}
            onChange={(e) => { const c = e.target.value as CreatureSize; changeToken({ creatureSize: c, size: squaresFor(c) }); }}>
            {CREATURE_SIZES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="check">
          <input id="token-party" type="checkbox" checked={isParty(token)} onChange={(e) => changeToken({ party: e.target.checked })} />
          Party member (player character)
        </label>
        <div className="field">
          <span>Shape</span>
          <IconPicker id="token-icon" value={token.icon} color={token.color} onChange={(i) => changeToken({ icon: i })} />
        </div>
        <div className="row">
          <button onClick={() => portraitInput.current?.click()}>{token.image ? 'Change picture' : 'Add picture'}</button>
          {token.image && <button onClick={() => changeToken({ image: undefined })}>Remove picture</button>}
        </div>
        <input ref={portraitInput} type="file" accept="image/*" hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) changeToken({ image: await readPortrait(f) });
          }} />
      </Group>

      <Group id="g-movement" title="Movement" summary={movementSummary(token)} open={folds.isOpen('movement')} onToggle={folds.toggle('movement')}>
        <label>Speed (ft per turn)
          <input id="token-speed" type="number" min={0} step={5} placeholder="not set" value={token.speed ?? ''}
            onChange={(e) => {
              const n = parseFloat(e.target.value);
              changeToken({ speed: Number.isFinite(n) && n > 0 ? n : undefined });
            }} />
        </label>
        {token.speed ? (
          <p className="hint" id="token-speed-info">
            {(() => {
              const v = effectiveSpeed(token, scenario.templates)!;
              return v !== token.speed ? `Speed now ${v} ft (an area slows it). ` : '';
            })()}
            On its turn in combat the map shows where it can still move.
          </p>
        ) : (
          <p className="hint">Set a speed to show its movement range on its turn.</p>
        )}
        <div className="field">
          <span>{absolute ? 'Height (absolute)' : 'Height above the ground'}</span>
          <div className="row elev-row">
            <button type="button" aria-label="Lower 5 ft" title="Lower 5 ft (Page Down)" onClick={() => setElevation((token.elevation ?? 0) - 5)}>−5</button>
            <input id="token-elevation" type="number" step={5} aria-label="Elevation in feet" value={(token.elevation ?? 0) + (absolute ? ground : 0)} {...trackEdit}
              onChange={(e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) setElevation(snap5(n) - (absolute ? ground : 0), false); }} />
            <button type="button" aria-label="Raise 5 ft" title="Raise 5 ft (Page Up)" onClick={() => setElevation((token.elevation ?? 0) + 5)}>+5</button>
            <span className="hint">ft</span>
          </div>
          <p className="hint" id="token-height-info">
            {ground !== 0 || token.elevation
              ? `Ground ${ground} ft · total ${ground + (token.elevation ?? 0)} ft${(token.elevation ?? 0) > 0 ? ' (flying or climbing)' : ''}`
              : 'On the ground. Raise it for flying creatures; changes count as movement.'}
          </p>
        </div>
        <label className="check">
          <input id="token-climb" type="checkbox" checked={!!token.climbSpeed} onChange={(e) => changeToken({ climbSpeed: e.target.checked || undefined })} />
          Climb speed (ignore climbing cost)
        </label>
        <label className="check" title="Halfling Nimbleness and similar features">
          <input id="token-nimble" type="checkbox" checked={!!token.nimble} onChange={(e) => changeToken({ nimble: e.target.checked || undefined })} />
          Can move through larger creatures
        </label>
        {inAreas.length > 0 && <p className="stat in-areas">In: {effectsSummary(inAreas)}</p>}
        <div className="row moved-row">
          <p className="stat">
            Moved <strong>{moved(token)} ft</strong>
            {scenario.diagonalLimit !== null && (
              <span className="hint"> · diagonals {Math.min(countDiagonals(token.trail), scenario.diagonalLimit)}/{scenario.diagonalLimit}</span>
            )}
          </p>
          {p.onClearTrail && <button className="small" onClick={p.onClearTrail}>Clear trail</button>}
        </div>
        {p.onAddToInitiative && <button onClick={p.onAddToInitiative}>Add to initiative</button>}
      </Group>

      <Group id="g-vision" title="Vision & light" summary={visionSummary(token, p.split)} open={folds.isOpen('vision')} onToggle={folds.toggle('vision')}>
        {p.split && (
          <div className="row vision-row">
            <label className="check">
              <input id="token-vision" type="checkbox" checked={!!token.vision?.on}
                onChange={(e) => changeToken({ vision: { on: e.target.checked, rangeFt: token.vision?.rangeFt ?? null } })} />
              Has vision
            </label>
            {token.vision?.on && (
              <select id="token-vision-range" aria-label="Sight range" value={token.vision.rangeFt ?? ''}
                onChange={(e) => changeToken({ vision: { on: true, rangeFt: e.target.value ? Number(e.target.value) : null } })}>
                <option value="">Unlimited</option>
                {[30, 60, 90, 120].map((n) => <option key={n} value={n}>{n} ft</option>)}
              </select>
            )}
          </div>
        )}
        <div className="field">
          <span>Carries a light</span>
          <LightPicker id="token-light" value={token.light} allowNone trackEdit={trackEdit} onChange={(v) => changeToken({ light: v })} />
        </div>
        <div className="field senses">
          <span>Senses</span>
          {SENSES.map(([key, label, ranges]) => (
            <label key={key} className="sense">{label}
              <select id={`token-${key}`} value={token.senses?.[key] ?? ''} onChange={(e) => setSense(key, e.target.value)}>
                <option value="">none</option>
                {ranges.map((r) => <option key={r} value={r}>{r} ft</option>)}
              </select>
            </label>
          ))}
          <p className="hint">Used when the party's vision reveals the fog: darkvision sees dim light as bright and darkness as dim; blindsight and Devil's Sight / Truesight also see into magical darkness.</p>
        </div>
      </Group>

      <Group id="g-conditions" title={`Conditions${token.conditions?.length ? ` (${token.conditions.length})` : ''}`}
        summary={token.conditions?.length ? token.conditions.map((c) => describeCondition(c).label).join(', ') : 'none'}
        open={folds.isOpen('conditions')} onToggle={folds.toggle('conditions')}>
        <ConditionEditor value={token.conditions} onChange={(conditions) => changeToken({ conditions })} />
      </Group>

      {p.split && !p.player && (
        <Group id="g-players" title="Players screen" summary={playersSummary(token)} open={folds.isOpen('players')} onToggle={folds.toggle('players')}>
          <label className="check">
            <input id="token-visible" type="checkbox" checked={!token.hidden} onChange={(e) => changeToken({ hidden: !e.target.checked })} />
            Visible to players
          </label>
          {!token.hidden && (
            <>
              <label>Name players see
                <input id="token-player-name" placeholder={`Same as name (${token.name})`} value={token.playerName ?? ''} {...trackEdit}
                  onChange={(e) => editToken({ playerName: e.target.value })} />
              </label>
              <label className="check">
                <input id="token-secret-conditions" type="checkbox" checked={!!token.secretConditions}
                  onChange={(e) => changeToken({ secretConditions: e.target.checked })} />
                Hide conditions from players
              </label>
            </>
          )}
        </Group>
      )}
    </section>
  );
}
