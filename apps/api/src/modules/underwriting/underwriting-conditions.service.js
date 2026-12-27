// Conditions met (finish run, task 4): a holder of underwriting:decide confirms that the conditions of a conditionally
// approved case are met, with a reason. The application moves from CONDITIONALLY_APPROVED to APPROVED with its history
// row, audit event and outbox event; the case records who confirmed and when. Above the maker approval limit copied to
// the case, no one who took part in the approval may confirm alone (service here, database trigger as well).
import { inTenantTx } from '../../platform/db.js';
import * as repo from './underwriting.repository.js';
import { checkConditionsMet } from './underwriting.model.js';

/**
 * @param {{ db: import('knex').Knex, applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   steps: import('./underwriting-steps.service.js').CaseSteps }} deps
 */
export function createConditionsMet({ db, applications, steps }) {
  return {
    /**
     * POST /underwriting/cases/{id}/conditions-met. @param {{ id: string, version: number, reason: string }} req
     * @param {import('./underwriting.model.js').Actor} actor
     */
    confirm({ id, version, reason }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        await steps.lockActor(tx, orgId, actor, 'underwriting:decide');
        const { app, c } = await steps.lockForAction(tx, orgId, id);
        const approvers = await repo.approversOf(tx, orgId, [c.id]);
        checkConditionsMet(c, actor, version, approvers.get(c.id) ?? []);
        const saved = await applications.applyInTx(
          tx,
          orgId,
          { id: app.id, locked: app, action: 'conditions_met', version: null, reason },
          { actorType: 'USER', ...actor },
        );
        const changes = { conditions_met_by: actor.userId, conditions_met_at: saved.updated_at };
        return steps.saveCase(tx, orgId, {
          c,
          changes,
          action: 'underwriting_case.conditions_met',
          actor,
          after: { reason, applicationStatus: saved.status },
        });
      });
    },
  };
}
