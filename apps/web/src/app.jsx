// Application shell: layouts, navigation by permission, and the route table (03 "SDE-1 screens").
import { useEffect } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useBlocker, useLocation } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { Button, ErrorBoundary, PageTitle } from './components/ui.jsx';
import { hasUnsaved, LEAVE_QUESTION } from './lib/unsaved.js';
import { useSession, useCan } from './session.jsx';
import { identityOf, logout } from './api/client.js';
import { returnState } from './lib/return-path.js';
import { RegisterPage, LoginPage, AcceptInvitationPage } from './pages/auth.jsx';
import { DashboardPage, CalculatorsPage } from './pages/tools.jsx';
import { AccountPage } from './pages/account.jsx';
import { BorrowersPage } from './pages/borrowers/list.jsx';
import { BorrowerNewPage, BorrowerEditPage } from './pages/borrowers/form.jsx';
import { BorrowerDetailPage } from './pages/borrowers/detail.jsx';
import { ApplicationsPage } from './pages/applications/list.jsx';
import { ApplicationNewPage, ApplicationEditPage } from './pages/applications/form.jsx';
import { ApplicationDetailPage } from './pages/applications/detail.jsx';
import { OrganizationPage } from './pages/admin/organization.jsx';
import { UsersPage } from './pages/admin/users.jsx';
import { ProductsPage } from './pages/admin/products.jsx';
import { UnderwritingQueuePage } from './pages/underwriting/queue.jsx';
import { UnderwritingCasePage } from './pages/underwriting/case.jsx';

/** One client per app instance (tests create their own). */
export const newQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      // 'always': without a network a read fails, and says so, where the default would wait in "loading" for ever.
      queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always', refetchOnReconnect: true },
    },
  });

function AuthLayout() {
  return (
    <main className="mx-auto mt-16 max-w-md rounded bg-white p-8 shadow">
      <p className="mb-6 text-2xl font-bold text-blue-800">CredX</p>
      <Outlet />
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
    ({ currentLocation, nextLocation }) => hasUnsaved() && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(LEAVE_QUESTION)) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    const onUnload = (/** @type {BeforeUnloadEvent} */ event) => {
      if (hasUnsaved()) event.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);
}

const logOut = () => {
  if (!hasUnsaved() || window.confirm(LEAVE_QUESTION)) void logout();
};

function NotFoundPage() {
  return (
    <section>
      <PageTitle>Page not found</PageTitle>
      <p>
        There is no page at this address.{' '}
        <Link className="text-blue-800 underline" to="/">
          Go to the start page
        </Link>
      </p>
    </section>
  );
}

function AppLayout() {
  const { session, phase, endedBy } = useSession();
  const can = useCan();
  const location = useLocation();
  useLeaveGuard();
  if (phase !== 'ready') return <SessionStarting />;
  if (!session) {
    const loggedOut = endedBy !== null && endedBy !== 'expired';
    return <Navigate to="/login" replace state={loggedOut ? null : returnState(location)} />;
  }
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header className="flex items-center justify-between bg-blue-900 px-6 py-3 text-white">
        <span className="font-bold">CredX · {session.organization.name}</span>
        <span className="flex items-center gap-4 text-sm">
          <Link className="underline" to="/account">
            {session.user.fullName} ({session.role})
          </Link>
          <Button variant="secondary" onClick={logOut}>
            Log out
          </Button>
        </span>
      </header>
      <div className="flex">
        <nav aria-label="Main" className="w-52 shrink-0 bg-white p-4">
          <ul className="flex flex-col gap-1">
            {NAV.filter(([, , p]) => can(p)).map(([to, label]) => (
              <li key={to}>
                <NavLink
                  end={to === '/'}
                  to={to}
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
        <main id="main" className="flex-1 p-6">
          <ErrorBoundary resetKey={location.key}>
            <Outlet key={`${identityOf(session)}:${location.pathname}`} />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/invitations/accept" element={<AcceptInvitationPage />} />
      </Route>
      <Route element={<AppLayout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/borrowers" element={<BorrowersPage />} />
        <Route path="/borrowers/new" element={<BorrowerNewPage />} />
        <Route path="/borrowers/:id" element={<BorrowerDetailPage />} />
        <Route path="/borrowers/:id/edit" element={<BorrowerEditPage />} />
        <Route path="/applications" element={<ApplicationsPage />} />
        <Route path="/applications/new" element={<ApplicationNewPage />} />
        <Route path="/applications/:id" element={<ApplicationDetailPage />} />
        <Route path="/applications/:id/edit" element={<ApplicationEditPage />} />
        <Route path="/underwriting" element={<UnderwritingQueuePage />} />
        <Route path="/underwriting/:id" element={<UnderwritingCasePage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/tools/calculators" element={<CalculatorsPage />} />
        <Route path="/settings/organization" element={<OrganizationPage />} />
        <Route path="/settings/users" element={<UsersPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
