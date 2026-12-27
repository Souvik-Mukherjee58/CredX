// What a person reads and how they move: no raw codes, dates in the organization's time zone, API errors on their own
// fields, a title and focus for each page, and a page whose code does not load.
import { Suspense } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import { ErrorBoundary } from '../src/components/error-boundary.jsx';
import { lazyPage } from '../src/lib/lazy-page.js';
import * as f from './fixtures.js';

const CODE =
  /\b[A-Z]{2,}_[A-Z_]+\b|\b(DRAFT|QUEUED|CLAIMED|DECIDED|REFER|UPLOADED|SALARIED|SUBMITTED|ACTIVE)\b/;

/** Answers a GET path. @param {string} path @param {import('msw').JsonBodyType} body */
const serve = (path, body) => server.use(http.get(`${f.BASE}${path}`, () => HttpResponse.json(body)));

/** Refreshes as a member of an organization in this time zone. @param {string} timeZone */
const inZone = (timeZone) =>
  server.use(
    http.post(`${f.BASE}/auth/refresh`, () => {
      const s = f.session('ORG_OWNER');
      return HttpResponse.json(f.envelope({ ...s, organization: { ...s.organization, timeZone } }));
    }),
  );

describe('plain words', () => {
  it.each([
    ['/', 'Dashboard'],
    ['/borrowers', 'Borrowers'],
    [`/borrowers/${f.BORROWER_ID}`, 'Asha Example'],
    ['/applications', 'Applications'],
    [`/applications/${f.APP_ID}`, /^Application APP-/],
    ['/underwriting', 'Underwriting queue'],
    [`/underwriting/${f.CASE_ID}`, /^Case /],
    ['/products', 'Loan products'],
    ['/settings/users', 'Users'],
  ])('%s shows no raw code', async (path, name) => {
    const history = {
      id: 'h1',
      action: 'refer_to_checker',
      fromStatus: 'IN_UNDERWRITING',
      toStatus: 'PENDING_APPROVAL',
      actorId: f.USER_ID,
      reason: null,
      at: '2026-12-01T10:00:00.000Z',
    };
    serve('/loan-applications/:id/history', f.page([history]));
    serve(
      '/underwriting/cases',
      f.page([f.listedCase({ status: 'PENDING_APPROVAL', recommendation: 'REFER' })]),
    );
    serve('/underwriting/cases/:id', f.envelope(f.caseDetail()));
    serve('/borrowers/:id/documents', f.page([f.document]));
    renderAt(path);
    await heading(name);
    await waitFor(() => expect(screen.queryByText(/Loading/)).not.toBeInTheDocument());
    const shown = [...document.body.querySelectorAll('*')]
      .filter((e) => e.children.length === 0)
      .map((e) => e.textContent ?? '');
    expect(shown.filter((text) => CODE.test(text))).toEqual([]);
  });
});

describe('dates', () => {
  // 18:45 UTC on 31 January is already 1 February in Kolkata, and still 31 January in New York.
  it.each([
    ['Asia/Kolkata', '1 Feb 2026, 12:15 am'],
    ['America/New_York', '31 Jan 2026, 1:45 pm'],
  ])('are shown in the time zone of the organization: %s', async (zone, shown) => {
    inZone(zone);
    serve('/underwriting/cases', f.page([f.listedCase({ createdAt: '2026-01-31T18:45:00.000Z' })]));
    renderAt('/underwriting');
    const table = await screen.findByRole('table', { name: 'Underwriting cases' });
    expect(within(table).getByText(shown)).toBeInTheDocument();
  });

  it('a date of birth is the same day in every time zone', async () => {
    inZone('America/New_York');
    renderAt(`/borrowers/${f.BORROWER_ID}`);
    expect(await screen.findByText('1 Jan 1990')).toBeInTheDocument();
  });
});

describe('API errors', () => {
  it('go to the field they are about, by its label, and the first of them gets the focus', async () => {
    server.use(
      http.post(`${f.BASE}/borrowers`, () =>
        HttpResponse.json(
          f.apiError('VALIDATION_FAILED', 'Request validation failed.', [
            { path: 'declaredMonthlyIncome.amountMinor', message: 'is too large' },
            { path: 'consentToken', message: 'is missing' },
          ]),
          { status: 400 },
        ),
      ),
    );
    const { user } = renderAt('/borrowers/new');
    await user.type(await screen.findByLabelText('Full name'), 'Asha Example');
    await user.type(screen.getByLabelText('Date of birth'), '1990-01-01');
    await user.type(screen.getByLabelText('PAN'), 'ABCDE1234F');
    await user.type(screen.getByLabelText('Declared monthly income (₹)'), '100');
    await user.click(screen.getByRole('button', { name: 'Create borrower' }));
    const income = screen.getByLabelText('Declared monthly income (₹)');
    await waitFor(() => expect(income).toHaveAccessibleDescription(/is too large/));
    expect(income).toBeInvalid();
    expect(income).toHaveFocus();
    expect(screen.getByText('Consent token: is missing')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('declaredMonthlyIncome');
  });
});

describe('moving between pages', () => {
  it('sets the page title and moves focus to the heading, but not on the first page', async () => {
    const { user } = renderAt('/borrowers');
    await heading('Borrowers');
    expect(document.title).toBe('Borrowers · CredX');
    expect(document.body).toHaveFocus();
    await user.click(screen.getByRole('link', { name: 'Applications' }));
    expect(await heading('Applications')).toHaveFocus();
    expect(document.title).toBe('Applications · CredX');
  });

  it('the menu button opens the navigation and a chosen page closes it', async () => {
    const { user } = renderAt('/borrowers');
    const menu = await screen.findByRole('button', { name: 'Menu' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    await user.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(menu).toHaveAttribute('aria-controls', screen.getByRole('navigation', { name: 'Main' }).id);
    await user.click(screen.getByRole('link', { name: 'Applications' }));
    expect(menu).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('a page whose code does not load', () => {
  /** @param {ReturnType<typeof lazyPage>} Page */
  const show = (Page) =>
    render(
      <ErrorBoundary>
        <Suspense fallback="Loading…">
          <Page />
        </Suspense>
      </ErrorBoundary>,
    );

  it('says so and offers to reload', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    show(
      lazyPage(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')), 'Page'),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be loaded');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    error.mockRestore();
  });

  it('shows the page once its code arrives', async () => {
    show(lazyPage(() => Promise.resolve({ Hello: () => <p>Hello</p> }), 'Hello'));
    expect(await screen.findByText('Hello')).toBeInTheDocument();
  });
});
