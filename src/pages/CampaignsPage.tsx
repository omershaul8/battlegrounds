import { useState } from 'react';
import { lastPlayedRef, renameCampaign, timeAgo, type Campaign } from '../lib/campaigns';
import type { CampaignsStore } from '../hooks/useCampaigns';
import type { Cloud } from '../hooks/useCloud';
import { AccountChip } from '../components/CloudBits';

interface Props {
  camps: CampaignsStore;
  /** The campaigns to show (this browser's, plus the signed-in account's). */
  campaigns: Campaign[];
  cloud: Cloud;
  onOpen: (campaignId: string) => void;
  onContinue: (campaignId: string) => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => void;
  /** Copy a campaign kept in this browser to Google Drive. */
  onUpload: (campaignId: string) => void;
  /** A message about Drive (e.g. couldn't read the campaigns). */
  note?: string;
}

function Card({ c, camps, cloud, onOpen, onContinue, onUpload }: { c: Campaign } & Props) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(c.name);
  const [confirm, setConfirm] = useState(false);
  const last = lastPlayedRef(c);
  const cover = (last ?? c.scenarios[c.scenarios.length - 1])?.thumb;
  const party = c.party.length;

  return (
    <article className="camp-card" data-testid="campaign-card" data-name={c.name}>
      <button type="button" className="camp-cover" onClick={() => onOpen(c.id)} aria-label={`Open ${c.name}`}>
        {cover ? <img src={cover} alt="" /> : <span className="camp-cover-empty" aria-hidden="true">⚔</span>}
      </button>
      <div className="camp-body">
        {renaming ? (
          <form className="row" onSubmit={(e) => { e.preventDefault(); camps.edit(c.id, (x) => renameCampaign(x, name)); setRenaming(false); }}>
            <input aria-label="Campaign name" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="small primary">Save</button>
          </form>
        ) : (
          <h3 className="camp-name">{c.name}</h3>
        )}
        <p className="camp-meta">
          {c.scenarios.length} scenario{c.scenarios.length === 1 ? '' : 's'}
          {party > 0 && ` · party of ${party}`}
          {cloud.user && (c.drive
            ? <span className="where-tag drive" title="Kept in your Google Drive">Drive</span>
            : <span className="where-tag" title="Saved in this browser only">This browser</span>)}
        </p>
        <p className="camp-last">{last && c.lastPlayed ? <>Last played: <strong>{last.name}</strong> · {timeAgo(c.lastPlayed.at)}</> : 'Not played yet'}</p>
        {confirm ? (
          <div className="confirm-box">
            <p>
              Delete <strong>{c.name}</strong> and its {c.scenarios.length} scenario{c.scenarios.length === 1 ? '' : 's'}?{' '}
              {c.drive ? 'Its Drive folder goes to the Google Drive trash (you can restore it from there for 30 days).' : "This can't be undone."}
            </p>
            <div className="row">
              <button type="button" className="danger" onClick={() => camps.remove(c.id)}>Delete campaign</button>
              <button type="button" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="camp-actions">
            {last ? (
              <button type="button" className="primary" onClick={() => onContinue(c.id)}>▶ Continue</button>
            ) : null}
            <button type="button" className={last ? '' : 'primary'} onClick={() => onOpen(c.id)}>Open</button>
            <span className="grow" />
            <button type="button" className="icon-btn" aria-label={`More for ${c.name}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>⋯</button>
            {menu && (
              <div className="menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setMenu(false); setName(c.name); setRenaming(true); }}>Rename</button>
                {cloud.user && !c.drive && (
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); onUpload(c.id); }}>Upload to Drive</button>
                )}
                <button type="button" role="menuitem" className="danger-text" onClick={() => { setMenu(false); setConfirm(true); }}>Delete…</button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/** All the DM's campaigns as cards, plus a card to start a new one. */
export default function CampaignsPage(p: Props) {
  const { camps, cloud } = p;
  const [name, setName] = useState('');
  const create = () => {
    const c = camps.create(name || 'New campaign', cloud.account);
    setName('');
    p.onOpen(c.id);
  };
  return (
    <div className="campaigns-page">
      <div className="page-inner">
        <header className="page-head">
          <div>
            <h2>Your campaigns</h2>
            <p className="hint">
              {cloud.user
                ? 'New campaigns are kept in your Google Drive, so you can open them on any device.'
                : 'Saved in this browser. Sign in with Google to keep them in your Drive, on any device.'}
            </p>
          </div>
          <AccountChip cloud={cloud} onSignIn={p.onSignIn} onSignOut={p.onSignOut} />
        </header>
        {p.note && <p className="toast inline" role="status">{p.note}</p>}
        <div className="camp-grid">
          {p.campaigns.map((c) => <Card key={c.id} c={c} {...p} />)}
          <form className="camp-card camp-new" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <span className="camp-new-plus" aria-hidden="true">+</span>
            <h3>New campaign</h3>
            <input id="new-campaign-name" aria-label="New campaign name" placeholder="Name, e.g. Lost Mine of Phandelver" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="primary" id="create-campaign">Create campaign</button>
          </form>
        </div>
      </div>
    </div>
  );
}
