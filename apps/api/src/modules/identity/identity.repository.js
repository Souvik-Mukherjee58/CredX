// identity repository: users (global), roles, memberships, refresh tokens, invitations.
// Membership, token and invitation queries always carry organization_id; user rows are global by design (OD-13).
import { paginate } from '../../platform/db.js';

/** @typedef {import('knex').Knex | import('knex').Knex.Transaction} Q */
/**
 * @typedef {{ id: string, email: string, full_name: string, password_hash: string, status: string,
 *   failed_login_count: number, first_failed_login_at: Date | null, locked_until: Date | null,
 *   last_login_at: Date | null, created_at: Date, version: number }} UserRow
 */
/** @typedef {{ id: string, name: string, organization_id: string | null }} RoleRow */
/**
 * @typedef {{ organization_id: string, id: string, user_id: string, role_id: string, role_version: number,
 *   status: string, invited_by: string | null, created_at: Date, updated_at: Date, version: number }} MembershipRow
 */
/** @typedef {MembershipRow & { role_name: string, org_status: string, org_name: string, org_slug: string }} MembershipView */
/** @typedef {MembershipRow & { email: string, full_name: string, role_name: string }} MemberView */
/**
 * @typedef {{ organization_id: string, id: string, user_id: string, family_id: string, expires_at: Date,
 *   family_expires_at: Date, replaced_by: string | null, revoked_at: Date | null }} RefreshTokenRow
 */
/**
 * @typedef {{ organization_id: string, id: string, email: string, role_id: string, role_name: string, invited_by: string,
 *   expires_at: Date, accepted_at: Date | null, revoked_at: Date | null, created_at: Date, version: number }} InvitationView
 */

/** @param {Q} q @param {string} email @returns {Promise<UserRow | undefined>} */
export const findUserByEmail = (q, email) => q('users').where({ email }).first();
/** Locks the global user row for a read-modify-write (lockout counter). @param {import('knex').Knex.Transaction} tx @param {string} id @returns {Promise<UserRow | undefined>} */
export const lockUser = (tx, id) => tx('users').where({ id }).forUpdate().first();
/** @param {Q} q @param {string} id @returns {Promise<UserRow | undefined>} */
export const findUserById = (q, id) => q('users').where({ id }).first();

/** @param {Q} q @param {string} name @returns {Promise<RoleRow | undefined>} */
export const findSystemRole = (q, name) => q('roles').whereNull('organization_id').where({ name }).first();

/** @param {Q} q @param {string} roleId @returns {Promise<string[]>} */
export async function rolePermissions(q, roleId) {
  /** @type {{ permission: string }[]} */
  const rows = await q('role_permissions').where({ role_id: roleId }).orderBy('permission');
  return rows.map((r) => r.permission);
}

/** Membership joined with role name and organization status. @param {Q} q @param {string} orgId @param {string} userId @returns {Promise<MembershipView | undefined>} */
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

/** Active memberships in active organizations, for login. @param {Q} q @param {string} userId @returns {Promise<{ organization_id: string, slug: string }[]>} */
export function activeMemberships(q, userId) {
  return q('memberships as m')
    .join('organizations as o', 'o.id', 'm.organization_id')
    .where({ 'm.user_id': userId, 'm.status': 'ACTIVE', 'o.status': 'ACTIVE' })
    .select('m.organization_id', 'o.slug');
}

/** @param {Q} q @param {Record<string, unknown>} row @returns {Promise<UserRow>} */
export async function insertUser(q, row) {
  const [u] = await q('users').insert(row).returning('*');
  return u;
}

/** @param {Q} q @param {Record<string, unknown>} row @returns {Promise<MembershipRow>} */
export async function insertMembership(q, row) {
  const [m] = await q('memberships').insert(row).returning('*');
  return m;
}

/** @param {Q} q @param {Record<string, unknown>} row */
export const insertRefreshToken = (q, row) => q('refresh_tokens').insert(row);

/** @param {Q} q @param {Buffer} hash @returns {Promise<RefreshTokenRow | undefined>} */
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

/** @param {Q} q @param {Buffer} hash @returns {Promise<InvitationView | undefined>} */
export const findInvitationForUpdate = (q, hash) =>
  q('invitations as i')
    .join('roles as r', 'r.id', 'i.role_id')
    .where({ 'i.token_hash': hash })
    .forUpdate('i')
    .first('i.*', 'r.name as role_name');

/** @param {Q} q @param {string} orgId @param {string} email @returns {Promise<InvitationView | undefined>} */
export const pendingInvitation = (q, orgId, email) =>
  q('invitations as i')
    .join('roles as r', 'r.id', 'i.role_id')
    .where({ 'i.organization_id': orgId, 'i.email': email })
    .whereNull('i.accepted_at')
    .whereNull('i.revoked_at')
    .forUpdate('i')
    .first('i.*', 'r.name as role_name');

/** Member with email, name and role, locked for a change. @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} userId @returns {Promise<MemberView | undefined>} */
export function lockMember(tx, orgId, userId) {
  return tx('memberships as m')
    .join('users as u', 'u.id', 'm.user_id')
    .join('roles as r', 'r.id', 'm.role_id')
    .where({ 'm.organization_id': orgId, 'm.user_id': userId })
    .forUpdate('m')
    .first('m.*', 'u.email', 'u.full_name', 'r.name as role_name');
}

/** Active members holding a role, locked (last-owner rule). @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} roleId @returns {Promise<{ id: string }[]>} */
export const lockActiveWithRole = (tx, orgId, roleId) =>
  tx('memberships')
    .where({ organization_id: orgId, role_id: roleId, status: 'ACTIVE' })
    .forUpdate()
    .select('id');

/** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} membershipId @param {Record<string, unknown>} changes */
export async function updateMembership(tx, orgId, membershipId, changes) {
  await tx('memberships').where({ organization_id: orgId, id: membershipId }).update(changes);
}

/** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {import('../../platform/db.js').PageRequest} page */
export function listMembers(tx, orgId, page) {
  const q = tx('memberships')
    .join('users as u', 'u.id', 'memberships.user_id')
    .join('roles as r', 'r.id', 'memberships.role_id')
    .where('memberships.organization_id', orgId)
    .select('memberships.*', 'u.email', 'u.full_name', 'r.name as role_name');
  return paginate(q, page, { table: 'memberships', timeOf: (/** @type {MemberView} */ r) => r.created_at });
}

/** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {Record<string, unknown>} row @returns {Promise<InvitationView>} */
export async function insertInvitation(tx, orgId, row) {
  const [inv] = await tx('invitations')
    .insert({ ...row, organization_id: orgId })
    .returning('*');
  return inv;
}

/** @param {Q} q @param {string} orgId @param {string} invitationId @param {Record<string, unknown>} changes */
export async function updateInvitation(q, orgId, invitationId, changes) {
  await q('invitations').where({ organization_id: orgId, id: invitationId }).update(changes);
}

/** @param {Q} q @param {string} orgId @param {string} tokenId @param {string} replacedBy */
export async function markReplaced(q, orgId, tokenId, replacedBy) {
  await q('refresh_tokens')
    .where({ organization_id: orgId, id: tokenId })
    .update({ replaced_by: replacedBy });
}

/** Revokes the presented token if it is the caller's (logout). @param {Q} q @param {{ orgId: string, userId: string }} auth @param {Buffer} hash */
export async function revokePresented(q, auth, hash) {
  await q('refresh_tokens')
    .where({ organization_id: auth.orgId, user_id: auth.userId, token_hash: hash })
    .whereNull('revoked_at')
    .update({ revoked_at: q.fn.now(), revoked_reason: 'LOGOUT' });
}

/** @param {Q} q @param {string} userId @param {Record<string, unknown>} changes */
export async function updateUser(q, userId, changes) {
  await q('users').where({ id: userId }).update(changes);
}
