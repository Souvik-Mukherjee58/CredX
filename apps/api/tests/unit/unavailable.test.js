// ADR-0021: only connection-level failures map to 503; every other error stays a 500 (a bug signal).
import net from 'node:net';
import { once } from 'node:events';
import { MongoGridFSChunkError, MongoNetworkError, MongoNetworkTimeoutError } from 'mongodb';
import { isUnavailable, isBusy, isDataException } from '../../src/platform/db.js';
import { withTimeout, TimeoutError } from '../../src/platform/timeout.js';

/** @param {string} code */
const withCode = (code) => Object.assign(new Error('x'), { code });

describe('ADR-0021 store-unavailable classification', () => {
  it('treats refused, reset and shutdown connections and pool timeouts as unavailable', () => {
    for (const code of [
      'ECONNREFUSED',
      'ECONNRESET',
      'ETIMEDOUT',
      'EPIPE',
      '57P01',
      '57P03',
      '08006',
      '25006',
    ])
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

  it('treats a MongoDB that cannot be reached or stopped answering as unavailable, a missing chunk not', () => {
    for (const E of [MongoNetworkError, MongoNetworkTimeoutError])
      expect(isUnavailable(new E('connection 3 to 127.0.0.1:27017 closed'))).toBe(true);
    for (const message of ['Server selection timed out after 5000 ms', 'Topology is closed'])
      expect(isUnavailable(new Error(message))).toBe(true);
    expect(isUnavailable(new MongoGridFSChunkError('ChunkIsMissing'))).toBe(false);
  });

  it('treats a host whose name or address is gone, as that of a stopped container, as unavailable', () => {
    for (const code of ['ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'])
      expect(isUnavailable(withCode(code))).toBe(true);
  });

  it('treats a server without disk space, memory or free connections as unavailable', () => {
    for (const code of ['53100', '53200', '53300']) expect(isUnavailable(withCode(code))).toBe(true);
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

  it('withTimeout does not blame the store when this process was busy while the answer arrived', async () => {
    const server = net.createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const client = net.connect(server.address().port, '127.0.0.1');
    const [store] = await once(server, 'connection');
    const answer = withTimeout(once(client, 'data'), 20, 'redis');
    setImmediate(() => {
      store.write('PONG'); // it waits in the client's socket while this process is busy
      const busyUntil = Date.now() + 60;
      while (Date.now() < busyUntil);
    });
    await expect(answer).resolves.toEqual([Buffer.from('PONG')]);
    client.destroy();
    server.close();
  });

  it('PostgreSQL data exceptions (class 22) are recognised; other codes are not', () => {
    for (const code of ['22008', '22007', '22P02', '22003', '22009'])
      expect(isDataException(withCode(code))).toBe(true);
    for (const code of ['23505', '57P01', '2200', '220080', 'ECONNRESET'])
      expect(isDataException(withCode(code))).toBe(false);
    expect(isDataException('22008')).toBe(false);
  });
});
