// ADR-0021: only connection-level failures map to 503; every other error stays a 500 (a bug signal).
import { isUnavailable, isBusy, isDataException } from '../../src/platform/db.js';
import { withTimeout, TimeoutError } from '../../src/platform/timeout.js';

/** @param {string} code */
const withCode = (code) => Object.assign(new Error('x'), { code });

describe('ADR-0021 store-unavailable classification', () => {
  it('treats refused, reset and shutdown connections and pool timeouts as unavailable', () => {
    for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P01', '57P03', '08006'])
      expect(isUnavailable(withCode(code))).toBe(true);
    expect(isUnavailable(Object.assign(new Error('pool'), { name: 'KnexTimeoutError' }))).toBe(true);
    for (const message of [
      'Connection terminated unexpectedly',
      'Connection ended unexpectedly',
      'Client has encountered a connection error and is not queryable',
      'terminating connection due to administrator command',
    ])
      expect(isUnavailable(new Error(message))).toBe(true);
    expect(isUnavailable(new AggregateError([withCode('ECONNREFUSED')]))).toBe(true);
  });

  it('keeps query errors, constraint violations and non-errors as 500 material', () => {
    for (const code of ['23505', '42P01', '22P02', '40001', '57014', '55P03', '40P01'])
      expect(isUnavailable(withCode(code))).toBe(false);
    expect(isUnavailable(new Error('syntax error at or near'))).toBe(false);
    expect(isUnavailable(new AggregateError([new Error('other')]))).toBe(false);
    expect(isUnavailable('ECONNREFUSED')).toBe(false);
    expect(isUnavailable(Object.assign(new Error('x'), { code: 42 }))).toBe(false);
  });

  it('ADR-0022 a statement limit, a lock limit and a deadlock are busy, not an outage', () => {
    for (const code of ['57014', '55P03', '40P01']) expect(isBusy(withCode(code))).toBe(true);
    for (const code of ['25P03', '23505', '57P01']) expect(isBusy(withCode(code))).toBe(false);
    expect(isBusy('57014')).toBe(false);
  });

  it('withTimeout rejects with TimeoutError when the store is slow and passes results through otherwise', async () => {
    await expect(withTimeout(new Promise(() => {}), 10, 'redis')).rejects.toBeInstanceOf(TimeoutError);
    await expect(withTimeout(Promise.resolve(7), 1000, 'redis')).resolves.toBe(7);
  });

  it('R2-F-01 PostgreSQL data exceptions (class 22) are recognised; other codes are not', () => {
    for (const code of ['22008', '22007', '22P02', '22003', '22009'])
      expect(isDataException(withCode(code))).toBe(true);
    for (const code of ['23505', '57P01', '2200', '220080', 'ECONNRESET'])
      expect(isDataException(withCode(code))).toBe(false);
    expect(isDataException('22008')).toBe(false);
  });
});
