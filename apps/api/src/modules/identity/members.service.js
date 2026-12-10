// Members, invitations and system-role grants (FR-IAM-05, FR-IAM-07, FR-IAM-11, FR-IAM-12, FR-ORG-05).
import { AppError, forbidden, notFound, businessRule } from '@credx/contracts/errors';
import { canGrant } from '@credx/contracts/permissions';
import { uuidv7, randomToken, sha256 } from '../../platform/ids.js';
import { inTenantTx, paginate } from '../../platform/db.js';
import * as repo from './identity.repository.js';
import * as audit from '../audit/index.js';

const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

/** @param {any} row */
export function toMemberDto(row) {
  return {
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role_name,
    status: row.status,
    version: row.version,
    createdAt: row.created_at.toISOString(),
  };
}

/** @param {any} inv @param {string} role @param {string | undefined} acceptUrl */
function toInvitationDto(inv, role, acceptUrl) {
  return {
    id: inv.id,
    email: inv.email,
    role,
    expiresAt: inv.expires_at.toISOString(),
    status: 'PENDING',
    ...(acceptUrl ? { acceptUrl } : {}),
    createdAt: inv.created_at.toISOString(),
  };
}

/** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} userId */
function memberRow(tx, orgId, userId) {
  return tx('memberships as m')
    .join('users as u', 'u.id', 'm.user_id')
    .join('roles as r', 'r.id', 'm.role_id')
    .where({ 'm.organization_id': orgId, 'm.user_id': userId })
    .forUpdate('m')
    .first('m.*', 'u.email', 'u.full_name', 'r.name as role_name');
}

/** @param {{ db: import('knex').Knex, clock: { now: () => Date }, webBaseUrl: string }} deps */
export function createMembersService({ db, clock, webBaseUrl }) {
  /** Target-role checks shared by role change and deactivation (FR-IAM-12 rules 4, 7, 8). */
  async function loadTarget(
    /** @type {import('knex').Knex.Transaction} */ tx,
    /** @type {string} */ orgId,
    /** @type {{ userId: string, role: string }} */ actor,
    /** @type {string} */ targetId,
    /** @type {number} */ version,
  ) {
    const target = await memberRow(tx, orgId, targetId);
    if (!target) throw notFound('Member');
    if (targetId === actor.userId) throw businessRule('You cannot change or deactivate your own membership.');
    if (!canGrant(actor.role, target.role_name))
      throw forbidden('Your role cannot manage a member with this role.');
    if (target.version !== version)
      throw new AppError('VERSION_MISMATCH', 'Member was changed by someone else.');
    return target;
  }

  /** FR-ORG-05: never remove the last active owner. */
  async function assertNotLastOwner(
    /** @type {import('knex').Knex.Transaction} */ tx,
    /** @type {string} */ orgId,
    /** @type {any} */ target,
  ) {
    if (target.role_name !== 'ORG_OWNER' || target.status !== 'ACTIVE') return;
    const owners = await tx('memberships')
      .where({ organization_id: orgId, role_id: target.role_id, status: 'ACTIVE' })
      .forUpdate()
      .select('id');
    if (owners.length <= 1) throw businessRule('The last active owner cannot be removed.');
  }

  return {
    /** @param {{ limit: number, cursor?: string, sort: string }} page */
    list(page) {
      return inTenantTx(db, async (tx, orgId) => {
        const q = tx('memberships')
          .join('users as u', 'u.id', 'memberships.user_id')
          .join('roles as r', 'r.id', 'memberships.role_id')
          .where('memberships.organization_id', orgId)
          .select('memberships.*', 'u.email', 'u.full_name', 'r.name as role_name');
        const { rows, nextCursor } = await paginate(q, { table: 'memberships', ...page });
        return { data: rows.map(toMemberDto), nextCursor };
      });
    },

    /** POST /auth/invitations and POST /users. @param {{ userId: string, role: string }} actor @param {{ email: string, role: string }} input */
    invite(actor, input) {
      return inTenantTx(db, async (tx, orgId) => {
        if (!canGrant(actor.role, input.role)) throw forbidden('Your role cannot grant this role.');
        const pending = await repo.pendingInvitation(tx, orgId, input.email);
        if (pending && !canGrant(actor.role, pending.role_name))
          throw forbidden('Your role cannot replace this invitation.');
        const user = await repo.findUserByEmail(tx, input.email);
        if (user && (await repo.findMembership(tx, orgId, user.id)))
          throw new AppError('CONFLICT', 'This person is already a member.');
        if (pending)
          await tx('invitations')
            .where({ id: pending.id })
            .update({ revoked_at: clock.now(), version: pending.version + 1 });
        const role = await repo.findSystemRole(tx, input.role);
        const token = randomToken();
        const now = clock.now();
        const [inv] = await tx('invitations')
          .insert({
            organization_id: orgId,
            id: uuidv7(),
            email: input.email,
            role_id: role.id,
            token_hash: sha256(token),
            invited_by: actor.userId,
            created_at: now,
            expires_at: new Date(now.getTime() + INVITE_TTL_MS),
          })
          .returning('*');
        await audit.record(tx, {
          orgId,
          actorId: actor.userId,
          action: 'user.invited',
          entityType: 'invitation',
          entityId: inv.id,
          after: { role: input.role, replaced: pending?.id ?? null },
        });
        return toInvitationDto(inv, input.role, `${webBaseUrl}/invitations/accept#token=${token}`);
      });
    },

    /** @param {{ userId: string, role: string }} actor @param {string} targetId @param {string} newRole @param {number} version */
    changeRole(actor, targetId, newRole, version) {
      return inTenantTx(db, async (tx, orgId) => {
        const target = await loadTarget(tx, orgId, actor, targetId, version);
        if (!canGrant(actor.role, newRole)) throw forbidden('Your role cannot grant this role.');
        if (newRole !== 'ORG_OWNER') await assertNotLastOwner(tx, orgId, target);
        const role = await repo.findSystemRole(tx, newRole);
        await tx('memberships')
          .where({ id: target.id })
          .update({ role_id: role.id, role_version: target.role_version + 1, version: target.version + 1 });
        await audit.record(tx, {
          orgId,
          actorId: actor.userId,
          action: 'membership.role_changed',
          entityType: 'membership',
          entityId: target.id,
          before: { role: target.role_name },
          after: { role: newRole },
        });
        return toMemberDto(await memberRow(tx, orgId, targetId));
      });
    },

    /** Revokes only this organization's sessions of the member (CX-A.R07). @param {{ userId: string, role: string }} actor @param {string} targetId @param {number} version */
    deactivate(actor, targetId, version) {
      return inTenantTx(db, async (tx, orgId) => {
        const target = await loadTarget(tx, orgId, actor, targetId, version);
        if (target.status !== 'ACTIVE')
          throw new AppError('INVALID_STATE_TRANSITION', 'Member is already deactivated.');
        await assertNotLastOwner(tx, orgId, target);
        await tx('memberships')
          .where({ id: target.id })
          .update({
            status: 'DEACTIVATED',
            role_version: target.role_version + 1,
            version: target.version + 1,
          });
        await repo.revokeOrgSessions(tx, orgId, targetId, 'USER_DEACTIVATED');
        await audit.record(tx, {
          orgId,
          actorId: actor.userId,
          action: 'user.deactivated',
          entityType: 'membership',
          entityId: target.id,
          before: { status: 'ACTIVE' },
          after: { status: 'DEACTIVATED' },
        });
        return toMemberDto(await memberRow(tx, orgId, targetId));
      });
    },
  };
}
