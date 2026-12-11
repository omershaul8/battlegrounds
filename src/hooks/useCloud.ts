import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Scenario } from '../types';
import type { Campaign } from '../lib/campaigns';
import { Drive } from '../storage/drive';
import { DriveSync } from '../storage/driveSync';
import { CloudQueue, type CloudStatus } from '../storage/cloudQueue';
import {
  currentToken, driveFetch, savedUser, signIn as gSignIn, signInBlocked, signOut as gSignOut, tokenExpiry, type GoogleUser,
} from '../storage/googleAuth';

interface Deps {
  getCampaign: (id: string) => Campaign | undefined;
  patchCampaign: (id: string, fn: (c: Campaign) => Campaign) => void;
  loadScenario: (id: string) => Promise<Scenario | undefined>;
  saveScenario: (id: string, s: Scenario) => Promise<void>;
}

/** Google sign-in and saving campaigns to the DM's Drive. */
export function useCloud(deps: Deps) {
  const [user, setUser] = useState<GoogleUser | null>(savedUser);
  const [status, setStatus] = useState<CloudStatus>({ state: 'off' });
  const userRef = useRef(user);
  userRef.current = user;
  const d = useRef(deps);
  d.current = deps;

  const sync = useMemo(() => new DriveSync(new Drive(driveFetch, currentToken)), []);
  const queue = useMemo(
    () =>
      new CloudQueue({
        sync: () => (userRef.current && currentToken() ? sync : null),
        account: () => userRef.current?.email ?? null,
        getCampaign: (id) => d.current.getCampaign(id),
        patchCampaign: (id, fn) => d.current.patchCampaign(id, fn),
        loadScenario: (id) => d.current.loadScenario(id),
        saveScenario: (id, s) => d.current.saveScenario(id, s),
        onStatus: setStatus,
      }),
    [sync],
  );

  // Show the right state now, and "Reconnect" once the hour-long sign-in runs out.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    queue.resume();
    if (!user) return;
    const left = tokenExpiry() - 60_000 - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => setTick((n) => n + 1), Math.min(left + 500, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [queue, user, tick]);

  // Send every 10 s, and right away when the DM leaves the tab or closes the page (best effort; anything unsent
  // goes on the next visit).
  useEffect(() => {
    queue.start();
    const now = () => {
      if (queue.hasPending) void queue.flush();
    };
    const vis = () => document.visibilityState === 'hidden' && now();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', now);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', now);
      queue.stop();
    };
  }, [queue]);

  const signIn = useCallback(async (o: { chooseAccount?: boolean } = {}) => {
    const u = await gSignIn(o);
    userRef.current = u;
    setUser(u);
    queue.resume();
    return u;
  }, [queue]);

  /** Sign in again as the same account after the sign-in ran out. */
  const reconnect = useCallback(async () => {
    const u = await gSignIn({ hint: userRef.current?.email });
    userRef.current = u;
    setUser(u);
    queue.resume();
    return u;
  }, [queue]);

  /** Send what's left, then sign out. Returns false if changes couldn't be sent (they wait for the next sign-in). */
  const signOut = useCallback(async () => {
    if (queue.hasPending && currentToken()) await queue.flush().catch(() => {});
    const sent = !queue.hasPending;
    gSignOut();
    userRef.current = null;
    setUser(null);
    queue.resume();
    return sent;
  }, [queue]);

  return {
    user,
    account: user?.email ?? null,
    connected: !!user && !!currentToken() && status.state !== 'reconnect',
    status,
    queue,
    blocked: signInBlocked(),
    signIn,
    reconnect,
    signOut,
  };
}

export type Cloud = ReturnType<typeof useCloud>;
