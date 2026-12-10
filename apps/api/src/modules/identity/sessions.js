// Sessions: access token plus rotating refresh token families (FR-IAM-02, FR-IAM-03, FR-IAM-06, ADR-0011).
import { AppError, unauthenticated } from '@credx/contracts/errors';
import { uuidv7, randomToken, sha256 } from '../../platform/ids.js';
import { extendContext } from '../../platform/context.js';
import * as repo from './identity.repository.js';
import * as audit from '../audit/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const REFRESH_TTL_MS = 7 * DAY_MS;
export const FAMILY_TTL_MS = 30 * DAY_MS;

/**
 * @param {{ tokens: import('../../platform/tokens.js').TokenService, clock: { now: () => Date } }} deps
 */
export function createSessions({ tokens, clock }) {
  /**
   * Inserts a refresh token and builds the Session body.
   * @param {import('knex').Knex.Transaction} tx
   * @param {{ orgId: string, userId: string, familyId?: string, familyExpiresAt?: Date, ip?: string | null, userAgent?: string | null }} s
   */
  async function issue(tx, s) {
    const m = await repo.findMembership(tx, s.orgId, s.userId);
    const user = await repo.findUserById(tx, s.userId);
    const now = clock.now();
    const familyExpiresAt = s.familyExpiresAt ?? new Date(now.getTime() + FAMILY_TTL_MS);
    const expiresAt = new Date(Math.min(now.getTime() + REFRESH_TTL_MS, familyExpiresAt.getTime()));
    const refreshToken = randomToken();
    const id = uuidv7();
    const familyId = s.familyId ?? uuidv7();
    await repo.insertRefreshToken(tx, {
      organization_id: s.orgId,
      id,
      user_id: s.userId,
      family_id: familyId,
      token_hash: sha256(refreshToken),
      expires_at: expiresAt,
      family_expires_at: familyExpiresAt,
      ip: s.ip ?? null,
      user_agent: s.userAgent ?? null,
    });
    extendContext({ familyId });
    const session = {
      accessToken: tokens.signAccess({ userId: s.userId, orgId: s.orgId, roleVersion: m.role_version }),
      tokenType: 'Bearer',
      expiresIn: tokens.ttlSeconds,
      user: { id: user.id, email: user.email, fullName: user.full_name },
      organization: { id: s.orgId, name: m.org_name, slug: m.org_slug },
      role: m.role_name,
      permissions: await repo.rolePermissions(tx, m.role_id),
    };
    return { id, session, refreshToken, familyId };
  }

  /**
   * Rotates a refresh token. A token already rotated means reuse: the whole family is revoked (FR-IAM-03).
   * @param {import('knex').Knex} db
   * @param {string} presented
   * @param {{ ip?: string | null, userAgent?: string | null }} client
   */
  async function rotate(db, presented, client) {
    const outcome = await db.transaction(async (tx) => {
      const old = await repo.findRefreshTokenForUpdate(tx, sha256(presented));
      if (!old || old.revoked_at) return { error: true };
      if (old.replaced_by) {
        await repo.revokeFamily(tx, old.family_id, 'REUSE_DETECTED');
        await audit.record(tx, {
          orgId: old.organization_id,
          actorType: 'SYSTEM',
          action: 'refresh_token.reuse_detected',
          entityType: 'user',
          entityId: old.user_id,
          after: { familyId: old.family_id },
        });
        return { error: true };
      }
      const now = clock.now();
      if (old.expires_at <= now || old.family_expires_at <= now) return { error: true };
      const m = await repo.findMembership(tx, old.organization_id, old.user_id);
      if (!m || m.status !== 'ACTIVE' || m.org_status !== 'ACTIVE') return { error: true };
      const next = await issue(tx, {
        orgId: old.organization_id,
        userId: old.user_id,
        familyId: old.family_id,
        familyExpiresAt: old.family_expires_at,
        ...client,
      });
      await tx('refresh_tokens').where({ id: old.id }).update({ replaced_by: next.id });
      return { error: false, next };
    });
    if (outcome.error || !outcome.next) throw unauthenticated();
    return outcome.next;
  }

  /**
   * Revokes the presented token if it belongs to the caller (FR-IAM-06).
   * @param {import('knex').Knex} db @param {string | undefined} presented @param {{ userId: string, orgId: string }} auth
   */
  async function logout(db, presented, auth) {
    await db.transaction(async (tx) => {
      if (presented) {
        await tx('refresh_tokens')
          .where({ token_hash: sha256(presented), user_id: auth.userId, organization_id: auth.orgId })
          .whereNull('revoked_at')
          .update({ revoked_at: tx.fn.now(), revoked_reason: 'LOGOUT' });
      }
      await audit.record(tx, {
        orgId: auth.orgId,
        actorId: auth.userId,
        action: 'user.logged_out',
        entityType: 'user',
        entityId: auth.userId,
      });
    });
  }

  /** @param {import('knex').Knex} db @param {{ userId: string, orgId: string }} auth */
  async function logoutAll(db, auth) {
    await db.transaction(async (tx) => {
      await repo.revokeUserSessions(tx, auth.userId, 'LOGOUT_ALL');
      await audit.record(tx, {
        orgId: auth.orgId,
        actorId: auth.userId,
        action: 'user.logged_out_all',
        entityType: 'user',
        entityId: auth.userId,
      });
    });
  }

  return { issue, rotate, logout, logoutAll };
}

/** @param {string | undefined} csrf */
export function requireCsrf(csrf) {
  if (!csrf) throw new AppError('FORBIDDEN', 'X-CSRF header is required.');
}
