import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './styles.css';
import { ErrorBoundary, Button } from './components/ui.jsx';
import { SessionProvider, useSession, useCan } from './session.jsx';
import { logout } from './api/client.js';
import { RegisterPage, LoginPage, AcceptInvitationPage } from './pages/auth.jsx';
import { DashboardPage, CalculatorsPage } from './pages/tools.jsx';
import { BorrowersPage, BorrowerNewPage, BorrowerDetailPage, BorrowerEditPage } from './pages/borrowers.jsx';
import {
  ApplicationsPage,
  ApplicationNewPage,
  ApplicationDetailPage,
  ApplicationEditPage,
} from './pages/applications.jsx';
import { OrganizationPage, UsersPage, ProductsPage } from './pages/admin.jsx';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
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
  ['/products', 'Products', 'products:read'],
  ['/tools/calculators', 'Calculators', 'calculations:use'],
  ['/settings/organization', 'Organization', 'org:read'],
  ['/settings/users', 'Users', 'users:read'],
];

function AppLayout() {
  const { session, ready } = useSession();
  const can = useCan();
  const navigate = useNavigate();
  if (!ready) return <p className="p-8">Loading…</p>;
  if (!session) return <Navigate to="/login" replace />;
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header className="flex items-center justify-between bg-blue-900 px-6 py-3 text-white">
        <span className="font-bold">CredX · {session.organization.name}</span>
        <span className="flex items-center gap-4 text-sm">
          <span>
            {session.user.fullName} ({session.role})
          </span>
          <Button variant="secondary" onClick={() => logout().then(() => navigate('/login'))}>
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
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function App() {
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
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/tools/calculators" element={<CalculatorsPage />} />
        <Route path="/settings/organization" element={<OrganizationPage />} />
        <Route path="/settings/users" element={<UsersPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </SessionProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
