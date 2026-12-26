// Case lifecycle outside the case actions (FR-UW-01): exactly one case per application, created by whichever comes
// first, the submission event consumer or the assessment; a withdrawn application closes its open case in the
// withdrawal's own transaction; and an open case refuses a new score (task 2), so the case is decided on its own.
import { businessRule } from '@credx/contracts/errors';
import { uuidv7 } from '../../platform/ids.js';
import * as audit from '../audit/index.js';
import * as repo from './underwriting.repository.js';
import { OPEN } from './underwriting.model.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./underwriting.repository.js').CaseRow} CaseRow */

/**
 * @param {{ applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   scoring: import('../scoring/index.js').ScoringService }} deps
 */
export function createCaseLifecycle({ applications, scoring }) {
  /**
   * The application's case, created when missing (one per application). @param {Tx} tx @param {string} orgId
   * @param {{ id: string, product_id: string }} app @param {{ actorType: 'USER' | 'SYSTEM', userId?: string }} by
   * @returns {Promise<CaseRow>}
   */
  async function ensureCase(tx, orgId, app, by) {
    const id = uuidv7();
    const row = { organization_id: orgId, id, application_id: app.id, product_id: app.product_id };
    if (await repo.insertCase(tx, row))
      await audit.record(tx, {
        orgId,
        actorType: by.actorType,
        actorId: by.userId ?? null,
        action: 'underwriting_case.created',
        entityType: 'underwriting_case',
        entityId: id,
        after: { applicationId: app.id },
      });
    const c = await repo.lockCaseOfApplication(tx, orgId, app.id);
    if (!c) throw new Error('underwriting case missing after insert');
    return c;
  }

  // A withdrawn application closes its open case, in the withdrawal's transaction (C19 edge case).
  applications.onTransition(async (tx, { orgId, saved, request, actor }) => {
    if (request.action !== 'withdraw') return;
    const c = await repo.lockCaseOfApplication(tx, orgId, saved.id);
    if (!c || !OPEN.includes(c.status)) return;
    await repo.updateCase(tx, orgId, c.id, {
      status: 'CLOSED',
      outcome: 'WITHDRAWN',
      version: c.version + 1,
    });
    await audit.record(tx, {
      orgId,
      actorType: actor.actorType,
      actorId: actor.userId ?? null,
      action: 'underwriting_case.closed',
      entityType: 'underwriting_case',
      entityId: c.id,
      before: { status: c.status },
      after: { status: 'CLOSED', outcome: 'WITHDRAWN' },
    });
  });

  // The application row is locked first, as the assessment locks it: a score and an assessment of one application
  // run one after the other, so a score never lands after the assessment queued its case.
  scoring.registerScoreGuard(async (tx, orgId, applicationId) => {
    await applications.lockInTx(tx, orgId, applicationId);
    const c = await repo.findCaseOfApplication(tx, orgId, applicationId);
    if (c && OPEN.includes(c.status))
      throw businessRule('The application has an open underwriting case: it is decided on the case’s score.');
  });

  return { ensureCase };
}
