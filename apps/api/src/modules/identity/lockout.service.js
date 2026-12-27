// Login lockout (FR-IAM-04, QR1-F-02, QR2-F-01): attempts are reserved under a row lock before the password is
// checked, so neither parallel failures nor a burst of guesses can get more than LOCK_THRESHOLD checks per window.
import * as repo from './identity.repository.js';
import * as audit from '../audit/index.js';
import { setTenant } from '../../platform/db.js';

export const LOCK_THRESHOLD = 5;
export const WINDOW_MS = 15 * 60 * 1000;

/** @typedef {import('./identity.repository.js').UserRow} UserRow */

/** @param {{ db: import('knex').Knex, clock: { now: () => Date } }} deps */
export function createLockout({ db, clock }) {
  /**
   * Reserves one password check before it runs (QR2-F-01): under a row lock, a locked account is refused, otherwise
   * the attempt is counted as a failure in advance and the account locks when the count reaches the threshold. A
   * burst of parallel requests therefore gets at most LOCK_THRESHOLD real password checks per window.
   * @param {string} userId @returns {Promise<{ blocked: boolean, lockedNow: boolean }>}
   */
  function reserveAttempt(userId) {
    return db.transaction(async (tx) => {
      const user = await repo.lockUser(tx, userId);
      const now = clock.now();
      if (!user || (user.locked_until && user.locked_until > now)) return { blocked: true, lockedNow: false };
      const inWindow =
        user.first_failed_login_at && now.getTime() - user.first_failed_login_at.getTime() < WINDOW_MS;
      const count = inWindow ? user.failed_login_count + 1 : 1;
      const lockedNow = count >= LOCK_THRESHOLD;
      await repo.updateUser(tx, user.id, {
        failed_login_count: count,
        first_failed_login_at: inWindow ? user.first_failed_login_at : now,
        locked_until: lockedNow ? new Date(now.getTime() + WINDOW_MS) : user.locked_until,
      });
      return { blocked: false, lockedNow };
    });
  }

  /** A correct password gives its reservation back (and the lock it set, if the count drops below the threshold). @param {string} userId @param {{ lockedNow: boolean }} reservation */
  function releaseAttempt(userId, reservation) {
    return db.transaction(async (tx) => {
      const user = await repo.lockUser(tx, userId);
      if (!user) return;
      const count = Math.max(user.failed_login_count - 1, 0);
      const unlock = reservation.lockedNow && count < LOCK_THRESHOLD;
      await repo.updateUser(tx, user.id, {
        failed_login_count: count,
        ...(unlock ? { locked_until: null } : {}),
      });
    });
  }

  /** Audits a failed password check in each tenant of the user, and the lock when this attempt set it. @param {UserRow} user @param {boolean} lockedNow @param {string} [action] */
  function auditFailure(user, lockedNow, action = 'user.login_failed') {
    return db.transaction(async (tx) => {
      for (const { organization_id: orgId } of await repo.activeMemberships(tx, user.id)) {
        await setTenant(tx, orgId); // each event is written inside its own tenant (row-level security)
        await audit.record(tx, {
          orgId,
          actorType: 'ANONYMOUS',
          action,
          entityType: 'user',
          entityId: user.id,
        });
        if (lockedNow)
          await audit.record(tx, {
            orgId,
            actorType: 'SYSTEM',
            action: 'user.locked',
            entityType: 'user',
            entityId: user.id,
          });
      }
    });
  }

  /** Counts a failure that happened after a successful password check (for example no matching organization). @param {UserRow} user */
  async function recordFailure(user) {
    const r = await reserveAttempt(user.id);
    await auditFailure(user, r.lockedNow);
  }

  return { reserveAttempt, releaseAttempt, auditFailure, recordFailure };
}
