import { firebaseDb, type SignalDb } from './signalDb';
import { crossTabServer, type FakeServer } from './fakeDb';
import { browserRtc, type Rtc } from './rtc';

const params = () => new URLSearchParams(window.location.search);

/** Dev builds only: `?fakeRoom` runs remote play through an in-browser stand-in for Firebase (tabs of this browser). */
export const fakeRoom = import.meta.env.DEV && params().has('fakeRoom');
/** Dev builds only: `?forceRelay` makes a player skip the direct link. */
export const forceRelay = import.meta.env.DEV && params().has('forceRelay');
/** Dev builds only: `?blockDirect` makes this browser's direct links never open (the relay with a reason). */
const blockDirect = import.meta.env.DEV && params().has('blockDirect');

let fake: FakeServer | null = null;
let fakeClient: Promise<SignalDb> | null = null;

/** The database where players meet the DM: Firebase, or the dev stand-in. One signed-in user per tab, like Firebase. */
export async function roomDb(): Promise<SignalDb> {
  if (fakeRoom) {
    fakeClient ??= (async () => {
      fake ??= crossTabServer();
      // Let the snapshot from other tabs arrive first.
      await new Promise((r) => setTimeout(r, 150));
      const client = fake.client();
      window.addEventListener('pagehide', () => client.disconnect());
      return client;
    })();
    return fakeClient;
  }
  return firebaseDb();
}

export function roomRtc(): Rtc | null {
  const rtc = browserRtc();
  if (!rtc || !blockDirect) return rtc;
  return { ...rtc, offer: async () => ({ ...(await rtc.offer()), accept: async () => {} }) };
}
