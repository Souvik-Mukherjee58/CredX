// State transitions of a loan application (FR-APP-02, FR-APP-03): one locked row, one state-history row and one
// audit event per transition, in the same transaction. Legality comes from the pure state machine (model.js).
import { AppError, forbidden, notFound } from '@credx/contracts/errors';
import { inTenantTx } from '../../platform/db.js';
import { uuidv7 } from '../../platform/ids.js';
import { recordResponse } from '../../platform/idempotency.js';
import { currentContext } from '../../platform/context.js';
import { toApplicationDto, assertWithinProduct, checkTransition } from './model.js';
import * as repo from './loan-applications.repository.js';
import * as audit from '../audit/index.js';
import { enqueue } from '../../platform/outbox.js';

export const APPLICATION_TOPIC = 'credx.loan-applications.v1';
/**
 * Domain events published per action (10 Event architecture, topic catalogue). Others stay unpublished.
 * @type {Record<string, string>}
 */
const EVENTS = {
  submit: 'loan_application.submitted',
  withdraw: 'loan_application.withdrawn',
  create_case: 'loan_application.assessed',
  approve: 'loan_application.approved',
  approve_with_conditions: 'loan_application.conditionally_approved',
  reject: 'loan_application.rejected',
  refer_to_checker: 'loan_application.referred_to_checker',
  checker_approve: 'loan_application.approved',
  checker_approve_with_conditions: 'loan_application.conditionally_approved',
  checker_return: 'loan_application.returned_to_underwriter',
  conditions_met: 'loan_application.conditions_met',
  expire: 'loan_application.expired',
};

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./loan-applications.repository.js').ApplicationRow} ApplicationRow */
/** @typedef {{ actorType: 'USER' | 'SYSTEM' | 'INTEGRATION', userId?: string, permissions: string[] }} Actor */
/** @typedef {(tx: Tx, row: ApplicationRow, orgId: string) => Promise<void>} TransitionGuard */
/** @typedef {(app: ApplicationRow, orgId: string) => Promise<void>} SubmitHook */
/** @typedef {{ id: string, action: string, version: number | null, reason?: string, guard?: TransitionGuard,
 *   locked?: ApplicationRow, permission?: string }} TransitionRequest `locked`: the current row, when the caller's
 *   transaction already locked it; `permission`: what the acting member must still hold */
/**
 * Work that must commit with a transition (closing an underwriting case on withdraw), run inside its transaction.
 * @typedef {(tx: Tx, t: { orgId: string, row: ApplicationRow, saved: ApplicationRow, request: TransitionRequest, actor: Actor }) => Promise<void>} TransitionEffect
 */

/** @param {Tx} tx @param {Record<string, unknown>} h */
export const writeHistory = (tx, h) =>
  repo.insertHistory(tx, { id: uuidv7(), request_id: currentContext()?.requestId ?? null, ...h });

/** @param {Tx} tx @param {string} orgId @param {string} id */
export async function lockApplication(tx, orgId, id) {
  const row = await repo.lock(tx, orgId, id);
  if (!row) throw notFound('Loan application');
  return row;
}

/** @param {Tx} tx @param {{ orgId: string, row: ApplicationRow, saved: ApplicationRow, request: TransitionRequest, actor: Actor }} t */
async function recordTransition(tx, { orgId, row, saved, request, actor }) {
  const reason = request.reason ?? null;
  await writeHistory(tx, {
    organization_id: orgId,
    application_id: row.id,
    from_status: row.status,
    to_status: saved.status,
    action: request.action,
    reason,
    actor_type: actor.actorType,
    actor_id: actor.userId ?? null,
    application_version: saved.version,
  });
  await audit.record(tx, {
    orgId,
    actorType: actor.actorType,
    actorId: actor.userId ?? null,
    action: 'application.state_changed',
    entityType: 'loan_application',
    entityId: row.id,
    before: { status: row.status },
    after: { status: saved.status, action: request.action, reason },
  });
  const eventType = EVENTS[request.action];
  if (eventType)
    await enqueue(tx, orgId, {
      aggregateType: 'loan_application',
      aggregateId: row.id,
      eventType,
      topic: APPLICATION_TOPIC,
      payload: {
        applicationId: row.id,
        fromStatus: row.status,
        toStatus: saved.status,
        applicationVersion: saved.version,
        amount: { amountMinor: saved.amount_minor, currency: saved.currency },
      },
    });
}

/**
 * @param {{ db: import('knex').Knex, borrowers: import('../borrowers/index.js').BorrowersService,
 *   products: import('../loan-products/index.js').LoanProductsService,
 *   clock: { now: () => Date }, members?: import('../identity/index.js').MembersAccess }} deps
 */
export function createTransitions({ db, borrowers, products, clock, members }) {
  /**
   * The acting member's row, share-locked, still active and still holding the permission of the action: a change
   * committed after the request's access check is seen here.
   * @param {Tx} tx @param {string} orgId @param {string} userId @param {string} [permission]
   */
  async function lockActingMember(tx, orgId, userId, permission) {
    if (!members) return;
    const access = await members.lockAccess(tx, orgId, userId);
    if (access?.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    if (permission && !access.permissions.includes(permission))
      throw forbidden('You no longer hold this permission.');
  }

  /** Guards registered by later modules (consent at SDE-2). @type {TransitionGuard[]} */
  const submitGuards = [];
  /** @type {SubmitHook[]} */
  const afterSubmit = [];
  /** @type {TransitionEffect[]} */
  const effects = [];

  /**
   * Applies a state-machine action inside the caller's transaction: row lock, legality and If-Match, the state
   * history row, the audit event, the outbox event and every registered effect.
   * @param {Tx} tx @param {string} orgId @param {TransitionRequest} request @param {Actor} actor
   * @returns {Promise<ApplicationRow>}
   */
  async function applyInTx(tx, orgId, request, actor) {
    // The acting member's row first (a share lock), before the application: the history row's foreign key would take a
    // key-share lock on it after the application lock, the reverse of a deactivation.
    if (actor.actorType === 'USER' && actor.userId)
      await lockActingMember(tx, orgId, actor.userId, request.permission);
    const row = request.locked ?? (await lockApplication(tx, orgId, request.id));
    const to = checkTransition(row, request.action, request.version, { reason: request.reason });
    if (request.guard) await request.guard(tx, row, orgId);
    const final = ['APPROVED', 'CONDITIONALLY_APPROVED', 'REJECTED'].includes(to);
    const saved = await repo.update(tx, orgId, request.id, {
      status: to,
      version: row.version + 1,
      ...(to === 'SUBMITTED' && !row.submitted_at ? { submitted_at: clock.now() } : {}),
      // The credit decision's time: kept when its conditions are confirmed later (CONDITIONALLY_APPROVED to APPROVED).
      ...(final && !row.decided_at ? { decided_at: clock.now() } : {}),
    });
    await recordTransition(tx, { orgId, row, saved, request, actor });
    for (const effect of effects) await effect(tx, { orgId, row, saved, request, actor });
    return saved;
  }

  /**
   * Applies a state-machine action in one transaction with its history row and audit event.
   * @param {TransitionRequest} request @param {Actor} actor @param {TransitionGuard} [guard]
   */
  function transition(request, actor, guard) {
    return inTenantTx(db, async (tx, orgId) => {
      const saved = await applyInTx(tx, orgId, { ...request, guard }, actor);
      const dto = toApplicationDto(saved, actor.permissions);
      await recordResponse(tx, orgId, dto);
      return { dto, row: saved };
    });
  }

  /** @type {Record<string, TransitionGuard>} */
  const userGuards = {
    async submit(tx, row, orgId) {
      const product = await products.requireProduct(tx, orgId, row.product_id);
      const borrower = await borrowers.requireActive(tx, orgId, row.borrower_id);
      assertWithinProduct(
        product,
        { amountMinor: row.amount_minor, currency: row.currency },
        row.tenure_months,
        borrower.type,
      );
      for (const g of submitGuards) await g(tx, row, orgId);
    },
  };

  /** User actions from the API: the guard for the action, then the after-submit hooks. @param {TransitionRequest} request @param {{ userId: string, permissions: string[] }} actor */
  async function act(request, actor) {
    const { dto, row } = await transition(
      { ...request, permission: 'applications:submit' },
      { actorType: 'USER', ...actor },
      userGuards[request.action],
    );
    if (request.action === 'submit') for (const hook of afterSubmit) await hook(row, row.organization_id);
    return dto;
  }

  return {
    transition,
    applyInTx,
    act,
    /** @param {TransitionEffect} e */
    onTransition: (e) => {
      effects.push(e);
    },
    /** @param {TransitionGuard} g */
    registerSubmitGuard: (g) => {
      submitGuards.push(g);
    },
    /** @param {SubmitHook} h */
    onSubmitted: (h) => {
      afterSubmit.push(h);
    },
  };
}
