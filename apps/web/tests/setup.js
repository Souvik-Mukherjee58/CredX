// Web component tests: Testing Library matchers, an MSW server for the API, and cleanup between tests.
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup, configure } from '@testing-library/react';
import { server } from './msw.js';
import { setSession } from '../src/api/client.js';
import { rememberUser } from '../src/lib/return-path.js';

expect.extend(matchers);
// The whole suite runs in parallel; give async queries room on a loaded machine.
configure({ asyncUtilTimeout: 5000 });

// jsdom has no dialogs: tests confirm by default and refuse with mockReturnValueOnce(false).
beforeEach(() => {
  window.confirm = vi.fn(() => true);
});
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  setSession(null);
  window.location.hash = '';
  rememberUser(null);
});
afterAll(() => server.close());
