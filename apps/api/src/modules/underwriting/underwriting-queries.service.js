// Underwriting reads (FR-UW-01, FR-UW-02): the case queue and one case with the evidence an underwriter decides on, the
// application, the score the case was queued with (case.score_id, never a later one) with its reason codes, and every
// decision so far.
import { notFound } from '@credx/contracts/errors';
import { inTenantTx } from '../../platform/db.js';
import * as repo from './underwriting.repository.js';
import { toCaseDto, toDecisionDto } from './underwriting.model.js';

/** @typedef {import('./underwriting.model.js').Actor} Actor */

/**
 * @param {{ db: import('knex').Knex, applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   scoring: import('../scoring/index.js').ScoringService, members: import('../identity/index.js').MembersAccess }} deps
 */
export function createUnderwritingQueries({ db, applications, scoring, members }) {
  return {
    /** Who a case may be assigned to: active members holding underwriting:decide. @param {{ limit: number, cursor?: string }} page */
    assignees(page) {
      return inTenantTx(db, (tx, orgId) => members.withPermission(tx, orgId, 'underwriting:decide', page));
    },

    /** @param {import('../../platform/db.js').PageRequest & { status?: string[] }} page @param {Actor} actor */
    list(page, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        const result = await repo.listCases(tx, orgId, page);
        return { data: result.rows.map((c) => toCaseDto(c, actor)), nextCursor: result.nextCursor };
      });
    },

    /** @param {string} id @param {Actor} actor @returns {Promise<import('@credx/contracts/responses').UnderwritingCaseDetail>} */
    get(id, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        const c = await repo.findCase(tx, orgId, id);
        if (!c) throw notFound('Underwriting case');
        const app = await applications.findInTx(tx, orgId, c.application_id);
        if (!app) throw notFound('Loan application');
        const decisions = await repo.decisionsOf(tx, orgId, c.id);
        // The same participants the service checks, so the screen never offers an action the API refuses (round 1).
        const participants = [
          c.assignee_id,
          c.maker_id,
          c.checker_id,
          ...(await repo.participantsOf(tx, orgId, c.id)),
        ];
        return {
          case: toCaseDto(c, actor, participants),
          application: applications.toDto(app, actor.permissions),
          score: await scoring.findInTx(tx, orgId, c.score_id),
          decisions: decisions.map(toDecisionDto),
        };
      });
    },
  };
}
