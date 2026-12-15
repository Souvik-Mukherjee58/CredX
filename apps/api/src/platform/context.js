// Request and tenant context through AsyncLocalStorage (multi-tenancy layer 2).
import { AsyncLocalStorage } from 'node:async_hooks';

/** @typedef {{ key: string, hash: Buffer, status: number, stored: boolean }} PendingIdempotency */
/**
 * @typedef {{ requestId: string, orgId?: string, userId?: string, familyId?: string | null, ip?: string | null,
 *   userAgent?: string | null, idempotency?: PendingIdempotency }} RequestContext
 */

const storage = new AsyncLocalStorage();

/** @template T @param {RequestContext} ctx @param {() => T} fn @returns {T} */
export function runWithContext(ctx, fn) {
  return storage.run(ctx, fn);
}

/** @returns {RequestContext | undefined} */
export function currentContext() {
  return storage.getStore();
}

/** Adds fields to the current context (used by tenantContext after authentication). @param {Partial<RequestContext>} fields */
export function extendContext(fields) {
  const ctx = storage.getStore();
  if (ctx) Object.assign(ctx, fields);
}

export class MissingTenantContextError extends Error {
  constructor() {
    super('Tenant context is missing; refusing to run a tenant query.');
    this.name = 'MissingTenantContextError';
  }
}

/** The current tenant. Throws before any query runs if there is none. @returns {string} */
export function requireOrgId() {
  const orgId = storage.getStore()?.orgId;
  if (!orgId) throw new MissingTenantContextError();
  return orgId;
}
