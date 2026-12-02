import type { Scenario } from '../../types';
import type { ScenarioStore } from '../../hooks/useScenario';
import type { Selection } from './CombatCanvas';
import { TokenGlyph } from './IconPicker';
import {
  addCombatant, endCombat, liveOrder, moveCombatant, removeCombatant, rollMonsters, setValue, sortCombat, startCombat,
} from '../../lib/initiative';

interface Props {
  scenario: Scenario;
  store: ScenarioStore;
  selection: Selection;
  onSelect: (s: Selection) => void;
  /** Select a token and bring it into view. */
  onFocusToken: (id: string) => void;
  onNext: () => void;
  onPrev: () => void;
  /** Split screen: hidden creatures are skipped. */
  split: boolean;
}

export default function InitiativePanel({ scenario, store, selection, onFocusToken, onNext, onPrev, split }: Props) {
  const combat = scenario.combat;
  if (!combat) {
    return (
      <section>
        <h2>Initiative</h2>
        <button className="primary" disabled={!scenario.tokens.length} onClick={() => store.change(startCombat)}>
          Start combat
        </button>
        <p className="hint">Adds every token to the turn order. Type the players' rolls, then roll for the monsters.</p>
      </section>
    );
  }

  const byId = new Map(scenario.tokens.map((t) => [t.id, t]));
  const order = liveOrder(scenario);
  const missing = scenario.tokens.filter((t) => !order.some((e) => e.tokenId === t.id));
  const active = combat.turn ? byId.get(combat.turn) : undefined;
  const trackEdit = { onFocus: store.checkpoint, onBlur: store.settle };

  return (
    <section className="card initiative">
      <div className="init-head">
        <h2>Initiative</h2>
        <span className="round">Round {combat.round}</span>
      </div>
      <div className="row">
        <button onClick={onPrev} disabled={!combat.turn} title="Previous turn">Prev</button>
        <button className="primary" onClick={onNext} disabled={!order.length} title="Next turn (N)">
          {combat.turn ? 'Next turn' : 'First turn'}
        </button>
      </div>
      {active && <p className="stat">Now: <strong>{active.name}</strong></p>}

      <div className="init-cols" aria-hidden="true">
        <span>Init</span>
        <span className="grow">Creature</span>
        <span>Bonus</span>
        <span className="init-cols-pad" />
      </div>
      <ol className="init-list">
        {order.map((e, i) => {
          const t = byId.get(e.tokenId)!;
          const isActive = e.tokenId === combat.turn;
          const isSelected = selection?.kind === 'token' && selection.id === t.id;
          const skipped = split && !!t.hidden;
          return (
            <li key={e.tokenId} className={`${isActive ? 'active' : ''}${isSelected ? ' selected' : ''}${skipped ? ' skipped' : ''}`}>
              <input className="init-value" type="number" value={e.value ?? ''} placeholder="–" aria-label={`Initiative for ${t.name}`}
                title={e.roll ?? 'Initiative'} {...trackEdit}
                onChange={(ev) => store.update((s) => setValue(s, t.id, ev.target.value === '' ? null : Number(ev.target.value)))} />
              <button className="init-name" onClick={() => onFocusToken(t.id)} title="Select and show on the map">
                <TokenGlyph icon={t.icon} color={t.color} size={20} />
                <span className="grow name-col">
                  <span className={skipped ? 'is-hidden' : ''} title={skipped ? `${t.name}: hidden from players, so its turn is skipped` : t.name}>
                    {t.name}
                  </span>
                  {skipped && <span className="skip-note">skipped</span>}
                </span>
              </button>
              <input className="init-bonus" type="number" value={t.initBonus ?? 0} aria-label={`Initiative bonus for ${t.name}`}
                title="Initiative bonus" {...trackEdit}
                onChange={(ev) => store.update((s) => ({ ...s, tokens: s.tokens.map((x) => (x.id === t.id ? { ...x, initBonus: Number(ev.target.value) || 0 } : x)) }))} />
              <span className="init-move">
                <button className="mini" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => store.change((s) => moveCombatant(s, t.id, -1))}>▲</button>
                <button className="mini" aria-label={`Move ${t.name} down`} disabled={i === order.length - 1} onClick={() => store.change((s) => moveCombatant(s, t.id, 1))}>▼</button>
              </span>
              <button className="mini x" aria-label={`Remove ${t.name} from initiative`} onClick={() => store.change((s) => removeCombatant(s, t.id))}>×</button>
            </li>
          );
        })}
      </ol>
      <p className="hint init-legend">
        Ties go to the higher bonus; use ▲▼ to settle the rest.
        {split && ' Creatures hidden from players keep their place but are skipped until you make them visible.'}
      </p>

      {missing.length > 0 && (
        <div className="init-missing">
          <span className="hint">Not in the order: {missing.map((t) => t.name).join(', ')}</span>
          <button onClick={() => store.change((s) => missing.reduce((acc, t) => addCombatant(acc, t.id), s))}>Add</button>
        </div>
      )}

      <div className="row">
        <button onClick={() => store.change((s) => rollMonsters(s))} title="Roll d20 + bonus for every non-party creature without a number">
          Roll for monsters
        </button>
        <button onClick={() => store.change(sortCombat)}>Sort</button>
      </div>
      <button className="danger" onClick={() => store.change(endCombat)}>End combat</button>
    </section>
  );
}
