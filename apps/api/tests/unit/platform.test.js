import { loadConfig, ConfigError } from '../../src/config/index.js';
import { createKeyRing, seal, open, parseSealed } from '../../src/platform/crypto.js';
import { uuidv7, isUuid, sha256, randomToken } from '../../src/platform/ids.js';
import { sanitizeUrl } from '../../src/platform/logger.js';
import { passwordProblem } from '../../src/platform/passwords.js';
import { canonicalJson, eventHash, verifyEvents } from '../../src/modules/audit/audit.chain.js';
import {
  parseMultipart,
  boundaryOf,
  sniffContentType,
  readLimited,
} from '../../src/modules/documents/multipart.js';
import { Readable } from 'node:stream';

const REQUIRED_SECRETS = [
  'DATABASE_URL',
  'MONGO_URL',
  'REDIS_URL',
  'JWT_SIGNING_KEY',
  'FIELD_ENCRYPTION_MASTER_KEY',
  'BLIND_INDEX_MASTER_KEY',
];

describe('NFR-SEC-02 configuration fails fast', () => {
  it.each(REQUIRED_SECRETS)('NFR-SEC-02 refuses to start without %s and never prints its value', (name) => {
    const env = { ...process.env, [name]: undefined };
    let error;
    try {
      loadConfig(env);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect(/** @type {ConfigError} */ (error).variables).toContain(name);
    for (const secret of REQUIRED_SECRETS.filter((s) => s !== name)) {
      expect(/** @type {Error} */ (error).message).not.toContain(String(process.env[secret]));
    }
  });

  it('NFR-SEC-08 refuses equal encryption and blind-index keys', () => {
    expect(() =>
      loadConfig({ ...process.env, BLIND_INDEX_MASTER_KEY: process.env.FIELD_ENCRYPTION_MASTER_KEY }),
    ).toThrow(ConfigError);
  });
});

describe('database time limits', () => {
  it.each([
    ['DB_STATEMENT_TIMEOUT_MS', '0'],
    ['DB_LOCK_TIMEOUT_MS', '-1'],
    ['DB_POOL_ACQUIRE_TIMEOUT_MS', '30000'],
    ['WORKER_DB_IDLE_TX_TIMEOUT_MS', 'soon'],
    ['DB_LOCK_TIMEOUT_MS', '10000'],
    ['WORKER_DB_LOCK_TIMEOUT_MS', '60000'],
  ])('%s=%s is refused by name', (name, value) => {
    expect(() => loadConfig({ ...process.env, [name]: value })).toThrow(
      new RegExp(`configuration: ${name}$`),
    );
  });
});

describe('NFR-SEC-08 field encryption and blind indexes', () => {
  const ring = createKeyRing({
    masterKey: Buffer.alloc(32, 1),
    masterKeyId: 'mk-1',
    blindIndexKey: Buffer.alloc(32, 2),
  });

  it('NFR-SEC-08 wraps a tenant key and round-trips a field with AES-256-GCM', () => {
    const { dek, wrapped, keyId } = ring.newTenantKey();
    expect(keyId).toBe('mk-1');
    expect(wrapped.includes(dek)).toBe(false);
    expect(ring.unwrap('org-a', wrapped).equals(dek)).toBe(true);
    expect(ring.unwrap('org-a', wrapped).equals(dek)).toBe(true);
    const sealed = seal(Buffer.from('ABCDE1234F'), dek, 'mk-1');
    expect(parseSealed(sealed).keyId).toBe('mk-1');
    expect(open(sealed, dek).toString()).toBe('ABCDE1234F');
    sealed[sealed.length - 1] ^= 1;
    expect(() => open(sealed, dek)).toThrow();
    ring.clearCache();
  });

  it('FR-BOR-02 derives different blind indexes per tenant for the same PAN', () => {
    const a = ring.blindIndex('org-a', 'ABCDE1234F');
    expect(a.length).toBe(32);
    expect(a.equals(ring.blindIndex('org-a', 'ABCDE1234F'))).toBe(true);
    expect(a.equals(ring.blindIndex('org-b', 'ABCDE1234F'))).toBe(false);
  });

  it('NFR-SEC-08 rejects an unknown ciphertext version', () => {
    expect(() => parseSealed(Buffer.from([9, 0]))).toThrow(/version/);
  });
});

describe('platform helpers', () => {
  it('ids are UUIDv7, time-ordered, and tokens are 256-bit', () => {
    const a = uuidv7(1000);
    const b = uuidv7(2000);
    expect(isUuid(a)).toBe(true);
    expect(a[14]).toBe('7');
    expect(a < b).toBe(true);
    expect(isUuid('nope')).toBe(false);
    expect(Buffer.from(randomToken(), 'base64url').length).toBe(32);
    expect(sha256('x').length).toBe(32);
  });

  it('NFR-SEC-11 strips query strings on auth and borrower routes only', () => {
    expect(sanitizeUrl('/api/v1/borrowers?q=asha')).toBe('/api/v1/borrowers');
    expect(sanitizeUrl('/api/v1/auth/login?x=1')).toBe('/api/v1/auth/login');
    expect(sanitizeUrl('/api/v1/loan-applications?status=DRAFT')).toBe(
      '/api/v1/loan-applications?status=DRAFT',
    );
    // The cursor of a list in name order holds the name of a person.
    expect(sanitizeUrl('/api/v1/underwriting/assignees?limit=1&cursor=WyJBc2hhIl0')).toBe(
      '/api/v1/underwriting/assignees?limit=1&cursor=removed',
    );
  });

  it('NFR-SEC-03 password policy: length, email, breached list, no composition rules', () => {
    expect(passwordProblem('short', 'a@example.com')).toMatch(/12/);
    expect(passwordProblem('x'.repeat(129), 'a@example.com')).toMatch(/128/);
    expect(passwordProblem('a@example.com', 'A@example.com')).toMatch(/email/);
    expect(passwordProblem('Password1234', 'a@example.com')).toMatch(/common/);
    expect(passwordProblem('plain lowercase words', 'a@example.com')).toBeNull();
  });
});

describe('FR-AUD-02 audit hash chain', () => {
  /** @param {number} seq @param {Buffer | null} prev */
  const ev = (seq, prev) => {
    const e = {
      id: `id-${seq}`,
      organization_id: 'o',
      seq,
      at: new Date(0),
      actor_type: 'SYSTEM',
      actor_id: null,
      session_family_id: null,
      action: 'x.y',
      entity_type: 't',
      entity_id: null,
      before: null,
      after: { n: seq },
      request_id: null,
    };
    return { ...e, prev_hash: prev, hash: eventHash(e, prev) };
  };

  it('FR-AUD-02 verifies an intact chain and detects tampering', () => {
    const e1 = ev(1, null);
    const e2 = ev(2, e1.hash);
    expect(verifyEvents([e1, e2])).toEqual({ valid: true, checked: 2, brokenAtSeq: null });
    expect(verifyEvents([e1, { ...e2, after: { n: 99 } }]).valid).toBe(false);
    expect(verifyEvents([e1, { ...e2, seq: 3 }]).brokenAtSeq).toBe('3');
    expect(verifyEvents([e1, { ...e2, prev_hash: null }]).valid).toBe(false);
  });

  it('FR-AUD-02 canonical JSON sorts keys and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe('{"a":[{"d":2}],"b":1}');
    expect(canonicalJson(undefined)).toBe('null');
  });
});

describe('FR-DOC-01 multipart upload parsing', () => {
  it('FR-DOC-01 reads fields and the file, and sniffs types from bytes', () => {
    const b = 'XyZ';
    const body = Buffer.from(
      `--${b}\r\nContent-Disposition: form-data; name="typeHint"\r\n\r\nBANK_STATEMENT\r\n--${b}\r\nContent-Disposition: form-data; name="file"; filename="s.csv"\r\nContent-Type: text/csv\r\n\r\ndate,amount\r\n1,2\r\n--${b}--\r\n`,
    );
    const parsed = parseMultipart(body, boundaryOf(`multipart/form-data; boundary=${b}`));
    expect(parsed.fields.typeHint).toBe('BANK_STATEMENT');
    expect(parsed.file?.data.toString()).toBe('date,amount\r\n1,2');
    expect(sniffContentType(/** @type {Buffer} */ (parsed.file?.data), 's.csv')).toBe('text/csv');
    expect(sniffContentType(Buffer.from('%PDF-1.7'), 'x.bin')).toBe('application/pdf');
    expect(sniffContentType(Buffer.from('a,b\0'), 'x.csv')).toBeNull();
    expect(() => boundaryOf('application/json')).toThrow();
  });

  it('FR-DOC-01 stops reading past the byte limit', async () => {
    await expect(readLimited(Readable.from([Buffer.alloc(10), Buffer.alloc(10)]), 15)).rejects.toThrow(
      /20 MB/,
    );
  });
});
