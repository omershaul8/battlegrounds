import { useState, type ReactNode } from 'react';
import { type CreatureSize, type MapLight, type Scenario, type Template, type TemplateKind, type Token } from '../../types';
import type { Selection, TemplateDraft, Tool } from './CombatCanvas';
import type { ScenarioStore } from '../../hooks/useScenario';
import { TEMPLATE_NAMES, freeSpotNear, newToken, resetTrail, setTokenElevation, tokensInCells } from '../../lib/scenario';
import { pathDistanceFt } from '../../lib/distance';
import { cellsInTemplate } from '../../lib/templates';
import { getIcon } from '../../lib/tokenIcons';
import { addCombatant } from '../../lib/initiative';
import IconPicker, { TokenGlyph } from './IconPicker';
import { describe as describeCondition } from '../../lib/conditions';
import AreaEffectsEditor from './AreaEffectsEditor';
import LightCard from './LightCard';
import TokenCard from './TokenCard';
import Group, { foldState } from './Group';

import { CREATURE_SIZES, PALETTE, squaresFor } from '../../lib/creatures';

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

export default function CombatSidebar(p: Props) {
  const { scenario, store, tool, selection, onSelect, draft, onDraft } = p;
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0].color);
  const [size, setSize] = useState<CreatureSize>('medium');
  const [icon, setIcon] = useState<string | undefined>(undefined);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const rule = scenario.rulerRule;

  const token = selection?.kind === 'token' ? scenario.tokens.find((t) => t.id === selection.id) : undefined;
  const template = selection?.kind === 'template' ? scenario.templates.find((t) => t.id === selection.id) : undefined;
  const light = selection?.kind === 'light' ? scenario.lights?.find((l) => l.id === selection.id) : undefined;
  const changeLight = (patch: Partial<MapLight>, record = false) =>
    light &&
    (record ? store.change : store.update)((s) => ({ ...s, lights: (s.lights ?? []).map((l) => (l.id === light.id ? { ...l, ...patch } : l)) }));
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
  const trackEdit = { onFocus: store.checkpoint, onBlur: store.settle };
  const moved = (t: Token) => pathDistanceFt(t.trail, rule, { climbing: scenario.climbCost !== false, climbFree: t.climbSpeed });
  const setElevation = (ft: number, record = true) =>
    token && (record ? store.change : store.update)((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === token.id ? setTokenElevation(t, ft, s.elevation) : t)) }));

  const folds = foldState(openGroups, setOpenGroups);
  const duplicateToken = (t: Token) => {
    const spot = freeSpotNear(scenario.tokens, { x: t.x + t.size, y: t.y }, t.size);
    // A copy keeps everything about the creature except its place, trail and name.
    const fresh = newToken({ ...t, x: spot.x, y: spot.y });
    const copy = { ...t, id: fresh.id, x: fresh.x, y: fresh.y, start: fresh.start, trail: fresh.trail, name: `${t.name} copy` };
    store.change((s) => ({ ...s, tokens: [...s.tokens, copy] }));
    onSelect({ kind: 'token', id: copy.id });
  };
  const deleteToken = (t: Token) => {
    store.change((s) => ({ ...s, tokens: s.tokens.filter((x) => x.id !== t.id) }));
    onSelect(null);
  };

  return (
    <aside className="panel">
      {p.playersPanel}
      {scenario.combat && p.initiativePanel}

      {token && (
        <TokenCard token={token} world={scenario} split={p.split} change={changeToken} edit={editToken} setElevation={setElevation}
          trackEdit={trackEdit} folds={folds}
          onDuplicate={() => duplicateToken(token)} onDelete={() => deleteToken(token)}
          onClearTrail={() => store.change((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === token.id ? resetTrail(t) : t)) }))}
          onAddToInitiative={scenario.combat && !scenario.combat.order.some((e) => e.tokenId === token.id) ? () => store.change((s) => addCombatant(s, token.id)) : undefined} />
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

      <section>
        <div className="section-head">
          <h2>Tokens ({scenario.tokens.length})</h2>
          <button className="small" disabled={!scenario.tokens.some((t) => t.trail.length > 1)} title="New round: clear all trails"
            onClick={() => store.change((s) => ({ ...s, tokens: s.tokens.map(resetTrail) }))}>
            New round: clear all trails
          </button>
        </div>
        {scenario.tokens.length === 0 ? (
          <p className="hint">No tokens yet. Add the party and the monsters below, then drag them on the map.</p>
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
      </section>

      {scenario.templates.length > 0 && (
        <Group id="g-areas" title={`Areas (${scenario.templates.length})`} open={folds.isOpen('areas')} onToggle={folds.toggle('areas')}>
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
        </Group>
      )}

      {!scenario.combat && p.initiativePanel}

      <Group id="g-add" title="Add token" open={folds.isOpen('add', scenario.tokens.length === 0)} onToggle={folds.toggle('add', scenario.tokens.length === 0)}>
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
      </Group>
    </aside>
  );
}


