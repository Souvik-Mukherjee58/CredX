// Data lifecycle (SDE-3 hardening, task 6): old published outbox rows and expired idempotency keys are deleted in small
// batches; streams are trimmed without ever removing an entry a consumer group has not acknowledged; GridFS files with no
// document row are swept after a safe age; a document's SHA-256 is verified whenever its bytes are read. Every job is
// safe to run twice at once and on several workers.
import { randomUUID } from 'node:crypto';
import { createTestApp, registerOrg, bearer, seedLending, unique } from '../helpers/harness.js';
import {
  purgePublishedOutbox,
  purgeExpiredIdempotency,
  trimStream,
  OUTBOX_RETENTION_MS,
} from '../../src/platform/retention.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let a;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let b;
/** @type {import('ioredis').Redis} */
let redis;

beforeAll(async () => {
  t = await createTestApp();
  a = await registerOrg(t.api());
  b = await registerOrg(t.api());
  redis = t.stores.redis.duplicate();
});
afterAll(async () => {
  redis.disconnect();
  await t.close();
});

const DAY = 24 * 3600 * 1000;

/** Outbox rows of one tenant, tagged so this test only counts its own. @param {string} orgId @param {string} tag */
function outboxRows(orgId, tag, { n, publishedAt }) {
  return Array.from({ length: n }, () => ({
    id: randomUUID(),
    organization_id: orgId,
    aggregate_type: 'test',
    aggregate_id: randomUUID(),
    event_type: `test.${tag}`,
    topic: 'test.topic',
    payload: JSON.stringify({}),
    published_at: publishedAt,
  }));
}

describe('task 6: outbox and idempotency purges', () => {
  it('deletes published outbox rows older than the retention in batches, across tenants, never unpublished or recent ones', async () => {
    const tag = unique();
    const old = new Date(Date.now() - OUTBOX_RETENTION_MS - DAY);
    await t
      .admin('outbox_events')
      .insert([
        ...outboxRows(a.orgId, tag, { n: 23, publishedAt: old }),
        ...outboxRows(b.orgId, tag, { n: 12, publishedAt: old }),
        ...outboxRows(a.orgId, tag, { n: 4, publishedAt: new Date() }),
        ...outboxRows(b.orgId, tag, { n: 3, publishedAt: null }),
      ]);
    // Two runs at once, as two workers would: every old row is deleted exactly once, no run fails.
    const runs = await Promise.all([
      purgePublishedOutbox(t.stores.db, { now: new Date(), batch: 5 }),
      purgePublishedOutbox(t.stores.db, { now: new Date(), batch: 5 }),
    ]);
    expect(runs.every((r) => r.batches.every((n) => n <= 5))).toBe(true);
    const left = await t.admin('outbox_events').where({ event_type: `test.${tag}` });
    expect(left.length).toBe(7);
    expect(left.every((r) => r.published_at === null || r.published_at > old)).toBe(true);
    expect(await purgePublishedOutbox(t.stores.db, { now: new Date(), batch: 5 })).toMatchObject({
      deleted: 0,
    });
  });

  it('deletes expired idempotency keys in batches and keeps live ones', async () => {
    const tag = unique();
    const row = (/** @type {string} */ orgId, /** @type {Date} */ expires, /** @type {number} */ i) => ({
      organization_id: orgId,
      key: `life-${tag}-${i}`,
      request_hash: Buffer.alloc(32),
      response_status: 200,
      response_body: null,
      created_at: new Date(expires.getTime() - 1000),
      expires_at: expires,
    });
    const past = new Date(Date.now() - 1000);
    const future = new Date(Date.now() + DAY);
    await t
      .admin('idempotency_keys')
      .insert([
        ...Array.from({ length: 9 }, (_v, i) => row(a.orgId, past, i)),
        ...Array.from({ length: 4 }, (_v, i) => row(b.orgId, past, 100 + i)),
        ...Array.from({ length: 3 }, (_v, i) => row(a.orgId, future, 200 + i)),
      ]);
    const runs = await Promise.all([
      purgeExpiredIdempotency(t.stores.db, { now: new Date(), batch: 4 }),
      purgeExpiredIdempotency(t.stores.db, { now: new Date(), batch: 4 }),
    ]);
    expect(runs.every((r) => r.batches.every((n) => n <= 4))).toBe(true);
    const left = await t.admin('idempotency_keys').where('key', 'like', `life-${tag}-%`);
    expect(left.map((r) => r.key).sort()).toEqual([`life-${tag}-200`, `life-${tag}-201`, `life-${tag}-202`]);
  });
});

describe('task 6: stream trimming', () => {
  /** Appends `n` entries. @param {string} stream @param {number} n */
  const fill = async (stream, n) => {
    const ids = [];
    for (let i = 0; i < n; i += 1) ids.push(await redis.xadd(stream, '*', 'n', String(i)));
    return /** @type {string[]} */ (ids);
  };
  /** Reads `n` entries for a group; acks the first `ack` of them. @param {string} stream @param {string} group */
  const take = async (stream, group, n, ack) => {
    const read = /** @type {any} */ (
      await redis.xreadgroup('GROUP', group, 'c', 'COUNT', n, 'STREAMS', stream, '>')
    );
    const ids = read[0][1].map((/** @type {[string]} */ e) => e[0]);
    for (const id of ids.slice(0, ack)) await redis.xack(stream, group, id);
    return ids;
  };

  it('removes only entries every group has acknowledged: pending and undelivered entries stay', async () => {
    const stream = `trim-${unique()}`;
    const ids = await fill(stream, 10);
    await redis.xgroup('CREATE', stream, 'fast', '0');
    await redis.xgroup('CREATE', stream, 'slow', '0');
    await take(stream, 'fast', 8, 8); // fast: 8 delivered and acked, 2 never delivered
    await take(stream, 'slow', 6, 3); // slow: 3 acked, entries 4 to 6 pending, 4 never delivered
    const removed = await trimStream(redis, stream, { now: new Date(Date.now() + DAY), minAgeMs: 0 });
    expect(removed).toBe(3);
    const left = (await redis.xrange(stream, '-', '+')).map(([id]) => id);
    expect(left).toEqual(ids.slice(3));
    // Running again changes nothing (safe to run twice and on several workers).
    expect(await trimStream(redis, stream, { now: new Date(Date.now() + DAY), minAgeMs: 0 })).toBe(0);
  });

  it('keeps entries younger than the minimum age, and never trims a stream with no consumer group', async () => {
    const stream = `trim-${unique()}`;
    await fill(stream, 5);
    expect(await trimStream(redis, stream, { now: new Date(), minAgeMs: DAY })).toBe(0);
    await redis.xgroup('CREATE', stream, 'g', '0');
    await take(stream, 'g', 5, 5);
    expect(await trimStream(redis, stream, { now: new Date(), minAgeMs: DAY })).toBe(0);
    const lonely = `trim-${unique()}`;
    await fill(lonely, 3);
    expect(await trimStream(redis, lonely, { now: new Date(Date.now() + DAY), minAgeMs: 0 })).toBe(0);
    expect(await redis.xlen(lonely)).toBe(3);
  });
});

describe('task 6: documents', () => {
  /** @type {string} */
  let borrowerId;
  beforeAll(async () => {
    borrowerId = (await seedLending(t.api(), a.token, 'LIFEA1234F')).borrower.id;
  });

  const pdf = () =>
    Buffer.from(`%PDF-1.4\n% lifecycle ${unique()}\n1 0 obj << /Type /Page >> endobj\n%%EOF\n`);
  const upload = (/** @type {Buffer} */ data) =>
    t
      .api()
      .post(`/api/v1/borrowers/${borrowerId}/documents`)
      .set(bearer(a.token))
      .attach('file', data, 'statement.pdf');

  it('a document whose stored bytes no longer match its SHA-256 is never served', async () => {
    const data = pdf();
    const doc = (await upload(data)).body.data;
    const ok = await t.api().get(`/api/v1/documents/${doc.id}/content`).set(bearer(a.token)).buffer(true);
    expect([ok.status, Buffer.compare(ok.body, data)]).toEqual([200, 0]);
    const row = await t.admin('documents').where({ id: doc.id }).first();
    const { ObjectId } = await import('mongodb');
    // Flip one byte, keeping the chunk's length: GridFS reads it fine; only the SHA-256 tells.
    const chunks = t.stores.mongo.collection('documents.chunks');
    const chunk = await chunks.findOne({ files_id: new ObjectId(row.storage_ref), n: 0 });
    const bytes = Buffer.from(/** @type {any} */ (chunk).data.buffer);
    bytes[bytes.length - 2] ^= 0x01;
    await chunks.updateOne({ _id: /** @type {any} */ (chunk)._id }, { $set: { data: bytes } });
    const bad = await t.api().get(`/api/v1/documents/${doc.id}/content`).set(bearer(a.token));
    expect([bad.status, bad.body.error?.code]).toEqual([500, 'INTERNAL_ERROR']);
    expect(bad.headers['content-type']).toMatch(/json/);
    expect(t.logs.some((l) => l.includes('document failed its integrity check'))).toBe(true);
  });

  it('sweeps GridFS files with no document row once they are old enough; kept files and young orphans stay', async () => {
    const kept = (await upload(pdf())).body.data;
    const keptRow = await t.admin('documents').where({ id: kept.id }).first();
    const { GridFSBucket, ObjectId } = await import('mongodb');
    const bucket = new GridFSBucket(t.stores.mongo, { bucketName: 'documents' });
    const put = (/** @type {Record<string, string>} */ metadata) =>
      new Promise((resolve, reject) => {
        const up = bucket.openUploadStream('orphan', { metadata });
        up.on('error', reject).on('finish', () => resolve(up.id));
        up.end(Buffer.from('orphan bytes'));
      });
    const oldOrphan = await put({ organizationId: a.orgId, documentId: randomUUID(), sha256: 'x' });
    const noMeta = await put({});
    const youngOrphan = await put({ organizationId: a.orgId, documentId: randomUUID(), sha256: 'x' });
    const longAgo = new Date(Date.now() - 3 * DAY);
    await t.stores.mongo
      .collection('documents.files')
      .updateMany(
        { _id: { $in: [oldOrphan, noMeta, new ObjectId(keptRow.storage_ref)] } },
        { $set: { uploadDate: longAgo } },
      );
    const documents = t.modules.services.documents;
    /** One full pass in calls of 2 batches of 5 files, resuming where the last call stopped, as a worker does. */
    const fullPass = async () => {
      /** @type {any} */
      let after = null;
      let deleted = 0;
      do {
        const r = await documents.sweepOrphans({
          now: new Date(),
          minAgeMs: DAY,
          batch: 5,
          maxBatches: 2,
          after,
        });
        deleted += r.deleted;
        after = r.after;
      } while (after);
      return deleted;
    };
    // Two workers at once: each file is deleted once, and neither fails on a file the other removed.
    const deleted = await Promise.all([fullPass(), fullPass()]);
    expect(deleted[0] + deleted[1]).toBeGreaterThanOrEqual(2);
    const ids = (
      await t.stores.mongo.collection('documents.files').find({}).project({ _id: 1 }).toArray()
    ).map((f) => f._id.toHexString());
    expect(ids).not.toContain(String(oldOrphan));
    expect(ids).not.toContain(String(noMeta));
    expect(ids).toContain(String(youngOrphan));
    expect(ids).toContain(keptRow.storage_ref);
    expect((await t.api().get(`/api/v1/documents/${kept.id}/content`).set(bearer(a.token))).status).toBe(200);
  });
});
