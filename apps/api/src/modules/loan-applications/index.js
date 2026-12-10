// loan-applications module (FR-APP-01 to FR-APP-04): create, edit DRAFT, submit and withdraw with If-Match,
// one state-history row and one audit event per transition, in the same transaction.
import { AppError, businessRule, notFound } from '@credx/contracts/errors';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation, paginate } from '../../platform/db.js';
import { currentContext } from '../../platform/context.js';
import { assertVersion } from '../../http/router.js';
import {
  referenceNo,
  toApplicationDto,
  toHistoryDto,
  assertWithinProduct,
  checkTransition,
} from './model.js';
import { applicationRoutes } from './routes.js';
import { TERMINAL } from './state-machine.js';
import * as audit from '../audit/index.js';

export { toApplicationDto };

/**
 * @param {{ db: import('knex').Knex, organizations: import('../organizations/index.js').OrganizationsService,
 *   borrowers: import('../borrowers/index.js').BorrowersService, products: import('../loan-products/index.js').LoanProductsService,
 *   clock: { now: () => Date } }} deps
 */
export function createLoanApplicationsModule({ db, organizations, borrowers, products, clock }) {
  /** @param {import('knex').Knex.Transaction} tx @param {any} h */
  async function writeHistory(tx, h) {
    await tx('application_state_history').insert({
      id: uuidv7(),
      request_id: currentContext()?.requestId ?? null,
      ...h,
    });
  }

  // A borrower with a non-terminal application cannot be deleted (05 Module boundaries, rule 5).
  borrowers.registerDeletionGuard(async (tx, orgId, borrowerId) => {
    const open = await tx('loan_applications')
      .where({ organization_id: orgId, borrower_id: borrowerId })
      .whereNotIn('status', TERMINAL)
      .first('id');
    if (open) throw businessRule('The borrower has an open application.');
  });

  /** @param {any} input @param {{ userId: string, permissions: string[] }} actor */
  function create(input, actor) {
    return inTenantTx(db, async (tx, orgId) => {
      const borrower = await borrowers.requireActive(tx, orgId, input.borrowerId);
      // An unknown or foreign product id is 404, like any foreign id in a body (multi-tenancy, body injection).
      const product = await products.requireProduct(tx, orgId, input.productId);
      assertWithinProduct(product, input.amount, input.tenureMonths);
      if (!product.eligibleBorrowerTypes.includes(borrower.type))
        throw businessRule('The borrower type is not eligible for this product.');
      const id = uuidv7();
      const base = {
        organization_id: orgId,
        id,
        borrower_id: borrower.id,
        product_id: product.id,
        amount_minor: input.amount.amountMinor,
        currency: input.amount.currency,
        tenure_months: input.tenureMonths,
        purpose: input.purpose,
        created_by: actor.userId,
      };
      const row = await insertWithReference(tx, base);
      await organizations.lockFinancialSettings(tx, orgId);
      await writeHistory(tx, {
        organization_id: orgId,
        application_id: id,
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
        entityId: id,
        after: dto,
      });
      return dto;
    });
  }

  /** Retries the reference number on the rare collision. @param {import('knex').Knex.Transaction} tx @param {Record<string, unknown>} base */
  async function insertWithReference(tx, base) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const sp = await tx.transaction();
      try {
        const [row] = await sp('loan_applications')
          .insert({ ...base, reference_no: referenceNo(clock.now()) })
          .returning('*');
        await sp.commit();
        return row;
      } catch (err) {
        await sp.rollback();
        if (!isUniqueViolation(err, 'uq_loan_applications_organization_id_reference_no')) throw err;
      }
    }
    throw new AppError('CONFLICT', 'Could not allocate a reference number; retry.');
  }

  /** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id */
  async function lock(tx, orgId, id) {
    const row = await tx('loan_applications').where({ organization_id: orgId, id }).forUpdate().first();
    if (!row) throw notFound('Loan application');
    return row;
  }

  /** @param {string} id @param {number} version @param {any} patch @param {{ userId: string, permissions: string[] }} actor */
  function update(id, version, patch, actor) {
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
      const [saved] = await tx('loan_applications')
        .where({ organization_id: orgId, id })
        .update({
          product_id: product.id,
          amount_minor: amount.amountMinor,
          tenure_months: tenure,
          purpose: patch.purpose ?? row.purpose,
          version: row.version + 1,
        })
        .returning('*');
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

  /**
   * Applies a state-machine action in one transaction with its history row and audit event.
   * @param {string} id @param {string} action @param {number | null} version @param {{ reason?: string }} body
   * @param {{ actorType: 'USER' | 'SYSTEM' | 'INTEGRATION', userId?: string, permissions: string[] }} actor
   * @param {(tx: import('knex').Knex.Transaction, row: any, orgId: string) => Promise<void>} [guard]
   */
  function transition(id, action, version, body, actor, guard) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await lock(tx, orgId, id);
      const to = checkTransition(row, action, version, body);
      if (guard) await guard(tx, row, orgId);
      const changes = {
        status: to,
        version: row.version + 1,
        ...(to === 'SUBMITTED' && !row.submitted_at ? { submitted_at: clock.now() } : {}),
      };
      const [saved] = await tx('loan_applications')
        .where({ organization_id: orgId, id })
        .update(changes)
        .returning('*');
      await writeHistory(tx, {
        organization_id: orgId,
        application_id: id,
        from_status: row.status,
        to_status: to,
        action,
        reason: body.reason ?? null,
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
        entityId: id,
        before: { status: row.status },
        after: { status: to, action, reason: body.reason ?? null },
      });
      return { dto: toApplicationDto(saved, actor.permissions), row: saved };
    });
  }

  /** @type {Record<string, (tx: import('knex').Knex.Transaction, row: any, orgId: string) => Promise<void>>} */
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
  /** Guards registered by later modules (consent at SDE-2). @type {((tx: import('knex').Knex.Transaction, row: any, orgId: string) => Promise<void>)[]} */
  const submitGuards = [];
  /** @type {((app: any, orgId: string) => Promise<void>)[]} */
  const afterSubmit = [];

  /** @param {string} id @param {string[]} permissions */
  function get(id, permissions) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await tx('loan_applications').where({ organization_id: orgId, id }).first();
      if (!row) throw notFound('Loan application');
      return toApplicationDto(row, permissions);
    });
  }

  /** @param {any} query @param {string[]} permissions */
  function list(query, permissions) {
    return inTenantTx(db, async (tx, orgId) => {
      const q = tx('loan_applications').where({ organization_id: orgId });
      if (query.status) q.whereIn('status', query.status.split(','));
      if (query.borrowerId) q.where({ borrower_id: query.borrowerId });
      if (query.productId) q.where({ product_id: query.productId });
      const { rows, nextCursor } = await paginate(q, { table: 'loan_applications', ...query });
      return { data: rows.map((r) => toApplicationDto(r, permissions)), nextCursor };
    });
  }

  /** @param {string} id @param {{ limit: number, cursor?: string }} page */
  function history(id, page) {
    return inTenantTx(db, async (tx, orgId) => {
      if (!(await tx('loan_applications').where({ organization_id: orgId, id }).first('id')))
        throw notFound('Loan application');
      const q = tx('application_state_history').where({ organization_id: orgId, application_id: id });
      const { rows, nextCursor } = await paginate(q, {
        table: 'application_state_history',
        limit: page.limit,
        cursor: page.cursor,
        sort: 'createdAt',
        timeColumn: 'at',
      });
      return { data: rows.map(toHistoryDto), nextCursor };
    });
  }

  const routes = applicationRoutes({
    list,
    create,
    get,
    update,
    history,
    transition,
    userGuards,
    afterSubmit,
  });
  const service = {
    create,
    update,
    get,
    list,
    history,
    transition,
    /** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id @param {string} borrowerId */
    belongsToBorrower: async (tx, orgId, id, borrowerId) =>
      Boolean(
        await tx('loan_applications')
          .where({ organization_id: orgId, id, borrower_id: borrowerId })
          .first('id'),
      ),
    /** @param {(tx: import('knex').Knex.Transaction, row: any, orgId: string) => Promise<void>} g */
    registerSubmitGuard: (g) => {
      submitGuards.push(g);
    },
    /** @param {(app: any, orgId: string) => Promise<void>} h */
    onSubmitted: (h) => {
      afterSubmit.push(h);
    },
    /** @param {import('knex').Knex.Transaction} tx @param {string} orgId @returns {Promise<Record<string, number>>} */
    async countsByStatus(tx, orgId) {
      const rows = /** @type {{ status: string, n: string }[]} */ (
        await tx('loan_applications')
          .where({ organization_id: orgId })
          .groupBy('status')
          .select('status')
          .count({ n: '*' })
      );
      return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
    },
  };
  return { service, routes };
}
/** @typedef {ReturnType<typeof createLoanApplicationsModule>['service']} LoanApplicationsService */
