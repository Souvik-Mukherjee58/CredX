// The way back for a user who forgot the password (FR-IAM-10). An operator who has checked who is asking creates a link
// with scripts/password-reset-link.js; there is no route for that, and nobody in an organization can do it, because a
// user may belong to several. The link sets a new password once, within 30 minutes, and logs nobody in.
import { AppError } from '@credx/contracts/errors';
import { randomToken, sha256, uuidv7 } from '../../platform/ids.js';
import { setTenant } from '../../platform/db.js';
import { hashPassword } from '../../platform/passwords.js';
import * as repo from './identity.repository.js';
import * as resetRepo from './password-reset.repository.js';
import { assertPolicy } from './credentials.service.js';
import * as audit from '../audit/index.js';

export const RESET_TTL_MS = 30 * 60 * 1000;

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./identity.repository.js').UserRow} UserRow */

/** One answer for every link that does not work: unknown, used, replaced, expired, or of a user who may not log in. */
const linkRefused = () =>
  new AppError(
    'NOT_FOUND',
    'This link does not work. A link works once, for 30 minutes, and a newer one replaces it. If you have just set a new password, log in with it.',
  );

/** Whoever cannot log in anywhere cannot reset a password either. @param {Tx} tx @param {UserRow} user */
async function organizationsOf(tx, user) {
  return user.status === 'ACTIVE' ? repo.activeMemberships(tx, user.id) : [];
}

/**
 * Audits an event about a user in the platform chain, with `details`, and in each of their organizations without them:
 * a reason may name another organization. The platform chain comes first, while the transaction is in no tenant.
 * @param {Tx} tx @param {{ user: UserRow, action: string, organizations: { organization_id: string }[], details: object }} e
 */
async function auditEverywhere(tx, { user, action, organizations, details }) {
  /** @param {string | null} orgId @param {object} [after] */
  const record = (orgId, after) =>
    audit.record(tx, { actorType: 'SYSTEM', action, entityType: 'user', entityId: user.id, orgId, after });
  await record(null, details);
  for (const { organization_id: orgId } of organizations) {
    await setTenant(tx, orgId);
    await record(orgId);
  }
}

/**
 * Creates the link's token; an earlier one that nobody has used stops working. `db` is a connection of the owner role.
 * @param {{ db: import('knex').Knex, clock: { now: () => Date } }} deps
 * @param {{ email: string, operator: string, reason: string }} request
 * @returns {Promise<{ token: string, userId: string, expiresAt: Date }>}
 */
export function createResetToken({ db, clock }, { email, operator, reason }) {
  return db.transaction(async (tx) => {
    const found = await repo.findUserByEmail(tx, email);
    const user = found && (await repo.lockUser(tx, found.id));
    const organizations = user ? await organizationsOf(tx, user) : [];
    if (!user || organizations.length === 0)
      throw new AppError('NOT_FOUND', 'No user with this email can log in to an active organization.');
    const now = clock.now();
    const token = randomToken();
    const expiresAt = new Date(now.getTime() + RESET_TTL_MS);
    await resetRepo.revokeOpenResetToken(tx, user.id, now);
    await resetRepo.insertResetToken(tx, {
      id: uuidv7(),
      user_id: user.id,
      token_hash: sha256(token),
      created_by: operator,
      reason,
      created_at: now,
      expires_at: expiresAt,
    });
    const details = { operator, reason, expiresAt: expiresAt.toISOString() };
    await auditEverywhere(tx, { user, action: 'user.password_reset_link_created', organizations, details });
    return { token, userId: user.id, expiresAt };
  });
}

/** @param {{ db: import('knex').Knex, clock: { now: () => Date }, hashCost: number }} deps */
export function createPasswordReset({ db, clock, hashCost }) {
  /** @param {import('knex').Knex | Tx} q @param {Buffer} hash */
  async function workingToken(q, hash) {
    const row = await resetRepo.findResetToken(q, hash);
    if (!row || row.used_at || row.revoked_at || row.expires_at <= clock.now()) throw linkRefused();
    return row;
  }

  /**
   * Sets the new password, ends every session of the user, clears the lockout, and logs nobody in.
   * @param {{ token: string, newPassword: string }} input
   */
  async function resetPassword({ token, newPassword }) {
    assertPolicy(newPassword, '', 'newPassword'); // the same answer whatever the link is
    const hash = sha256(token);
    const { user_id: userId } = await workingToken(db, hash);
    const owner = await repo.findUserById(db, userId);
    if (!owner) throw linkRefused();
    assertPolicy(newPassword, owner.email, 'newPassword');
    const passwordHash = await hashPassword(newPassword, hashCost);
    await db.transaction(async (tx) => {
      // The locks of a password change, in its order: refreshes, logins, changes and another use of the link wait here.
      await repo.lockUserSessions(tx, userId);
      const user = await repo.lockUser(tx, userId);
      const row = await workingToken(tx, hash);
      const organizations = user ? await organizationsOf(tx, user) : [];
      if (!user || organizations.length === 0) throw linkRefused();
      const now = clock.now();
      await repo.updateUser(tx, userId, {
        password_hash: passwordHash,
        password_changed_at: now,
        failed_login_count: 0,
        first_failed_login_at: null,
        locked_until: null,
      });
      await repo.revokeUserSessions(tx, userId, 'PASSWORD_RESET');
      await resetRepo.markResetTokenUsed(tx, row.id, now);
      await auditEverywhere(tx, {
        user,
        action: 'user.password_reset',
        organizations,
        details: { linkId: row.id },
      });
    });
  }

  return { resetPassword };
}
