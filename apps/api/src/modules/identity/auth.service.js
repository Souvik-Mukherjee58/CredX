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
import { hashPassword } from '../../platform/passwords.js';
import * as repo from './identity.repository.js';
import { usableInvitation } from './invitations.service.js';
import { lockMemberAccess } from './members.repository.js';
import { assertPolicy } from './credentials.service.js';
import * as audit from '../audit/index.js';

/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').RegisterOrganizationRequest>} RegisterInput */
/** @typedef {{ ip?: string | null, userAgent?: string | null }} Client */
/** @typedef {{ token: string, password: string, fullName?: string }} InvitationInput */

/**
 * @param {{ db: import('knex').Knex, organizations: import('../organizations/index.js').OrganizationsService,
 *   sessions: ReturnType<typeof import('./sessions.js').createSessions>,
 *   credentials: ReturnType<typeof import('./credentials.service.js').createCredentials>, clock: { now: () => Date }, hashCost: number }} deps
 */
export function createAuthService({ db, organizations, sessions, credentials, clock, hashCost }) {
  const { verifyCredentials, stillValid, markLoginSuccess, recordFailure } = credentials;

  /** @param {InvitationInput} input @param {Client} client */
  async function accept(input, client) {
    const hash = sha256(input.token);
    // The token hash names the tenant (platform function); every read after it runs inside that tenant (RLS).
    const orgId = await repo.invitationTenant(db, hash);
    if (!orgId) throw notFound('Invitation');
    const inv = await inOrgTx(db, orgId, (tx) => usableInvitation(tx, orgId, { hash, now: clock.now() }));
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
      // The inviter first, then the invitation, as a change to the inviter's access locks them: whichever comes
      // second sees the other's result.
      await lockMemberAccess(tx, orgId, inv.invited_by);
      await usableInvitation(tx, orgId, { hash, now: clock.now() });
      if (existing && !(await stillValid(tx, existing, input.password))) throw unauthenticated();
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
        // A deactivation that has begun ends the sessions it sees: this waits for it, and the new session is refused.
        await repo.lockUserSessions(tx, user.id);
        if (!(await stillValid(tx, user, input.password))) throw unauthenticated();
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

    /** @param {InvitationInput} input @param {Client} client */
    acceptInvitation: (input, client) =>
      accept(input, client).catch((err) => {
        // Another invitation of the same new person was accepted first: they have an account now.
        if (isUniqueViolation(err, 'uq_users_email')) return accept(input, client);
        throw err;
      }),
  };
}
