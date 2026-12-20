import { whyText } from '../../sync/netCheck';
import type { Camera, Scenario } from '../../types';
import { DEFAULT_PLAYERS } from '../../types';
import type { ScenarioStore } from '../../hooks/useScenario';
import { NO_FOG, coverAll, revealAll } from '../../lib/fog';
import { useState } from 'react';
import type { RoomState } from '../../hooks/useRemoteRoom';
import type { RoomPlayer } from '../../sync/room';
import { formatRoomCode, joinLink } from '../../sync/roomCode';
import { cleanPassword } from '../../sync/roomKey';
import { TokenGlyph } from './IconPicker';

/** Remote play: the game room shown in the players strip. */
export interface RemoteInfo {
  state: RoomState;
  players: RoomPlayer[];
  onEnd: () => void;
  onNew: () => void;
  onRetry: () => void;
  onLook: () => void;
  /** Replace the campaign's code (the old link stops working). */
  onNewCode: () => void;
  /** The room's password (absent = anyone with the code joins) and how to change it. */
  password?: string;
  onPassword: (password: string | undefined) => void;
  /** Tokens a player can be given to move (party first). */
  tokens: { id: string; name: string; color: string; icon?: string }[];
  /** The tokens this player controls (ids, in order). */
  tokensOf: (playerName: string) => string[];
  /** Gives the player this token as well (it leaves any other player). */
  onAssign: (playerName: string, tokenId: string) => void;
  /** Takes one token away from the player. */
  onUnassign: (playerName: string, tokenId: string) => void;
  /** Players may drag their own token. */
  playersMove: boolean;
  onPlayersMove: (on: boolean) => void;
  /** Remove a player from the game (they may join again with the link). */
  onRemove: (uid: string) => void;
}

interface StripProps {
  scenario: Scenario;
  store: ScenarioStore;
  connected: number;
  unsupported: boolean;
  pinned: Camera | null;
  onShowView: () => void;
  onShowWholeMap: () => void;
  /** The DM is ready to show the map; otherwise players see the loading screen. */
  ready: boolean;
  onReady: (ready: boolean) => void;
  /** Remote players mode: the room instead of the second-window controls. */
  remote?: RemoteInfo | null;
}

/** The lock next to the room code: sets, changes or removes the room's password (in a pop-up). */
function RoomPassword({ info }: { info: RemoteInfo }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const on = !!info.password;
  const close = () => setOpen(false);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    info.onPassword(cleanPassword(draft) || undefined);
    close();
  };
  return (
    <span className="room-password">
      <button type="button" id="room-password" className={`small${on ? ' on' : ''}`} aria-expanded={open}
        aria-label={on ? 'Room password (on)' : 'Set a room password'}
        title={on ? `Password: ${info.password}\nPlayers type it to join.` : 'Set a password players type to join'}
        onClick={() => {
          setDraft(info.password ?? '');
          setOpen((o) => !o);
        }}>
        {on ? '🔒' : '🔓'}
      </button>
      {open && (
        <form id="room-password-pop" className="room-password-pop" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && close()}>
          <b>Room password</b>
          <span className="hint">Players type this to join. Players already in stay in. Leave empty for no password.</span>
          <input id="room-password-input" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={64} autoFocus
            autoComplete="off" spellCheck={false} placeholder="e.g. dragon42" aria-label="Room password" />
          <div className="row">
            <button type="submit" id="room-password-save" className="small primary">Save</button>
            {on && (
              <button type="button" id="room-password-remove" className="small danger" onClick={() => { info.onPassword(undefined); close(); }}>Remove</button>
            )}
            <button type="button" className="small" onClick={close}>Cancel</button>
          </div>
        </form>
      )}
    </span>
  );
}

/** A player's tokens as chips (× takes one away) and a "+ token" list to give them another. */
function PlayerTokens({ info, name }: { info: RemoteInfo; name: string }) {
  const mine = info.tokensOf(name);
  const byId = new Map(info.tokens.map((t) => [t.id, t]));
  return (
    <div className="room-tokens" aria-label={`Tokens ${name} controls`}>
      {mine.map((id) => {
        const t = byId.get(id);
        if (!t) return null;
        return (
          <span key={id} className="room-chip" title={`${name} controls ${t.name}`}>
            <TokenGlyph icon={t.icon} color={t.color} size={16} />
            <span className="room-chip-name">{t.name}</span>
            <button type="button" className="room-chip-x" aria-label={`Take ${t.name} from ${name}`} onClick={() => info.onUnassign(name, id)}>×</button>
          </span>
        );
      })}
      <select className="room-token" aria-label={`Give ${name} a token`} value=""
        title="Give this player a token to move (remembered by their name). They keep the ones they have."
        onChange={(e) => e.target.value && info.onAssign(name, e.target.value)}>
        <option value="">{mine.length ? '+ token' : 'Give a token…'}</option>
        {info.tokens.filter((t) => !mine.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </div>
  );
}

const STATUS_LABEL: Record<RoomPlayer['status'], string> = { connecting: 'connecting…', direct: 'direct', relay: 'via relay' };

function RemoteRoom({ info }: { info: RemoteInfo }) {
  const { state, players } = info;
  const [copied, setCopied] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [confirmCode, setConfirmCode] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  if (state.status === 'starting' || state.status === 'off') return <p className="room-note" role="status">Opening a game room…</p>;
  if (state.status === 'error') {
    return (
      <div className="room-note error" role="alert">
        {state.message} <button type="button" className="small" onClick={info.onRetry}>Try again</button>
      </div>
    );
  }
  if (state.status === 'ended') {
    return (
      <div className="room-note">
        The game has ended. <button type="button" id="room-new" className="small" onClick={info.onNew}>Start a new game</button>
      </div>
    );
  }
  const link = joinLink(state.code);
  const copy = () => {
    const done = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    };
    navigator.clipboard?.writeText(link).then(done, () => window.getSelection()?.selectAllChildren(document.getElementById('room-code')!));
  };
  return (
    <div className="room">
      <div className="strip-row">
        <span className="room-code-label">Room code</span>
        <code id="room-code" className="room-code" title={link}>{formatRoomCode(state.code)}</code>
        <RoomPassword info={info} />
        <button type="button" id="room-copy" className="small" onClick={copy} title={`Copy the link players open to join:\n${link}`}>
          {copied ? 'Copied ✓' : 'Copy link'}
        </button>
      </div>
      {confirmCode ? (
        <div className="row room-confirm">
          <span className="hint">The old link and code stop working.</span>
          <button type="button" id="room-new-code-yes" className="small danger" onClick={() => { setConfirmCode(false); info.onNewCode(); }}>New code</button>
          <button type="button" className="small" onClick={() => setConfirmCode(false)}>Cancel</button>
        </div>
      ) : (
        <p className="room-note">
          This campaign keeps this code every session.{' '}
          <button type="button" id="room-new-code" className="linkish" onClick={() => setConfirmCode(true)}>New code</button>
        </p>
      )}
      <ul className="room-players" aria-label="Players in the game">
        {players.length === 0 && <li className="empty">No players yet. Send them the link, or the code to type at …/#join.</li>}
        {players.map((p) => (
          <li key={p.uid} className={`room-player ${p.status}`}>
            <span className="dot" aria-hidden="true" />
            <span className="name">{p.name}</span>
            <span className="via" title={p.status === 'relay' ? 'No direct link to this player: updates go through the relay and may be slower.' : undefined}>
              {STATUS_LABEL[p.status]}
            </span>
            <button type="button" className="small danger room-remove" aria-label={`Remove ${p.name}`} title={`Remove ${p.name} from the game`}
              onClick={() => setConfirmRemove(p.uid)}>Remove</button>
            <PlayerTokens info={info} name={p.name} />
            {confirmRemove === p.uid && (
              <div className="row room-confirm">
                <span className="hint">Remove {p.name}? They can join again with the link.</span>
                <button type="button" className="small danger room-remove-yes" onClick={() => { setConfirmRemove(null); info.onRemove(p.uid); }}>Remove</button>
                <button type="button" className="small" onClick={() => setConfirmRemove(null)}>Cancel</button>
              </div>
            )}
            {p.status === 'relay' && p.why && (
              p.details && p.why !== 'trying' ? (
                <details className="room-why">
                  <summary>{whyText(p.why, 'dm')}</summary>
                  <span className="room-why-details">{p.details}</span>
                </details>
              ) : (
                <span className="room-why">{whyText(p.why, 'dm')}</span>
              )
            )}
          </li>
        ))}
      </ul>
      <label className="check" title="Players drag their own token; the usual movement rules apply. In combat, only on their own turn.">
        <input id="players-move" type="checkbox" checked={info.playersMove} onChange={(e) => info.onPlayersMove(e.target.checked)} />
        Players can move their tokens
      </label>
      <div className="row">
        <button type="button" id="room-look" className="small" onClick={info.onLook} title="Players' screens move to what you're looking at now">
          Everyone look here
        </button>
        {confirmEnd ? (
          <>
            <button type="button" id="room-end-yes" className="small danger" onClick={() => { setConfirmEnd(false); info.onEnd(); }}>End for everyone</button>
            <button type="button" className="small" onClick={() => setConfirmEnd(false)}>Cancel</button>
          </>
        ) : (
          <button type="button" id="room-end" className="small" onClick={() => setConfirmEnd(true)}>End game</button>
        )}
      </div>
    </div>
  );
}

const setPlayersIn = (store: ScenarioStore) => (patch: Partial<typeof DEFAULT_PLAYERS>) =>
  store.update((s) => ({ ...s, players: { ...DEFAULT_PLAYERS, ...s.players, ...patch } }));

/** Sidebar: the players screen at a glance (connection, open it, whose view it follows). */
export function PlayersStrip({ scenario, store, connected, unsupported, pinned, onShowView, onShowWholeMap, ready, onReady, remote }: StripProps) {
  const players = { ...DEFAULT_PLAYERS, ...scenario.players };
  const setPlayers = setPlayersIn(store);
  return (
    <section className="players-strip" aria-label="Players screen">
      {remote && <RemoteRoom info={remote} />}
      <div className="strip-row">
        {remote ? (
          <span className="conn">Players who pick “Follow DM” see:</span>
        ) : unsupported ? (
          <span className="conn" role="status">This browser can't link two windows</span>
        ) : (
          <span className={`conn${connected ? ' on' : ''}`} role="status" title="Players screen">
            <span className="dot" aria-hidden="true" />
            {connected ? `Connected (${connected})` : 'No players screen'}
          </span>
        )}
        {!remote && <a className="button small" href="#players" target="_blank" rel="noopener" title="Open the players screen in a new window">Open</a>}
        <label className="check" title={remote ? 'Players who choose "Follow DM" see what you\'re looking at' : 'The players screen shows what you\'re looking at'}>
          <input id="players-follow" type="checkbox" checked={players.followDm} onChange={(e) => setPlayers({ followDm: e.target.checked })} />
          {remote ? 'My view' : 'Follow me'}
        </label>
      </div>
      {!players.followDm && (
        <div className="row">
          <button className="small" onClick={onShowView}>Show players this view</button>
          <button className="small" onClick={onShowWholeMap} disabled={!pinned}>Whole map</button>
        </div>
      )}
      <button type="button" id="players-ready" aria-pressed={ready} className={`ready-toggle${ready ? ' on' : ''}`} onClick={() => onReady(!ready)}
        title={ready ? 'Players see the map. Click to show them the loading screen instead.' : 'Players see the loading screen. Click when you are ready to show the map.'}>
        <span className="ready-state"><span className="ready-dot" aria-hidden="true" />{ready ? 'Players see the map' : 'Players see the loading screen'}</span>
        <span className="ready-action">{ready ? 'Show loading screen' : 'Show the map'}</span>
      </button>
    </section>
  );
}

interface SettingsProps {
  scenario: Scenario;
  store: ScenarioStore;
  image: HTMLImageElement;
  /** Remote players mode: settings for players' own screens. */
  remote?: boolean;
}

/** Settings › Players: what the players screen shares, and fog of war. */
export function PlayersSettings({ scenario, store, image, remote }: SettingsProps) {
  const players = { ...DEFAULT_PLAYERS, ...scenario.players };
  const fog = scenario.fog ?? NO_FOG;
  const setPlayers = setPlayersIn(store);
  const setFog = (next: typeof fog) => store.change((s) => ({ ...s, fog: next }));

  return (
    <div className="stack players-panel">
      <h3>Players see</h3>
      <label className="check">
        <input id="players-ruler" type="checkbox" checked={players.shareRuler} onChange={(e) => setPlayers({ shareRuler: e.target.checked })} />
        My measurements
      </label>
      <label className="check">
        <input id="players-trails" type="checkbox" checked={players.shareTrails} onChange={(e) => setPlayers({ shareTrails: e.target.checked })} />
        Movement trails
      </label>
      <label className="check">
        <input id="players-elevation" type="checkbox" checked={players.showElevation !== false} onChange={(e) => setPlayers({ showElevation: e.target.checked })} />
        Painted elevation
      </label>
      <label className="check">
        <input id="players-reach" type="checkbox" checked={players.showReach !== false} onChange={(e) => setPlayers({ showReach: e.target.checked })} />
        The movement range on each turn
      </label>

      {remote && (
        <>
          <h3>Each player's view</h3>
          <label className="check" title="Needs fog of war with 'Reveal what the party can see'">
            <input id="players-private" type="checkbox" checked={players.privateView !== false} onChange={(e) => setPlayers({ privateView: e.target.checked })} />
            Each player sees only what their own character sees
          </label>
          {players.privateView !== false && (
            <>
              <label className="check sub-check">
                <input id="players-allies" type="checkbox" checked={!!players.showAllies} onChange={(e) => setPlayers({ showAllies: e.target.checked })} />
                Players always see where the other party members are
              </label>
              <p className="hint">
                {fog.enabled && fog.vision
                  ? 'Each player remembers only the places their own character has seen. Players without a token see only what you reveal with the Fog tool.'
                  : 'Turn on fog of war and "Reveal what the party can see" below for this to work.'}
              </p>
            </>
          )}
          <label className="check">
            <input id="players-rulers" type="checkbox" checked={players.playerRulers !== false} onChange={(e) => setPlayers({ playerRulers: e.target.checked })} />
            Players can show their measurements to everyone
          </label>
        </>
      )}

      <h3>Fog of war</h3>
      <label className="check">
        <input id="fog-enabled" type="checkbox" checked={fog.enabled} onChange={(e) => setFog({ ...fog, enabled: e.target.checked })} />
        Cover unexplored areas
      </label>
      <label className="check">
        <input id="fog-vision" type="checkbox" checked={!!fog.vision}
          onChange={(e) => setFog({ ...fog, enabled: fog.enabled || e.target.checked, vision: e.target.checked })} />
        Reveal what the party can see
      </label>
      {fog.enabled && fog.vision && (
        <>
          <p className="hint">
            Tokens with vision (Party tokens by default) reveal what they can see; walls and closed doors block sight. Areas
            seen earlier stay dimmed, and monsters show only while someone sees them. Draw walls with the Walls tool (W);
            click a door with Move to open or close it.
          </p>
          <button onClick={() => setFog({ ...fog, explored: [], exploredBy: undefined })} disabled={!fog.explored?.length && !fog.exploredBy}>Forget explored areas</button>
        </>
      )}
      {fog.enabled && (
        <>
          <div className="row">
            <button onClick={() => setFog(revealAll(fog, image.naturalWidth, image.naturalHeight, scenario.grid))}>Reveal all</button>
            <button onClick={() => setFog(coverAll(fog))}>Cover all</button>
          </div>
          <p className="hint">Use the Fog tool (F) and brush over squares to reveal them. Pick the brush size in the toolbar, or press [ and ]. Shift-drag fills a rectangle; hold Alt to cover instead.</p>
        </>
      )}

      <h3>Opening it on a TV</h3>
      <p className="hint">
        Press <strong>Open</strong> in the sidebar, move that window to the TV or second monitor and press Full screen there. If it
        opens in this same window instead, press <strong>Back to DM screen</strong> there, then open this page's address in a new
        browser window with <code>#players</code> added to the end.
      </p>
    </div>
  );
}
