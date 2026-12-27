// Session context: silent refresh on load, refresh about 60 seconds before expiry, permissions for display gating.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  SessionEndedError,
  identityOf,
  refresh,
  setSession as setClientSession,
  setSessionListener,
} from './api/client.js';
import { listenToOtherTabs } from './lib/session-broadcast.js';
import { afterRefreshFailure } from './lib/session-retry.js';

const SessionContext = createContext({ session: null, ready: false });

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);

  const queryClient = useQueryClient();
  const identity = useRef(/** @type {string | null} */ (null));

  useEffect(() => {
    setSessionListener((next) => {
      const nextIdentity = identityOf(next);
      if (nextIdentity !== identity.current) {
        // Before the new session renders, so no page of it can read what the last user loaded.
        void queryClient.cancelQueries();
        queryClient.clear();
      }
      identity.current = nextIdentity;
      setSession(next);
    });
    refresh()
      .catch(() => null)
      .finally(() => setReady(true));
    return listenToOtherTabs((message) => {
      if (message === 'logout') setClientSession(null);
      // The other tab replaced the cookie both tabs share; a refresh finds out whose session it is now.
      else if (identity.current) refresh().catch(() => setClientSession(null));
    });
  }, [queryClient]);

  useEffect(() => {
    if (!session) return undefined;
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    /** Refreshes; a passing failure is retried with backoff, only 401 or exhausted retries sign out. @param {number} attempt */
    const attemptRefresh = (attempt) =>
      refresh().catch((err) => {
        if (err instanceof SessionEndedError) return;
        const next = afterRefreshFailure(err, attempt);
        if (next.signOut) setClientSession(null);
        else timer = setTimeout(() => attemptRefresh(attempt + 1), next.retryInMs);
      });
    timer = setTimeout(() => attemptRefresh(0), Math.max((session.expiresIn - 60) * 1000, 5000));
    return () => clearTimeout(timer);
  }, [session]);

  return <SessionContext.Provider value={{ session, ready }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}

/** Display gating only; the API enforces every permission. */
export function useCan() {
  const { session } = useSession();
  return (permission) => Boolean(session?.permissions?.includes(permission));
}
