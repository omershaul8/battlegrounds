import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  DiceError, POOL_SIDES, addToPool, applyAdvantage, parseDice, poolFormula, poolSize, removeDie, rollTerms,
  type Advantage, type DicePool, type RollResult,
} from '../../lib/dice';
import type { SharedRoll } from '../../lib/playerView';
import DieIcon from './DieIcon';

interface Entry {
  id: number;
  who?: string;
  tokenId?: string;
  result: RollResult;
  /** Set when advantage/disadvantage was asked for but the formula had no single d20. */
  advSkipped?: boolean;
  /** Shown on the players screen. */
  shared?: boolean;
}

const HISTORY_KEY = 'battlegrounds:dice-history';
const HISTORY_MAX = 30;
const LONG_PRESS_MS = 450;

function loadHistory(key = HISTORY_KEY): Entry[] {
  try {
    const raw = localStorage.getItem(key);
    const list = raw ? (JSON.parse(raw) as Entry[]) : [];
    return Array.isArray(list) ? list.slice(0, HISTORY_MAX) : [];
  } catch {
    return [];
  }
}

function saveHistory(list: Entry[], key = HISTORY_KEY) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage unavailable: history lasts for this visit only */
  }
}

const signed = (n: number) => (n < 0 ? `− ${-n}` : `+ ${n}`);

/** Each die of a result as a chip (dropped dice struck through), then the modifier. */
function DiceChips({ result }: { result: RollResult }) {
  const mod = result.terms.reduce((s, t) => (t.kind === 'mod' ? s + t.sign * t.value : s), 0);
  return (
    <div className="dice-chips">
      {result.terms.flatMap((t, i) =>
        t.kind === 'mod'
          ? []
          : t.rolls.map((r, j) => (
              <span key={`${i}-${j}`} title={`d${t.sides}`}
                className={`dchip${r.kept ? '' : ' dropped'}${t.sign < 0 ? ' neg' : ''}${t.sides === 20 && r.kept && r.value === 20 ? ' crit' : ''}${t.sides === 20 && r.kept && r.value === 1 ? ' fumble' : ''}`}>
                {t.sign < 0 ? '−' : ''}{r.value}
              </span>
            )),
      )}
      {mod !== 0 && <span className="dchip mod">{mod > 0 ? `+${mod}` : `−${-mod}`}</span>}
    </div>
  );
}

interface Props {
  /** Name of the selected token, shown on rolls made while it is selected. */
  who?: string;
  /** Id of the selected token (for the name players see when a roll is shared). */
  whoId?: string;
  onClose: () => void;
  /** A roll asked for from elsewhere (e.g. an area's damage); rolled once per new id. */
  request?: { id: number; formula: string; who: string; tokenId?: string } | null;
  /** Split screen: rolls can be shown to players. */
  split?: boolean;
  /** Every roll is shown to players until turned off. */
  shareAll?: boolean;
  onShareAll?: (on: boolean) => void;
  /** Show a roll on the players screen. */
  onShare?: (roll: SharedRoll) => void;
  /** A remote player's own tray: rolls are private until shown to everyone (the other players and the DM). */
  player?: boolean;
}

/** Quick-roll popover under the toolbar's Dice button. */
export default function DiceTray({ who, whoId, onClose, request, split, shareAll, onShareAll, onShare, player }: Props) {
  const [adv, setAdv] = useState<Advantage>('normal');
  const [mod, setMod] = useState(0);
  const [pool, setPool] = useState<DicePool>({});
  const [formula, setFormula] = useState('');
  const [error, setError] = useState('');
  // A player's rolls are kept apart from the DM's (a DM testing in two tabs of one browser).
  const historyKey = player ? `${HISTORY_KEY}:player` : HISTORY_KEY;
  const [history, setHistory] = useState<Entry[]>(() => loadHistory(historyKey));
  const [showHistory, setShowHistory] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; arrow: number } | null>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; long: boolean } | null>(null);

  useEffect(() => saveHistory(history, historyKey), [history, historyKey]);

  // Sit under the toolbar's Dice button (the toolbar wraps, so measure it).
  useLayoutEffect(() => {
    const place = () => {
      const btn = document.getElementById('dice-button');
      const stage = panel.current?.offsetParent as HTMLElement | null;
      // Phones: the popover is pinned to the bottom of the screen by CSS (no parent to measure against).
      if (!btn || !stage) return setPlace({ left: 0, top: 0, arrow: 0 });
      const b = btn.getBoundingClientRect();
      const s = stage.getBoundingClientRect();
      const w = panel.current!.offsetWidth;
      const centre = b.left + b.width / 2 - s.left;
      const left = Math.max(8, Math.min(s.width - w - 8, centre - 56));
      setPlace({ left, top: b.bottom - s.top + 10, arrow: centre - left });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);

  const share = (e: Entry) => {
    onShare?.({ id: e.id, tokenId: e.tokenId, result: e.result });
    setHistory((h) => h.map((x) => (x.id === e.id ? { ...x, shared: true } : x)));
  };

  const roll = (text: string, advantage: Advantage, forWho = who, forId = whoId) => {
    try {
      const parsed = parseDice(text);
      const { terms, applied } = applyAdvantage(parsed, advantage);
      const result = rollTerms(terms);
      const entry: Entry = {
        id: Date.now() + Math.random(), who: forWho, tokenId: forId, result,
        advSkipped: advantage !== 'normal' && !applied, shared: split && shareAll ? true : undefined,
      };
      setHistory((h) => [entry, ...h].slice(0, HISTORY_MAX));
      setError('');
      if (split && shareAll) onShare?.({ id: entry.id, tokenId: entry.tokenId, result });
    } catch (e) {
      setError(e instanceof DiceError ? e.message : 'That roll could not be read.');
    }
  };

  useEffect(() => {
    if (!request) return;
    roll(request.formula, 'normal', request.who, request.tokenId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.id]);

  const inPool = poolSize(pool) > 0;
  const quick = (sides: number) => {
    const f = poolFormula({ [sides]: 1 }, mod);
    roll(f, sides === 20 ? adv : 'normal');
  };
  const pick = (sides: number, toPool: boolean) => {
    if (toPool || inPool) setPool((p) => addToPool(p, sides));
    else quick(sides);
  };
  const rollPool = () => {
    if (!inPool) return;
    roll(poolFormula(pool, mod), adv);
    setPool({});
  };

  const last = history[0];
  const style = (place ? { '--dice-left': `${place.left}px`, '--dice-top': `${place.top}px`, '--dice-arrow': `${place.arrow}px` } : { visibility: 'hidden' }) as CSSProperties;

  return (
    <section ref={panel} className="dice-pop" style={style} aria-label="Dice roller" data-testid="dice-tray"
      onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose())}>
      <span className="dice-arrow" aria-hidden="true" />
      <header className="dice-head">
        <span className="who">{who ? <>Rolling for <strong>{who}</strong></> : 'No token selected'}</span>
        <button type="button" className="icon-btn" aria-label="Close dice" title="Close (Esc)" onClick={onClose}>✕</button>
      </header>
      <p className="dice-help">{inPool ? 'Click dice to add them to the pool.' : 'Click a die to roll it · Shift-click (or hold) to build a pool'}</p>

      <div className="dice-grid">
        {POOL_SIDES.map((s) => (
          <button type="button" key={s} id={`die-${s}`} className={`die-btn${s === 20 ? ' d20' : ''}${pool[s] ? ' picked' : ''}`}
            title={`d${s === 100 ? '%' : s}: click to roll${inPool ? ' (adds to the pool)' : ''}; Shift-click, right-click or hold to add to a pool`}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse') return;
              press.current = { long: false, timer: setTimeout(() => { if (press.current) press.current.long = true; pick(s, true); }, LONG_PRESS_MS) };
            }}
            onPointerUp={() => press.current && clearTimeout(press.current.timer)}
            onPointerLeave={() => press.current && clearTimeout(press.current.timer)}
            onContextMenu={(e) => { e.preventDefault(); if (!press.current?.long) pick(s, true); }}
            onClick={(e) => {
              if (press.current?.long) { press.current = null; return; }
              press.current = null;
              pick(s, e.shiftKey);
            }}>
            <DieIcon sides={s} size={s === 20 ? 38 : 30} />
            <span>{s === 100 ? 'd%' : `d${s}`}</span>
            {pool[s] ? <span className="die-count">{pool[s]}</span> : null}
          </button>
        ))}
      </div>

      <div className="dice-controls">
        <div className="adv-pills" role="radiogroup" aria-label="Advantage">
          {(['disadvantage', 'normal', 'advantage'] as Advantage[]).map((a) => (
            <button type="button" key={a} role="radio" aria-checked={adv === a} className={`pill${adv === a ? ' on' : ''}${a === 'disadvantage' ? ' dis' : ''}`}
              title={a === 'normal' ? 'Normal roll' : `${a === 'advantage' ? 'Advantage' : 'Disadvantage'}: roll two d20, keep the ${a === 'advantage' ? 'higher' : 'lower'}`}
              onClick={() => setAdv(a)}>
              {a === 'normal' ? 'Normal' : a === 'advantage' ? '▲ Adv' : '▼ Dis'}
            </button>
          ))}
        </div>
        <div className="mod-step" aria-label="Modifier">
          <span className="hint">Mod</span>
          <button type="button" className="step" aria-label="Modifier minus 1" onClick={() => setMod((m) => m - 1)}>−</button>
          <strong id="dice-mod" className={mod ? '' : 'zero'}>{mod >= 0 ? `+${mod}` : `−${-mod}`}</strong>
          <button type="button" className="step" aria-label="Modifier plus 1" onClick={() => setMod((m) => m + 1)}>+</button>
        </div>
      </div>

      {inPool && (
        <div className="dice-pool" data-testid="dice-pool">
          <div className="pool-chips">
            {POOL_SIDES.filter((s) => pool[s]).map((s) => (
              <span key={s} className="pool-chip" data-die={s}>
                <strong>{pool[s]}d{s === 100 ? '%' : s}</strong>
                <button type="button" className="mini" aria-label={`Remove one d${s}`} title="Remove one" onClick={() => setPool((p) => removeDie(p, s))}>−</button>
                <button type="button" className="mini x" aria-label={`Remove all d${s}`} title="Remove these dice" onClick={() => setPool((p) => removeDie(p, s, true))}>✕</button>
              </span>
            ))}
            {mod !== 0 && <span className="pool-mod">{signed(mod)}</span>}
          </div>
          <div className="row">
            <button type="button" id="roll-pool" className="primary grow" onClick={rollPool}>Roll {poolFormula(pool, mod)}</button>
            <button type="button" className="ghost" onClick={() => setPool({})}>Clear</button>
          </div>
        </div>
      )}

      {last && (
        <div className={`dice-out${last.result.natural === 20 ? ' nat20' : last.result.natural === 1 ? ' nat1' : ''}`} aria-live="polite" data-testid="dice-result">
          <div className="out-who">
            {last.who && <strong>{last.who} · </strong>}
            {last.result.formula}
            {last.result.terms.some((t) => t.kind === 'dice' && t.sides === 20 && t.keep) && (last.result.terms.some((t) => t.kind === 'dice' && t.keep?.mode === 'low') ? ' · disadvantage' : ' · advantage')}
          </div>
          <div className="out-total" key={last.id}>{last.result.total}</div>
          <DiceChips result={last.result} />
          {last.result.natural === 20 && <div className="nat">Natural 20!</div>}
          {last.result.natural === 1 && <div className="nat">Natural 1</div>}
          {last.advSkipped && <div className="hint">No single d20 in this roll, so advantage was not applied.</div>}
          {split && (
            last.shared ? (
              <span className="shared-note">{player ? 'Shown to everyone ✓' : 'Shown to players ✓'}</span>
            ) : (
              <button type="button" id="share-roll" className="small" onClick={() => share(last)}>{player ? 'Show everyone' : 'Show players'}</button>
            )
          )}
        </div>
      )}

      <form className="dice-formula" onSubmit={(e) => { e.preventDefault(); if (formula.trim()) roll(formula, adv); }}>
        <input id="dice-formula" value={formula} spellCheck={false} autoComplete="off" aria-label="Dice to roll" placeholder="Type a formula… e.g. 4d6kh3"
          aria-invalid={!!error} onChange={(e) => { setFormula(e.target.value); setError(''); }} />
        <button type="submit" className="mini" aria-label="Roll formula" title="Roll (Enter)">⏎</button>
      </form>
      {error && <p className="dice-error" role="alert">{error}</p>}

      <footer className="dice-foot">
        {split && (
          <label className="check" title={player ? 'Show every roll to the other players and the DM (off: your rolls stay on your screen)' : 'Show every roll on the players screen'}>
            <input id="share-all-rolls" type="checkbox" checked={!!shareAll} onChange={(e) => onShareAll?.(e.target.checked)} />
            {player ? 'Show everyone' : 'Share all rolls'}
          </label>
        )}
        {history.length > 1 && (
          <button type="button" className="mini history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
            Earlier rolls {showHistory ? '▾' : '▸'}
          </button>
        )}
      </footer>
      {showHistory && history.length > 1 && (
        <div className="dice-history">
          <ol>
            {history.slice(1).map((h) => (
              <li key={h.id}>
                <span className={`h-total${h.result.natural === 20 ? ' crit' : h.result.natural === 1 ? ' fumble' : ''}`}>{h.result.total}</span>
                <span className="h-text">
                  {h.who && <strong>{h.who}: </strong>}
                  {h.result.formula}
                </span>
                <button type="button" className="mini" title="Roll this again" aria-label={`Roll ${h.result.formula} again`}
                  onClick={() => roll(h.result.formula, 'normal')}>↻</button>
              </li>
            ))}
          </ol>
          <button type="button" className="mini" onClick={() => setHistory((h) => h.slice(0, 1))}>Clear history</button>
        </div>
      )}
    </section>
  );
}
