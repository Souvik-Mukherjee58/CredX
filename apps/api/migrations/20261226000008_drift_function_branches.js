// Task 8 (expand-only): credx_recent_score_bins as two plain queries, one per branch. Its single WHERE with an OR of the
// shadow and served branches could use neither index of migration 20261226000007 in a generic plan (276 ms per
// /metrics scrape on 2M scores, against about 2 ms for each branch on its own). Same signature, same result. The
// shadow branch limits before it builds each row's bins array.

const BODY = (/** @type {string} */ active, /** @type {string} */ shadow) => `
  CREATE OR REPLACE FUNCTION credx_recent_score_bins(p_version text, p_shadow boolean, p_limit integer)
  RETURNS SETOF integer[] LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ BEGIN
    PERFORM set_config('app.scope', 'platform', true);
    IF p_shadow THEN RETURN QUERY ${shadow};
    ELSE RETURN QUERY ${active};
    END IF;
    PERFORM set_config('app.scope', '', true);
  END $fn$;`;

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(
    BODY(
      `SELECT c.bins FROM credit_scores c WHERE c.model_version = p_version ORDER BY c.created_at DESC LIMIT p_limit`,
      // The newest p_limit rows first, then their arrays (built per matching row they hid the index); the plain
      // shadow_version column is an index condition under row-level security, ->> is not.
      `SELECT ARRAY(SELECT jsonb_array_elements_text(s.b)::int) FROM (
         SELECT c.shadow->'bins' AS b, c.created_at FROM credit_scores c
         WHERE c.shadow_version = p_version ORDER BY c.created_at DESC LIMIT p_limit) s
       ORDER BY s.created_at DESC`,
    ),
  );
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  // The earlier single-query body is migration 20261226000002's; rolling back past it drops the function anyway.
  await knex.raw('SELECT 1');
}
