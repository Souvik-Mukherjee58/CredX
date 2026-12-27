// Loading, failed, empty and loaded are different states, and nobody loses what they typed (A3).
import { http, HttpResponse, delay } from 'msw';
import { act, screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { capture, server } from './msw.js';
import { api, setSession, REQUEST_TIMEOUT_MS, TRANSFER_TIMEOUT_MS } from '../src/api/client.js';
import * as f from './fixtures.js';

const EMPTY = 'Nothing here yet.';
const fail = () => HttpResponse.json(f.apiError('INTERNAL_ERROR', 'Broken for now.'), { status: 500 });

/** Pages that show an API list or record, the request each waits for, and text that proves it has loaded. */
const PAGES = [
  ['/', '/dashboard/summary', 'Applications: Draft'],
  ['/borrowers', '/borrowers', 'Asha Example'],
  [`/borrowers/${f.BORROWER_ID}`, '/borrowers/:id', 'XXXXXX234F'],
  [`/borrowers/${f.BORROWER_ID}`, '/borrowers/:id/documents', EMPTY],
  [`/borrowers/${f.BORROWER_ID}/edit`, '/borrowers/:id', 'Edit borrower'],
  ['/applications', '/loan-applications', 'APP-202612-TESTREF1'],
  ['/applications/new', '/loan-products', 'New application'],
  ['/applications/new', '/borrowers', 'New application'],
  [`/applications/${f.APP_ID}`, '/loan-applications/:id', 'Home renovation'],
  [`/applications/${f.APP_ID}`, '/loan-applications/:id/history', 'History'],
  [`/applications/${f.APP_ID}/edit`, '/loan-applications/:id', /Edit application/],
  ['/underwriting', '/underwriting/cases', EMPTY],
  [`/underwriting/${f.CASE_ID}`, '/underwriting/cases/:id', 'Score and reasons'],
  ['/products', '/loan-products', 'Personal loan'],
  ['/settings/organization', '/organizations/current', /Currency INR/],
  ['/settings/users', '/users', 'Members'],
];

describe.each(PAGES)('%s waiting for %s', (path, request, loaded) => {
  beforeEach(() =>
    server.use(
      http.get(`${f.BASE}/underwriting/cases`, () => HttpResponse.json(f.page([]))),
      http.get(`${f.BASE}/underwriting/cases/:id`, () => HttpResponse.json(f.envelope(f.caseDetail()))),
    ),
  );

  it('says it is loading, and does not say there is nothing', async () => {
    server.use(http.get(`${f.BASE}${request}`, () => delay('infinite')));
    renderAt(path);
    await waitFor(() =>
      expect(screen.getAllByRole('status').some((s) => /Loading/.test(s.textContent ?? ''))).toBe(true),
    );
    await screen.findByRole('navigation', { name: 'Main' });
    await waitFor(() => expect(screen.getByRole('main')).toHaveTextContent(/Loading/));
  });

  it('says it failed, with a Retry that loads it', async () => {
    let broken = true;
    server.use(http.get(`${f.BASE}${request}`, () => (broken ? fail() : undefined)));
    const { user } = renderAt(path);
    const [alert] = await screen.findAllByRole('alert');
    expect(alert).toHaveTextContent('Broken for now.');
    // A page may make the request twice (a list and a picker): wait until both have failed.
    await waitFor(() => expect(screen.getByRole('main')).not.toHaveTextContent(/Loading/));
    broken = false;
    for (const retry of screen.getAllByRole('button', { name: 'Retry' })) await user.click(retry);
    expect((await screen.findAllByText(loaded)).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryAllByRole('alert')).toEqual([]));
  });
});

describe('lists', () => {
  it('an empty list says so only after it has loaded', async () => {
    server.use(http.get(`${f.BASE}/borrowers`, () => HttpResponse.json(f.page([]))));
    renderAt('/borrowers');
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });

  it('keeps its rows while it refetches, and when the refetch fails', async () => {
    const { client } = renderAt('/borrowers');
    await screen.findByText('Asha Example');
    server.use(
      http.get(`${f.BASE}/borrowers`, async () => {
        await delay(50);
        return fail();
      }),
    );
    act(() => void client.invalidateQueries({ queryKey: ['borrowers'] }));
    expect(screen.getByText('Asha Example')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Broken for now.');
    expect(screen.getByText('Asha Example')).toBeInTheDocument();
  });
});

describe('a detail page whose background refetch fails', () => {
  it.each([
    [`/applications/${f.APP_ID}`, '/loan-applications/:id', 'Reason for withdrawal'],
    [`/underwriting/${f.CASE_ID}`, '/underwriting/cases/:id', /Reason codes/],
  ])('%s keeps what was typed and says it failed', async (path, request, field) => {
    server.use(
      http.get(`${f.BASE}/underwriting/cases/:id`, () =>
        HttpResponse.json(f.envelope(f.caseDetail({ status: 'CLAIMED', allowedActions: ['approve'] }))),
      ),
    );
    const { client, user } = renderAt(path);
    const input = await screen.findByLabelText(field);
    await user.type(input, 'TYPED_TEXT');
    server.use(http.get(`${f.BASE}${request}`, fail));
    act(() => void client.invalidateQueries());
    expect(await screen.findByText('Broken for now.')).toBeInTheDocument();
    expect(screen.getByLabelText(field)).toHaveValue('TYPED_TEXT');
  });

  it('a borrower stays on screen', async () => {
    const { client } = renderAt(`/borrowers/${f.BORROWER_ID}`);
    await screen.findByText('XXXXXX234F');
    server.use(http.get(`${f.BASE}/borrowers/:id`, fail));
    act(() => void client.invalidateQueries());
    expect(await screen.findByText('Broken for now.')).toBeInTheDocument();
    expect(screen.getByText('XXXXXX234F')).toBeInTheDocument();
  });
});

describe('page area', () => {
  it('an unknown address is a page of its own, with navigation', async () => {
    renderAt('/no/such/page');
    await heading('Page not found');
    expect(screen.getByRole('link', { name: 'Borrowers' })).toBeInTheDocument();
  });

  it('a page that breaks leaves the navigation working, and the next page opens', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    server.use(
      http.get(`${f.BASE}/dashboard/summary`, () =>
        HttpResponse.json(f.envelope({ applicationsByStatus: null, borrowersTotal: 1 })),
      ),
    );
    const { user } = renderAt('/');
    await heading('Something went wrong');
    await user.click(screen.getByRole('link', { name: 'Borrowers' }));
    await heading('Borrowers');
    quiet.mockRestore();
  });
});

describe('request time limits', () => {
  beforeEach(() => {
    setSession(f.session());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => vi.useRealTimers());

  /** An API that never answers. */
  function hang() {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            calls += 1;
            init.signal.addEventListener('abort', () => reject(init.signal.reason));
          }),
      ),
    );
    return () => calls;
  }
  afterEach(() => vi.unstubAllGlobals());

  it('a write without an Idempotency-Key is sent once, and the message says it may have been saved', async () => {
    const calls = hang();
    const result = api('/auth/invitations', { method: 'POST', body: {} }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    const err = await result;
    expect(err).toMatchObject({ code: 'TIMEOUT' });
    expect(err.message).toMatch(/may have been saved/i);
    expect(calls()).toBe(1);
  });

  it('a write with a key is retried once with the same key', async () => {
    const calls = hang();
    const result = api('/borrowers', { method: 'POST', body: {}, idempotent: true }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(2 * REQUEST_TIMEOUT_MS);
    expect(await result).toMatchObject({ code: 'TIMEOUT' });
    expect(calls()).toBe(2);
    const keys = vi.mocked(fetch).mock.calls.map(([, init]) => init.headers['Idempotency-Key']);
    expect(keys[0]).toBe(keys[1]);
  });

  it('an upload gets longer', async () => {
    hang();
    const settled = vi.fn();
    const result = api('/borrowers/x/documents', { method: 'POST', form: new FormData() }).catch(settled);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(TRANSFER_TIMEOUT_MS - REQUEST_TIMEOUT_MS);
    await result;
    expect(settled).toHaveBeenCalled();
  });
});

describe('an answer cut off halfway', () => {
  it.each([
    ['GET', /try again/i],
    ['POST', /may have been saved/i],
  ])('%s is a failure, not an empty success', async (method, message) => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"data": {"id"', { status: 200 })));
    await expect(api('/borrowers/x', { method })).rejects.toMatchObject({
      code: 'NETWORK',
      message: expect.stringMatching(message),
    });
    vi.unstubAllGlobals();
  });
});

describe('version conflicts', () => {
  const conflict = { status: 409, body: f.apiError('VERSION_MISMATCH', 'Stale.') };
  const theirs = { ...f.borrower, fullName: 'Changed By Another', employmentType: 'RETIRED', version: 2 };

  it('an edit form keeps what was typed, loads the latest values, and saves against the new version', async () => {
    const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
    const name = await screen.findByLabelText('Full name');
    await user.clear(name);
    await user.type(name, 'My Own Text');
    capture('patch', '/borrowers/:id', conflict);
    server.use(http.get(`${f.BASE}/borrowers/:id`, () => HttpResponse.json(f.envelope(theirs))));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/someone else/i);
    await user.click(screen.getByRole('button', { name: 'Load the latest data' }));
    await waitFor(() => expect(screen.getByLabelText('Employment')).toHaveValue('RETIRED'));
    expect(screen.getByLabelText('Full name')).toHaveValue('My Own Text');
    expect(screen.getByText(/Changed By Another/)).toBeInTheDocument();
    const saves = capture('patch', '/borrowers/:id', { body: f.envelope(theirs) });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].headers.get('if-match')).toBe('"2"');
    expect(saves[0].body).toMatchObject({ fullName: 'My Own Text', employmentType: 'RETIRED' });
  });

  it('a background refetch does not turn an old form into a silent overwrite', async () => {
    const { user, client } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
    await screen.findByLabelText('Full name');
    server.use(http.get(`${f.BASE}/borrowers/:id`, () => HttpResponse.json(f.envelope(theirs))));
    await act(() => client.invalidateQueries({ queryKey: ['borrower'] }));
    const saves = capture('patch', '/borrowers/:id', conflict);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].headers.get('if-match')).toBe('"1"');
  });

  it('a decision keeps its typed justification while the case is reloaded', async () => {
    const claimed = (version) =>
      f.caseDetail({ status: 'CLAIMED', allowedActions: ['approve', 'reject'], version });
    server.use(http.get(`${f.BASE}/underwriting/cases/:id`, () => HttpResponse.json(f.envelope(claimed(3)))));
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`);
    await user.type(await screen.findByLabelText('Reason codes'), 'INCOME_VERIFIED');
    await user.type(screen.getByLabelText('Justification'), 'My reasoning');
    capture('post', '/underwriting/cases/:id/decisions', conflict);
    server.use(http.get(`${f.BASE}/underwriting/cases/:id`, () => HttpResponse.json(f.envelope(claimed(4)))));
    await user.click(screen.getByRole('button', { name: 'Record decision' }));
    await user.click(await screen.findByRole('button', { name: 'Load the latest data' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Justification')).toHaveValue('My reasoning');
    const sent = capture('post', '/underwriting/cases/:id/decisions', { status: 201 });
    await user.click(screen.getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].headers.get('if-match')).toBe('"4"');
  });
});

describe('confirmations', () => {
  it('a refused confirmation deletes nothing', async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    const calls = capture('delete', '/borrowers/:id', { status: 204 });
    const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
    await user.click(await screen.findByRole('button', { name: 'Delete borrower' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Delete borrower' }));
    await heading('Borrowers');
    expect(calls).toHaveLength(1);
  });

  it('leaving a form with unsaved text asks first; an untouched form does not', async () => {
    const { user } = renderAt('/borrowers/new');
    await user.type(await screen.findByLabelText('Full name'), 'Half typed');
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await user.click(screen.getByRole('link', { name: 'Applications' }));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Full name')).toHaveValue('Half typed');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await user.click(screen.getByRole('link', { name: 'Applications' }));
    await heading('Applications');
    await user.click(screen.getByRole('link', { name: 'Borrowers' }));
    await heading('Borrowers');
    expect(window.confirm).toHaveBeenCalledTimes(2);
  });
});
