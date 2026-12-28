// Recovery after Redis lost data also takes back events in flight: the relay had published one but not yet recorded it
// when Redis restarted, so the consumer skipped it as unpublished, and the relay then recorded a publish that was lost.
// Taking the lease away makes the relay's record find no row. It is one statement, so an event recorded while this waits
// for its row is still matched, as a published one. Same signature and caller: both releases use the new body.

const SIGNATURE =
  'credx_requeue_unprocessed_events(p_group text, p_topic text, p_types text[], p_except uuid[])';

const body = (/** @type {string} */ sent) => `
  CREATE OR REPLACE FUNCTION ${SIGNATURE} RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ DECLARE result integer; BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    UPDATE outbox_events o SET published_at = NULL, lease_owner = NULL, lease_until = NULL
      WHERE ${sent} AND o.topic = p_topic AND o.event_type = ANY (p_types)
        AND NOT o.id = ANY (p_except)
        AND NOT EXISTS (SELECT 1 FROM processed_events p WHERE p.consumer_group = p_group AND p.event_id = o.id);
    GET DIAGNOSTICS result = ROW_COUNT;
    PERFORM set_config('app.scope', '', true);
    RETURN result;
  END $fn$;`;

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(body('(o.published_at IS NOT NULL OR o.lease_owner IS NOT NULL)'));
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(body('o.published_at IS NOT NULL'));
}
