// Recovery after Redis lost data (expand-only): puts published outbox events back in the relay's queue when a consumer
// group never processed them. The events of every tenant are read, so it is a reviewed SECURITY DEFINER platform
// function like credx_outbox_claim: it opens app.scope for its one statement, closes it before returning, and returns a
// count only. The worker role executes it; the previous version does not call it.

const WORKER_ROLE = process.env.WORKER_DB_ROLE ?? 'credx_worker';
const SIGNATURE =
  'credx_requeue_unprocessed_events(p_group text, p_topic text, p_types text[], p_except uuid[])';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE FUNCTION ${SIGNATURE} RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ DECLARE result integer; BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    UPDATE outbox_events o SET published_at = NULL, lease_owner = NULL, lease_until = NULL
      WHERE o.published_at IS NOT NULL AND o.topic = p_topic AND o.event_type = ANY (p_types)
        AND NOT o.id = ANY (p_except)
        AND NOT EXISTS (SELECT 1 FROM processed_events p WHERE p.consumer_group = p_group AND p.event_id = o.id);
    GET DIAGNOSTICS result = ROW_COUNT;
    PERFORM set_config('app.scope', '', true);
    RETURN result;
  END $fn$;
  REVOKE ALL ON FUNCTION ${SIGNATURE} FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION ${SIGNATURE} TO ${WORKER_ROLE};
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`DROP FUNCTION IF EXISTS ${SIGNATURE}`);
}
