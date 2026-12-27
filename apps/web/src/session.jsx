// Session context: silent refresh on load, refresh about 60 seconds before expiry, permissions for display gating.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  SessionEndedError,
  identityOf,
  refresh,
  setSession as setClientSession,
  setSessionListener,
} from './api/client.js';
import { rememberUser } from './lib/return-path.js';
import { listenToOtherTabs } from './lib/session-broadcast.js';
import { afterRefreshFailure } from './lib/session-retry.js';

/** @typedef {'loading' | 'waiting' | 'failed' | 'ready'} StartPhase the first refresh: running, to be retried, given up, answered */

const SessionContext = createContext({
  session: null,
  phase: /** @type {StartPhase} */ ('loading'),
  endedBy: null,
  retryStart: () => {},
});

/** Finds out, once per page load, whether the browser holds a session. */
function useSessionStart() {
  const [phase, setPhase] = useState(/** @type {StartPhase} */ ('loading'));
  const timer = useRef(/** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined));

  const attempt = useCallback((/** @type {number} */ failures) => {
    refresh().then(
      () => setPhase('ready'),
      (err) => {
        const next = afterRefreshFailure(err, failures);
        if (next.signOut || err instanceof SessionEndedError) return setPhase('ready');
        if (next.exhausted) return setPhase('failed');
        setPhase('waiting');
        clearTimeout(timer.current);
        timer.current = setTimeout(() => attempt(failures + 1), next.retryInMs);
        return undefined;
      },
    );
  }, []);

  useEffect(() => {
    attempt(0);
    return () => clearTimeout(timer.current);
  }, [attempt]);

  const retryStart = useCallback(() => {
    setPhase('loading');
    attempt(0);
  }, [attempt]);
  return { phase, retryStart };
}

/** Refreshes before the access token expires; only 401 ends the session. */
function useProactiveRefresh(session) {
  useEffect(() => {
    if (!session) return undefined;
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    /** @param {number} failures */
    const attempt = (failures) =>
      refresh().catch((err) => {
        if (err instanceof SessionEndedError) return;
        const next = afterRefreshFailure(err, failures);
        if (!next.signOut) timer = setTimeout(() => attempt(failures + 1), next.retryInMs);
      });
    timer = setTimeout(() => attempt(0), Math.max((session.expiresIn - 60) * 1000, 5000));
    return () => clearTimeout(timer);
  }, [session]);
}

export function SessionProvider({ children }) {
  const [{ session, endedBy }, setState] = useState({ session: null, endedBy: null });
  const queryClient = useQueryClient();
  const identity = useRef(/** @type {string | null} */ (null));

  useEffect(() => {
    setSessionListener((next, reason) => {
      const nextIdentity = identityOf(next);
      if (nextIdentity !== identity.current) {
        // Before the new session renders, so no page of it can read what the last user loaded.
        void queryClient.cancelQueries();
        queryClient.clear();
      }
      identity.current = nextIdentity;
      if (next) rememberUser(next.user.id);
      else if (reason !== 'expired') rememberUser(null);
      setState({ session: next, endedBy: next ? null : reason });
    });
    return listenToOtherTabs((message) => {
      if (message === 'logout') setClientSession(null, 'logout');
      // The other tab replaced the cookie both tabs share; a refresh finds out whose session it is now.
      else if (identity.current) refresh().catch(() => setClientSession(null, 'logout'));
    });
  }, [queryClient]);

  const { phase, retryStart } = useSessionStart();
  useProactiveRefresh(session);

  return (
    <SessionContext.Provider value={{ session, phase: session ? 'ready' : phase, endedBy, retryStart }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  return useContext(SessionContext);
}

/** Display gating only; the API enforces every permission. */
export function useCan() {
  const { session } = useSession();
  return (permission) => Boolean(session?.permissions?.includes(permission));
}
