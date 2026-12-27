// Passwords (FR-IAM-02, FR-IAM-04, NFR-SEC-03): the policy, the check behind the lockout, and the change a signed-in user
// makes. Unknown email, wrong password and lockout look the same to the caller (NFR-SEC-09).
import { businessRule, unauthenticated, validation } from '@credx/contracts/errors';
import { inOrgTx } from '../../platform/db.js';
import { sha256 } from '../../platform/ids.js';
import { hashPassword, verifyPassword, needsRehash, passwordProblem } from '../../platform/passwords.js';
import * as repo from './identity.repository.js';
import { createLockout } from './lockout.service.js';
import * as audit from '../audit/index.js';

/** @typedef {import('./identity.repository.js').UserRow} UserRow */
/** @typedef {import('knex').Knex.Transaction} Tx */

/** @param {string} password @param {string} email @param {string} path the request field that holds the password */
export function assertPolicy(password, email, path) {
  const problem = passwordProblem(password, email);
  if (problem) throw validation('Password does not meet the policy.', [{ path, message: problem }]);
}

/** One answer for a wrong password and a locked account; not a 401, because the session itself is fine. */
const currentPasswordRefused = () =>
  businessRule(
    'The current password was not accepted. After several wrong attempts, wait 15 minutes and try again.',
    [{ path: 'currentPassword', message: 'Not accepted' }],
  );

/** @param {{ db: import('knex').Knex, clock: { now: () => Date }, hashCost: number }} deps */
export function createCredentials({ db, clock, hashCost }) {
  const dummyHash = hashPassword('credx-dummy-password-for-timing', hashCost);
  const { reserveAttempt, releaseAttempt, auditFailure, recordFailure } = createLockout({ db, clock });

  /**
   * Checks a password with lockout, and audits a failure as `failure`.
   * @param {UserRow} user @param {string} password @param {string} failure @returns {Promise<boolean>}
   */
  async function check(user, password, failure) {
    const reservation = await reserveAttempt(user.id);
    const matches = await verifyPassword(
      password,
      reservation.blocked ? await dummyHash : user.password_hash,
    );
    if (reservation.blocked || !matches || user.status !== 'ACTIVE') {
      await auditFailure(user, reservation.lockedNow, failure);
      return false;
    }
    await releaseAttempt(user.id, reservation);
    return true;
  }

  /** The user with this email and password, or 401. @param {string} email @param {string} password */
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
    if (!(await check(user, password, 'user.login_failed'))) throw unauthenticated();
    return user;
  }

  /**
   * Locks the user until the transaction ends and says whether the password checked before it is still theirs: a change
   * may have committed in between, and a session must never start from the password it replaced.
   * @param {Tx} tx @param {UserRow} user as read when the password was checked @param {string} password
   */
  async function stillValid(tx, user, password) {
    const fresh = await repo.lockUser(tx, user.id);
    if (!fresh) return false;
    return fresh.password_hash === user.password_hash || verifyPassword(password, fresh.password_hash);
  }

  /** Clears the lockout after a login and upgrades an old hash. @param {Tx} tx @param {UserRow} user @param {string} password */
  async function markLoginSuccess(tx, user, password) {
    const rehash = needsRehash(user.password_hash, hashCost)
      ? { password_hash: await hashPassword(password, hashCost) }
      : {};
    await repo.updateUser(tx, user.id, {
      failed_login_count: 0,
      first_failed_login_at: null,
      locked_until: null,
      last_login_at: clock.now(),
      ...rehash,
    });
  }

  /**
   * Changes the caller's own password and, in the same transaction, ends all their other sessions in every
   * organization. The session in use is the family of the presented refresh token; without one, every session ends.
   * @param {{ userId: string, orgId: string }} auth @param {string | undefined} presented
   * @param {{ currentPassword: string, newPassword: string }} input
   */
  async function changePassword(auth, presented, { currentPassword, newPassword }) {
    const user = await repo.findUserById(db, auth.userId);
    if (!user) throw unauthenticated();
    assertPolicy(newPassword, user.email, 'newPassword');
    if (!(await check(user, currentPassword, 'user.password_change_failed'))) throw currentPasswordRefused();
    if (newPassword === currentPassword)
      throw validation('Choose a new password.', [
        { path: 'newPassword', message: 'Must differ from the current password.' },
      ]);
    const passwordHash = await hashPassword(newPassword, hashCost);
    await inOrgTx(db, auth.orgId, async (tx) => {
      await repo.lockUserSessions(tx, user.id);
      if (!(await stillValid(tx, user, currentPassword))) throw currentPasswordRefused();
      const keep = presented
        ? await repo.findPresentedFamily(tx, auth.orgId, user.id, sha256(presented))
        : undefined;
      await repo.updateUser(tx, user.id, {
        password_hash: passwordHash,
        password_changed_at: clock.now(),
        failed_login_count: 0,
        first_failed_login_at: null,
        locked_until: null,
      });
      const ended = await repo.revokeOtherSessions(tx, user.id, keep ?? null);
      await audit.record(tx, {
        orgId: auth.orgId,
        actorId: user.id,
        action: 'user.password_changed',
        entityType: 'user',
        entityId: user.id,
        after: { otherSessionsEnded: ended },
      });
    });
  }

  return { verifyCredentials, stillValid, markLoginSuccess, recordFailure, changePassword };
}
