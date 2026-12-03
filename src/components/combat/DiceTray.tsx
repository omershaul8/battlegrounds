import { useEffect, useRef, useState } from 'react';
import {
  DiceError, addDie, applyAdvantage, parseDice, rollTerms, shiftModifier, type Advantage, type RollResult,
} from '../../lib/dice';

interface Entry {
  id: number;
  who?: string;
  result: RollResult;
  /** Set when advantage/disadvantage was asked for but the formula had no single d20. */
  advSkipped?: boolean;
}

const DICE = [4, 6, 8, 10, 12, 20, 100];
const HISTORY_KEY = 'battlegrounds:dice-history';
const HISTORY_MAX = 30;

function loadHistory(): Entry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? (JSON.parse(raw) as Entry[]) : [];
    return Array.isArray(list) ? list.slice(0, HISTORY_MAX) : [];
  } catch {
    return [];
  }
}

function saveHistory(list: Entry[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: history lasts for this visit only */
  }
}

function Breakdown({ result }: { result: RollResult }) {
  return (
    <span className="breakdown">
      {result.terms.map((t, i) => (
        <span key={i} className="term">
          {i > 0 && <span className="op">{t.sign < 0 ? '−' : '+'}</span>}
          {i === 0 && t.sign < 0 && <span className="op">−</span>}
          {t.kind === 'mod' ? (
            <span>{t.value}</span>
          ) : (
            <span className="dice-group" title={`${t.count}d${t.sides}`}>
              [
              {t.rolls.map((r, j) => (
                <span key={j} className={`die${r.kept ? '' : ' dropped'}${t.sides === 20 && r.kept && r.value === 20 ? ' crit' : ''}${t.sides === 20 && r.kept && r.value === 1 ? ' fumble' : ''}`}>
                  {r.value}
                  {j < t.rolls.length - 1 ? ', ' : ''}
                </span>
              ))}
              ]
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

interface Props {
  /** Name of the selected token, shown on rolls made while it is selected. */
  who?: string;
  onClose: () => void;
  /** A roll asked for from elsewhere (e.g. an area's damage); rolled once per new id. */
  request?: { id: number; formula: string; who: string } | null;
}

export default function DiceTray({ who, onClose, request }: Props) {
  const [formula, setFormula] = useState('1d20');
  const [adv, setAdv] = useState<Advantage>('normal');
  const [error, setError] = useState('');
  const [history, setHistory] = useState<Entry[]>(loadHistory);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => saveHistory(history), [history]);
  useEffect(() => input.current?.focus(), []);

  const roll = (text: string, advantage: Advantage, forWho = who) => {
    try {
      const parsed = parseDice(text);
      const { terms, applied } = applyAdvantage(parsed, advantage);
      const result = rollTerms(terms);
      const entry: Entry = { id: Date.now() + Math.random(), who: forWho, result, advSkipped: advantage !== 'normal' && !applied };
      setHistory((h) => [entry, ...h].slice(0, HISTORY_MAX));
      setError('');
    } catch (e) {
      setError(e instanceof DiceError ? e.message : 'That roll could not be read.');
    }
  };

  useEffect(() => {
    if (!request) return;
    setFormula(request.formula);
    roll(request.formula, 'normal', request.who);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.id]);

  const last = history[0];

  return (
    <section className="dice-tray" aria-label="Dice roller" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose())}>
      <header>
        <h2>Dice</h2>
        <span className="who">{who ? `Rolling for ${who}` : 'No token selected'}</span>
        <button type="button" className="mini x" aria-label="Close dice" onClick={onClose}>×</button>
      </header>

      <div className="dice-buttons">
        {DICE.map((s) => (
          <button type="button" key={s} title={`Add a d${s} (Shift-click to roll one d${s} now)`}
            onClick={(e) => (e.shiftKey ? roll(`1d${s}`, s === 20 ? adv : 'normal') : setFormula((f) => addDie(f, s)))}>
            d{s}
          </button>
        ))}
      </div>

      <form className="dice-form" onSubmit={(e) => { e.preventDefault(); roll(formula, adv); }}>
        <div className="formula-row">
          <button type="button" className="mod" aria-label="Modifier minus 1" onClick={() => setFormula((f) => shiftModifier(f, -1))}>−1</button>
          <input ref={input} id="dice-formula" value={formula} spellCheck={false} autoComplete="off" aria-label="Dice to roll"
            aria-invalid={!!error} onChange={(e) => setFormula(e.target.value)} />
          <button type="button" className="mod" aria-label="Modifier plus 1" onClick={() => setFormula((f) => shiftModifier(f, 1))}>+1</button>
        </div>
        <div className="seg" role="radiogroup" aria-label="Advantage">
          {(['disadvantage', 'normal', 'advantage'] as Advantage[]).map((a) => (
            <button type="button" key={a} role="radio" aria-checked={adv === a} className={adv === a ? 'active' : ''} onClick={() => setAdv(a)}>
              {a === 'normal' ? 'Normal' : a === 'advantage' ? 'Advantage' : 'Disadvantage'}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="submit" className="primary grow">Roll</button>
          <button type="button" onClick={() => { setFormula(''); setError(''); input.current?.focus(); }}>Clear</button>
        </div>
        {error && <p className="dice-error" role="alert">{error}</p>}
      </form>

      {last && (
        <div className={`dice-result${last.result.natural === 20 ? ' nat20' : last.result.natural === 1 ? ' nat1' : ''}`} aria-live="polite">
          <div className="total" key={last.id}>{last.result.total}</div>
          <div className="detail">
            <div className="formula">{last.who && <strong>{last.who}: </strong>}{last.result.formula}</div>
            <Breakdown result={last.result} />
            {last.result.natural === 20 && <div className="nat">Natural 20</div>}
            {last.result.natural === 1 && <div className="nat">Natural 1</div>}
            {last.advSkipped && <div className="hint">No single d20 in this roll, so advantage was not applied.</div>}
          </div>
        </div>
      )}

      {history.length > 1 && (
        <div className="dice-history">
          <div className="history-head">
            <h3>Earlier rolls</h3>
            <button type="button" className="mini" onClick={() => setHistory([])}>Clear</button>
          </div>
          <ol>
            {history.slice(1).map((h) => (
              <li key={h.id}>
                <span className="h-total">{h.result.total}</span>
                <span className="h-text">
                  {h.who && <strong>{h.who}: </strong>}
                  {h.result.formula}
                  {h.result.natural && <span className={h.result.natural === 20 ? 'crit' : 'fumble'}> · nat {h.result.natural}</span>}
                </span>
                <button type="button" className="mini" title="Roll this again" aria-label={`Roll ${h.result.formula} again`}
                  onClick={() => roll(h.result.formula, 'normal')}>↻</button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
