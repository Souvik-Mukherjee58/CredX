// An unexpected server error (NFR-SEC-09): the client gets the generic 500 envelope with no stack trace, message
// or file path; the log line keeps the stack for operators and still redacts secrets.
import { createTestApp, registerOrg, bearer } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
let broken = false;

beforeAll(async () => {
  // The clock is the seam: when `broken` is set, any handler that reads the time throws a real Error.
  t = await createTestApp(
    {},
    {
      now: () => {
        if (broken) throw new Error('clock exploded in /internal/path/clock.js:42');
        return new Date();
      },
    },
  );
});
afterAll(() => t.close());

describe('NFR-SEC-09 unexpected errors', () => {
  it('a thrown Error becomes 500 INTERNAL_ERROR with no stack, message or path in the body', async () => {
    const owner = await registerOrg(t.api());
    broken = true;
    try {
      const res = await t.api().get('/api/v1/dashboard/summary').set(bearer(owner.token));
      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred.',
          details: [],
          requestId: expect.any(String),
        },
      });
      expect(res.text).not.toMatch(/exploded|clock\.js|\bat |stack/);
      expect(res.headers['x-request-id']).toBe(res.body.error.requestId);
    } finally {
      broken = false;
    }
    const line = t.logs.map((l) => JSON.parse(l)).find((l) => l.msg === 'unhandled error');
    expect(line.err.stack).toMatch(/clock exploded/);
    expect(JSON.stringify(line)).not.toContain(owner.token);
  });
});
