// Members, invitations and system-role grants (FR-IAM-05, FR-IAM-07, FR-IAM-11, FR-IAM-12, FR-ORG-05).
// Check order for a change to a member (authorization.md "Check order"): 404 unknown member, then 422 self,
// then 403 grant table, then 409 version, then the action's own state rules.
import { AppError, forbidden, notFound, businessRule } from '@credx/contracts/errors';
import { canGrant } from '@credx/contracts/permissions';
import { uuidv7, randomToken, sha256 } from '../../platform/ids.js';
import { inTenantTx } from '../../platform/db.js';
import { recordResponse } from '../../platform/idempotency.js';
import * as repo from './identity.repository.js';
import { toInvitationDto, toMemberDto } from './members.dto.js';
import { endInvitations } from './invitations.service.js';
import * as memberRepo from './members.repository.js';
import * as audit from '../audit/index.js';

const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./identity.repository.js').MemberView} MemberView */
/** @typedef {{ userId: string, role: string }} Actor */
/** @typedef {{ targetId: string, version: number, role?: string }} MemberChange */
/**
 * Work that must commit with a change to a member's access (an underwriting case going back to the queue when its
 * assignee can no longer decide), run inside the change's transaction with the membership row locked.
 * @typedef {(tx: Tx, c: { orgId: string, userId: string, actorId: string, status: string, permissions: string[] }) => Promise<void>} AccessEffect
 */

/** @param {Tx} tx @param {string} name */
async function systemRole(tx, name) {
  const role = await repo.findSystemRole(tx, name);
  if (!role) throw new Error(`system role ${name} is not seeded`);
  return role;
}

/** @param {{ db: import('knex').Knex, clock: { now: () => Date }, webBaseUrl: string }} deps */
export function createMembersService({ db, clock, webBaseUrl }) {
  /** @type {AccessEffect[]} */
  const accessEffects = [];

  /** @param {Tx} tx @param {{ orgId: string, userId: string, actorId: string, status: string, roleId: string, roleName: string }} c */
  async function accessChanged(tx, { roleId, roleName, ...c }) {
    const permissions = c.status === 'ACTIVE' ? await repo.rolePermissions(tx, roleId) : [];
    // First, because they lock applications and cases: the audit chain, which both write to, is the last lock taken.
    for (const effect of accessEffects) await effect(tx, { ...c, permissions });
    await endInvitations(tx, c.orgId, { ...c, roleName, now: clock.now() });
  }

  /**
   * The caller as their membership is now: it may have been changed while this request waited. Member changes of one
   * organization run one at a time from here on. @param {Tx} tx @param {string} orgId @param {Actor} actor
   */
  async function actingNow(tx, orgId, actor) {
    await memberRepo.lockMemberChanges(tx, orgId);
    const membership = await repo.findMembership(tx, orgId, actor.userId);
    if (membership?.status !== 'ACTIVE') throw forbidden('You are no longer an active member.');
    return { ...actor, role: membership.role_name };
  }

  /** Target checks shared by role change, deactivation and reactivation, in the documented order. @param {Tx} tx @param {string} orgId @param {Actor} caller @param {MemberChange} change */
  async function loadTarget(tx, orgId, caller, change) {
    const actor = await actingNow(tx, orgId, caller);
    const target = await memberRepo.lockMember(tx, orgId, change.targetId);
    if (!target) throw notFound('Member');
    if (change.targetId === actor.userId) throw businessRule('You cannot change your own membership.');
    if (!canGrant(actor.role, target.role_name))
      throw forbidden('Your role cannot manage a member with this role.');
    if (change.role !== undefined && !canGrant(actor.role, change.role))
      throw forbidden('Your role cannot grant this role.');
    if (target.version !== change.version)
      throw new AppError('VERSION_MISMATCH', 'Member was changed by someone else.');
    return target;
  }

  /** FR-ORG-05: never remove the last active owner. @param {Tx} tx @param {string} orgId @param {MemberView} target */
  async function assertNotLastOwner(tx, orgId, target) {
    if (target.role_name !== 'ORG_OWNER' || target.status !== 'ACTIVE') return;
    const owners = await memberRepo.lockActiveWithRole(tx, orgId, target.role_id);
    if (owners.length <= 1) throw businessRule('The last active owner cannot be removed.');
  }

  /** @param {Tx} tx @param {string} orgId @param {string} userId */
  async function reload(tx, orgId, userId) {
    const row = await memberRepo.lockMember(tx, orgId, userId);
    if (!row) throw notFound('Member');
    return toMemberDto(row);
  }

  /** The member after the change, also stored for a repeat of the request (Idempotency-Key). @param {Tx} tx @param {{ orgId: string, actor: Actor, target: MemberView, status: 'ACTIVE' | 'DEACTIVATED' }} c */
  async function setStatus(tx, { orgId, actor, target, status }) {
    await memberRepo.updateMembership(tx, orgId, target.id, {
      status,
      role_version: target.role_version + 1,
      version: target.version + 1,
    });
    if (status === 'DEACTIVATED') await repo.revokeOrgSessions(tx, orgId, target.user_id, 'USER_DEACTIVATED');
    const access = { orgId, userId: target.user_id, actorId: actor.userId, roleId: target.role_id };
    await accessChanged(tx, { ...access, roleName: target.role_name, status });
    await audit.record(tx, {
      orgId,
      actorId: actor.userId,
      action: status === 'ACTIVE' ? 'user.reactivated' : 'user.deactivated',
      entityType: 'membership',
      entityId: target.id,
      before: { status: target.status },
      after: { status },
    });
    const saved = await reload(tx, orgId, target.user_id);
    await recordResponse(tx, orgId, saved);
    return saved;
  }

  /** @param {Tx} tx @param {string} orgId @param {{ actor: Actor, email: string, role: string }} input */
  async function replacePending(tx, orgId, input) {
    const pending = await repo.pendingInvitation(tx, orgId, input.email);
    const inForce = pending && pending.expires_at > clock.now();
    if (inForce && !canGrant(input.actor.role, pending.role_name))
      throw forbidden('Your role cannot replace this invitation.');
    const user = await repo.findUserByEmail(tx, input.email);
    if (user && (await repo.findMembership(tx, orgId, user.id)))
      throw new AppError('CONFLICT', 'This person is already a member.');
    if (pending)
      await repo.updateInvitation(tx, orgId, pending.id, {
        revoked_at: clock.now(),
        version: pending.version + 1,
      });
    return pending?.id ?? null;
  }

  /** What each transaction has already locked: a share-locked membership cannot change until it ends. @type {WeakMap<Tx, Map<string, ReturnType<typeof memberRepo.lockMemberAccess>>>} */
  const lockedAccess = new WeakMap();

  return {
    /** @param {AccessEffect} effect */
    onAccessChange(effect) {
      accessEffects.push(effect);
    },

    /**
     * A member's status and permissions inside the caller's transaction, the membership share-locked until it ends.
     * @param {Tx} tx @param {string} orgId @param {string} userId
     */
    lockAccess(tx, orgId, userId) {
      const locked = lockedAccess.get(tx) ?? new Map();
      const access = locked.get(userId) ?? memberRepo.lockMemberAccess(tx, orgId, userId);
      lockedAccess.set(tx, locked.set(userId, access));
      return access;
    },

    /**
     * One page of the active members holding `permission`, by name. @param {Tx} tx @param {string} orgId
     * @param {string} permission @param {{ limit: number, cursor?: string }} page
     */
    async withPermission(tx, orgId, permission, page) {
      const { rows, nextCursor } = await memberRepo.activeWithPermission(tx, orgId, permission, page);
      return { data: rows.map((r) => ({ userId: r.user_id, fullName: r.full_name })), nextCursor };
    },

    /** Names by user id, former members included. @param {Tx} tx @param {string} orgId @param {string[]} userIds */
    namesOf: (tx, orgId, userIds) => memberRepo.namesOf(tx, orgId, userIds),

    /** @param {import('../../platform/db.js').PageRequest} page */
    list(page) {
      return inTenantTx(db, async (tx, orgId) => {
        const result = await memberRepo.listMembers(tx, orgId, page);
        return { data: result.rows.map(toMemberDto), nextCursor: result.nextCursor };
      });
    },

    /** POST /auth/invitations and POST /users. @param {Actor} actor @param {{ email: string, role: import('@credx/contracts/responses').RoleName }} input */
    invite(actor, input) {
      return inTenantTx(db, async (tx, orgId) => {
        // Two invitations of one person at once follow each other, and the newest replaces the other.
        const inviter = await actingNow(tx, orgId, actor);
        if (!canGrant(inviter.role, input.role)) throw forbidden('Your role cannot grant this role.');
        const replaced = await replacePending(tx, orgId, { actor: inviter, ...input });
        const role = await systemRole(tx, input.role);
        const token = randomToken();
        const now = clock.now();
        const inv = await repo.insertInvitation(tx, orgId, {
          id: uuidv7(),
          email: input.email,
          role_id: role.id,
          token_hash: sha256(token),
          invited_by: actor.userId,
          created_at: now,
          expires_at: new Date(now.getTime() + INVITE_TTL_MS),
        });
        await audit.record(tx, {
          orgId,
          actorId: actor.userId,
          action: 'user.invited',
          entityType: 'invitation',
          entityId: inv.id,
          after: { role: input.role, replaced },
        });
        return toInvitationDto(inv, input.role, `${webBaseUrl}/invitations/accept#token=${token}`);
      });
    },

    /** @param {Actor} actor @param {MemberChange & { role: string }} change */
    changeRole(actor, change) {
      return inTenantTx(db, async (tx, orgId) => {
        const target = await loadTarget(tx, orgId, actor, change);
        if (change.role !== 'ORG_OWNER') await assertNotLastOwner(tx, orgId, target);
        const role = await systemRole(tx, change.role);
        await memberRepo.updateMembership(tx, orgId, target.id, {
          role_id: role.id,
          role_version: target.role_version + 1,
          version: target.version + 1,
        });
        const access = { orgId, userId: target.user_id, actorId: actor.userId, roleId: role.id };
        await accessChanged(tx, { ...access, roleName: role.name, status: target.status });
        await audit.record(tx, {
          orgId,
          actorId: actor.userId,
          action: 'membership.role_changed',
          entityType: 'membership',
          entityId: target.id,
          before: { role: target.role_name },
          after: { role: change.role },
        });
        return reload(tx, orgId, change.targetId);
      });
    },

    /** Revokes only this organization's sessions of the member (CX-A.R07). @param {Actor} actor @param {MemberChange} change */
    deactivate(actor, change) {
      return inTenantTx(db, async (tx, orgId) => {
        // Before the member row lock (a rotation's insert takes a key-share lock on it): a refresh racing this
        // deactivation then either finishes first and is revoked below, or sees the membership deactivated.
        await repo.lockUserSessions(tx, change.targetId);
        const target = await loadTarget(tx, orgId, actor, change);
        if (target.status !== 'ACTIVE')
          throw new AppError('INVALID_STATE_TRANSITION', 'Member is already deactivated.');
        await assertNotLastOwner(tx, orgId, target);
        return setStatus(tx, { orgId, actor, target, status: 'DEACTIVATED' });
      });
    },

    /** Restores a deactivated membership with its current role; no session is restored. @param {Actor} actor @param {MemberChange} change */
    reactivate(actor, change) {
      return inTenantTx(db, async (tx, orgId) => {
        const target = await loadTarget(tx, orgId, actor, change);
        if (target.status !== 'DEACTIVATED')
          throw new AppError('INVALID_STATE_TRANSITION', 'Member is already active.');
        return setStatus(tx, { orgId, actor, target, status: 'ACTIVE' });
      });
    },
  };
}
