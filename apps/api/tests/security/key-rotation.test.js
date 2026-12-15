// NFR-SEC-08 master-key rotation and blind indexes (quality run 3.3). Rotation re-wraps tenant data keys under a new
// master key without changing the keys themselves, so encrypted PII still opens and blind-index search still works.
// Blind indexes are per tenant: the same PAN gives different index bytes in two organizations. All PANs are
// SYNTHETIC (invalid holder-type letter).
import { randomBytes } from 'node:crypto';
import { createTestApp, registerOrg, bearer, seedLending } from '../helpers/harness.js';
import { createKeyRing, UnknownKeyError } from '../../src/platform/crypto.js';
import { previousKey } from '../../src/platform/stores.js';
import { rotateMasterKey } from '../../src/modules/organizations/index.js';
import { report } from '../../scripts/rotate-master-key.js';

const PAN = 'ROTXZ0000Z';
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const env = /** @type {Record<string, string>} */ (process.env);
const k1 = {
  key: Buffer.from(env.FIELD_ENCRYPTION_MASTER_KEY, 'base64').subarray(0, 32),
  keyId: env.FIELD_ENCRYPTION_MASTER_KEY_ID,
};
const blindIndexKey = Buffer.from(env.BLIND_INDEX_MASTER_KEY, 'base64');

/** @param {string} orgId */
const orgRow = (orgId) =>
  t.stores.db('organizations').where({ id: orgId }).first('dek_wrapped', 'dek_key_id');

describe('NFR-SEC-08 master-key rotation', () => {
  it('dry run changes nothing; execute re-wraps under the new key; the data keys and PII are unchanged', async () => {
    const a = await registerOrg(t.api());
    const b = await registerOrg(t.api());
    const borrower = (await seedLending(t.api(), a.token, PAN)).borrower;
    const k2 = randomBytes(32);
    const k2Id = `rotation-test-${randomBytes(4).toString('hex')}`;
    const ring = createKeyRing({ masterKey: k2, masterKeyId: k2Id, blindIndexKey, previous: k1 });
    const before = await orgRow(a.orgId);
    const dekBefore = ring.openDek(before.dek_wrapped);

    const dry = await rotateMasterKey(t.stores.db, ring, { execute: false, orgIds: [a.orgId, b.orgId] });
    expect(dry.rewrapped.map((r) => r.fromKeyId)).toEqual([k1.keyId, k1.keyId]);
    expect(report(dry)[0]).toBe(`would re-wrap (dry run) 2 tenant data key(s) to master key ${k2Id}`);
    expect((await orgRow(a.orgId)).dek_key_id).toBe(k1.keyId);

    const done = await rotateMasterKey(t.stores.db, ring, { execute: true, orgIds: [a.orgId, b.orgId] });
    expect(done.rewrapped).toHaveLength(2);
    const after = await orgRow(a.orgId);
    expect(after.dek_key_id).toBe(k2Id);
    expect(Buffer.compare(after.dek_wrapped, before.dek_wrapped)).not.toBe(0);
    expect(Buffer.compare(ring.openDek(after.dek_wrapped), dekBefore)).toBe(0);
    expect(() =>
      createKeyRing({ masterKey: k1.key, masterKeyId: k1.keyId, blindIndexKey }).openDek(after.dek_wrapped),
    ).toThrow(UnknownKeyError);

    // A process configured with the new key (and the old one as previous) still decrypts and searches.
    const rotated = await createTestApp({
      FIELD_ENCRYPTION_MASTER_KEY: k2.toString('base64'),
      FIELD_ENCRYPTION_MASTER_KEY_ID: k2Id,
      FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY: env.FIELD_ENCRYPTION_MASTER_KEY,
      FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY_ID: k1.keyId,
    });
    try {
      const got = await rotated
        .api()
        .get(`/api/v1/borrowers/${borrower.id}?unmask=true`)
        .set(bearer(a.token));
      expect([got.status, got.body.data.pan]).toEqual([200, PAN]);
      const found = await rotated
        .api()
        .post('/api/v1/borrowers/search')
        .set(bearer(a.token))
        .send({ pan: PAN });
      expect(found.body.data.map((/** @type {{ id: string }} */ x) => x.id)).toEqual([borrower.id]);
    } finally {
      await rotated.close();
    }

    const again = await rotateMasterKey(t.stores.db, ring, { execute: true, orgIds: [a.orgId, b.orgId] });
    expect(again.rewrapped).toEqual([]);
  });

  it('a run without the retiring key stops before writing, and a half-configured key pair is refused', async () => {
    const a = await registerOrg(t.api());
    const ring = createKeyRing({
      masterKey: randomBytes(32),
      masterKeyId: 'rotation-test-orphan',
      blindIndexKey,
    });
    await expect(rotateMasterKey(t.stores.db, ring, { execute: true, orgIds: [a.orgId] })).rejects.toThrow(
      `No master key with id ${k1.keyId} is configured`,
    );
    expect((await orgRow(a.orgId)).dek_key_id).toBe(k1.keyId);
    const config = /** @type {any} */ ({
      FIELD_ENCRYPTION_MASTER_KEY_ID: 'k2',
      FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY: env.FIELD_ENCRYPTION_MASTER_KEY,
    });
    expect(() => previousKey(config)).toThrow(
      'Set both FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY and its _ID, or neither',
    );
    expect(() => previousKey({ ...config, FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY_ID: 'k2' })).toThrow(
      'The previous master key id equals the current one',
    );
    expect(previousKey(/** @type {any} */ ({}))).toBeUndefined();
  });
});

describe('NFR-SEC-08 blind indexes are per tenant', () => {
  it('the same PAN has different index bytes in two organizations, and each search finds only its own borrower', async () => {
    const a = await registerOrg(t.api());
    const b = await registerOrg(t.api());
    const ba = (await seedLending(t.api(), a.token, PAN)).borrower;
    const bb = (await seedLending(t.api(), b.token, PAN)).borrower;
    const rows = await t.stores.db('borrowers').whereIn('id', [ba.id, bb.id]).select('id', 'pan_bidx');
    const index = Object.fromEntries(rows.map((r) => [r.id, r.pan_bidx]));
    expect(Buffer.compare(index[ba.id], index[bb.id])).not.toBe(0);
    for (const [o, own] of [
      [a, ba],
      [b, bb],
    ]) {
      const res = await t.api().post('/api/v1/borrowers/search').set(bearer(o.token)).send({ pan: PAN });
      expect(res.body.data.map((/** @type {{ id: string }} */ x) => x.id)).toEqual([own.id]);
    }
  });
});
