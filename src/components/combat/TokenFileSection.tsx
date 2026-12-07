import { useMemo, useRef, useState } from 'react';
import type { Cell, Scenario } from '../../types';
import type { ScenarioStore } from '../../hooks/useScenario';
import { isParty } from '../../lib/initiative';
import { applyTokenLoad, exportTokens, parseTokens, planTokenLoad, type TokenLoadPlan } from '../../lib/tokenIO';
import { downloadText, safeName } from '../../lib/download';
import { TokenGlyph } from './IconPicker';

interface Props {
  scenario: Scenario;
  store: ScenarioStore;
  centerCell: () => Cell;
}

/** Settings › File › Tokens: save some tokens (e.g. the party) to a file and load them into another scenario. */
export default function TokenFileSection({ scenario, store, centerCell }: Props) {
  const tokens = scenario.tokens;
  const ids = tokens.map((t) => t.id).join(',');
  const partyIds = useMemo(() => new Set(tokens.filter(isParty).map((t) => t.id)), [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  // Selection: the party by default; a token added later starts unticked unless it's in the party.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const isPicked = (id: string) => picked[id] ?? partyIds.has(id);
  const chosen = tokens.filter((t) => isPicked(t.id));
  const setAll = (f: (id: string) => boolean) => setPicked(Object.fromEntries(tokens.map((t) => [t.id, f(t.id)])));
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState<{ plan: TokenLoadPlan; file: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ordered = [...tokens].sort((a, b) => Number(isParty(b)) - Number(isParty(a)));

  const fileName = `${safeName(scenario.name)}.tokens.json`;
  const count = (n: number) => `${n} token${n === 1 ? '' : 's'}`;
  const apply = (plan: TokenLoadPlan) => {
    store.change((s) => applyTokenLoad(s, plan, centerCell()));
    const parts = [plan.updates.length ? `updated ${count(plan.updates.length)}` : '', plan.adds.length ? `added ${count(plan.adds.length)}` : ''].filter(Boolean);
    setStatus(`Loaded: ${parts.join(', ')}. Undo reverts it.`);
    setPending(null);
  };

  return (
    <div className="stack token-file">
      <h3>Tokens</h3>
      <p className="hint">Save tokens with their abilities (side, size, speed, senses, light, vision, picture…) and load them into another scenario. Positions, trails, heights and conditions aren't saved.</p>
      {tokens.length === 0 ? (
        <p className="hint">No tokens to save in this scenario.</p>
      ) : (
        <>
          <div className="seg small" aria-label="Pick tokens">
            <button type="button" onClick={() => setAll((id) => partyIds.has(id))}>Party</button>
            <button type="button" onClick={() => setAll(() => true)}>All</button>
            <button type="button" onClick={() => setAll(() => false)}>None</button>
          </div>
          <ul className="token-checks" aria-label="Tokens to save">
            {ordered.map((t) => (
              <li key={t.id}>
                <label className="check">
                  <input type="checkbox" data-token={t.name} checked={isPicked(t.id)} onChange={(e) => setPicked((p) => ({ ...p, [t.id]: e.target.checked }))} />
                  <TokenGlyph icon={t.icon} color={t.color} size={18} />
                  <span className="grow">{t.name}</span>
                  {isParty(t) && <span className="hint">party</span>}
                </label>
              </li>
            ))}
          </ul>
          <div className="row">
            <button id="save-tokens" disabled={!chosen.length}
              onClick={() => {
                downloadText(fileName, exportTokens(chosen));
                setStatus(`Saved ${count(chosen.length)} as ${fileName}. If nothing downloaded, use Copy tokens JSON.`);
              }}>
              Save tokens ({chosen.length})
            </button>
            <button id="copy-tokens" disabled={!chosen.length}
              onClick={() =>
                navigator.clipboard
                  .writeText(exportTokens(chosen))
                  .then(() => setStatus(`Copied ${count(chosen.length)} as JSON. Paste it into a file ending in .json to keep it.`))
                  .catch(() => setStatus('This browser blocked copying. Try Save tokens instead.'))
              }>
              Copy tokens JSON
            </button>
          </div>
        </>
      )}
      <button id="load-tokens" onClick={() => input.current?.click()}>Load tokens…</button>
      <input ref={input} type="file" accept=".json,application/json" hidden data-testid="tokens-import"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const plan = planTokenLoad(scenario.tokens, parseTokens(await f.text()));
            setStatus('');
            if (plan.updates.length) setPending({ plan, file: f.name });
            else apply(plan);
          } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Could not read that file.');
          }
        }} />
      {pending && (
        <div className="confirm-box" role="alertdialog" aria-label="Update existing tokens?">
          <p>
            {pending.plan.updates.map((u, i) => (
              <span key={u.id}>{i > 0 && ', '}<strong>{u.name}</strong></span>
            ))}{' '}
            {pending.plan.updates.length === 1 ? 'already exists' : 'already exist'} here. Update {pending.plan.updates.length === 1 ? 'it' : 'them'} with the saved
            abilities? {pending.plan.updates.length === 1 ? 'It keeps its' : 'They keep their'} place, trail and conditions.
            {pending.plan.adds.length > 0 && ` ${count(pending.plan.adds.length)} will be added.`}
          </p>
          <div className="row">
            <button id="confirm-token-load" className="primary" onClick={() => apply(pending.plan)}>{pending.plan.adds.length ? 'Update and add' : 'Update'}</button>
            <button onClick={() => { setPending(null); setStatus('Nothing loaded.'); }}>Cancel</button>
          </div>
        </div>
      )}
      {status && <p className="hint" role="status" id="tokens-status">{status}</p>}
    </div>
  );
}
