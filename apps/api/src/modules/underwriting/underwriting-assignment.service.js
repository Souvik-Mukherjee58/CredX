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
   * Returns every claimed case of `userId` to the queue. Every application, then every case, is locked before any case
   * changes or any audit event is written: the tenant's audit chain head (locked by the first audit write until commit)
   * is then the last lock taken, as in every other action, so a withdrawal or an assign of one of these cases cannot
   * deadlock with the release (review round 1, finding 2). Applications are locked in id order.
   * @param {Tx} tx @param {{ orgId: string, userId: string, actorId: string }} r
   */
  async function releaseAll(tx, { orgId, userId, actorId }) {
    const found = [];
    for (const caseId of await repo.claimedBy(tx, orgId, userId)) {
      const c = await repo.findCase(tx, orgId, caseId);
      if (c) found.push(c);
    }
    found.sort((a, b) => (a.application_id < b.application_id ? -1 : 1));
    for (const c of found) await applications.lockInTx(tx, orgId, c.application_id);
    const locked = [];
    for (const c of found) locked.push(await repo.lockCase(tx, orgId, c.id));
    for (const c of locked) {
      if (c?.status !== 'CLAIMED' || c.assignee_id !== userId) continue;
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
  }

  // The membership row is locked for update by the access change, so no case action of this member runs meanwhile.
  members.onAccessChange(async (tx, { orgId, userId, actorId, status, permissions }) => {
    if (status === 'ACTIVE' && permissions.includes('underwriting:decide')) return;
    await releaseAll(tx, { orgId, userId, actorId });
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
        const { c } = await steps.lockForAction(tx, orgId, id);
        checkAssign(c, version, assigneeId);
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
