// Stuck cases (finish run, task 1): a holder of underwriting:assign moves a claimed case to another member who can decide,
// or back to the queue; and a member who can no longer decide (deactivated, or a role without underwriting:decide)
// gives every case they claimed back to the queue in the transaction that changed their access. A returned case keeps
// its maker when it changes hands, so its new assignee still cannot approve it alone.
import { inTenantTx } from '../../platform/db.js';
import * as audit from '../audit/index.js';
import * as repo from './underwriting.repository.js';
import { checkAssign } from './underwriting.model.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./underwriting.model.js').Actor} Actor */

/**
 * @param {{ db: import('knex').Knex, applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   members: import('../identity/index.js').MembersAccess, steps: import('./underwriting-steps.service.js').CaseSteps }} deps
 */
export function createCaseAssignment({ db, applications, members, steps }) {
  /**
   * Returns one claimed case of `userId` to the queue, if it is still theirs once locked (application, then case).
   * @param {Tx} tx @param {{ orgId: string, caseId: string, userId: string, actorId: string }} r
   */
  async function release(tx, { orgId, caseId, userId, actorId }) {
    const found = await repo.findCase(tx, orgId, caseId);
    if (!found) return;
    await applications.lockInTx(tx, orgId, found.application_id);
    const c = await repo.lockCase(tx, orgId, caseId);
    if (c?.status !== 'CLAIMED' || c.assignee_id !== userId) return;
    await repo.updateCase(tx, orgId, c.id, { status: 'QUEUED', assignee_id: null, version: c.version + 1 });
    await audit.record(tx, {
      orgId,
      actorId,
      action: 'underwriting_case.released',
      entityType: 'underwriting_case',
      entityId: c.id,
      before: { status: c.status, assigneeId: userId },
      after: { status: 'QUEUED', assigneeId: null },
    });
  }

  // The membership row is locked for update by the access change, so no case action of this member runs meanwhile.
  members.onAccessChange(async (tx, { orgId, userId, actorId, status, permissions }) => {
    if (status === 'ACTIVE' && permissions.includes('underwriting:decide')) return;
    for (const caseId of await repo.claimedBy(tx, orgId, userId))
      await release(tx, { orgId, caseId, userId, actorId });
  });

  return {
    /**
     * POST /underwriting/cases/{id}/assign: to `assigneeId`, or back to the queue when it is null.
     * @param {{ id: string, version: number, assigneeId: string | null }} req @param {Actor} actor
     */
    assign({ id, version, assigneeId }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        await steps.lockActor(tx, orgId, actor, 'underwriting:assign');
        if (assigneeId) await steps.lockAssignee(tx, orgId, assigneeId);
        const c = await steps.lockForAction(tx, orgId, id);
        checkAssign(c, version);
        const changes = assigneeId ? { assignee_id: assigneeId } : { status: 'QUEUED', assignee_id: null };
        return steps.saveCase(tx, orgId, {
          c,
          changes,
          action: 'underwriting_case.assigned',
          actor,
          before: { assigneeId: c.assignee_id },
          after: { assigneeId },
        });
      });
    },
  };
}
