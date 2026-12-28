// An invitation works only while its inviter is an active member who may still grant its role (FR-IAM-05).
import { notFound } from '@credx/contracts/errors';
import { canGrant, GRANT_TABLE } from '@credx/contracts/permissions';
import * as repo from './identity.repository.js';
import { revokeInvitations } from './members.repository.js';
import * as audit from '../audit/index.js';

/** @typedef {import('knex').Knex.Transaction} Tx */

/** The invitation of a token, locked, while it can be used. @param {Tx} tx @param {string} orgId @param {{ hash: Buffer, now: Date }} presented */
export async function usableInvitation(tx, orgId, { hash, now }) {
  const inv = await repo.findInvitationForUpdate(tx, orgId, hash);
  if (!inv || inv.accepted_at || inv.revoked_at || inv.expires_at <= now) throw notFound('Invitation');
  const inviter = await repo.findMembership(tx, orgId, inv.invited_by);
  if (inviter?.status !== 'ACTIVE' || !canGrant(inviter.role_name, inv.role_name))
    throw notFound('Invitation');
  return inv;
}

/**
 * Revokes a member's unused invitations for the roles they may no longer grant (all, once deactivated).
 * @param {Tx} tx @param {string} orgId
 * @param {{ userId: string, actorId: string, status: string, roleName: string, now: Date }} access the member's access after the change
 */
export async function endInvitations(tx, orgId, { userId, actorId, status, roleName, now }) {
  const grantable = status === 'ACTIVE' ? (GRANT_TABLE[roleName] ?? []) : [];
  for (const entityId of await revokeInvitations(tx, orgId, { userId, grantable, at: now }))
    await audit.record(tx, {
      orgId,
      actorId,
      action: 'invitation.revoked',
      entityType: 'invitation',
      entityId,
    });
}
