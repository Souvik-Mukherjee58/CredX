// members repository: memberships of one organization, organization_id first in every query, with the member locks
// that order a change to a member's access before the work that depends on it (underwriting case actions).
import { paginate } from '../../platform/db.js';
import { rolePermissions } from './identity.repository.js';

/** @typedef {import('knex').Knex | import('knex').Knex.Transaction} Q */

/** Member with email, name and role, locked for a change. @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} userId @returns {Promise<import('./identity.repository.js').MemberView | undefined>} */
export function lockMember(tx, orgId, userId) {
  return tx('memberships as m')
    .join('users as u', 'u.id', 'm.user_id')
    .join('roles as r', 'r.id', 'm.role_id')
    .where({ 'm.organization_id': orgId, 'm.user_id': userId })
    .forUpdate('m')
    .first('m.*', 'u.email', 'u.full_name', 'r.name as role_name');
}

/**
 * A member's status and permissions, the membership row share-locked until the transaction ends: a deactivation or role
 * change (which locks the row for update) then waits for the caller, or the caller sees its result.
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} userId
 * @returns {Promise<{ status: string, permissions: string[] } | undefined>}
 */
export async function lockMemberAccess(tx, orgId, userId) {
  /** @type {{ status: string, role_id: string } | undefined} */
  const m = await tx('memberships')
    .where({ organization_id: orgId, user_id: userId })
    .forShare()
    .first('status', 'role_id');
  return m && { status: m.status, permissions: await rolePermissions(tx, m.role_id) };
}

/**
 * Active members whose role holds `permission`, by name (at most 200: an organization's underwriting team).
 * @param {Q} q @param {string} orgId @param {string} permission
 * @returns {Promise<{ user_id: string, full_name: string }[]>}
 */
export const activeWithPermission = (q, orgId, permission) =>
  q('memberships as m')
    .join('users as u', 'u.id', 'm.user_id')
    .join('role_permissions as rp', 'rp.role_id', 'm.role_id')
    .where({ 'm.organization_id': orgId, 'm.status': 'ACTIVE', 'rp.permission': permission })
    .orderBy([{ column: 'u.full_name' }, { column: 'm.user_id' }])
    .limit(200)
    .select('m.user_id', 'u.full_name');

/** Active members holding a role (last-owner rule; serialized by lockOwnerChanges, not by row locks). @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} roleId @returns {Promise<{ id: string }[]>} */
export const lockActiveWithRole = (tx, orgId, roleId) =>
  tx('memberships').where({ organization_id: orgId, role_id: roleId, status: 'ACTIVE' }).select('id');

/**
 * Serializes the changes that can remove an owner (deactivation, role change) within one organization, until the
 * transaction ends. Taken before any membership row lock: the last-owner count then needs no lock on the other owners'
 * rows, which a case action holding them in share mode would otherwise deadlock against (review round 3, finding 3).
 * @param {import('knex').Knex.Transaction} tx @param {string} orgId
 */
export async function lockOwnerChanges(tx, orgId) {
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
