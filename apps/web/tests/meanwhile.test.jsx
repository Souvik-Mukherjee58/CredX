// What an answer does that comes after the page, or the person at it, has changed: a slow logout, and a member change
// whose row is no longer on the screen.
import { http, HttpResponse, delay } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import { SESSION_CHANNEL } from '../src/lib/session-broadcast.js';
import * as f from './fixtures.js';

/** `path` answers with `respond()` once `open` is called; `asked` says whether the request has arrived. */
function held(path, respond) {
  const gate = { asked: false, open: () => {} };
  const wait = new Promise((resolve) => (gate.open = resolve));
  server.use(
    http.post(`${f.BASE}${path}`, async () => {
      gate.asked = true;
      await wait;
      return respond();
    }),
  );
  return gate;
}

describe('a logout that waits for its answer', () => {
  let other;
  let told;
  beforeEach(() => {
    told = [];
    other = new BroadcastChannel(SESSION_CHANNEL);
    other.onmessage = (event) => told.push(event.data.type);
  });
  afterEach(() => other.close());

  async function logOutSlowly() {
    const answer = held('/auth/logout', () => new HttpResponse(null, { status: 204 }));
    const { user } = renderAt('/');
    await heading('Dashboard');
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(answer.asked).toBe(true));
    return answer;
  }

  it('leaves the person alone who has logged in in another tab meanwhile', async () => {
    const answer = await logOutSlowly();
    const next = { id: f.MEMBER_ID, email: 'b@example.com', fullName: 'Second Person' };
    server.use(
      http.post(`${f.BASE}/auth/refresh`, () =>
        HttpResponse.json(f.envelope({ ...f.session(), user: next })),
      ),
    );
    other.postMessage({ type: 'login' });
    expect(await screen.findByRole('link', { name: /Second Person/ })).toBeInTheDocument();
    answer.open();
    await delay(100);
    expect(screen.getByRole('link', { name: /Second Person/ })).toBeInTheDocument();
    expect(told).toEqual([]);
  });

  it('gives no warning when another tab has logged out meanwhile', async () => {
    const answer = await logOutSlowly();
    other.postMessage({ type: 'logout' });
    await heading('Log in');
    answer.open();
    await delay(100);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

it('a refused member change is told also when the next page of the list was opened meanwhile', async () => {
  const answer = held('/users/:id/deactivate', () =>
    HttpResponse.json(f.apiError('BUSINESS_RULE_VIOLATION', 'This member cannot be deactivated.'), {
      status: 422,
    }),
  );
  server.use(
    http.get(`${f.BASE}/users`, ({ request }) => {
      const isSecond = new URL(request.url).searchParams.has('cursor');
      const second = { ...f.member(), userId: f.CASE_ID, fullName: 'Second Person' };
      const { data, meta } = f.page([isSecond ? second : f.member()]);
      return HttpResponse.json({ data, meta: { ...meta, nextCursor: isSecond ? null : 'next' } });
    }),
  );
  const { user } = renderAt('/settings/users');
  await user.click(await screen.findByRole('button', { name: 'Deactivate' }));
  await waitFor(() => expect(answer.asked).toBe(true));
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  await screen.findByText('Second Person');
  answer.open();
  expect(await screen.findByText('This member cannot be deactivated.')).toBeInTheDocument();
});
