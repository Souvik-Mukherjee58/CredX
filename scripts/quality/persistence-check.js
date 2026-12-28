// SDE-1 gate: data persists across a container restart. Creates data through the running stack, restarts
// postgres, mongo, redis and api, then reads everything back. Usage: node scripts/quality/persistence-check.js
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { smallPdf } from '../../apps/api/tests/helpers/pdf.js';

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:8080';
const COMPOSE = ['compose', '-f', 'infra/compose/docker-compose.yml'];
const tag = randomBytes(4).toString('hex');
const password = 'correct-horse-battery-staple';
const inr = (amountMinor) => ({ amountMinor, currency: 'INR' });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Calls the API; on 429 it waits for Retry-After once, like any well-behaved client (the limit is unchanged). */
async function call(path, { token, retried = false, ...opts } = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => null);
  if (res.status === 429 && !retried) {
    const wait = Math.min(Number(res.headers.get('retry-after') ?? '60'), 61);
    console.log(`rate limited on ${path}; waiting ${wait} s as Retry-After asks`);
    await sleep(wait * 1000);
    return call(path, { token, retried: true, ...opts });
  }
  if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(body)}`);
  return body.data;
}

const email = `persist-${tag}@example.com`;
const session = await call('/auth/register-organization', {
  method: 'POST',
  body: {
    organization: { name: `Persist ${tag}`, slug: `persist-${tag}` },
    owner: { fullName: 'Persist Example', email, password },
  },
});
const token = session.accessToken;
const product = await call('/loan-products', {
  method: 'POST',
  token,
  body: {
    code: `P${tag}`.toUpperCase(),
    name: 'Loan',
    minAmount: inr('100000'),
    maxAmount: inr('100000000'),
    minTenureMonths: 1,
    maxTenureMonths: 60,
    minAnnualRate: '0.100000',
    maxAnnualRate: '0.200000',
    eligibleBorrowerTypes: ['INDIVIDUAL'],
  },
});
const borrower = await call('/borrowers', {
  method: 'POST',
  token,
  body: {
    type: 'INDIVIDUAL',
    fullName: 'Persist Example',
    dateOfBirth: '1990-01-01',
    pan: 'ABCDE1234F',
    employmentType: 'SALARIED',
  },
});
const app = await call('/loan-applications', {
  method: 'POST',
  token,
  body: {
    borrowerId: borrower.id,
    productId: product.id,
    amount: inr('50000000'),
    tenureMonths: 36,
    purpose: 'Persistence check',
  },
});
const form = new FormData();
form.append('file', new Blob([smallPdf('persistence check')]), 'p.pdf');
const up = await fetch(`${BASE}/api/v1/borrowers/${borrower.id}/documents`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: form,
});
const doc = (await up.json()).data;
console.log(`created organization, product, borrower, application ${app.referenceNo} and document ${doc.id}`);

// Stores first, then the API once they are healthy, so that what is read back does not depend on how it reconnects.
execFileSync('docker', [...COMPOSE, 'restart', 'postgres', 'mongo', 'redis'], { stdio: 'inherit' });
execFileSync('docker', [...COMPOSE, 'up', '-d', '--wait', 'postgres', 'mongo', 'redis'], {
  stdio: 'inherit',
});
execFileSync('docker', [...COMPOSE, 'restart', 'api'], { stdio: 'inherit' });
execFileSync('docker', [...COMPOSE, 'up', '-d', '--wait'], { stdio: 'inherit' });

// The web proxy re-resolves the api container through Docker DNS; wait until three calls in a row reach it.
for (let ok = 0, tries = 0; ok < 3; tries += 1) {
  if (tries > 60) throw new Error('proxy did not reach the restarted api');
  const r = await fetch(`${BASE}/api/v1/organizations/current`);
  ok = r.status === 401 ? ok + 1 : 0;
  await new Promise((resolve) => setTimeout(resolve, 500));
}

const again = await call('/auth/login', { method: 'POST', body: { email, password } });
const read = await call(`/loan-applications/${app.id}`, { token: again.accessToken });
const pan = await call(`/borrowers/${borrower.id}?unmask=true`, { token: again.accessToken });
const content = await fetch(`${BASE}/api/v1/documents/${doc.id}/content`, {
  headers: { Authorization: `Bearer ${again.accessToken}` },
});
const checks = {
  application: read.referenceNo === app.referenceNo && read.amount.amountMinor === '50000000',
  borrowerDecrypts: pan.pan === 'ABCDE1234F',
  documentBytes: (await content.text()).includes('(persistence check)'),
};
console.log(JSON.stringify(checks));
if (!Object.values(checks).every(Boolean)) process.exit(1);
console.log('PASS: data persisted across a restart of postgres, mongo, redis and api');
