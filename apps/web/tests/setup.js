// Web component tests: Testing Library matchers, an MSW server for the API, and cleanup between tests.
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup, configure } from '@testing-library/react';
import { server } from './msw.js';
import { setSession } from '../src/api/client.js';

expect.extend(matchers);
// The whole suite runs in parallel; give async queries room on a loaded machine.
configure({ asyncUtilTimeout: 5000 });

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  setSession(null);
  window.location.hash = '';
  sessionStorage.clear();
});
afterAll(() => server.close());
