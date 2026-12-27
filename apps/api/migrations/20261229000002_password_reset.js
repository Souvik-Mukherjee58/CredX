// Password reset links (expand-only, FR-IAM-10): one row per link an operator created, with the hash of its token, who
// created it and why. Like users, the table belongs to no organization. Only the owner role, which the operator's script
// uses, may create a link: the API role can look one up and mark it as used or replaced, so whoever takes over the API
// process or its credentials cannot make one.

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE TABLE password_reset_tokens (
    id UUID NOT NULL CONSTRAINT password_reset_tokens_pkey PRIMARY KEY,
    user_id UUID NOT NULL CONSTRAINT fk_password_reset_tokens_users REFERENCES users (id),
    token_hash BYTEA NOT NULL CONSTRAINT uq_password_reset_tokens_token_hash UNIQUE,
    created_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    CONSTRAINT ck_password_reset_tokens_hash_length CHECK (octet_length(token_hash) = 32),
    CONSTRAINT ck_password_reset_tokens_expiry CHECK (expires_at <= created_at + interval '30 minutes'),
    CONSTRAINT ck_password_reset_tokens_single_outcome CHECK (used_at IS NULL OR revoked_at IS NULL)
  );
  CREATE UNIQUE INDEX uq_password_reset_tokens_user_id_open ON password_reset_tokens (user_id)
    WHERE used_at IS NULL AND revoked_at IS NULL;
  REVOKE ALL ON password_reset_tokens FROM PUBLIC;
  `);
  const app = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (app.rows.length > 0)
    await knex.raw(`GRANT SELECT, UPDATE (used_at, revoked_at) ON password_reset_tokens TO ${APP_ROLE}`);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw('DROP TABLE IF EXISTS password_reset_tokens');
}
