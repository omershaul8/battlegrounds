import { useRef, useState } from 'react';
import { lastPlayedRef, renameCampaign, timeAgo, type Campaign, type ScenarioRef } from '../lib/campaigns';
import type { CampaignsStore } from '../hooks/useCampaigns';
import type { Mode } from '../lib/settings';
import { parseTokens } from '../lib/tokenIO';
import ModeCards from '../components/ModeCards';
import { TokenGlyph } from '../components/combat/IconPicker';

interface Props {
  campaign: Campaign;
  camps: CampaignsStore;
  mode: Mode | null;
  onMode: (m: Mode) => void;
  onBack: () => void;
  /** Play a scenario (opens the combat page). */
  onPlay: (scenarioId: string) => void;
  /** A new scenario from a map picture (opens the map & grid page). */
  onNewScenario: (file: File) => void;
  /** A scenario file (.json) added to this campaign. */
  onImport: (file: File) => void;
  onRenameScenario: (scenarioId: string, name: string) => void;
  /** Set the party from a scenario's party members. */
  onPartyFrom: (scenarioId: string) => void;
  status: string;
  /** Where the campaign is saved, e.g. "Kept in your Google Drive". */
  saveNote?: string;
  /** Copy this campaign (kept in this browser) to Google Drive; shown when signed in. */
  onUpload?: () => void;
}

function ScenarioRow({ r, p, last }: { r: ScenarioRef; p: Props; last: boolean }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(r.name);
  const [confirm, setConfirm] = useState(false);
  return (
    <li className={`scn-card${last ? ' last' : ''}`} data-testid="scenario-card" data-name={r.name}>
      <button type="button" className="scn-thumb" onClick={() => p.onPlay(r.id)} aria-label={`Play ${r.name}`}>
        {r.thumb ? <img src={r.thumb} alt="" /> : <span aria-hidden="true">🗺</span>}
      </button>
      <div className="scn-body">
        {renaming ? (
          <form className="row" onSubmit={(e) => { e.preventDefault(); p.onRenameScenario(r.id, name); setRenaming(false); }}>
            <input aria-label="Scenario name" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="small primary">Save</button>
          </form>
        ) : (
          <strong className="scn-name">{r.name}{last && <span className="last-tag">Last played</span>}</strong>
        )}
        <span className="hint">Changed {timeAgo(r.updatedAt)} · {r.mapName}</span>
        {confirm ? (
          <div className="confirm-box">
            <p>Delete <strong>{r.name}</strong> (map, tokens and everything on it)? This can't be undone.</p>
            <div className="row">
              <button type="button" className="danger" onClick={() => p.camps.removeScenarioFrom(p.campaign.id, r.id)}>Delete scenario</button>
              <button type="button" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="scn-actions">
            <button type="button" className="primary small" onClick={() => p.onPlay(r.id)}>▶ Play</button>
            <button type="button" className="icon-btn" aria-label={`More for ${r.name}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>⋯</button>
            {menu && (
              <div className="menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setMenu(false); setName(r.name); setRenaming(true); }}>Rename</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(false); p.camps.duplicateScenario(p.campaign.id, r.id); }}>Duplicate</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(false); p.onPartyFrom(r.id); }}>Use its party for the campaign</button>
                <button type="button" role="menuitem" className="danger-text" onClick={() => { setMenu(false); setConfirm(true); }}>Delete…</button>
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** One campaign: continue the last session, its scenarios, its party, and how you're playing. */
export default function CampaignPage(p: Props) {
  const { campaign: c, camps } = p;
  const [name, setName] = useState(c.name);
  const [partyMsg, setPartyMsg] = useState('');
  const mapInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const tokenInput = useRef<HTMLInputElement>(null);
  const last = lastPlayedRef(c);
  const scenarios = [...c.scenarios].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="campaign-page">
      <div className="page-inner">
        <button type="button" className="crumb" onClick={p.onBack}>← All campaigns</button>
        <header className="page-head">
          <input className="campaign-title" id="campaign-name" aria-label="Campaign name" value={name}
            onChange={(e) => setName(e.target.value)} onBlur={() => camps.edit(c.id, (x) => renameCampaign(x, name))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        </header>
        {p.saveNote && (
          <p className="hint save-note" id="campaign-saved-in">
            {p.saveNote}
            {p.onUpload && <> <button type="button" className="small" id="upload-campaign" onClick={p.onUpload}>Upload to Drive</button></>}
          </p>
        )}

        {last && c.lastPlayed && (
          <section className="continue-card">
            {last.thumb && <img src={last.thumb} alt="" />}
            <div>
              <span className="hint">Continue where you left off</span>
              <strong>{last.name}</strong>
              <span className="hint">Last played {timeAgo(c.lastPlayed.at)}</span>
            </div>
            <button type="button" className="primary" id="continue-scenario" onClick={() => p.onPlay(last.id)}>▶ Continue</button>
          </section>
        )}

        <section className="campaign-section">
          <h3>How are you playing?</h3>
          <ModeCards current={p.mode} onChoose={p.onMode} compact />
        </section>

        <section className="campaign-section">
          <div className="section-head">
            <h3>Scenarios ({c.scenarios.length})</h3>
            <div className="row">
              <button type="button" className="primary" id="new-scenario" onClick={() => mapInput.current?.click()}>+ New scenario from a map</button>
              <button type="button" onClick={() => fileInput.current?.click()}>Open a scenario file…</button>
            </div>
          </div>
          <input ref={mapInput} type="file" accept="image/png,image/jpeg,image/webp" hidden data-testid="new-scenario-map"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onNewScenario(f); }} />
          <input ref={fileInput} type="file" accept=".json,application/json" hidden data-testid="campaign-import"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onImport(f); }} />
          {p.status && <p className="hint" role="status">{p.status}</p>}
          {scenarios.length === 0 ? (
            <p className="empty-note">No scenarios yet. Start one from a map picture (PNG, JPG or WebP); you'll align its grid next.</p>
          ) : (
            <ul className="scn-list">
              {scenarios.map((r) => <ScenarioRow key={r.id} r={r} p={p} last={r.id === last?.id} />)}
            </ul>
          )}
        </section>

        <section className="campaign-section">
          <div className="section-head">
            <h3>Party ({c.party.length})</h3>
            <div className="row">
              <button type="button" onClick={() => tokenInput.current?.click()}>Load a token file…</button>
              {c.party.length > 0 && <button type="button" className="ghost" onClick={() => camps.edit(c.id, (x) => ({ ...x, party: [] }))}>Clear</button>}
            </div>
          </div>
          <input ref={tokenInput} type="file" accept=".json,application/json" hidden data-testid="party-import"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const saved = parseTokens(await f.text());
                camps.edit(c.id, (x) => ({ ...x, party: saved, updatedAt: Date.now() }));
                setPartyMsg(`Party set to ${saved.length} token${saved.length === 1 ? '' : 's'} from ${f.name}.`);
              } catch (err) {
                setPartyMsg(err instanceof Error ? err.message : 'Could not read that file.');
              }
            }} />
          {c.party.length === 0 ? (
            <p className="empty-note">No party yet. Use a scenario's ⋯ menu → "Use its party for the campaign", or load a token file. The party is added to every new scenario.</p>
          ) : (
            <ul className="party-list">
              {c.party.map((t, i) => (
                <li key={i}><TokenGlyph icon={t.icon} color={t.color} size={26} /> <span>{t.name}</span></li>
              ))}
            </ul>
          )}
          {partyMsg && <p className="hint" role="status">{partyMsg}</p>}
        </section>
      </div>
    </div>
  );
}
