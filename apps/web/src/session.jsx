// Session context: silent refresh on load, refresh about 60 seconds before expiry, permissions for display gating.
import { createContext, useContext, useEffect, useState } from 'react';
import { refresh, setSessionListener } from './api/client.js';
import { afterRefreshFailure } from './lib/session-retry.js';

const SessionContext = createContext({ session: null, ready: false });

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSessionListener(setSession);
    refresh()
      .catch(() => null)
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    /** Refreshes; a passing failure is retried with backoff, only 401 or exhausted retries sign out. @param {number} attempt */
    const attemptRefresh = (attempt) =>
      refresh().catch((err) => {
        const next = afterRefreshFailure(err, attempt);
        if (next.signOut) setSession(null);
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
