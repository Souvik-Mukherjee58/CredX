// Review round 3 (expand-only): role_permissions has no organization_id; its rows belong to a tenant through roles. It
// gets forced row-level security like every tenant table: a row is visible when its role is, so a tenant sees the system
// roles' permissions and its own custom roles', never another tenant's. The owner keeps the platform scope.
/** @param {import('knex').Knex} knex */
export async function up(knex) {
  const { rows } = await knex.raw('SELECT current_user AS owner');
  const owner = rows[0].owner;
  await knex.raw(`
  ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON role_permissions
    USING (role_id IN (SELECT r.id FROM roles r)) WITH CHECK (role_id IN (SELECT r.id FROM roles r WHERE r.organization_id IS NOT NULL));
  CREATE POLICY platform_access ON role_permissions TO "${owner}"
    USING (current_setting('app.scope', true) = 'platform') WITH CHECK (current_setting('app.scope', true) = 'platform');
  `);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.raw(`
  DROP POLICY IF EXISTS platform_access ON role_permissions;
  DROP POLICY IF EXISTS tenant_isolation ON role_permissions;
  ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE role_permissions DISABLE ROW LEVEL SECURITY;
  `);
}
