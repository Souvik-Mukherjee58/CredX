// What surrounds every page: the signed-out and signed-in layouts, navigation by permission, and the guard that asks
// before unsaved text is lost.
import { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useBlocker, useLocation } from 'react-router';
import { Button } from './components/ui.jsx';
import { ErrorBoundary } from './components/error-boundary.jsx';
import { leaveQuestion } from './lib/unsaved.js';
import { labelOf } from './lib/labels.js';
import { returnState } from './lib/return-path.js';
import { identityOf, logout } from './api/client.js';
import { forgetKeys } from './api/open-writes.js';
import { useSession, useCan } from './session.jsx';

/**
 * The page at this address: its code may still be loading, may fail to load, or may break. It starts afresh for another
 * address or `owner`. @param {{ owner?: string | null }} p
 */
function Page({ owner = null }) {
  const location = useLocation();
  // Until the page has its heading; before any effect of the page itself.
  useLayoutEffect(() => {
    document.title = 'CredX';
    forgetKeys();
  }, [location.pathname]);
  return (
    <ErrorBoundary resetKey={location.key}>
      <Suspense fallback={<p role="status">Loading the page…</p>}>
        <Outlet key={`${owner}:${location.pathname}`} />
      </Suspense>
    </ErrorBoundary>
  );
}

export function AuthLayout() {
  return (
    <main className="mx-auto max-w-md bg-white p-6 sm:mt-16 sm:rounded sm:p-8 sm:shadow">
      <p className="mb-6 text-2xl font-bold text-blue-800">CredX</p>
      {/* No owner: a session found late must not take away the link's token or what was typed. */}
      <Page />
    </main>
  );
}

const NAV = [
  ['/', 'Dashboard', 'dashboard:read'],
  ['/borrowers', 'Borrowers', 'borrowers:read'],
  ['/applications', 'Applications', 'applications:read'],
  ['/underwriting', 'Underwriting', 'underwriting:read'],
  ['/products', 'Products', 'products:read'],
  ['/tools/calculators', 'Calculators', 'calculations:use'],
  ['/settings/organization', 'Organization', 'org:read'],
  ['/settings/users', 'Users', 'users:read'],
];

/** Shown until the server has said whether there is a session: a passing failure is not a reason to log in again. */
function SessionStarting() {
  const { phase, retryStart } = useSession();
  if (phase === 'failed')
    return (
      <main className="flex flex-col items-start gap-4 p-8">
        <p role="alert">CredX cannot be reached at the moment. You have not been logged out.</p>
        <Button onClick={retryStart}>Try again</Button>
      </main>
    );
  return (
    <p role="status" className="p-8">
      {phase === 'waiting' ? 'CredX is not answering. Trying again…' : 'Loading…'}
    </p>
  );
}

/** Asks before unsaved text is lost, whether by a link, the back button, a reload or closing the tab. */
function useLeaveGuard() {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      leaveQuestion() !== undefined && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    const question = leaveQuestion();
    if (!question || window.confirm(question)) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    const onUnload = (/** @type {BeforeUnloadEvent} */ event) => {
      if (leaveQuestion()) event.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);
}

/** @param {{ session: import('./api/client.js').Session, menuOpen: boolean, onMenu: () => void,
 *   onLogOut: () => void }} p */
function Header({ session, menuOpen, onMenu, onLogOut }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-blue-900 px-4 py-3 text-white md:px-6">
      <span className="min-w-0 font-bold break-words">CredX · {session.organization.name}</span>
      <span className="flex flex-wrap items-center gap-4 text-sm">
        <Button
          variant="secondary"
          className="md:hidden"
          aria-expanded={menuOpen}
          aria-controls="main-navigation"
          onClick={onMenu}
        >
          Menu
        </Button>
        <Link className="underline" to="/account">
          {session.user.fullName} ({labelOf('RoleName', session.role)})
        </Link>
        <Button variant="secondary" onClick={onLogOut}>
          Log out
        </Button>
      </span>
    </header>
  );
}

/** Always shown beside the page on a wide screen; below that, opened by the menu button. @param {{ open: boolean, onChosen: () => void }} p */
function MainNavigation({ open, onChosen }) {
  const can = useCan();
  return (
    <nav
      id="main-navigation"
      aria-label="Main"
      className={`${open ? 'block' : 'hidden'} shrink-0 bg-white p-4 md:block md:w-52`}
    >
      <ul className="flex flex-col gap-1">
        {NAV.filter(([, , p]) => can(p)).map(([to, label]) => (
          <li key={to}>
            <NavLink
              end={to === '/'}
              to={to}
              onClick={onChosen}
              className={({ isActive }) =>
                `block rounded px-3 py-2 ${isActive ? 'bg-blue-100 font-semibold text-blue-900' : 'text-slate-800'}`
              }
            >
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function AppLayout() {
  const { session, phase, endedBy } = useSession();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useLeaveGuard();
  if (phase !== 'ready') return <SessionStarting />;
  if (!session) {
    const loggedOut = endedBy !== null && endedBy !== 'expired';
    return <Navigate to="/login" replace state={loggedOut ? null : returnState(location)} />;
  }
  // The pages go at once, however long the server takes: someone else may be waiting for this computer.
  if (leaving)
    return (
      <p role="status" className="p-8">
        Logging out…
      </p>
    );
  const logOut = () => {
    const question = leaveQuestion();
    if (question && !window.confirm(question)) return;
    setLeaving(true);
    void logout().then(() => setLeaving(false)); // somebody else may have logged in meanwhile
  };
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <Header session={session} menuOpen={menuOpen} onMenu={() => setMenuOpen(!menuOpen)} onLogOut={logOut} />
      <div className="md:flex">
        <MainNavigation open={menuOpen} onChosen={() => setMenuOpen(false)} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-4 md:p-6">
          <Page owner={identityOf(session)} />
        </main>
      </div>
    </div>
  );
}
