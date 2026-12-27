// members repository: memberships of one organization, organization_id first in every query, with the member locks
// that order a change to a member's access before the work that depends on it (underwriting case actions).
import { AppError } from '@credx/contracts/errors';
import { paginate } from '../../platform/db.js';
import { isUuid } from '../../platform/ids.js';

/** @typedef {import('knex').Knex | import('knex').Knex.Transaction} Q */

/** Member with email, name and role, locked for a change. @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} userId @returns {Promise<import('./identity.repository.js').MemberView | undefined>} */
export function lockMember(tx, orgId, userId) {
  return tx('memberships as m')
    .join('users as u', 'u.id', 'm.user_id')
    .join('roles as r', 'r.id', 'm.role_id')
    .where({ 'm.organization_id': orgId, 'm.user_id': userId })
    .forNoKeyUpdate('m')
    .first('m.*', 'u.email', 'u.full_name', 'r.name as role_name');
}

/**
 * A member's status and permissions, the membership row share-locked until the transaction ends: a deactivation or role
 * change (which locks the row for update) then waits for the caller, or the caller sees its result.
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} userId
 * @returns {Promise<{ status: string, permissions: string[] } | undefined>}
 */
export async function lockMemberAccess(tx, orgId, userId) {
  return tx('memberships as m')
    .where({ 'm.organization_id': orgId, 'm.user_id': userId })
    .forShare('m')
    .first(
      'm.status',
      tx.raw(
        'ARRAY(SELECT rp.permission::text FROM role_permissions rp WHERE rp.role_id = m.role_id ORDER BY 1) AS permissions',
      ),
    );
}

/**
 * Revokes a member's unused invitations, except those for the roles they may still grant.
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {{ userId: string, grantable: string[], at: Date }} c
 * @returns {Promise<string[]>} the ids of the revoked ones
 */
export async function revokeInvitations(tx, orgId, { userId, grantable, at }) {
  /** @type {{ id: string }[]} */
  const rows = await tx('invitations')
    .where({ organization_id: orgId, invited_by: userId })
    .whereNull('accepted_at')
    .whereNull('revoked_at')
    .whereNotIn('role_id', tx('roles').whereNull('organization_id').whereIn('name', grantable).select('id'))
    .update({ revoked_at: at, version: tx.raw('version + 1') })
    .returning('id');
  return rows.map((r) => r.id);
}

/** The position after a member in name order; the order is named, so another list's cursor is refused. @param {{ user_id: string, full_name: string }} m */
const nameCursor = (m) =>
  Buffer.from(JSON.stringify([m.full_name, m.user_id, 'fullName'])).toString('base64url');

/** @param {string} cursor @returns {[fullName: string, userId: string]} */
function decodeNameCursor(cursor) {
  try {
    const [fullName, userId, sort] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const validName = typeof fullName === 'string' && !fullName.includes('\0');
    if (sort !== 'fullName' || !validName || !isUuid(userId)) throw new Error('bad');
    return [fullName, userId];
  } catch {
    throw new AppError('VALIDATION_FAILED', 'Malformed cursor.', [
      { path: 'cursor', message: 'Malformed cursor.' },
    ]);
  }
}

/**
 * One page of the active members whose role holds `permission`, by name.
 * @param {Q} q @param {string} orgId @param {string} permission @param {{ limit: number, cursor?: string }} page
 * @returns {Promise<{ rows: { user_id: string, full_name: string }[], nextCursor: string | null }>}
 */
export async function activeWithPermission(q, orgId, permission, page) {
  const query = q('memberships as m')
    .join('users as u', 'u.id', 'm.user_id')
    .join('role_permissions as rp', 'rp.role_id', 'm.role_id')
    .where({ 'm.organization_id': orgId, 'm.status': 'ACTIVE', 'rp.permission': permission })
    .orderBy([{ column: 'u.full_name' }, { column: 'm.user_id' }])
    .limit(page.limit + 1)
    .select('m.user_id', 'u.full_name');
  if (page.cursor) query.whereRaw('(u.full_name, m.user_id) > (?, ?)', decodeNameCursor(page.cursor));
  const found = await query;
  const rows = found.slice(0, page.limit);
  return { rows, nextCursor: found.length > page.limit ? nameCursor(rows[rows.length - 1]) : null };
}

/**
 * The names of members, including those who have left: a membership is deactivated, never deleted.
 * @param {Q} q @param {string} orgId @param {string[]} userIds @returns {Promise<Map<string, string>>} by user id
 */
export async function namesOf(q, orgId, userIds) {
  /** @type {{ user_id: string, full_name: string }[]} */
  const rows = userIds.length
    ? await q('memberships as m')
        .join('users as u', 'u.id', 'm.user_id')
        .where({ 'm.organization_id': orgId })
        .whereIn('m.user_id', userIds)
        .select('m.user_id', 'u.full_name')
    : [];
  return new Map(rows.map((r) => [r.user_id, r.full_name]));
}

/** Active members holding a role (last-owner rule; serialized by lockMemberChanges, not by row locks). @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} roleId @returns {Promise<{ id: string }[]>} */
export const lockActiveWithRole = (tx, orgId, roleId) =>
  tx('memberships').where({ organization_id: orgId, role_id: roleId, status: 'ACTIVE' }).select('id');

/**
 * Serializes the invitations and the changes to members within one organization, until the transaction ends.
 * Taken before any membership row lock: the last-owner count then needs no lock on the other owners'
 * rows, which a case action holding them in share mode would otherwise deadlock against.
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId
 */
export async function lockMemberChanges(tx, orgId) {
  await tx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 7262019003))', [orgId]);
}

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
  return paginate(q, page, {
    table: 'memberships',
    timeOf: (/** @type {import('./identity.repository.js').MemberView} */ r) => r.created_at,
  });
}
