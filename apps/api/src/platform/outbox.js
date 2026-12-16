// Transactional outbox (10 Event architecture "Transactional outbox", NFR-FIN-07, ADR-0008).
// - enqueue(): the owning service writes the event in the SAME transaction as the state change and its audit event.
// - Relay: claims a batch with a lease (lease_owner, lease_until) through FOR UPDATE SKIP LOCKED, publishes in
//   order, marks published_at only after the sink acknowledges. A relay that dies mid-lease leaves rows whose
//   lease expires; another relay then publishes them again: at-least-once delivery.
// - Consumers deduplicate on event id in processed_events (consume()), so each side effect happens exactly once.
// - A publish error schedules a retry with exponential backoff; after MAX_ATTEMPTS the row moves to
//   outbox_dead_letters, which the tenant-scoped replay command can put back (dry run by default).
import { uuidv7 } from './ids.js';
import { currentContext } from './context.js';

export const MAX_ATTEMPTS = 8;
export const BASE_BACKOFF_MS = 1000;
export const MAX_BACKOFF_MS = 5 * 60 * 1000;
/** PostgreSQL advisory-lock key that serializes relay claims (any fixed 64-bit number unique to this use). */
export const CLAIM_LOCK = 7_262_019_001;

/** @typedef {import('knex').Knex} Knex */
/** @typedef {import('knex').Knex.Transaction} Tx */
/**
 * @typedef {{ id: string, organization_id: string, aggregate_type: string, aggregate_id: string, event_type: string,
 *   schema_version: number, topic: string, payload: unknown, correlation_id: string | null, causation_id: string | null,
 *   created_at: Date, publish_attempts: number }} OutboxRow
 */
/** @typedef {{ eventId: string, eventType: string, schemaVersion: number, occurredAt: string, organizationId: string, aggregateType: string, aggregateId: string, correlationId: string | null, causationId: string | null, producer: string, payload: unknown }} Envelope */
/** @typedef {{ publish: (topic: string, key: string, envelope: Envelope) => Promise<void> }} Sink */

/**
 * Writes one domain event inside the caller's transaction.
 * @param {Tx} tx @param {string} orgId
 * @param {{ aggregateType: string, aggregateId: string, eventType: string, topic: string, payload: Record<string, unknown>, schemaVersion?: number }} e
 */
export async function enqueue(tx, orgId, e) {
  await tx('outbox_events').insert({
    id: uuidv7(),
    organization_id: orgId,
    aggregate_type: e.aggregateType,
    aggregate_id: e.aggregateId,
    event_type: e.eventType,
    schema_version: e.schemaVersion ?? 1,
    topic: e.topic,
    payload: JSON.stringify(e.payload),
    correlation_id: currentContext()?.requestId ?? null,
  });
}

/** @param {OutboxRow} r @returns {Envelope} */
export const envelopeOf = (r) => ({
  eventId: r.id,
  eventType: r.event_type,
  schemaVersion: r.schema_version,
  occurredAt: r.created_at.toISOString(),
  organizationId: r.organization_id,
  aggregateType: r.aggregate_type,
  aggregateId: r.aggregate_id,
  correlationId: r.correlation_id,
  causationId: r.causation_id,
  producer: 'credx-api',
  payload: r.payload,
});

/** Delay before attempt n+1 after n failures: 1 s, 2 s, 4 s ... capped at 5 minutes. @param {number} attempts */
export const backoffMs = (attempts) =>
  Math.min(BASE_BACKOFF_MS * 2 ** Math.max(attempts - 1, 0), MAX_BACKOFF_MS);

/**
 * @param {{ db: Knex, sink: Sink, owner: string, leaseMs?: number, batch?: number, now?: () => Date }} deps
 */
export function createRelay({ db, sink, owner, leaseMs = 30_000, batch = 100, now = () => new Date() }) {
  /**
   * Claims unpublished, due, unleased (or lease-expired) rows in order and leases them to this relay. Due and lease
   * checks use the later of the relay's clock and the database clock, so clock skew between the two never hides a row.
   * Per-aggregate order (10 Event architecture, G2-F-02): a row is not claimed while an earlier event of the same
   * aggregate waits for a retry, is leased by another relay, or sits in the dead letters unreplayed; a replay puts the
   * dead event back with its original time and id, so it is published first.
   * @returns {Promise<OutboxRow[]>}
   */
  async function claim() {
    const at = now();
    // Claims are serialized across relays (R2-F-04): the advisory lock is held until this transaction commits, and the
    // UPDATE's snapshot is taken after it is granted, so a second relay always sees the first relay's leases and its
    // NOT EXISTS checks block the successors. Publishing itself still runs in parallel.
    /** @type {OutboxRow[]} */
    let rows = [];
    await db.transaction(async (tx) => {
      await tx.raw('SELECT pg_advisory_xact_lock(?)', [CLAIM_LOCK]);
      const result = await tx.raw(
        `UPDATE outbox_events SET lease_owner = ?, lease_until = ?
       WHERE id IN (
         SELECT o.id FROM outbox_events o
         WHERE o.published_at IS NULL AND o.next_attempt_at <= GREATEST(?::timestamptz, now())
           AND (o.lease_until IS NULL OR o.lease_until < GREATEST(?::timestamptz, now()))
           AND NOT EXISTS (
             SELECT 1 FROM outbox_events e
             WHERE e.aggregate_type = o.aggregate_type AND e.aggregate_id = o.aggregate_id
               AND e.published_at IS NULL AND (e.created_at, e.id) < (o.created_at, o.id)
               AND (e.next_attempt_at > GREATEST(?::timestamptz, now())
                    OR e.lease_until >= GREATEST(?::timestamptz, now())))
           AND NOT EXISTS (
             SELECT 1 FROM outbox_dead_letters d
             WHERE d.aggregate_type = o.aggregate_type AND d.aggregate_id = o.aggregate_id
               AND d.replayed_at IS NULL AND (d.created_at, d.id) < (o.created_at, o.id))
         ORDER BY o.created_at, o.id LIMIT ? FOR UPDATE OF o SKIP LOCKED)
       RETURNING *`,
        [owner, new Date(at.getTime() + leaseMs), at, at, at, at, batch],
      );
      rows = result.rows;
    });
    return rows.sort(
      (/** @type {OutboxRow} */ a, /** @type {OutboxRow} */ b) =>
        a.created_at.getTime() - b.created_at.getTime() || (a.id < b.id ? -1 : 1),
    );
  }

  /** @param {OutboxRow} r */
  async function markPublished(r) {
    await db('outbox_events')
      .where({ id: r.id, lease_owner: owner })
      .update({ published_at: now(), lease_owner: null, lease_until: null });
  }

  /** @param {OutboxRow} r @param {unknown} err */
  async function markFailed(r, err) {
    const attempts = r.publish_attempts + 1;
    const message = err instanceof Error ? err.message.slice(0, 500) : 'publish failed';
    await db.transaction(async (tx) => {
      if (attempts >= MAX_ATTEMPTS) {
        await tx('outbox_dead_letters')
          .insert({
            id: r.id,
            organization_id: r.organization_id,
            aggregate_type: r.aggregate_type,
            aggregate_id: r.aggregate_id,
            event_type: r.event_type,
            schema_version: r.schema_version,
            topic: r.topic,
            payload: JSON.stringify(r.payload),
            created_at: r.created_at,
            publish_attempts: attempts,
            last_error: message,
            dead_at: now(),
            replayed_at: null,
          })
          // A replayed event that dies again updates its earlier dead-letter row.
          .onConflict('id')
          .merge();
        await tx('outbox_events').where({ id: r.id }).delete();
        return;
      }
      await tx('outbox_events')
        .where({ id: r.id, lease_owner: owner })
        .update({
          publish_attempts: attempts,
          last_error: message,
          next_attempt_at: new Date(now().getTime() + backoffMs(attempts)),
          lease_owner: null,
          lease_until: null,
        });
    });
  }

  /** Publishes one claimed batch; a failure stops later events of the same aggregate. @param {OutboxRow[]} rows */
  async function publishBatch(rows) {
    const blocked = new Set();
    let published = 0;
    for (const r of rows) {
      if (blocked.has(r.aggregate_id)) continue;
      try {
        await sink.publish(r.topic, r.aggregate_id, envelopeOf(r));
        await markPublished(r);
        published += 1;
      } catch (err) {
        blocked.add(r.aggregate_id);
        await markFailed(r, err);
      }
    }
    // Rows skipped behind a failure keep their lease until it expires; release them now.
    await db('outbox_events')
      .whereIn('aggregate_id', [...blocked])
      .whereNull('published_at')
      .where({ lease_owner: owner })
      .update({ lease_owner: null, lease_until: null });
    return published;
  }

  return {
    claim,
    publishBatch,
    /** One relay pass. @returns {Promise<number>} events published */
    tick: async () => publishBatch(await claim()),
  };
}

/**
 * Processes an event at most once per consumer group: the dedupe row and the side effect share a transaction.
 * @param {Knex} db @param {string} group @param {Envelope} event @param {(tx: Tx, event: Envelope) => Promise<void>} handler
 * @returns {Promise<boolean>} true when the side effect ran
 */
export async function consume(db, group, event, handler) {
  return db.transaction(async (tx) => {
    const inserted = await tx('processed_events')
      .insert({
        consumer_group: group,
        event_id: event.eventId,
        organization_id: event.organizationId,
        topic: event.eventType,
      })
      .onConflict(['consumer_group', 'event_id'])
      .ignore()
      .returning('event_id');
    if (inserted.length === 0) return false;
    await handler(tx, event);
    return true;
  });
}

/**
 * Puts one organization's dead-lettered events back into the outbox. Dry run unless `execute` is true.
 * @param {Knex} db @param {string} orgId @param {{ execute: boolean }} opts
 * @returns {Promise<{ ids: string[] }>}
 */
export async function replayDeadLetters(db, orgId, { execute }) {
  return db.transaction(async (tx) => {
    const rows = await tx('outbox_dead_letters')
      .where({ organization_id: orgId })
      .whereNull('replayed_at')
      .orderBy('created_at')
      .forUpdate();
    const ids = rows.map((r) => String(r.id));
    if (!execute || rows.length === 0) return { ids };
    await tx('outbox_events').insert(
      rows.map((r) => ({
        id: r.id,
        organization_id: r.organization_id,
        aggregate_type: r.aggregate_type,
        aggregate_id: r.aggregate_id,
        event_type: r.event_type,
        schema_version: r.schema_version,
        topic: r.topic,
        payload: JSON.stringify(r.payload),
        created_at: r.created_at,
      })),
    );
    await tx('outbox_dead_letters').whereIn('id', ids).update({ replayed_at: tx.fn.now() });
    return { ids };
  });
}
