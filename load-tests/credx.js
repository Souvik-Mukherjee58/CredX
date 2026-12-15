// k6 load test (quality run 2.11, NFR-PERF-01; 13 Testing strategy "Load"). Runs inside the pinned grafana/k6
// container on the compose network against the API (scripts/quality/load.js).
// MODE=smoke (every push): a short run at a low rate; it fails only on errors.
// MODE=strict (pushes to main): a warm-up scenario, then a steady scenario whose latency and error rate must stay
// inside thresholds.json. Those limits come from a measured baseline (docs/evidence/phase-2/load/) and are only
// ever tightened.
// Throughput is bounded by the API's own rate limits, which the test respects rather than bypasses: 300 requests
// per user per minute, and 10 auth requests per IP per minute (one load generator is one IP). setup() therefore
// registers USERS organizations, the steady rate keeps each user under its limit, and login runs at a low rate.
// All data is SYNTHETIC and created by setup(); the PAN has an invalid holder-type letter, so it cannot be real.
import http from 'k6/http';
import exec from 'k6/execution';
import { check, fail } from 'k6';

const BASE = __ENV.BASE_URL || 'http://api:3000/api/v1';
const MODE = __ENV.MODE === 'strict' ? 'strict' : 'smoke';
const LIMITS = JSON.parse(open('./thresholds.json'));
const USERS = 4;
const PASSWORD = 'correct-horse-battery-staple';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const SYNTHETIC_PAN = 'LDTXZ0000Z';

/** Iterations per second; each iteration is one list and one create. */
const RATE = MODE === 'strict' ? LIMITS.iterationsPerSecond : 1;

const arrival = (rate, duration, startTime, timeUnit = '1s') => ({
  executor: 'constant-arrival-rate',
  rate,
  timeUnit,
  duration,
  startTime,
  preAllocatedVUs: 20,
  maxVUs: 50,
});

const SCENARIOS = {
  smoke: {
    smoke: { ...arrival(RATE, '15s', '0s'), exec: 'work' },
    login: { ...arrival(1, '15s', '0s', '15s'), exec: 'login' },
  },
  strict: {
    warmup: { ...arrival(RATE, '20s', '0s'), exec: 'work' },
    steady: { ...arrival(RATE, LIMITS.steadyDuration, '20s'), exec: 'work' },
    login: { ...arrival(1, LIMITS.steadyDuration, '20s', '15s'), exec: 'login' },
  },
};

const STRICT_THRESHOLDS = {
  'http_req_failed{scenario:steady}': [`rate<${LIMITS.errorRate}`],
  'http_req_failed{scenario:login}': [`rate<${LIMITS.errorRate}`],
  'checks{scenario:steady}': [`rate>${1 - LIMITS.errorRate}`],
  'http_req_duration{scenario:steady,op:list}': [`p(95)<${LIMITS.p95Ms.list}`, `p(99)<${LIMITS.p99Ms.list}`],
  'http_req_duration{scenario:steady,op:create}': [
    `p(95)<${LIMITS.p95Ms.create}`,
    `p(99)<${LIMITS.p99Ms.create}`,
  ],
  'http_req_duration{scenario:login,op:login}': [`p(95)<${LIMITS.p95Ms.login}`],
  'dropped_iterations{scenario:steady}': ['count<1'],
};

export const options = {
  scenarios: SCENARIOS[MODE],
  thresholds:
    MODE === 'strict' ? STRICT_THRESHOLDS : { http_req_failed: ['rate<0.01'], checks: ['rate>0.99'] },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const inr = (amountMinor) => ({ amountMinor, currency: 'INR' });
const authed = (token, op) => ({
  headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` },
  tags: { op },
});

function seedUser(tag, i) {
  const email = `load-${tag}-${i}@example.com`;
  const reg = http.post(
    `${BASE}/auth/register-organization`,
    JSON.stringify({
      organization: { name: `Synthetic Load Lender ${tag} ${i}`, slug: `load-${tag}-${i}` },
      owner: { fullName: 'Synthetic Load Owner', email, password: PASSWORD },
    }),
    { headers: JSON_HEADERS, tags: { op: 'setup' } },
  );
  if (reg.status !== 201) fail(`register ${reg.status} ${reg.body}`);
  const token = reg.json('data.accessToken');
  const product = http.post(
    `${BASE}/loan-products`,
    JSON.stringify({
      code: `LOAD-${tag}-${i}`.toUpperCase(),
      name: 'Synthetic load product',
      minAmount: inr('1000000'),
      maxAmount: inr('100000000'),
      minTenureMonths: 6,
      maxTenureMonths: 60,
      minAnnualRate: '0.100000',
      maxAnnualRate: '0.240000',
      eligibleBorrowerTypes: ['INDIVIDUAL'],
    }),
    authed(token, 'setup'),
  );
  const borrower = http.post(
    `${BASE}/borrowers`,
    JSON.stringify({
      type: 'INDIVIDUAL',
      fullName: 'Synthetic Load Borrower',
      dateOfBirth: '1990-01-01',
      pan: SYNTHETIC_PAN,
      employmentType: 'SALARIED',
      declaredMonthlyIncome: inr('7500000'),
    }),
    authed(token, 'setup'),
  );
  if (product.status !== 201 || borrower.status !== 201)
    fail(`seed ${product.status} ${borrower.status} ${product.body} ${borrower.body}`);
  return { email, token, productId: product.json('data.id'), borrowerId: borrower.json('data.id') };
}

export function setup() {
  const tag = Date.now().toString(36);
  return { users: Array.from({ length: USERS }, (_v, i) => seedUser(tag, i)) };
}

/** One list and one create, spread round-robin over the seeded users. */
export function work(data) {
  const u = data.users[exec.scenario.iterationInTest % USERS];
  const list = http.get(`${BASE}/loan-applications?limit=25`, authed(u.token, 'list'));
  check(list, { 'list 200': (r) => r.status === 200 });
  const created = http.post(
    `${BASE}/loan-applications`,
    JSON.stringify({
      borrowerId: u.borrowerId,
      productId: u.productId,
      amount: inr('50000000'),
      tenureMonths: 36,
      purpose: 'Synthetic load test',
    }),
    authed(u.token, 'create'),
  );
  check(created, { 'create 201': (r) => r.status === 201 });
}

/** A password login at a low rate (inside the per-IP auth limit), measuring the password-hash cost. */
export function login(data) {
  const u = data.users[exec.scenario.iterationInTest % USERS];
  const res = http.post(`${BASE}/auth/login`, JSON.stringify({ email: u.email, password: PASSWORD }), {
    headers: JSON_HEADERS,
    tags: { op: 'login' },
  });
  check(res, { 'login 200': (r) => r.status === 200 });
}
