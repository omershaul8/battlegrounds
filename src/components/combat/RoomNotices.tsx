import type { RoomEvent } from '../../sync/room';

export interface RoomNotice {
  id: number;
  kind: RoomEvent['kind'];
  name: string;
  /** Joined without a token to move yet. */
  noToken?: boolean;
}

const TEXT: Record<RoomNotice['kind'], string> = {
  joined: 'joined the game',
  left: 'left the game',
  lost: 'lost the connection',
  back: 'is back',
};

/** Remote play: short notices over the DM's map when players join, leave, drop or come back. */
export default function RoomNotices({ notices }: { notices: RoomNotice[] }) {
  if (!notices.length) return null;
  return (
    <ul className="room-notices" aria-live="polite" data-testid="room-notices">
      {notices.map((n) => (
        <li key={n.id} className={`room-notice ${n.kind}`}>
          <span className="dot" aria-hidden="true" />
          <span>
            <strong>{n.name}</strong> {TEXT[n.kind]}
            {n.noToken && <span className="sub"> · give them a token in the sidebar</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
