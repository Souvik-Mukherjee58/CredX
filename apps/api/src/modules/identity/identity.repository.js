// identity repository: users (global), roles, memberships, refresh tokens, invitations.
// Membership, token and invitation queries always carry organization_id; user rows are global by design (OD-13).
// Row-level security hides every other tenant's rows; the few lookups that start without a tenant (login, a token
// hash, logout-all) call the reviewed platform functions of migration 20261226000002.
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
 *   family_expires_at: Date, replaced_by: string | null, replaced_at: Date | null, grace_reissues: number,
 *   revoked_at: Date | null, ip: string | null, user_agent: string | null }} RefreshTokenRow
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

/**
 * The access check of a request in one round trip (platform function credx_session_access, task 8): the membership of
 * the token's (organization, user), its role and permissions, and the organization's status.
 * @param {Q} q @param {string} orgId @param {string} userId
 * @returns {Promise<{ status: string, role_version: number, role_name: string, org_status: string, permissions: string[] } | undefined>}
 */
export async function sessionAccess(q, orgId, userId) {
  const { rows } = await q.raw(
    'SELECT status, role_version, role_name, org_status, permissions FROM credx_session_access(?, ?)',
    [orgId, userId],
  );
  return rows[0];
}

/** Active memberships in active organizations, for login (platform function). @param {Q} q @param {string} userId @returns {Promise<{ organization_id: string, slug: string }[]>} */
export async function activeMemberships(q, userId) {
  const { rows } = await q.raw('SELECT organization_id, slug FROM credx_login_memberships(?)', [userId]);
  return rows;
}

/** The tenant of a presented refresh token, or null (platform function). @param {Q} q @param {Buffer} hash @returns {Promise<string | null>} */
export async function refreshTokenTenant(q, hash) {
  const { rows } = await q.raw('SELECT credx_refresh_token_tenant(?) AS org', [hash]);
  return rows[0]?.org ?? null;
}

/** The tenant of a presented invitation token, or null (platform function). @param {Q} q @param {Buffer} hash @returns {Promise<string | null>} */
export async function invitationTenant(q, hash) {
  const { rows } = await q.raw('SELECT credx_invitation_tenant(?) AS org', [hash]);
  return rows[0]?.org ?? null;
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

/** @param {Q} q @param {string} orgId @param {Buffer} hash @returns {Promise<RefreshTokenRow | undefined>} */
export const findRefreshTokenForUpdate = (q, orgId, hash) =>
  q('refresh_tokens').where({ organization_id: orgId, token_hash: hash }).forUpdate().first();

/**
 * Serializes every change to one user's sessions (rotation, grace reissue, logout, logout-all, deactivation) until the
 * transaction ends. A revocation that runs after this lock sees every token a concurrent rotation issued, so no
 * successor can outlive it (READ COMMITTED takes a new snapshot per statement). Take it before any token row lock.
 * @param {import('knex').Knex.Transaction} tx @param {string} userId
 */
export async function lockUserSessions(tx, userId) {
  await tx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 7262019002))', [userId]);
}

/** The owner of a presented refresh token, unlocked (to take lockUserSessions first). @param {Q} q @param {string} orgId @param {Buffer} hash @returns {Promise<{ user_id: string } | undefined>} */
export const findRefreshTokenUser = (q, orgId, hash) =>
  q('refresh_tokens').where({ organization_id: orgId, token_hash: hash }).first('user_id');

/** A token of the tenant by id (the successor of a rotated token). @param {Q} q @param {string} orgId @param {string} id @returns {Promise<RefreshTokenRow | undefined>} */
export const findRefreshToken = (q, orgId, id) =>
  q('refresh_tokens').where({ organization_id: orgId, id }).first();

/** Counts one grace reissue of a rotated token. @param {Q} q @param {string} orgId @param {string} id */
export async function countGraceReissue(q, orgId, id) {
  await q('refresh_tokens').where({ organization_id: orgId, id }).increment('grace_reissues', 1);
}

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

/** The user's own sessions in every organization (logout-all; platform function). @param {Q} q @param {string} userId @param {string} reason */
export async function revokeUserSessions(q, userId, reason) {
  await q.raw('SELECT credx_revoke_user_sessions(?, ?)', [userId, reason]);
}

/** @param {Q} q @param {string} orgId @param {Buffer} hash @returns {Promise<InvitationView | undefined>} */
export const findInvitationForUpdate = (q, orgId, hash) =>
  q('invitations as i')
    .join('roles as r', 'r.id', 'i.role_id')
    .where({ 'i.organization_id': orgId, 'i.token_hash': hash })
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

/** @param {Q} q @param {string} orgId @param {{ id: string, replacedBy: string, at: Date }} r */
export async function markReplaced(q, orgId, r) {
  await q('refresh_tokens')
    .where({ organization_id: orgId, id: r.id })
    .update({ replaced_by: r.replacedBy, replaced_at: r.at });
}

/**
 * The session family of the presented token when it is the caller's (logout revokes the whole family: every tab of
 * that browser, and any successor a racing refresh issued). @param {Q} q @param {string} orgId @param {string} userId
 * @param {Buffer} hash @returns {Promise<string | undefined>}
 */
export async function findPresentedFamily(q, orgId, userId, hash) {
  const row = await q('refresh_tokens')
    .where({ organization_id: orgId, user_id: userId, token_hash: hash })
    .first('family_id');
  return row?.family_id;
}

/** @param {Q} q @param {string} userId @param {Record<string, unknown>} changes */
export async function updateUser(q, userId, changes) {
  await q('users').where({ id: userId }).update(changes);
}
