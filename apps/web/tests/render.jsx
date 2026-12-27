// Renders the real app shell at a path, with a fresh query client and the session from the MSW refresh handler.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, useLocation } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { SessionProvider } from '../src/session.jsx';
import { App, newQueryClient } from '../src/app.jsx';
import { auth } from './msw.js';

/** Shows the router's location to tests. */
function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="location" hidden>{`${pathname}${search}`}</output>;
}

/** @param {string} path @param {{ role?: string | null }} [opts] */
export function renderAt(path, opts = {}) {
  auth.role = opts.role === undefined ? 'ORG_OWNER' : opts.role;
  const user = userEvent.setup();
  const client = newQueryClient();
  const element = (
    <>
      <App />
      <Location />
    </>
  );
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: [path] });
  const utils = render(
    <QueryClientProvider client={client}>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return { user, client, ...utils };
}

/** Waits for a page heading. @param {string | RegExp} name */
export const heading = (name) => screen.findByRole('heading', { name });
