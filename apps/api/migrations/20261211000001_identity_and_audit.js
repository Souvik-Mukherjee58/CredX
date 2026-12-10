// SDE-1 identity, tenancy and audit tables (07 Database architecture). Expand-only.
// created_at defaults are truncated to milliseconds so keyset cursors round-trip exactly through JavaScript Dates.
import { PERMISSION_MATRIX, ROLES } from '@credx/contracts/permissions';
import { uuidv7 } from '../src/platform/ids.js';

const APP_ROLE = process.env.APP_DB_ROLE ?? 'credx_app';

/** @param {string} t */
const updatedAtTrigger = (t) => `
  CREATE TRIGGER trg_${t}_set_updated_at BEFORE UPDATE ON ${t}
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();`;

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.raw(`
  CREATE EXTENSION IF NOT EXISTS citext;

  CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

  CREATE OR REPLACE FUNCTION forbid_update_delete() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'append-only table %: % is not allowed', TG_TABLE_NAME, TG_OP USING ERRCODE = 'P0001'; END $$;

  CREATE TABLE organizations (
    id UUID NOT NULL CONSTRAINT organizations_pkey PRIMARY KEY,
    name TEXT NOT NULL,
    legal_name TEXT,
    slug TEXT NOT NULL CONSTRAINT uq_organizations_slug UNIQUE,
    registration_identifiers JSONB NOT NULL DEFAULT '{}',
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    financial_settings_locked_at TIMESTAMPTZ,
    dek_wrapped BYTEA NOT NULL,
    dek_key_id TEXT NOT NULL,
    default_policy_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT ck_organizations_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
    CONSTRAINT ck_organizations_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT ck_organizations_status CHECK (status IN ('ACTIVE','SUSPENDED','OFFBOARDING','OFFBOARDED'))
  );
  ${updatedAtTrigger('organizations')}
  CREATE OR REPLACE FUNCTION lock_financial_settings() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.financial_settings_locked_at IS NOT NULL
       AND (NEW.currency IS DISTINCT FROM OLD.currency OR NEW.time_zone IS DISTINCT FROM OLD.time_zone) THEN
      RAISE EXCEPTION 'financial settings are locked' USING ERRCODE = 'P0002';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_organizations_lock_financial_settings BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION lock_financial_settings();

  CREATE TABLE users (
    id UUID NOT NULL CONSTRAINT users_pkey PRIMARY KEY,
    email CITEXT NOT NULL CONSTRAINT uq_users_email UNIQUE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    failed_login_count INT NOT NULL DEFAULT 0,
    first_failed_login_at TIMESTAMPTZ,
    locked_until TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ,
    password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT ck_users_status CHECK (status IN ('ACTIVE','DISABLED')),
    CONSTRAINT ck_users_failed_login_count CHECK (failed_login_count >= 0),
    CONSTRAINT ck_users_password_hash_bcrypt CHECK (password_hash ~ '^\\$2[aby]\\$[0-9]{2}\\$.{53}$')
  );
  ${updatedAtTrigger('users')}

  CREATE TABLE roles (
    id UUID NOT NULL CONSTRAINT roles_pkey PRIMARY KEY,
    organization_id UUID CONSTRAINT fk_roles_organizations REFERENCES organizations (id),
    name TEXT NOT NULL,
    is_system BOOLEAN NOT NULL DEFAULT false,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT uq_roles_organization_id_name UNIQUE NULLS NOT DISTINCT (organization_id, name),
    CONSTRAINT ck_roles_system_scope CHECK ((is_system AND organization_id IS NULL) OR (NOT is_system AND organization_id IS NOT NULL)),
    CONSTRAINT ck_roles_name_format CHECK (name ~ '^[A-Z][A-Z0-9_]{2,63}$')
  );
  ${updatedAtTrigger('roles')}

  CREATE TABLE role_permissions (
    role_id UUID NOT NULL CONSTRAINT fk_role_permissions_roles REFERENCES roles (id) ON DELETE CASCADE,
    permission TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    CONSTRAINT role_permissions_pkey PRIMARY KEY (role_id, permission),
    CONSTRAINT ck_role_permissions_format CHECK (permission ~ '^[a-z-]+:[a-z-]+$')
  );

  CREATE TABLE memberships (
    organization_id UUID NOT NULL CONSTRAINT fk_memberships_organizations REFERENCES organizations (id),
    id UUID NOT NULL CONSTRAINT memberships_pkey PRIMARY KEY,
    user_id UUID NOT NULL CONSTRAINT fk_memberships_users REFERENCES users (id),
    role_id UUID NOT NULL CONSTRAINT fk_memberships_roles REFERENCES roles (id),
    role_version INT NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    invited_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT uq_memberships_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT uq_memberships_organization_id_user_id UNIQUE (organization_id, user_id),
    CONSTRAINT fk_memberships_invited_by FOREIGN KEY (organization_id, invited_by) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_memberships_status CHECK (status IN ('ACTIVE','DEACTIVATED'))
  );
  ${updatedAtTrigger('memberships')}
  CREATE INDEX idx_memberships_user_id ON memberships (user_id);
  CREATE INDEX idx_memberships_organization_id_role_id ON memberships (organization_id, role_id) WHERE status = 'ACTIVE';
  CREATE INDEX idx_memberships_organization_id_created_at_id ON memberships (organization_id, created_at, id);

  CREATE OR REPLACE FUNCTION check_role_tenant() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM roles r WHERE r.id = NEW.role_id
                   AND (r.organization_id IS NULL OR r.organization_id = NEW.organization_id)) THEN
      RAISE EXCEPTION 'role belongs to another organization' USING ERRCODE = '23503';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER trg_memberships_role_tenant BEFORE INSERT OR UPDATE OF role_id ON memberships
  FOR EACH ROW EXECUTE FUNCTION check_role_tenant();

  CREATE TABLE refresh_tokens (
    organization_id UUID NOT NULL,
    id UUID NOT NULL CONSTRAINT refresh_tokens_pkey PRIMARY KEY,
    user_id UUID NOT NULL,
    family_id UUID NOT NULL,
    token_hash BYTEA NOT NULL CONSTRAINT uq_refresh_tokens_token_hash UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    family_expires_at TIMESTAMPTZ NOT NULL,
    replaced_by UUID,
    revoked_at TIMESTAMPTZ,
    revoked_reason TEXT,
    ip INET,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    CONSTRAINT uq_refresh_tokens_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT fk_refresh_tokens_memberships FOREIGN KEY (organization_id, user_id) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT fk_refresh_tokens_replaced_by FOREIGN KEY (organization_id, replaced_by) REFERENCES refresh_tokens (organization_id, id),
    CONSTRAINT ck_refresh_tokens_hash_length CHECK (octet_length(token_hash) = 32),
    CONSTRAINT ck_refresh_tokens_expiry CHECK (expires_at <= family_expires_at),
    CONSTRAINT ck_refresh_tokens_revoked_reason CHECK (revoked_reason IS NULL OR revoked_reason IN
      ('LOGOUT','LOGOUT_ALL','REUSE_DETECTED','USER_DEACTIVATED','ORG_SUSPENDED','PASSWORD_RESET')),
    CONSTRAINT ck_refresh_tokens_revoked_pair CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL))
  );
  CREATE INDEX idx_refresh_tokens_family_id ON refresh_tokens (family_id);
  CREATE INDEX idx_refresh_tokens_organization_id_user_id_active ON refresh_tokens (organization_id, user_id) WHERE revoked_at IS NULL;
  CREATE INDEX idx_refresh_tokens_user_id_active ON refresh_tokens (user_id) WHERE revoked_at IS NULL;

  CREATE TABLE invitations (
    organization_id UUID NOT NULL CONSTRAINT fk_invitations_organizations REFERENCES organizations (id),
    id UUID NOT NULL CONSTRAINT invitations_pkey PRIMARY KEY,
    email CITEXT NOT NULL,
    role_id UUID NOT NULL CONSTRAINT fk_invitations_roles REFERENCES roles (id),
    token_hash BYTEA NOT NULL CONSTRAINT uq_invitations_token_hash UNIQUE,
    invited_by UUID NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    accepted_user_id UUID CONSTRAINT fk_invitations_accepted_user REFERENCES users (id),
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version INT NOT NULL DEFAULT 1,
    CONSTRAINT uq_invitations_organization_id_id UNIQUE (organization_id, id),
    CONSTRAINT fk_invitations_invited_by FOREIGN KEY (organization_id, invited_by) REFERENCES memberships (organization_id, user_id),
    CONSTRAINT ck_invitations_hash_length CHECK (octet_length(token_hash) = 32),
    CONSTRAINT ck_invitations_expiry CHECK (expires_at <= created_at + interval '72 hours'),
    CONSTRAINT ck_invitations_single_outcome CHECK (NOT (accepted_at IS NOT NULL AND revoked_at IS NOT NULL))
  );
  ${updatedAtTrigger('invitations')}
  CREATE UNIQUE INDEX uq_invitations_organization_id_email_pending ON invitations (organization_id, email)
    WHERE accepted_at IS NULL AND revoked_at IS NULL;
  CREATE INDEX idx_invitations_organization_id_created_at_id ON invitations (organization_id, created_at, id);
  CREATE TRIGGER trg_invitations_role_tenant BEFORE INSERT OR UPDATE OF role_id ON invitations
  FOR EACH ROW EXECUTE FUNCTION check_role_tenant();

  CREATE TABLE audit_chain_heads (
    chain_key TEXT NOT NULL CONSTRAINT audit_chain_heads_pkey PRIMARY KEY,
    organization_id UUID CONSTRAINT uq_audit_chain_heads_organization_id UNIQUE
      CONSTRAINT fk_audit_chain_heads_organizations REFERENCES organizations (id),
    last_seq BIGINT NOT NULL DEFAULT 0,
    last_hash BYTEA,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_audit_chain_heads_key CHECK ((chain_key = 'platform') = (organization_id IS NULL))
  );
  INSERT INTO audit_chain_heads (chain_key) VALUES ('platform');

  CREATE TABLE audit_events (
    id UUID NOT NULL CONSTRAINT audit_events_pkey PRIMARY KEY,
    organization_id UUID CONSTRAINT fk_audit_events_organizations REFERENCES organizations (id),
    seq BIGINT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT date_trunc('milliseconds', now()),
    actor_type TEXT NOT NULL,
    actor_id UUID,
    session_family_id UUID,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID,
    before JSONB,
    after JSONB,
    request_id UUID,
    ip INET,
    user_agent TEXT,
    prev_hash BYTEA,
    hash BYTEA,
    CONSTRAINT ck_audit_events_actor_type CHECK (actor_type IN ('USER','SYSTEM','INTEGRATION','ANONYMOUS')),
    CONSTRAINT ck_audit_events_actor CHECK (actor_type <> 'USER' OR actor_id IS NOT NULL),
    CONSTRAINT ck_audit_events_action_format CHECK (action ~ '^[a-z_]+\\.[a-z_]+$'),
    CONSTRAINT ck_audit_events_hash_length CHECK (hash IS NULL OR octet_length(hash) = 32)
  );
  CREATE UNIQUE INDEX uq_audit_events_organization_id_seq ON audit_events (organization_id, seq) WHERE organization_id IS NOT NULL;
  CREATE UNIQUE INDEX uq_audit_events_platform_seq ON audit_events (seq) WHERE organization_id IS NULL;
  CREATE INDEX idx_audit_events_organization_id_entity ON audit_events (organization_id, entity_type, entity_id, seq);
  CREATE INDEX idx_audit_events_organization_id_at ON audit_events (organization_id, at, id);
  CREATE TRIGGER trg_audit_events_append_only BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_update_delete();
  `);

  for (const role of ROLES) {
    const id = uuidv7();
    await knex('roles').insert({ id, name: role, is_system: true });
    const perms = Object.entries(PERMISSION_MATRIX).filter(([, holders]) => holders.includes(role));
    await knex('role_permissions').insert(perms.map(([permission]) => ({ role_id: id, permission })));
  }
  await grantApp(knex);
}

/** @param {import('knex').Knex} knex */
export async function grantApp(knex) {
  const { rows } = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [APP_ROLE]);
  if (rows.length === 0) return;
  await knex.raw(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_ROLE}`);
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM ${APP_ROLE}`);
  await knex.raw(`REVOKE INSERT, UPDATE, DELETE ON roles, role_permissions FROM ${APP_ROLE}`);
  await knex
    .raw(`REVOKE ALL ON knex_migrations, knex_migrations_lock FROM ${APP_ROLE}`)
    .catch(() => undefined);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS audit_events, audit_chain_heads, invitations, refresh_tokens, memberships,
    role_permissions, roles, users, organizations CASCADE;`);
}
