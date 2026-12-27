// Underwriting reads (FR-UW-01, FR-UW-02): the case queue and one case with the evidence an underwriter decides on, the
// application, the score the case was queued with (case.score_id, never a later one) with its reason codes, and every
// decision so far.
import { notFound } from '@credx/contracts/errors';
import { inTenantTx } from '../../platform/db.js';
import * as repo from './underwriting.repository.js';
import { needsApprovers } from './underwriting.model.js';
import { toCaseDto, toDecisionDto } from './underwriting.dto.js';

/** @typedef {import('./underwriting.model.js').Actor} Actor */
/** @typedef {import('@credx/contracts/responses').UnderwritingCase} UnderwritingCase */

/** @param {(string | null)[]} ids @returns {string[]} each id once */
const present = (ids) => [...new Set(ids.filter((id) => id !== null))];
/** @param {{ id: string }[]} rows */
const idsOf = (rows) => rows.map((r) => r.id);
/** @param {Map<string, string>} names @param {string | null} userId */
const nameOf = (names, userId) => (userId ? (names.get(userId) ?? null) : null);

/**
 * @param {UnderwritingCase} c @param {Map<string, import('../loan-applications/index.js').ApplicationRow>} apps
 * @param {Map<string, string>} names @returns {import('@credx/contracts/responses').ListedCase}
 */
function toListedCase(c, apps, names) {
  const app = apps.get(c.applicationId);
  return {
    ...c,
    referenceNo: app?.reference_no ?? null,
    applicationAmount: app ? { amountMinor: app.amount_minor, currency: app.currency } : null,
    assigneeName: nameOf(names, c.assigneeId),
  };
}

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

    /**
     * One page of cases with what a person needs to pick one; the names come in one read each, however long the page.
     * @param {import('../../platform/db.js').PageRequest & { status?: string[], mine: boolean }} page @param {Actor} actor
     */
    list({ mine, ...page }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        const { rows, nextCursor } = await repo.listCases(tx, orgId, {
          ...page,
          ...(mine ? { assigneeId: actor.userId } : {}),
        });
        const apps = await applications.findManyInTx(
          tx,
          orgId,
          rows.map((c) => c.application_id),
        );
        const names = await members.namesOf(tx, orgId, present(rows.map((c) => c.assignee_id)));
        const approvers = await repo.approversOf(tx, orgId, idsOf(rows.filter(needsApprovers)));
        const data = rows.map((c) => toListedCase(toCaseDto(c, actor, approvers.get(c.id)), apps, names));
        return { data, nextCursor };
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
        const approvers = needsApprovers(c) ? await repo.approversOf(tx, orgId, [c.id]) : null;
        const people = present([c.assignee_id, ...decisions.map((d) => d.decided_by)]);
        const names = await members.namesOf(tx, orgId, people);
        return {
          case: toCaseDto(c, actor, approvers?.get(c.id)),
          assigneeName: nameOf(names, c.assignee_id),
          application: applications.toDto(app, actor.permissions),
          score: await scoring.findInTx(tx, orgId, c.score_id),
          decisions: decisions.map((d) => toDecisionDto(d, names)),
        };
      });
    },
  };
}
