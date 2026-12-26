// Registration, login with lockout, invitation acceptance (FR-IAM-01, FR-IAM-02, FR-IAM-04, FR-IAM-05).
// Unknown email, wrong password, lockout and deactivated membership all give the same 401 (NFR-SEC-09).
import {
  AppError,
  unauthenticated,
  duplicate,
  notFound,
  conflict,
  validation,
} from '@credx/contracts/errors';
import { uuidv7, sha256 } from '../../platform/ids.js';
import { inOrgTx, isUniqueViolation, setTenant } from '../../platform/db.js';
import { hashPassword, verifyPassword, needsRehash, passwordProblem } from '../../platform/passwords.js';
import * as repo from './identity.repository.js';
import { createLockout } from './lockout.service.js';
import * as audit from '../audit/index.js';

/** @typedef {import('./identity.repository.js').UserRow} UserRow */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').RegisterOrganizationRequest>} RegisterInput */
/** @typedef {{ ip?: string | null, userAgent?: string | null }} Client */

/**
 * @param {{ db: import('knex').Knex, organizations: import('../organizations/index.js').OrganizationsService,
 *   sessions: ReturnType<typeof import('./sessions.js').createSessions>, clock: { now: () => Date }, hashCost: number }} deps
 */
export function createAuthService({ db, organizations, sessions, clock, hashCost }) {
  const dummyHash = hashPassword('credx-dummy-password-for-timing', hashCost);
  const { reserveAttempt, releaseAttempt, auditFailure, recordFailure } = createLockout({ db, clock });

  /** @param {string} password @param {string} email @param {string} path */
  function assertPolicy(password, email, path) {
    const problem = passwordProblem(password, email);
    if (problem) throw validation('Password does not meet the policy.', [{ path, message: problem }]);
  }

  /**
   * Verifies a password with lockout; returns the user or throws 401 after recording the failure.
   * @param {string} email @param {string} password
   */
  async function verifyCredentials(email, password) {
    const user = await repo.findUserByEmail(db, email);
    if (!user) {
      await verifyPassword(password, await dummyHash);
      await db.transaction((tx) =>
        audit.record(tx, {
          orgId: null,
          actorType: 'ANONYMOUS',
          action: 'user.login_failed',
          entityType: 'user',
        }),
      );
      throw unauthenticated();
    }
    const reservation = await reserveAttempt(user.id);
    const ok = reservation.blocked
      ? await verifyPassword(password, await dummyHash).then(() => false)
      : await verifyPassword(password, user.password_hash);
    if (!ok || user.status !== 'ACTIVE') {
      await auditFailure(user, reservation.lockedNow);
      throw unauthenticated();
    }
    await releaseAttempt(user.id, reservation);
    return user;
  }

  /** @param {import('knex').Knex.Transaction} tx @param {UserRow} user @param {string} password */
  async function markLoginSuccess(tx, user, password) {
    const patch = {
      failed_login_count: 0,
      first_failed_login_at: null,
      locked_until: null,
      last_login_at: clock.now(),
    };
    if (needsRehash(user.password_hash, hashCost))
      Object.assign(patch, { password_hash: await hashPassword(password, hashCost) });
    await repo.updateUser(tx, user.id, patch);
  }

  return {
    /** @param {RegisterInput} input @param {Client} client */
    async register(input, client) {
      const { organization, owner } = input;
      assertPolicy(owner.password, owner.email, 'owner.password');
      if (await repo.findUserByEmail(db, owner.email)) throw duplicate('Email is already registered.');
      const passwordHash = await hashPassword(owner.password, hashCost);
      try {
        return await db.transaction(async (tx) => {
          const org = await organizations.create(tx, organization);
          await setTenant(tx, org.id);
          const user = await repo.insertUser(tx, {
            id: uuidv7(),
            email: owner.email,
            full_name: owner.fullName,
            password_hash: passwordHash,
          });
          const role = await repo.findSystemRole(tx, 'ORG_OWNER');
          if (!role) throw new Error('system role ORG_OWNER is not seeded');
          const m = await repo.insertMembership(tx, {
            organization_id: org.id,
            id: uuidv7(),
            user_id: user.id,
            role_id: role.id,
          });
          await audit.record(tx, {
            orgId: org.id,
            actorId: user.id,
            action: 'organization.registered',
            entityType: 'organization',
            entityId: org.id,
            after: { slug: org.slug, membershipId: m.id },
          });
          return sessions.issue(tx, { orgId: org.id, userId: user.id, ...client });
        });
      } catch (err) {
        if (isUniqueViolation(err, 'uq_users_email')) throw duplicate('Email is already registered.');
        throw err;
      }
    },

    /** @param {{ email: string, password: string, organizationSlug?: string }} input @param {{ ip?: string | null, userAgent?: string | null }} client */
    async login(input, client) {
      const user = await verifyCredentials(input.email, input.password);
      const orgs = await repo.activeMemberships(db, user.id);
      const chosen = input.organizationSlug ? orgs.filter((o) => o.slug === input.organizationSlug) : orgs;
      if (chosen.length === 0) {
        await recordFailure(user);
        throw unauthenticated();
      }
      if (chosen.length > 1) {
        throw new AppError(
          'BUSINESS_RULE_VIOLATION',
          'organizationSlug is required: you belong to more than one organization.',
          [{ path: 'organizationSlug', message: 'required' }],
        );
      }
      const orgId = chosen[0].organization_id;
      return inOrgTx(db, orgId, async (tx) => {
        await markLoginSuccess(tx, user, input.password);
        const issued = await sessions.issue(tx, { orgId, userId: user.id, ...client });
        await audit.record(tx, {
          orgId,
          actorId: user.id,
          action: 'user.login_succeeded',
          entityType: 'user',
          entityId: user.id,
        });
        return issued;
      });
    },

    /** @param {{ token: string, password: string, fullName?: string }} input @param {{ ip?: string | null, userAgent?: string | null }} client */
    async acceptInvitation(input, client) {
      const hash = sha256(input.token);
      // The token hash names the tenant (platform function); every read after it runs inside that tenant (RLS).
      const orgId = await repo.invitationTenant(db, hash);
      if (!orgId) throw notFound('Invitation');
      const inv = await inOrgTx(db, orgId, (tx) => repo.findInvitationForUpdate(tx, orgId, hash));
      if (!inv || inv.accepted_at || inv.revoked_at || inv.expires_at <= clock.now())
        throw notFound('Invitation');
      const existing = await repo.findUserByEmail(db, inv.email);
      if (!existing) {
        if (!input.fullName)
          throw validation('fullName is required for a new account.', [
            { path: 'fullName', message: 'Required' },
          ]);
        assertPolicy(input.password, inv.email, 'password');
      } else {
        await verifyCredentials(inv.email, input.password);
        if (await inOrgTx(db, orgId, (tx) => repo.findMembership(tx, orgId, existing.id)))
          throw conflict('You are already a member of this organization.');
      }
      const passwordHash = existing ? null : await hashPassword(input.password, hashCost);
      return inOrgTx(db, inv.organization_id, async (tx) => {
        const fresh = await repo.findInvitationForUpdate(tx, orgId, hash);
        if (!fresh || fresh.accepted_at || fresh.revoked_at) throw notFound('Invitation');
        const user =
          existing ??
          (await repo.insertUser(tx, {
            id: uuidv7(),
            email: inv.email,
            full_name: input.fullName,
            password_hash: passwordHash,
          }));
        const m = await repo.insertMembership(tx, {
          organization_id: inv.organization_id,
          id: uuidv7(),
          user_id: user.id,
          role_id: inv.role_id,
          invited_by: inv.invited_by,
        });
        await repo.updateInvitation(tx, inv.organization_id, inv.id, {
          accepted_at: clock.now(),
          accepted_user_id: user.id,
          version: inv.version + 1,
        });
        await audit.record(tx, {
          orgId: inv.organization_id,
          actorId: user.id,
          action: 'invitation.accepted',
          entityType: 'invitation',
          entityId: inv.id,
          after: { userType: existing ? 'EXISTING' : 'NEW', userId: user.id, membershipId: m.id },
        });
        return sessions.issue(tx, { orgId: inv.organization_id, userId: user.id, ...client });
      });
    },
  };
}
