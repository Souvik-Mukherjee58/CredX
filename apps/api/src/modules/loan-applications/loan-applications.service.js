// loan-applications service (FR-APP-01 to FR-APP-04): create, edit DRAFT, and state transitions with If-Match,
// one state-history row and one audit event per transition, in the same transaction.
import { AppError, businessRule, notFound } from '@credx/contracts/errors';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation } from '../../platform/db.js';
import { currentContext } from '../../platform/context.js';
import { assertVersion } from '../../platform/concurrency.js';
import {
  referenceNo,
  toApplicationDto,
  toHistoryDto,
  assertWithinProduct,
  checkTransition,
} from './model.js';
import { TERMINAL } from './state-machine.js';
import * as repo from './loan-applications.repository.js';
import * as audit from '../audit/index.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./loan-applications.repository.js').ApplicationRow} ApplicationRow */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').LoanApplicationCreate>} ApplicationCreate */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').LoanApplicationUpdate>} ApplicationPatch */
/** @typedef {{ userId: string, permissions: string[] }} UserActor */
/** @typedef {{ actorType: 'USER' | 'SYSTEM' | 'INTEGRATION', userId?: string, permissions: string[] }} Actor */
/** @typedef {(tx: Tx, row: ApplicationRow, orgId: string) => Promise<void>} TransitionGuard */
/** @typedef {(app: ApplicationRow, orgId: string) => Promise<void>} SubmitHook */
/** @typedef {{ id: string, action: string, version: number | null, reason?: string }} TransitionRequest */

/**
 * @param {{ db: import('knex').Knex, organizations: import('../organizations/index.js').OrganizationsService,
 *   borrowers: import('../borrowers/index.js').BorrowersService, products: import('../loan-products/index.js').LoanProductsService,
 *   clock: { now: () => Date } }} deps
 */
export function createLoanApplicationsService({ db, organizations, borrowers, products, clock }) {
  /** Guards registered by later modules (consent at SDE-2). @type {TransitionGuard[]} */
  const submitGuards = [];
  /** @type {SubmitHook[]} */
  const afterSubmit = [];

  // A borrower with a non-terminal application cannot be deleted (05 Module boundaries, rule 5).
  borrowers.registerDeletionGuard(async (tx, orgId, borrowerId) => {
    if (await repo.openForBorrower(tx, orgId, borrowerId, TERMINAL))
      throw businessRule('The borrower has an open application.');
  });

  /** @param {Tx} tx @param {Record<string, unknown>} h */
  const writeHistory = (tx, h) =>
    repo.insertHistory(tx, { id: uuidv7(), request_id: currentContext()?.requestId ?? null, ...h });

  /** Retries the reference number on the rare collision. @param {Tx} tx @param {Record<string, unknown>} base */
  async function insertWithReference(tx, base) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const sp = await tx.transaction();
      try {
        const row = await repo.insert(sp, { ...base, reference_no: referenceNo(clock.now()) });
        await sp.commit();
        return row;
      } catch (err) {
        await sp.rollback();
        if (!isUniqueViolation(err, 'uq_loan_applications_organization_id_reference_no')) throw err;
      }
    }
    throw new AppError('CONFLICT', 'Could not allocate a reference number; retry.');
  }

  /** @param {Tx} tx @param {string} orgId @param {ApplicationCreate} input */
  async function eligibleProduct(tx, orgId, input) {
    const borrower = await borrowers.requireActive(tx, orgId, input.borrowerId);
    // An unknown or foreign product id is 404, like any foreign id in a body (multi-tenancy, body injection).
    const product = await products.requireProduct(tx, orgId, input.productId);
    assertWithinProduct(product, input.amount, input.tenureMonths);
    if (!product.eligibleBorrowerTypes.includes(borrower.type))
      throw businessRule('The borrower type is not eligible for this product.');
    return { borrower, product };
  }

  /** @param {ApplicationCreate} input @param {UserActor} actor */
  function create(input, actor) {
    return inTenantTx(db, async (tx, orgId) => {
      const { borrower, product } = await eligibleProduct(tx, orgId, input);
      const row = await insertWithReference(tx, {
        organization_id: orgId,
        id: uuidv7(),
        borrower_id: borrower.id,
        product_id: product.id,
        amount_minor: input.amount.amountMinor,
        currency: input.amount.currency,
        tenure_months: input.tenureMonths,
        purpose: input.purpose,
        created_by: actor.userId,
      });
      await organizations.lockFinancialSettings(tx, orgId);
      await writeHistory(tx, {
        organization_id: orgId,
        application_id: row.id,
        from_status: null,
        to_status: 'DRAFT',
        action: 'create',
        actor_type: 'USER',
        actor_id: actor.userId,
        application_version: 1,
      });
      const dto = toApplicationDto(row, actor.permissions);
      await audit.record(tx, {
        orgId,
        actorId: actor.userId,
        action: 'application.created',
        entityType: 'loan_application',
        entityId: row.id,
        after: dto,
      });
      return dto;
    });
  }

  /** @param {Tx} tx @param {string} orgId @param {string} id */
  async function lock(tx, orgId, id) {
    const row = await repo.lock(tx, orgId, id);
    if (!row) throw notFound('Loan application');
    return row;
  }

  /** @param {{ id: string, version: number, patch: ApplicationPatch }} change @param {UserActor} actor */
  function update({ id, version, patch }, actor) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await lock(tx, orgId, id);
      assertVersion(row.version, version);
      if (row.status !== 'DRAFT')
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Application is ${row.status}; only DRAFT can be edited.`,
        );
      const product = await products.requireProduct(tx, orgId, patch.productId ?? row.product_id);
      const amount = patch.amount ?? { amountMinor: row.amount_minor, currency: row.currency };
      const tenure = patch.tenureMonths ?? row.tenure_months;
      assertWithinProduct(product, amount, tenure);
      const saved = await repo.update(tx, orgId, id, {
        product_id: product.id,
        amount_minor: amount.amountMinor,
        tenure_months: tenure,
        purpose: patch.purpose ?? row.purpose,
        version: row.version + 1,
      });
      const dto = toApplicationDto(saved, actor.permissions);
      await audit.record(tx, {
        orgId,
        actorId: actor.userId,
        action: 'application.updated',
        entityType: 'loan_application',
        entityId: id,
        before: toApplicationDto(row, []),
        after: dto,
      });
      return dto;
    });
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
  }

  /**
   * Applies a state-machine action in one transaction with its history row and audit event.
   * @param {TransitionRequest} request @param {Actor} actor @param {TransitionGuard} [guard]
   */
  function transition(request, actor, guard) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await lock(tx, orgId, request.id);
      const to = checkTransition(row, request.action, request.version, { reason: request.reason });
      if (guard) await guard(tx, row, orgId);
      const saved = await repo.update(tx, orgId, request.id, {
        status: to,
        version: row.version + 1,
        ...(to === 'SUBMITTED' && !row.submitted_at ? { submitted_at: clock.now() } : {}),
      });
      await recordTransition(tx, { orgId, row, saved, request, actor });
      return { dto: toApplicationDto(saved, actor.permissions), row: saved };
    });
  }

  /** @type {Record<string, TransitionGuard>} */
  const userGuards = {
    async submit(tx, row, orgId) {
      const product = await products.requireProduct(tx, orgId, row.product_id);
      assertWithinProduct(
        product,
        { amountMinor: row.amount_minor, currency: row.currency },
        row.tenure_months,
      );
      for (const g of submitGuards) await g(tx, row, orgId);
    },
  };

  /** User actions from the API: the guard for the action, then the after-submit hooks. @param {TransitionRequest} request @param {UserActor} actor */
  async function act(request, actor) {
    const { dto, row } = await transition(
      request,
      { actorType: 'USER', ...actor },
      userGuards[request.action],
    );
    if (request.action === 'submit') for (const hook of afterSubmit) await hook(row, row.organization_id);
    return dto;
  }

  /** @param {string} id @param {string[]} permissions */
  function get(id, permissions) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await repo.find(tx, orgId, id);
      if (!row) throw notFound('Loan application');
      return toApplicationDto(row, permissions);
    });
  }

  /** @param {import('../../platform/db.js').PageRequest & repo.ApplicationFilter} query @param {string[]} permissions */
  function list(query, permissions) {
    return inTenantTx(db, async (tx, orgId) => {
      const page = await repo.list(tx, orgId, query);
      return { data: page.rows.map((r) => toApplicationDto(r, permissions)), nextCursor: page.nextCursor };
    });
  }

  /** @param {string} id @param {{ limit: number, cursor?: string }} page */
  function history(id, page) {
    return inTenantTx(db, async (tx, orgId) => {
      if (!(await repo.find(tx, orgId, id))) throw notFound('Loan application');
      const result = await repo.history(tx, orgId, id, page);
      return { data: result.rows.map(toHistoryDto), nextCursor: result.nextCursor };
    });
  }

  return {
    create,
    update,
    get,
    list,
    history,
    transition,
    act,
    belongsToBorrower: repo.belongsToBorrower,
    countsByStatus: repo.countsByStatus,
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
/** @typedef {ReturnType<typeof createLoanApplicationsService>} LoanApplicationsService */
