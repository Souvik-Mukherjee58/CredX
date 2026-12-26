// SDE-3 hardening, task 3 (expand-only): multi-tenancy layer 3, row-level security (07 "Row Level Security plan").
// - app_current_org() reads app.org_id, which inTenantTx and inOrgTx set per transaction; unset or empty is NULL, so a
//   query outside a tenant sees and changes no tenant row.
// - Every tenant table gets RLS ENABLED and FORCED with policy tenant_isolation for every role. Audit chain rows with no
//   organization (the platform chain) are visible only when no tenant is set; system roles are readable by all.
// - Platform-wide work (login lookups, outbox relay, metrics, drift, key rotation, audit verification) goes through the
//   SECURITY DEFINER functions below, owned by the migration role. Each sets app.scope = 'platform' for its own
//   statements only, which policy platform_access admits for the owner role only. The application role can execute these functions and
//   nothing else with that reach; it owns nothing and has no BYPASSRLS.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';

/** Tables whose rows belong to one tenant through organization_id NOT NULL. */
const TENANT = [
  'memberships',
  'refresh_tokens',
  'invitations',
  'borrowers',
  'loan_products',
  'loan_applications',
  'application_state_history',
  'documents',
  'idempotency_keys',
  'outbox_events',
  'outbox_dead_letters',
  'processed_events',
  'credit_scores',
];

/** Policy expression per table. @type {Record<string, string>} */
const POLICIES = {
  organizations: 'id = app_current_org()',
  roles: 'organization_id IS NULL OR organization_id = app_current_org()',
  audit_chain_heads: 'organization_id IS NOT DISTINCT FROM app_current_org()',
  audit_events: 'organization_id IS NOT DISTINCT FROM app_current_org()',
  ...Object.fromEntries(TENANT.map((t) => [t, 'organization_id = app_current_org()'])),
};
/** Rows the application role may write: never a system role (it has no INSERT on roles anyway). @type {Record<string, string>} */
const CHECKS = { ...POLICIES, roles: 'organization_id = app_current_org()' };

// Each platform function opens the scope for its own statements only: app.scope is set (transaction-local) on entry and
// cleared before it returns. A non-superuser cannot put a custom setting in a function's SET clause.
const OPEN = "PERFORM set_config('app.scope', 'platform', true);";
const CLOSE = "PERFORM set_config('app.scope', '', true);";

/** @param {string} name @param {string} signature @param {string} returns @param {string} body */
const definer = (name, signature, returns, body) => `
  CREATE FUNCTION ${name}(${signature}) RETURNS ${returns}
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
  AS $fn$ ${body} $fn$;
  REVOKE ALL ON FUNCTION ${name}(${signature}) FROM PUBLIC;`;

/**
 * A function returning rows: `query` runs inside the platform scope, after `before` when one is given.
 * @param {string} name @param {string} sig @param {string} ret @param {string | { before: string, query: string }} body
 */
const rows = (name, sig, ret, body) => {
  const { before, query } = typeof body === 'string' ? { before: '', query: body } : body;
  return definer(name, sig, ret, `BEGIN ${OPEN} ${before} RETURN QUERY ${query}; ${CLOSE} END`);
};

/** A function returning one value: `select` must end with INTO result. */
const one = (
  /** @type {string} */ name,
  /** @type {string} */ sig,
  /** @type {string} */ type,
  /** @type {string} */ select,
) => definer(name, sig, type, `DECLARE result ${type}; BEGIN ${OPEN} ${select}; ${CLOSE} RETURN result; END`);

/** The reviewed platform functions: each is the one query its caller needs, nothing more. */
const FUNCTIONS = [
  // Login: the active tenants of a verified user.
  rows(
    'credx_login_memberships',
    'p_user uuid',
    'TABLE (organization_id uuid, slug text)',
    `SELECT m.organization_id, o.slug FROM memberships m JOIN organizations o ON o.id = m.organization_id
     WHERE m.user_id = p_user AND m.status = 'ACTIVE' AND o.status = 'ACTIVE' ORDER BY o.slug`,
  ),
  // Refresh and invitation acceptance present only a token hash: the tenant to continue in.
  one(
    'credx_refresh_token_tenant',
    'p_hash bytea',
    'uuid',
    'SELECT t.organization_id INTO result FROM refresh_tokens t WHERE t.token_hash = p_hash',
  ),
  one(
    'credx_invitation_tenant',
    'p_hash bytea',
    'uuid',
    'SELECT i.organization_id INTO result FROM invitations i WHERE i.token_hash = p_hash',
  ),
  // Logout-all: the user's own live sessions in every tenant.
  one(
    'credx_revoke_user_sessions',
    'p_user uuid, p_reason text',
    'integer',
    `WITH r AS (UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = p_reason
       WHERE user_id = p_user AND revoked_at IS NULL RETURNING 1) SELECT count(*)::int INTO result FROM r`,
  ),
  // Outbox relay claim (10 Event architecture; R2-F-04): the same query as before, serialized by the advisory lock.
  rows(
    'credx_outbox_claim',
    'p_owner text, p_lease_until timestamptz, p_at timestamptz, p_batch integer',
    'SETOF outbox_events',
    {
      before: 'PERFORM pg_advisory_xact_lock(7262019001);',
      query: `WITH claimed AS (
       UPDATE outbox_events SET lease_owner = p_owner, lease_until = p_lease_until
       WHERE id IN (
         SELECT o.id FROM outbox_events o
         WHERE o.published_at IS NULL AND o.next_attempt_at <= GREATEST(p_at, now())
           AND (o.lease_until IS NULL OR o.lease_until < GREATEST(p_at, now()))
           AND NOT EXISTS (
             SELECT 1 FROM outbox_events e
             WHERE e.aggregate_type = o.aggregate_type AND e.aggregate_id = o.aggregate_id
               AND e.published_at IS NULL AND (e.created_at, e.id) < (o.created_at, o.id)
               AND (e.next_attempt_at > GREATEST(p_at, now()) OR e.lease_until >= GREATEST(p_at, now())))
           AND NOT EXISTS (
             SELECT 1 FROM outbox_dead_letters d
             WHERE d.aggregate_type = o.aggregate_type AND d.aggregate_id = o.aggregate_id
               AND d.replayed_at IS NULL AND (d.created_at, d.id) < (o.created_at, o.id))
         ORDER BY o.created_at, o.id LIMIT p_batch FOR UPDATE OF o SKIP LOCKED)
       RETURNING *)
     SELECT * FROM claimed`,
    },
  ),
  // Metrics: outbox depth and the oldest unpublished event, as numbers only.
  rows(
    'credx_outbox_stats',
    '',
    'TABLE (pending bigint, oldest timestamptz)',
    'SELECT count(*), min(o.created_at) FROM outbox_events o WHERE o.published_at IS NULL',
  ),
  // Metrics: bins of the most recent scores of one model version over every tenant (aggregate drift gauge).
  rows(
    'credx_recent_score_bins',
    'p_version text, p_shadow boolean, p_limit integer',
    'SETOF integer[]',
    `SELECT s.b FROM (
       SELECT CASE WHEN p_shadow THEN ARRAY(SELECT jsonb_array_elements_text(c.shadow->'bins')::int) ELSE c.bins END AS b,
              c.created_at
       FROM credit_scores c
       WHERE (p_shadow AND c.shadow->>'version' = p_version) OR (NOT p_shadow AND c.model_version = p_version)
       ORDER BY c.created_at DESC LIMIT p_limit) s`,
  ),
  // Master-key rotation: tenants whose data key is wrapped with another master key (ids and key ids only).
  rows(
    'credx_orgs_with_other_key',
    'p_key_id text',
    'TABLE (id uuid, dek_key_id text)',
    'SELECT o.id, o.dek_key_id FROM organizations o WHERE o.dek_key_id <> p_key_id ORDER BY o.id',
  ),
  // Audit verification: every tenant id, to verify each chain inside its own tenant.
  rows('credx_organization_ids', '', 'SETOF uuid', 'SELECT o.id FROM organizations o ORDER BY o.id'),
];

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  const { rows } = await knex.raw('SELECT current_user AS owner');
  const owner = rows[0].owner;
  await knex.raw(`
  CREATE FUNCTION app_current_org() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(current_setting('app.org_id', true), '')::uuid $$;
  ${Object.entries(POLICIES)
    .map(
      ([table, expr]) => `
  ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON ${table} USING (${expr}) WITH CHECK (${CHECKS[table]});
  CREATE POLICY platform_access ON ${table} TO "${owner}"
    USING (current_setting('app.scope', true) = 'platform') WITH CHECK (current_setting('app.scope', true) = 'platform');`,
    )
    .join('\n')}
  ${FUNCTIONS.join('\n')}
  `);
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length === 0) return;
  const names = FUNCTIONS.map((f) => /CREATE FUNCTION (\w+\([^)]*\))/.exec(f)?.[1]).filter(Boolean);
  await knex.raw(`GRANT EXECUTE ON FUNCTION ${names.join(', ')} TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  for (const f of FUNCTIONS) {
    const sig = /CREATE FUNCTION (\w+\([^)]*\))/.exec(f)?.[1];
    await knex.raw(`DROP FUNCTION IF EXISTS ${sig}`);
  }
  for (const table of Object.keys(POLICIES))
    await knex.raw(`
    DROP POLICY IF EXISTS platform_access ON ${table};
    DROP POLICY IF EXISTS tenant_isolation ON ${table};
    ALTER TABLE ${table} NO FORCE ROW LEVEL SECURITY;
    ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY;`);
  await knex.raw('DROP FUNCTION IF EXISTS app_current_org()');
}
