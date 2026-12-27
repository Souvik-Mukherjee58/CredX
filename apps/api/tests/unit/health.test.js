// /readyz: checks the stores side by side, and says no as soon as the process is stopping.
import express from 'express';
import request from 'supertest';
import { createHealthRoutes } from '../../src/http/health.js';

/** @param {Record<string, unknown>} deps */
const appWith = (deps) =>
  express().use(createHealthRoutes(/** @type {Parameters<typeof createHealthRoutes>[0]} */ (deps)));

describe('/readyz', () => {
  it('starts every check before any has answered, so one slow store does not hide or delay the others', async () => {
    /** @type {string[]} */
    const asked = [];
    /** @type {() => void} */
    let answer = () => undefined;
    const answered = new Promise((resolve) => {
      answer = () => resolve(undefined);
    });
    const check = (/** @type {string} */ name) => () => {
      asked.push(name);
      if (asked.length === 3) answer();
      return answered;
    };
    const res = await request(
      appWith({
        db: { raw: check('db') },
        mongo: { command: check('mongo') },
        redis: { ping: check('redis') },
      }),
    ).get('/readyz');
    expect(res.body).toEqual({ status: 'ok', checks: { postgres: 'ok', mongo: 'ok', redis: 'ok' } });
  });

  it('answers 503 once shutdown has started, while /healthz stays up', async () => {
    const ok = () => Promise.resolve();
    const app = appWith({
      db: { raw: ok },
      mongo: { command: ok },
      redis: { ping: ok },
      isStopping: () => true,
    });
    const res = await request(app).get('/readyz');
    expect([res.status, res.body.error.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
    expect((await request(app).get('/healthz')).status).toBe(200);
  });
});
