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
import { DEFAULT_ZONE } from './lib/dates.js';
import { afterRefreshFailure } from './lib/session-retry.js';

/** @typedef {'loading' | 'waiting' | 'failed' | 'ready'} StartPhase the first refresh: running, to be retried, given up, answered */

/** @typedef {import('./api/client.js').Session} Session */
/** @typedef {{ session: Session | null, endedBy: import('./api/client.js').EndReason | null }} SessionState */

/** @type {SessionState & { phase: StartPhase, retryStart: () => void }} */
const NOT_STARTED = { session: null, phase: 'loading', endedBy: null, retryStart: () => {} };
const SessionContext = createContext(NOT_STARTED);

/** Finds out, once per page load, whether the browser holds a session. */
function useSessionStart() {
  const [phase, setPhase] = useState(NOT_STARTED.phase);
  /** @type {import('react').RefObject<ReturnType<typeof setTimeout> | undefined>} */
  const timer = useRef(undefined);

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

/** Refreshes before the access token expires; only 401 ends the session. @param {Session | null} session */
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

/**
 * Another tab logged in and replaced the cookie all tabs share: a refresh finds out whose session it is now. Only a 401
 * ends this tab's session. Returns what stops the retries.
 */
function followOtherLogin() {
  /** @type {ReturnType<typeof setTimeout>} */
  let timer;
  /** @param {number} failures */
  const attempt = (failures) =>
    refresh().catch((err) => {
      if (err instanceof SessionEndedError) return;
      const next = afterRefreshFailure(err, failures);
      if (next.signOut) setClientSession(null, 'logout');
      else timer = setTimeout(() => attempt(failures + 1), next.retryInMs);
    });
  void attempt(0);
  return () => clearTimeout(timer);
}

/** @type {SessionState} */
const SIGNED_OUT = { session: null, endedBy: null };

/** @param {{ children: import('react').ReactNode }} p */
export function SessionProvider({ children }) {
  const [{ session, endedBy }, setState] = useState(SIGNED_OUT);
  const queryClient = useQueryClient();
  /** @type {import('react').RefObject<string | null>} */
  const identity = useRef(null);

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
      setState((shown) => {
        if (next) return { session: next, endedBy: null };
        // A refused refresh ends nothing where no session was open: at the first visit, or after it has ended already.
        return shown.session || reason !== 'expired' ? { session: null, endedBy: reason } : shown;
      });
    });
    let stopFollowing = () => {};
    const stopListening = listenToOtherTabs((message) => {
      stopFollowing();
      if (!identity.current) return; // nothing to end or to compare here, and perhaps a login on its way
      if (message === 'logout') setClientSession(null, 'logout');
      else stopFollowing = followOtherLogin();
    });
    return () => {
      stopFollowing();
      stopListening();
    };
  }, [queryClient]);

  const { phase, retryStart } = useSessionStart();
  useProactiveRefresh(session);

  // A session that opened, and perhaps ended since, answers what a failed start left open.
  const known = session !== null || endedBy !== null;
  return (
    <SessionContext.Provider value={{ session, phase: known ? 'ready' : phase, endedBy, retryStart }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  return useContext(SessionContext);
}

/** The time zone of the organization's dates. */
export function useTimeZone() {
  const { session } = useSession();
  return session?.organization.timeZone ?? DEFAULT_ZONE;
}

/** Display gating only; the API enforces every permission. */
export function useCan() {
  const { session } = useSession();
  return (/** @type {string} */ permission) => Boolean(session?.permissions.includes(permission));
}
