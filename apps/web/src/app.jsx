// The route table (03 "SDE-1 screens"). The pages people start on come with the app; the rest load by group.
import { Link, Route, Routes } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { PageTitle } from './components/ui.jsx';
import { lazyPage } from './lib/lazy-page.js';
import { AppLayout, AuthLayout } from './shell.jsx';
import { RegisterPage, LoginPage, AcceptInvitationPage } from './pages/auth.jsx';
import { PasswordResetPage } from './pages/password-reset.jsx';
import { DashboardPage } from './pages/dashboard.jsx';

const borrowers = () => import('./pages/borrowers/index.js');
const BorrowersPage = lazyPage(borrowers, 'BorrowersPage');
const BorrowerNewPage = lazyPage(borrowers, 'BorrowerNewPage');
const BorrowerEditPage = lazyPage(borrowers, 'BorrowerEditPage');
const BorrowerDetailPage = lazyPage(borrowers, 'BorrowerDetailPage');

const applications = () => import('./pages/applications/index.js');
const ApplicationsPage = lazyPage(applications, 'ApplicationsPage');
const ApplicationNewPage = lazyPage(applications, 'ApplicationNewPage');
const ApplicationEditPage = lazyPage(applications, 'ApplicationEditPage');
const ApplicationDetailPage = lazyPage(applications, 'ApplicationDetailPage');

const underwriting = () => import('./pages/underwriting/index.js');
const UnderwritingQueuePage = lazyPage(underwriting, 'UnderwritingQueuePage');
const UnderwritingCasePage = lazyPage(underwriting, 'UnderwritingCasePage');

const admin = () => import('./pages/admin/index.js');
const OrganizationPage = lazyPage(admin, 'OrganizationPage');
const UsersPage = lazyPage(admin, 'UsersPage');
const ProductsPage = lazyPage(admin, 'ProductsPage');

const CalculatorsPage = lazyPage(() => import('./pages/calculators.jsx'), 'CalculatorsPage');
const AccountPage = lazyPage(() => import('./pages/account.jsx'), 'AccountPage');

/** One client per app instance (tests create their own). */
export const newQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      // 'always': without a network a read fails, and says so, where the default would wait in "loading" for ever.
      queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always', refetchOnReconnect: true },
    },
  });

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

export function App() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/invitations/accept" element={<AcceptInvitationPage />} />
        <Route path="/password-reset" element={<PasswordResetPage />} />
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
