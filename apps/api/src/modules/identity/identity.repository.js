// identity repository: users (global), roles, memberships, refresh tokens, invitations.
// Membership, token and invitation queries always carry organization_id; user rows are global by design (OD-13).

/** @typedef {import('knex').Knex | import('knex').Knex.Transaction} Q */

/** @param {Q} q @param {string} email */
export const findUserByEmail = (q, email) => q('users').where({ email }).first();
/** @param {Q} q @param {string} id */
export const findUserById = (q, id) => q('users').where({ id }).first();

/** @param {Q} q @param {string} name */
export const findSystemRole = (q, name) => q('roles').whereNull('organization_id').where({ name }).first();

/** @param {Q} q @param {string} roleId @returns {Promise<string[]>} */
export async function rolePermissions(q, roleId) {
  const rows = await q('role_permissions').where({ role_id: roleId }).orderBy('permission');
  return rows.map((r) => r.permission);
}

/** Membership joined with role name and organization status. @param {Q} q @param {string} orgId @param {string} userId */
export function findMembership(q, orgId, userId) {
  return q('memberships as m')
    .join('roles as r', 'r.id', 'm.role_id')
    .join('organizations as o', 'o.id', 'm.organization_id')
    .where({ 'm.organization_id': orgId, 'm.user_id': userId })
    .first(
      'm.*',
      'r.name as role_name',
      'o.status as org_status',
      'o.name as org_name',
      'o.slug as org_slug',
    );
}

/** Active memberships in active organizations, for login. @param {Q} q @param {string} userId */
export function activeMemberships(q, userId) {
  return q('memberships as m')
    .join('organizations as o', 'o.id', 'm.organization_id')
    .where({ 'm.user_id': userId, 'm.status': 'ACTIVE', 'o.status': 'ACTIVE' })
    .select('m.organization_id', 'o.slug');
}

/** @param {Q} q @param {Record<string, unknown>} row */
export async function insertUser(q, row) {
  const [u] = await q('users').insert(row).returning('*');
  return u;
}

/** @param {Q} q @param {Record<string, unknown>} row */
export async function insertMembership(q, row) {
  const [m] = await q('memberships').insert(row).returning('*');
  return m;
}

/** @param {Q} q @param {Record<string, unknown>} row */
export const insertRefreshToken = (q, row) => q('refresh_tokens').insert(row);

/** @param {Q} q @param {Buffer} hash */
export const findRefreshTokenForUpdate = (q, hash) =>
  q('refresh_tokens').where({ token_hash: hash }).forUpdate().first();

/** @param {Q} q @param {string} familyId @param {string} reason */
export const revokeFamily = (q, familyId, reason) =>
  q('refresh_tokens')
    .where({ family_id: familyId })
    .whereNull('revoked_at')
    .update({ revoked_at: q.fn.now(), revoked_reason: reason });

/** Only this organization's sessions of the member (CX-A.R07). @param {Q} q @param {string} orgId @param {string} userId @param {string} reason */
export const revokeOrgSessions = (q, orgId, userId, reason) =>
  q('refresh_tokens')
    .where({ organization_id: orgId, user_id: userId })
    .whereNull('revoked_at')
    .update({ revoked_at: q.fn.now(), revoked_reason: reason });

/** The user's own sessions in every organization (logout-all). @param {Q} q @param {string} userId @param {string} reason */
export const revokeUserSessions = (q, userId, reason) =>
  q('refresh_tokens')
    .where({ user_id: userId })
    .whereNull('revoked_at')
    .update({ revoked_at: q.fn.now(), revoked_reason: reason });

/** @param {Q} q @param {Buffer} hash */
export const findInvitationForUpdate = (q, hash) =>
  q('invitations as i')
    .join('roles as r', 'r.id', 'i.role_id')
    .where({ 'i.token_hash': hash })
    .forUpdate('i')
    .first('i.*', 'r.name as role_name');

/** @param {Q} q @param {string} orgId @param {string} email */
export const pendingInvitation = (q, orgId, email) =>
  q('invitations as i')
    .join('roles as r', 'r.id', 'i.role_id')
    .where({ 'i.organization_id': orgId, 'i.email': email })
    .whereNull('i.accepted_at')
    .whereNull('i.revoked_at')
    .forUpdate('i')
    .first('i.*', 'r.name as role_name');
