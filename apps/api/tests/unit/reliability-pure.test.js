// Pure parts of idempotency, optimistic concurrency and the outbox (quality run 2.1-2.3, 2.10): exact values so that
// mutation testing can tell a correct rule from a broken one. The I/O paths are covered by the integration suites.
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../src/platform/canonical-json.js';
import { assertVersion } from '../../src/platform/concurrency.js';
import { requestHash, LOCK_TTL_MS, RECORD_TTL_MS } from '../../src/platform/idempotency.js';
import {
  envelopeOf,
  backoffMs,
  MAX_ATTEMPTS,
  BASE_BACKOFF_MS,
  MAX_BACKOFF_MS,
} from '../../src/platform/outbox.js';

const sha = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex');

describe('canonicalJson', () => {
  it('sorts keys at every level, drops undefined, keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('encodes scalars and null-like values exactly', () => {
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(undefined)).toBe('null');
    expect(canonicalJson('x')).toBe('"x"');
    expect(canonicalJson(0)).toBe('0');
    expect(canonicalJson(false)).toBe('false');
    expect(canonicalJson([])).toBe('[]');
    expect(canonicalJson({})).toBe('{}');
    expect(canonicalJson([null, 'a'])).toBe('[null,"a"]');
  });

  it('orders keys by code unit, ties impossible, so the order is total', () => {
    expect(canonicalJson({ b: 0, B: 0, a: 0, aa: 0 })).toBe('{"B":0,"a":0,"aa":0,"b":0}');
    expect(canonicalJson({ aa: 0, a: 0 })).toBe('{"a":0,"aa":0}');
    const keys = ['m', 'c', 'x', 'a', 'q', 'z', 'b', 'k', 'e', 'y', 'd', 'w'];
    const sorted = `{${[...keys]
      .sort()
      .map((k) => `"${k}":0`)
      .join(',')}}`;
    for (const order of [keys, [...keys].reverse(), [...keys].sort(), [...keys].sort().reverse()])
      expect(canonicalJson(Object.fromEntries(order.map((k) => [k, 0])))).toBe(sorted);
  });
});

describe('assertVersion', () => {
  it('passes on equal versions and refuses any other with 409 VERSION_MISMATCH', () => {
    expect(() => assertVersion(3, 3)).not.toThrow();
    for (const v of [2, 4])
      expect(() => assertVersion(3, v)).toThrow(
        expect.objectContaining({
          code: 'VERSION_MISMATCH',
          message: 'The resource was changed by someone else; reload and retry.',
        }),
      );
  });
});

describe('requestHash', () => {
  it('is SHA-256 of "METHOD path\\ncanonical body", method upper-cased, missing body as null', () => {
    expect(requestHash('post', '/api/v1/x', { b: 2, a: 1 }).toString('hex')).toBe(
      sha('POST /api/v1/x\n{"a":1,"b":2}'),
    );
    expect(requestHash('POST', '/p', undefined).toString('hex')).toBe(sha('POST /p\nnull'));
    expect(requestHash('POST', '/p', undefined, 'u1').toString('hex')).toBe(sha('POST /p\nnull\nuser u1'));
    expect(requestHash('POST', '/p', {}, 'u1').equals(requestHash('POST', '/p', {}, 'u2'))).toBe(false);
    expect(requestHash('POST', '/p', null).toString('hex')).toBe(sha('POST /p\nnull'));
  });

  it('lock and record lifetimes are 30 s and 24 h', () => {
    expect([LOCK_TTL_MS, RECORD_TTL_MS]).toEqual([30_000, 86_400_000]);
  });
});

describe('outbox envelope and backoff', () => {
  it('maps a row to the 10 Event architecture envelope field by field', () => {
    expect(
      envelopeOf({
        id: 'e1',
        organization_id: 'o1',
        aggregate_type: 'LoanApplication',
        aggregate_id: 'a1',
        event_type: 'LoanApplicationSubmitted',
        schema_version: 2,
        topic: 't',
        payload: { k: 1 },
        correlation_id: 'r1',
        causation_id: null,
        created_at: new Date('2026-01-02T03:04:05.000Z'),
        publish_attempts: 0,
      }),
    ).toEqual({
      eventId: 'e1',
      eventType: 'LoanApplicationSubmitted',
      schemaVersion: 2,
      occurredAt: '2026-01-02T03:04:05.000Z',
      organizationId: 'o1',
      aggregateType: 'LoanApplication',
      aggregateId: 'a1',
      correlationId: 'r1',
      causationId: null,
      producer: 'credx-api',
      payload: { k: 1 },
    });
  });

  it('backs off 1 s, 2 s, 4 s ... capped at 5 minutes; attempts 0 and 1 both wait 1 s', () => {
    expect([0, 1, 2, 3, 4, 8, 9, 10, 30].map(backoffMs)).toEqual([
      1000, 1000, 2000, 4000, 8000, 128_000, 256_000, 300_000, 300_000,
    ]);
    expect([MAX_ATTEMPTS, BASE_BACKOFF_MS, MAX_BACKOFF_MS]).toEqual([8, 1000, 300_000]);
  });
});
