import { useRef, useState, type ReactNode } from 'react';
import { DEFAULT_DIAGONAL_LIMIT, type CreatureSize, type MapLight, type RulerRule, type Scenario, type Template, type TemplateKind, type Token, type TokenSide } from '../../types';
import type { Selection, TemplateDraft, Tool } from './CombatCanvas';
import type { ScenarioStore } from '../../hooks/useScenario';
import { TEMPLATE_NAMES, freeSpotNear, newToken, resetTrail, setTokenElevation, tokensInCells } from '../../lib/scenario';
import { snap5, tokenGround } from '../../lib/elevation';
import { countDiagonals, pathDistanceFt } from '../../lib/distance';
import { cellsInTemplate } from '../../lib/templates';
import { getIcon } from '../../lib/tokenIcons';
import { addCombatant, isParty } from '../../lib/initiative';
import IconPicker, { TokenGlyph } from './IconPicker';
import ConditionEditor from './ConditionEditor';
import { describe as describeCondition } from '../../lib/conditions';
import { areasAt, effectsSummary } from '../../lib/areaEffects';
import { effectiveSpeed } from '../../lib/reach';
import AreaEffectsEditor from './AreaEffectsEditor';
import LightCard, { LightPicker } from './LightCard';

import { CREATURE_SIZES, PALETTE, SIDE_NAMES, sideOf, sizeOf, squaresFor } from '../../lib/creatures';

export { PALETTE };

export const AREA_COLORS = ['#ff7a1a', '#3fa7ff', '#a855f7', '#22c55e', '#f43f5e'];

interface Props {
  scenario: Scenario;
  store: ScenarioStore;
  tool: Tool;
  selection: Selection;
  onSelect: (s: Selection) => void;
  draft: TemplateDraft;
  onDraft: (d: TemplateDraft) => void;
  centerCell: () => { x: number; y: number };
  onExport: () => void;
  onCopy: () => void;
  onImport: (file: File) => void;
  status: string;
  /** Split/remote mode: show controls for what players see. */
  split: boolean;
  playersPanel: ReactNode;
  initiativePanel: ReactNode;
  /** DM screen: draw the painted elevation. */
  showElevation: boolean;
  onShowElevation: (on: boolean) => void;
  /** DM screen: draw how lit the map is. */
  showLighting: boolean;
  onShowLighting: (on: boolean) => void;
  /** Roll a formula in the dice tray, labelled. */
  onRoll: (formula: string, label: string) => void;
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

export default function CombatSidebar(p: Props) {
  const { scenario, store, tool, selection, onSelect, draft, onDraft } = p;
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0].color);
  const [size, setSize] = useState<CreatureSize>('medium');
  const [icon, setIcon] = useState<string | undefined>(undefined);
  const portraitInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const rule = scenario.rulerRule;

  const token = selection?.kind === 'token' ? scenario.tokens.find((t) => t.id === selection.id) : undefined;
  const template = selection?.kind === 'template' ? scenario.templates.find((t) => t.id === selection.id) : undefined;
  const light = selection?.kind === 'light' ? scenario.lights?.find((l) => l.id === selection.id) : undefined;
  const changeLight = (patch: Partial<MapLight>, record = false) =>
    light &&
    (record ? store.change : store.update)((s) => ({ ...s, lights: (s.lights ?? []).map((l) => (l.id === light.id ? { ...l, ...patch } : l)) }));
  const setSense = (key: 'darkvision' | 'blindsight' | 'magicSight', v: string) => {
    if (!token) return;
    const senses = { ...token.senses };
    if (v) senses[key] = Number(v);
    else delete senses[key];
    changeToken({ senses: Object.keys(senses).length ? senses : undefined });
  };

  const editToken = (patch: Partial<Token>) =>
    token && store.update((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === token.id ? { ...t, ...patch } : t)) }));
  const changeToken = (patch: Partial<Token>) =>
    token && store.change((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === token.id ? { ...t, ...patch } : t)) }));
  const changeTemplate = (patch: Partial<Template>) =>
    template && store.change((s) => ({ ...s, templates: s.templates.map((t) => (t.id === template.id ? { ...t, ...patch } : t)) }));

  const addToken = () => {
    // "Fairy / pixie" names tokens "Fairy 1", "Fairy 2"...
    const base = getIcon(icon)?.label.split(' / ')[0] ?? PALETTE.find((x) => x.color === color)?.name ?? 'Token';
    const count = scenario.tokens.filter((t) => t.name === base || t.name.startsWith(`${base} `)).length + 1;
    const auto = !name.trim();
    const squares = squaresFor(size);
    const spot = freeSpotNear(scenario.tokens, p.centerCell(), squares);
    const t = newToken({ name: auto ? `${base} ${count}` : name.trim(), color, size: squares, x: spot.x, y: spot.y, icon });
    t.creatureSize = size;
    t.side = PALETTE.find((x) => x.color === color)?.side ?? 'neutral';
    // Party tokens see by default (used when fog follows token vision).
    if (color === PALETTE[0].color) {
      t.party = true;
      t.vision = { on: true, rangeFt: null };
    }
    // Number look-alike creatures once there are two or more, so they can be told apart on the map.
    const numbered = auto && icon && count > 1;
    if (numbered) t.label = String(count);
    store.change((s) => ({
      ...s,
      tokens: [
        ...s.tokens.map((x) => (numbered && x.name === `${base} 1` && x.icon === icon && !x.label ? { ...x, label: '1' } : x)),
        t,
      ],
    }));
    onSelect({ kind: 'token', id: t.id });
    setName('');
  };

  const affected = template ? tokensInCells(scenario.tokens, cellsInTemplate(template)) : [];
  const showDraft = tool === 'template' || template;
  const areaKind = template?.kind ?? draft.kind;
  const areaSize = template?.sizeFt ?? draft.sizeFt;
  const areaColor = template?.color ?? draft.color;
  const setArea = (patch: Partial<TemplateDraft>) => (template ? changeTemplate(patch) : onDraft({ ...draft, ...patch }));
  // Typing in the area's text fields: no undo step per key (trackEdit checkpoints on focus).
  const editArea = (patch: Partial<TemplateDraft>, record = false) =>
    template
      ? (record ? store.change : store.update)((s) => ({ ...s, templates: s.templates.map((t) => (t.id === template.id ? { ...t, ...patch } : t)) }))
      : onDraft({ ...draft, ...patch });
  const areaEffects = template ?? draft;
  const inAreas = token ? areasAt(scenario.templates, token) : [];
  const trackEdit = { onFocus: store.checkpoint, onBlur: store.settle };
  const moved = (t: Token) => pathDistanceFt(t.trail, rule, { climbing: scenario.climbCost !== false, climbFree: t.climbSpeed });
  const setElevation = (ft: number, record = true) =>
    token && (record ? store.change : store.update)((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === token.id ? setTokenElevation(t, ft, s.elevation) : t)) }));
  const ground = token ? tokenGround(scenario.elevation, token) : 0;
  const absolute = scenario.elevationMode !== 'relative';
  const heightMode = (
    <div className="seg small" role="radiogroup" aria-label="Token heights">
      {([['absolute', 'Absolute'], ['relative', 'Above ground']] as const).map(([m, label]) => (
        <button key={m} type="button" role="radio" aria-checked={(scenario.elevationMode ?? 'absolute') === m}
          className={(scenario.elevationMode ?? 'absolute') === m ? 'active' : ''}
          onClick={() => store.update((s) => ({ ...s, elevationMode: m === 'absolute' ? undefined : 'relative' }))}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <aside className="panel">
      {scenario.combat && p.initiativePanel}
      {p.playersPanel}
      <section>
        <h2>Add token</h2>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); addToken(); }}>
          <input id="new-token-name" placeholder="Name, e.g. Goblin archer" value={name} onChange={(e) => setName(e.target.value)} aria-label="New token name" />
          <div className="swatches" role="radiogroup" aria-label="Token side">
            {PALETTE.map((x) => (
              <button type="button" key={x.color} role="radio" aria-checked={color === x.color} title={x.name}
                className={`swatch${color === x.color ? ' on' : ''}`} style={{ background: x.color }} onClick={() => setColor(x.color)}>
                <span className="sr">{x.name}</span>
              </button>
            ))}
          </div>
          <IconPicker id="new-token-icon" value={icon} color={color} onChange={setIcon} />
          <div className="row">
            <select id="new-token-size" aria-label="New token size" value={size} onChange={(e) => setSize(e.target.value as CreatureSize)}>
              {CREATURE_SIZES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <button type="submit" className="primary">Add</button>
          </div>
        </form>
      </section>

      {token && (
        <section className="card">
          <h2>Selected token</h2>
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
          {p.split && (
            <div className="field player-vis">
              <label className="check">
                <input id="token-visible" type="checkbox" checked={!token.hidden} onChange={(e) => changeToken({ hidden: !e.target.checked })} />
                Visible to players
              </label>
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
            </div>
          )}
          <div className="field">
            <span>Shape</span>
            <IconPicker id="token-icon" value={token.icon} color={token.color} onChange={(i) => changeToken({ icon: i })} />
          </div>
          <div className="field">
            <span>Conditions</span>
            <ConditionEditor value={token.conditions} onChange={(conditions) => changeToken({ conditions })} />
          </div>
          <label className="check">
            <input id="token-party" type="checkbox" checked={isParty(token)} onChange={(e) => changeToken({ party: e.target.checked })} />
            Party member (player character)
          </label>
          <label>Size
            <select id="token-size" value={sizeOf(token)}
              onChange={(e) => { const c = e.target.value as CreatureSize; changeToken({ creatureSize: c, size: squaresFor(c) }); }}>
              {CREATURE_SIZES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          <label className="check" title="Halfling Nimbleness and similar features">
            <input id="token-nimble" type="checkbox" checked={!!token.nimble} onChange={(e) => changeToken({ nimble: e.target.checked || undefined })} />
            Can move through larger creatures
          </label>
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
          <label className="check">
            <input id="token-climb" type="checkbox" checked={!!token.climbSpeed} onChange={(e) => changeToken({ climbSpeed: e.target.checked || undefined })} />
            Climb speed (ignore climbing cost)
          </label>
          <div className="field">
            <span>Carries a light</span>
            <LightPicker id="token-light" value={token.light} allowNone trackEdit={trackEdit}
              onChange={(v) => store.change((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === token.id ? { ...t, light: v } : t)) }))} />
          </div>
          <div className="field senses">
            <span>Senses</span>
            {([
              ['darkvision', 'Darkvision', [30, 60, 90, 120]],
              ['blindsight', 'Blindsight', [10, 30, 60]],
              ['magicSight', "Devil's Sight / Truesight", [60, 120]],
            ] as const).map(([key, label, ranges]) => (
              <label key={key} className="sense">{label}
                <select id={`token-${key}`} value={token.senses?.[key] ?? ''} onChange={(e) => setSense(key, e.target.value)}>
                  <option value="">none</option>
                  {ranges.map((r) => <option key={r} value={r}>{r} ft</option>)}
                </select>
              </label>
            ))}
            <p className="hint">Used when the party's vision reveals the fog: darkvision sees dim light as bright and darkness as dim; blindsight and Devil's Sight / Truesight also see into magical darkness.</p>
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
          {scenario.combat && !scenario.combat.order.some((e) => e.tokenId === token.id) && (
            <button onClick={() => store.change((s) => addCombatant(s, token.id))}>Add to initiative</button>
          )}
          {inAreas.length > 0 && <p className="stat in-areas">In: {effectsSummary(inAreas)}</p>}
          <p className="stat">
            Moved this turn: <strong>{moved(token)} ft</strong>
            {scenario.diagonalLimit !== null && (
              <span className="hint"> · diagonals {Math.min(countDiagonals(token.trail), scenario.diagonalLimit)}/{scenario.diagonalLimit}</span>
            )}
          </p>
          <div className="row">
            <button onClick={() => store.change((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === token.id ? resetTrail(t) : t)) }))}>Clear trail</button>
            <button onClick={() => {
              const spot = freeSpotNear(scenario.tokens, { x: token.x + token.size, y: token.y }, token.size);
              // A copy keeps everything about the creature except its place, trail and name.
              const fresh = newToken({ ...token, x: spot.x, y: spot.y });
              const copy = { ...token, id: fresh.id, x: fresh.x, y: fresh.y, start: fresh.start, trail: fresh.trail, name: `${token.name} copy` };
              store.change((s) => ({ ...s, tokens: [...s.tokens, copy] }));
              onSelect({ kind: 'token', id: copy.id });
            }}>Duplicate</button>
          </div>
          <button className="danger" onClick={() => { store.change((s) => ({ ...s, tokens: s.tokens.filter((t) => t.id !== token.id) })); onSelect(null); }}>
            Delete token
          </button>
        </section>
      )}

      {light && (
        <LightCard light={light} trackEdit={trackEdit} onChange={changeLight}
          onDelete={() => { store.change((s) => ({ ...s, lights: (s.lights ?? []).filter((l) => l.id !== light.id) })); onSelect(null); }} />
      )}

      {showDraft && (
        <section className="card">
          <h2>{template ? 'Selected area' : 'New area'}</h2>
          <label>Shape
            <select id="area-kind" value={areaKind} onChange={(e) => setArea({ kind: e.target.value as TemplateKind })}>
              {(Object.keys(TEMPLATE_NAMES) as TemplateKind[]).map((k) => <option key={k} value={k}>{TEMPLATE_NAMES[k]}</option>)}
            </select>
          </label>
          <label>Size (ft)
            <input id="area-size" type="number" min={5} step={5} value={areaSize}
              onChange={(e) => { const n = parseFloat(e.target.value); if (n >= 5) setArea({ sizeFt: n }); }} />
          </label>
          <div className="swatches" aria-label="Area color">
            {AREA_COLORS.map((c) => (
              <button type="button" key={c} className={`swatch${areaColor === c ? ' on' : ''}`} style={{ background: c }}
                aria-label={`Area color ${c}`} onClick={() => setArea({ color: c })} />
            ))}
          </div>
          <AreaEffectsEditor areaKey={template?.id ?? 'draft'} value={areaEffects} onChange={editArea} tokens={scenario.tokens} trackEdit={trackEdit} onRoll={p.onRoll} />
          {template ? (
            <>
              {p.split && (
                <label className="check">
                  <input id="area-visible" type="checkbox" checked={!template.hidden} onChange={(e) => changeTemplate({ hidden: !e.target.checked })} />
                  Visible to players
                </label>
              )}
              <p className="stat">
                Creatures inside: {affected.length ? <strong>{affected.map((t) => t.name).join(', ')}</strong> : 'none'}
              </p>
              <p className="hint">Drag the area to move it, or the colored handle to aim it. Hold Shift for free rotation.</p>
              <button className="danger" onClick={() => { store.change((s) => ({ ...s, templates: s.templates.filter((t) => t.id !== template.id) })); onSelect(null); }}>
                Delete area
              </button>
            </>
          ) : (
            <p className="hint">Click a grid corner, edge or square center on the map, then drag to aim. Hold Shift for free rotation.</p>
          )}
        </section>
      )}

      {!scenario.combat && p.initiativePanel}
      <section>
        <h2>Tokens ({scenario.tokens.length})</h2>
        {scenario.tokens.length === 0 ? (
          <p className="hint">No tokens yet. Add the party and the monsters above, then drag them on the map.</p>
        ) : (
          <ul className="token-list">
            {scenario.tokens.map((t) => {
              const ft = moved(t);
              return (
                <li key={t.id}>
                  <button className={selection?.kind === 'token' && selection.id === t.id ? 'on' : ''} onClick={() => onSelect({ kind: 'token', id: t.id })}>
                    <TokenGlyph icon={t.icon} color={t.color} size={20} />
                    <span className="grow">{t.name}</span>
                    {p.split && t.hidden && <span className="hidden-tag" title="Hidden from players">hidden</span>}
                    {!!t.conditions?.length && (
                      <span className="cond-dots" title={t.conditions.map((c) => describeCondition(c).label).join(', ')}>
                        {t.conditions.slice(0, 4).map((c) => (
                          <span key={c.id} className="dot" style={{ background: describeCondition(c).color }} />
                        ))}
                        {t.conditions.length > 4 && <span className="more">+{t.conditions.length - 4}</span>}
                      </span>
                    )}
                    {ft > 0 && <span className="ft">{ft} ft</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <button disabled={!scenario.tokens.some((t) => t.trail.length > 1)}
          onClick={() => store.change((s) => ({ ...s, tokens: s.tokens.map(resetTrail) }))}>
          New round: clear all trails
        </button>
      </section>

      {scenario.templates.length > 0 && (
        <section>
          <h2>Areas ({scenario.templates.length})</h2>
          <ul className="token-list">
            {scenario.templates.map((t) => (
              <li key={t.id}>
                <button className={selection?.kind === 'template' && selection.id === t.id ? 'on' : ''} onClick={() => onSelect({ kind: 'template', id: t.id })}>
                  <span className="dot square" style={{ background: t.color }} />
                  <span className="grow">{t.sizeFt} ft {t.kind}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Measuring</h2>
        <div className="seg" role="radiogroup" aria-label="Diagonal rule">
          {(['5-5-5', '5-10-5'] as RulerRule[]).map((r) => (
            <button key={r} role="radio" aria-checked={rule === r} className={rule === r ? 'active' : ''}
              onClick={() => store.update((s) => ({ ...s, rulerRule: r }))}>
              {r === '5-5-5' ? 'Diagonals 5 ft' : 'Diagonals 5/10 ft'}
            </button>
          ))}
        </div>
        <label className="check">
          <input id="limit-diagonals" type="checkbox" checked={scenario.diagonalLimit !== null}
            onChange={(e) => store.update((s) => ({ ...s, diagonalLimit: e.target.checked ? DEFAULT_DIAGONAL_LIMIT : null }))} />
          Limit diagonal steps per turn
        </label>
        {scenario.diagonalLimit !== null && (
          <label>Diagonal steps allowed per turn
            <input id="diagonal-limit" type="number" min={0} step={1} value={scenario.diagonalLimit}
              onChange={(e) => {
                const n = parseInt(e.target.value, 10);
                if (Number.isFinite(n) && n >= 0) store.update((s) => ({ ...s, diagonalLimit: n }));
              }} />
          </label>
        )}
        <p className="hint">
          {scenario.diagonalLimit === null
            ? 'Tokens and the ruler move diagonally as often as they like.'
            : `After ${scenario.diagonalLimit} diagonal step${scenario.diagonalLimit === 1 ? '' : 's'} in a turn, tokens and the ruler go around in an L shape instead.`}
        </p>
        <label className="check">
          <input id="block-movement" type="checkbox" checked={scenario.blockMovement !== false}
            onChange={(e) => store.update((s) => ({ ...s, blockMovement: e.target.checked }))} />
          Walls and closed doors block movement
        </label>
        <p className="hint">Low walls can be climbed over (up to 5 ft above a creature's feet, at climbing cost) or flown over.</p>
        <label className="check">
          <input id="creatures-block" type="checkbox" checked={scenario.creaturesBlock !== false}
            onChange={(e) => store.update((s) => ({ ...s, creaturesBlock: e.target.checked ? undefined : false }))} />
          Other creatures block movement
        </label>
        {scenario.creaturesBlock !== false && (
          <>
            <div className="seg" role="radiogroup" aria-label="Rules for moving through creatures">
              {(['2014', '2024'] as const).map((r) => (
                <button key={r} type="button" role="radio" id={`creature-rules-${r}`} aria-checked={(scenario.creatureRules ?? '2014') === r}
                  className={(scenario.creatureRules ?? '2014') === r ? 'active' : ''}
                  onClick={() => store.update((s) => ({ ...s, creatureRules: r === '2014' ? undefined : r }))}>
                  {r} rules
                </button>
              ))}
            </div>
            <label className="check">
              <input id="end-in-occupied" type="checkbox" checked={!!scenario.endInOccupied}
                onChange={(e) => store.update((s) => ({ ...s, endInOccupied: e.target.checked || undefined }))} />
              Creatures can end a move in another creature's space
            </label>
            <p className="hint">
              {(scenario.creatureRules ?? '2014') === '2014'
                ? "2014: pass through non-hostile creatures, or hostile ones two or more sizes larger or smaller; every other creature's space costs double."
                : "2024: pass through allies, Tiny or Incapacitated creatures, or ones two or more sizes larger or smaller; spaces cost double unless the creature is Tiny or an ally."}
              {' '}Downed creatures (dead, unconscious, stunned…) never block, objects always do, and flyers pass over creatures below them.
            </p>
          </>
        )}
      </section>

      <section>
        <h2>Lighting</h2>
        <div className="seg" role="radiogroup" aria-label="Ambient light">
          {([['bright', 'Bright'], ['dim', 'Dim'], ['dark', 'Dark']] as const).map(([v, label]) => (
            <button key={v} role="radio" aria-checked={(scenario.ambientLight ?? 'bright') === v} className={(scenario.ambientLight ?? 'bright') === v ? 'active' : ''}
              onClick={() => store.change((s) => ({ ...s, ambientLight: v === 'bright' ? undefined : v }))}>
              {label}
            </button>
          ))}
        </div>
        <label className="check">
          <input id="show-lighting" type="checkbox" checked={p.showLighting} onChange={(e) => p.onShowLighting(e.target.checked)} />
          Show lighting on my screen
        </label>
        <p className="hint">
          Ambient light covers the whole map (daylight, twilight, a dungeon). Use the Light tool (L) to place torches, lanterns and spells, or to
          paint lit rooms and magical darkness. In split screen with "Reveal what the party can see", darkness hides squares and creatures
          from the players; dim squares are veiled.
        </p>
        {scenario.lightAreas && (
          <button onClick={() => store.change((s) => ({ ...s, lightAreas: undefined }))}>Clear painted light</button>
        )}
      </section>

      <section>
        <h2>Elevation</h2>
        <label className="check">
          <input id="show-elevation" type="checkbox" checked={p.showElevation} onChange={(e) => p.onShowElevation(e.target.checked)} />
          Show painted elevation
        </label>
        <div className="field">
          <span>Token heights</span>
          {heightMode}
          <p className="hint">Absolute: ground + height above it (on a 10 ft ledge = 10 ft). Above ground: only how high the creature flies or climbs.</p>
        </div>
        <label className="check">
          <input id="climb-cost" type="checkbox" checked={scenario.climbCost !== false}
            onChange={(e) => store.update((s) => ({ ...s, climbCost: e.target.checked ? undefined : false }))} />
          Climbing costs extra movement
        </label>
        <p className="hint">
          Paint ledges and pits with the Height tool (E). Going up or down counts as movement in 3D using the diagonal rule above.
          Climbing on foot (ground height changes, low walls) costs 1 extra foot per foot, unless the creature has a climb speed;
          flying up or down doesn't. Falling: 1d6 bludgeoning per 10 ft (max 20d6).
        </p>
        {scenario.elevation && (
          <button onClick={() => store.change((s) => ({ ...s, elevation: undefined }))}>Clear all elevation</button>
        )}
      </section>

      <section>
        <h2>Scenario</h2>
        <label>Name
          <input id="scenario-name" value={scenario.name} onChange={(e) => store.update((s) => ({ ...s, name: e.target.value }))} />
        </label>
        <div className="row">
          <button onClick={p.onExport}>Save file</button>
          <button onClick={p.onCopy}>Copy JSON</button>
        </div>
        <button onClick={() => importInput.current?.click()}>Open file…</button>
        <input ref={importInput} type="file" accept=".json,application/json" hidden data-testid="combat-import"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onImport(f); }} />
        {p.status && <p className="hint" role="status">{p.status}</p>}
        <p className="hint">Changes save automatically in this browser.</p>
        <p className="hint credit">
          Creature icons by <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a>, licensed{' '}
          <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>.
        </p>
      </section>
    </aside>
  );
}


