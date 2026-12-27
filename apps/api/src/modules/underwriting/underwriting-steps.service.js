// The steps every case action shares, in its one transaction. Lock order, the same for every action so no two deadlock:
// first the membership rows the action relies on (share locks: a deactivation or role change locks the row for update
// and then the member's cases), then the application, then the case. Then the version check, the decision row, the
// case change with its audit event and the idempotent response.
import { AppError, businessRule, forbidden, notFound } from '@credx/contracts/errors';
import { uuidv7 } from '../../platform/ids.js';
import { recordResponse } from '../../platform/idempotency.js';
import { currentContext } from '../../platform/context.js';
import * as audit from '../audit/index.js';
import * as repo from './underwriting.repository.js';
import { needsApprovers } from './underwriting.model.js';
import { toCaseDto } from './underwriting.dto.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./underwriting.model.js').Actor} Actor */
/** @typedef {import('./underwriting.repository.js').CaseRow} CaseRow */
/**
 * @typedef {{ c: CaseRow, changes: Record<string, unknown>, action: string, actor: Actor,
 *   before?: Record<string, unknown>, after?: Record<string, unknown> }} CaseChange
 */

/**
 * @param {{ applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   members: import('../identity/index.js').MembersAccess }} deps
 */
export function createCaseSteps({ applications, members }) {
  /**
   * The acting member, share-locked, still active and still holding `permission`: a deactivation or role change that
   * committed after the request's access check is seen here, and one that starts later waits for this action.
   * @param {Tx} tx @param {string} orgId @param {Actor} actor @param {string} permission
   */
  async function lockActor(tx, orgId, actor, permission) {
    const access = await members.lockAccess(tx, orgId, actor.userId);
    if (access?.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    if (!access.permissions.includes(permission)) throw forbidden('You no longer hold this permission.');
  }

  /**
   * A member who may take a case: active and holding underwriting:decide (422 otherwise), share-locked.
   * @param {Tx} tx @param {string} orgId @param {string} userId
   */
  async function lockAssignee(tx, orgId, userId) {
    const access = await members.lockAccess(tx, orgId, userId);
    if (access?.status !== 'ACTIVE' || !access.permissions.includes('underwriting:decide'))
      throw businessRule('The assignee must be an active member who can decide underwriting cases.');
  }

  /** Locks the application, then the case. @param {Tx} tx @param {string} orgId @param {string} caseId @returns {Promise<CaseRow>} */
  async function lockForAction(tx, orgId, caseId) {
    const found = await repo.findCase(tx, orgId, caseId);
    if (!found) throw notFound('Underwriting case');
    await applications.lockInTx(tx, orgId, found.application_id);
    const locked = await repo.lockCase(tx, orgId, caseId);
    if (!locked) throw notFound('Underwriting case');
    return locked;
  }

  /**
   * Records one human decision row with the request it came from. @param {Tx} tx @param {string} orgId @param {CaseRow} c
   * @param {Record<string, unknown>} fields
   */
  const recordDecision = (tx, orgId, c, fields) =>
    repo.insertDecision(tx, {
      organization_id: orgId,
      id: uuidv7(),
      case_id: c.id,
      application_id: c.application_id,
      case_version: c.version + 1,
      request_id: currentContext()?.requestId ?? null,
      ...fields,
    });

  /** Saves the case change, audits it and records the idempotent response. @param {Tx} tx @param {string} orgId @param {CaseChange} s */
  async function saveCase(tx, orgId, { c, changes, action, actor, before = {}, after = {} }) {
    const saved = await repo.updateCase(tx, orgId, c.id, { ...changes, version: c.version + 1 });
    await audit.record(tx, {
      orgId,
      actorId: actor.userId,
      action,
      entityType: 'underwriting_case',
      entityId: c.id,
      before: { status: c.status, ...before },
      after: { status: saved.status, outcome: saved.outcome, ...after },
    });
    const approvers = needsApprovers(saved) ? await repo.approversOf(tx, orgId, [saved.id]) : null;
    const dto = toCaseDto(saved, actor, approvers?.get(saved.id));
    await recordResponse(tx, orgId, dto);
    return dto;
  }

  return { lockActor, lockAssignee, lockForAction, recordDecision, saveCase };
}
/** @typedef {ReturnType<typeof createCaseSteps>} CaseSteps */
