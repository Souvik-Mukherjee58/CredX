// Integration-test harness: a real app against real PostgreSQL, MongoDB and Redis, with logs captured in memory.
import { Writable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { loadConfig } from '../../src/config/index.js';
import { createLogger } from '../../src/platform/logger.js';
import { connectStores } from '../../src/platform/stores.js';
import { createApp } from '../../src/app.js';

export const PASSWORD = 'correct-horse-battery-staple';

/** @param {Record<string, string>} [overrides] @param {{ now?: () => Date, queue?: any }} [opts] */
export async function createTestApp(overrides = {}, opts = {}) {
  const config = loadConfig({ ...process.env, ...overrides });
  /** @type {string[]} */
  const logs = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      logs.push(...chunk.toString().split('\n').filter(Boolean));
      cb();
    },
  });
  const logger = createLogger({ level: 'info', destination });
  const stores = await connectStores(config);
  const clock = { now: opts.now ?? (() => new Date()) };
  const built = createApp({ ...stores, config, logger, clock, queue: opts.queue });
  return {
    ...built,
    config,
    stores,
    logs,
    clock,
    api: () => request(built.app),
    close: () => stores.close(),
  };
}

export const unique = () => randomBytes(5).toString('hex');

/** Extracts the refresh cookie value from a response. @param {import('supertest').Response} res */
export function refreshCookie(res) {
  const raw = /** @type {string[] | undefined} */ (/** @type {unknown} */ (res.headers['set-cookie']));
  const c = raw?.find((v) => v.startsWith('credx_refresh='));
  return c ? c.split(';')[0].split('=')[1] : undefined;
}

/** Registers a fresh organization. @param {ReturnType<typeof request>} agent */
export async function registerOrg(agent, tag = unique()) {
  const email = `owner-${tag}@example.com`;
  const slug = `org-${tag}`;
  const res = await agent.post('/api/v1/auth/register-organization').send({
    organization: { name: `Lender ${tag}`, slug },
    owner: { fullName: 'Owner Example', email, password: PASSWORD },
  });
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return {
    token: res.body.data.accessToken,
    session: res.body.data,
    cookie: refreshCookie(res),
    email,
    slug,
    orgId: res.body.data.organization.id,
  };
}

/** @param {string} token */
export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

export const PAN = 'ABCDE1234F';
export const PHONE = '+919000000000';

/** @param {string} amountMinor */
export const inr = (amountMinor) => ({ amountMinor, currency: 'INR' });

/** Creates a product and a borrower in the caller's organization. @param {ReturnType<typeof request>} agent @param {string} token */
export async function seedLending(agent, token, pan = PAN) {
  const product = await agent
    .post('/api/v1/loan-products')
    .set(bearer(token))
    .send({
      code: `PL-${unique().toUpperCase()}`,
      name: 'Personal loan',
      minAmount: inr('1000000'),
      maxAmount: inr('100000000'),
      minTenureMonths: 6,
      maxTenureMonths: 60,
      minAnnualRate: '0.100000',
      maxAnnualRate: '0.240000',
      eligibleBorrowerTypes: ['INDIVIDUAL'],
    });
  if (product.status !== 201) throw new Error(`product ${product.status} ${JSON.stringify(product.body)}`);
  const borrower = await agent
    .post('/api/v1/borrowers')
    .set(bearer(token))
    .send({
      type: 'INDIVIDUAL',
      fullName: 'Asha Example',
      dateOfBirth: '1990-01-01',
      pan,
      phone: PHONE,
      employmentType: 'SALARIED',
      declaredMonthlyIncome: inr('7500000'),
    });
  if (borrower.status !== 201)
    throw new Error(`borrower ${borrower.status} ${JSON.stringify(borrower.body)}`);
  return { product: product.body.data, borrower: borrower.body.data };
}

/** @param {ReturnType<typeof request>} agent @param {string} token @param {{ product: any, borrower: any }} seed */
export async function createApplication(agent, token, seed, amountMinor = '50000000') {
  const res = await agent
    .post('/api/v1/loan-applications')
    .set(bearer(token))
    .send({
      borrowerId: seed.borrower.id,
      productId: seed.product.id,
      amount: inr(amountMinor),
      tenureMonths: 36,
      purpose: 'Home renovation',
    });
  if (res.status !== 201) throw new Error(`application ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

/**
 * Invites and accepts a new member with the given role. @param {ReturnType<typeof request>} agent
 * @param {string} ownerToken @param {string} role
 */
export async function addMember(
  agent,
  ownerToken,
  role,
  email = `${role.toLowerCase()}-${unique()}@example.com`,
) {
  const inv = await agent.post('/api/v1/auth/invitations').set(bearer(ownerToken)).send({ email, role });
  if (inv.status !== 201) throw new Error(`invite ${inv.status} ${JSON.stringify(inv.body)}`);
  const token = inv.body.data.acceptUrl.split('#token=')[1];
  const acc = await agent
    .post('/api/v1/auth/invitations/accept')
    .send({ token, fullName: 'Member Example', password: PASSWORD });
  if (acc.status !== 201) throw new Error(`accept ${acc.status} ${JSON.stringify(acc.body)}`);
  return {
    token: acc.body.data.accessToken,
    userId: acc.body.data.user.id,
    email,
    cookie: refreshCookie(acc),
  };
}

/** Invitation token from an invite response. @param {import('supertest').Response} res */
export const inviteToken = (res) => res.body.data.acceptUrl.split('#token=')[1];
