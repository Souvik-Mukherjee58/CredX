// Sessions: access token plus rotating refresh token families (FR-IAM-02, FR-IAM-03, FR-IAM-06, ADR-0011), with a
// short grace window bound to the client for tabs that refresh together.
import { unauthenticated } from '@credx/contracts/errors';
import { uuidv7, randomToken, sha256 } from '../../platform/ids.js';
import { extendContext } from '../../platform/context.js';
import { inOrgTx, setTenant } from '../../platform/db.js';
import * as repo from './identity.repository.js';
import * as audit from '../audit/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The token was issued to this client: same IP and user agent. @param {{ ip: string | null, user_agent: string | null }} t @param {{ ip?: string | null, userAgent?: string | null }} c */
const sameClient = (t, c) =>
  (t.ip ?? null) === (c.ip ?? null) && (t.user_agent ?? null) === (c.userAgent ?? null);
/** @param {{ status: string, org_status: string }} m */
const isActive = (m) => m.status === 'ACTIVE' && m.org_status === 'ACTIVE';
export const REFRESH_TTL_MS = 7 * DAY_MS;
export const FAMILY_TTL_MS = 30 * DAY_MS;
/** Grace window for a rotated token presented again by the same client (two tabs refreshing together). */
export const GRACE_MS = 10_000;
/** Extra successors one rotated token may get inside the grace window (one per extra tab). */
export const MAX_GRACE_REISSUES = 2;

/**
 * @param {{ tokens: import('../../platform/tokens.js').TokenService, clock: { now: () => Date } }} deps
 */
export function createSessions({ tokens, clock }) {
  /**
   * Inserts a refresh token and builds the Session body. Only an active member of an active organization gets one.
   * @param {import('knex').Knex.Transaction} tx
   * @param {{ orgId: string, userId: string, familyId?: string, familyExpiresAt?: Date, ip?: string | null, userAgent?: string | null }} s
   */
  async function issue(tx, s) {
    const m = await repo.findMembership(tx, s.orgId, s.userId);
    const user = await repo.findUserById(tx, s.userId);
    if (!user || !m || !isActive(m)) throw unauthenticated();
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
    /** @type {import('@credx/contracts/responses').Session} */
    const session = {
      accessToken: tokens.signAccess({
        userId: s.userId,
        orgId: s.orgId,
        sessionId: familyId,
        roleVersion: m.role_version,
      }),
      tokenType: 'Bearer',
      expiresIn: tokens.ttlSeconds,
      user: { id: user.id, email: user.email, fullName: user.full_name },
      organization: { id: s.orgId, name: m.org_name, slug: m.org_slug, timeZone: m.org_time_zone },
      role: m.role_name,
      permissions: await repo.rolePermissions(tx, m.role_id),
    };
    return { id, session, refreshToken, familyId };
  }

  /** @typedef {{ ip?: string | null, userAgent?: string | null }} Client */
  /** @typedef {import('./identity.repository.js').RefreshTokenRow} TokenRow */
  /** @typedef {{ error: true } | { error: false, next: Awaited<ReturnType<typeof issue>> }} Outcome */

  /**
   * A new token in the presented token's family, if the token, its family and the membership are all still valid.
   * @param {import('knex').Knex.Transaction} tx @param {TokenRow} old @param {Client} client @returns {Promise<Outcome>}
   */
  async function successor(tx, old, client) {
    const now = clock.now();
    if (old.expires_at <= now || old.family_expires_at <= now) return { error: true };
    const m = await repo.findMembership(tx, old.organization_id, old.user_id);
    if (!m || !isActive(m)) return { error: true };
    const next = await issue(tx, {
      orgId: old.organization_id,
      userId: old.user_id,
      familyId: old.family_id,
      familyExpiresAt: old.family_expires_at,
      ...client,
    });
    return { error: false, next };
  }

  /**
   * The grace window (two tabs of one browser refreshing together): a rotated token presented again within GRACE_MS of
   * its rotation, at most MAX_GRACE_REISSUES times, by the same client (IP and user agent) that received its successor.
   * @param {import('knex').Knex.Transaction} tx @param {TokenRow} old @param {Client} client
   */
  async function inGrace(tx, old, client) {
    if (!old.replaced_by || !old.replaced_at || old.grace_reissues >= MAX_GRACE_REISSUES) return false;
    if (clock.now().getTime() - old.replaced_at.getTime() > GRACE_MS) return false;
    const next = await repo.findRefreshToken(tx, old.organization_id, old.replaced_by);
    return next !== undefined && sameClient(next, client);
  }

  /** @param {import('knex').Knex.Transaction} tx @param {TokenRow} old @param {string} action */
  const auditToken = (tx, old, action) =>
    audit.record(tx, {
      orgId: old.organization_id,
      actorType: 'SYSTEM',
      action,
      entityType: 'user',
      entityId: old.user_id,
      after: { familyId: old.family_id },
    });

  /**
   * A rotated token presented again: a reissue inside the grace window, otherwise reuse, which revokes the family.
   * @param {import('knex').Knex.Transaction} tx @param {TokenRow} old @param {Client} client @returns {Promise<Outcome>}
   */
  async function presentedAgain(tx, old, client) {
    if (await inGrace(tx, old, client)) {
      const outcome = await successor(tx, old, client);
      if (outcome.error) return outcome;
      await repo.countGraceReissue(tx, old.organization_id, old.id);
      await auditToken(tx, old, 'refresh_token.grace_reissued');
      return outcome;
    }
    await repo.revokeFamily(tx, old.family_id, 'REUSE_DETECTED');
    await auditToken(tx, old, 'refresh_token.reuse_detected');
    return { error: true };
  }

  /**
   * Rotates a refresh token (FR-IAM-03). A token already rotated is reuse and revokes the whole family, unless it is
   * inside the grace window. Every step runs under the user's session lock, so it never races a logout or revocation.
   * @param {import('knex').Knex} db
   * @param {string} presented
   * @param {Client} client
   */
  async function rotate(db, presented, client) {
    const hash = sha256(presented);
    /** @type {Outcome} */
    const outcome = await db.transaction(async (tx) => {
      // The token hash names the tenant (platform function); everything after runs inside that tenant (RLS).
      const orgId = await repo.refreshTokenTenant(tx, hash);
      if (!orgId) return { error: true };
      await setTenant(tx, orgId);
      const owner = await repo.findRefreshTokenUser(tx, orgId, hash);
      if (!owner) return { error: true };
      await repo.lockUserSessions(tx, owner.user_id);
      const old = await repo.findRefreshTokenForUpdate(tx, orgId, hash);
      if (!old || old.revoked_at) return { error: true };
      if (old.replaced_by) return presentedAgain(tx, old, client);
      const result = await successor(tx, old, client);
      if (!result.error)
        await repo.markReplaced(tx, old.organization_id, {
          id: old.id,
          replacedBy: result.next.id,
          at: clock.now(),
        });
      return result;
    });
    if (outcome.error) throw unauthenticated();
    return outcome.next;
  }

  /**
   * Ends sessions of one user in one organization: `sessionId`, and the one `presented` (a refresh token's hash) belongs
   * to. A whole family each, so a refresh that raced the logout cannot leave a live successor behind.
   * @param {import('knex').Knex} db @param {{ orgId: string, userId: string, sessionId?: string, presented?: Buffer }} s
   */
  async function endSessions(db, { orgId, userId, sessionId, presented }) {
    await inOrgTx(db, orgId, async (tx) => {
      await repo.lockUserSessions(tx, userId);
      const cookieFamily = presented && (await repo.findPresentedFamily(tx, orgId, userId, presented));
      const families = new Set([sessionId, cookieFamily].filter((id) => id !== undefined));
      if (families.size === 0) return; // somebody else's cookie
      for (const familyId of families) await repo.revokeFamily(tx, familyId, 'LOGOUT');
      await audit.record(tx, {
        orgId,
        actorId: userId,
        action: 'user.logged_out',
        entityType: 'user',
        entityId: userId,
      });
    });
  }

  /**
   * Logout (FR-IAM-06): ends the session of the access token. The presented cookie's goes too: when it is the caller's
   * but of another session (a login in another tab, also to another organization), that one loses its only cookie here.
   * @param {import('knex').Knex} db @param {string | undefined} cookie
   * @param {{ userId: string, orgId: string, sessionId: string }} auth
   */
  async function logout(db, cookie, { userId, orgId, sessionId }) {
    const presented = cookie ? sha256(cookie) : undefined;
    await endSessions(db, { orgId, userId, sessionId, presented });
    const cookieOrg = presented && (await repo.refreshTokenTenant(db, presented));
    if (cookieOrg && cookieOrg !== orgId) await endSessions(db, { orgId: cookieOrg, userId, presented });
  }

  /** @param {import('knex').Knex} db @param {{ userId: string, orgId: string }} auth */
  async function logoutAll(db, auth) {
    await inOrgTx(db, auth.orgId, async (tx) => {
      await repo.lockUserSessions(tx, auth.userId);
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
