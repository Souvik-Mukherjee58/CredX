// underwriting service (FR-ASM-01, FR-UW-01 to FR-UW-05, FR-UW-07): assessment, claim, maker decisions and checker
// decisions. Every action is one transaction: the application row is locked first, then the case row (the same order
// as withdraw, so no two actions deadlock), the case version is checked against If-Match, and the decision row, the
// application's state change with its history row, the audit events, the outbox event and the idempotency record
// commit together or not at all. Only these recorded human actions set a final outcome (FR-UW-07).
import { notFound } from '@credx/contracts/errors';
import { inTenantTx } from '../../platform/db.js';
import { uuidv7 } from '../../platform/ids.js';
import { recordResponse } from '../../platform/idempotency.js';
import { currentContext } from '../../platform/context.js';
import * as audit from '../audit/index.js';
import * as repo from './underwriting.repository.js';
import { createCaseLifecycle } from './underwriting-cases.service.js';
import { PoisonMessageError } from '../../platform/stream-consumer.js';
import { TERMINAL } from '../loan-applications/index.js';
import {
  DECISIONS,
  isOverride,
  checkClaim,
  checkMakerDecision,
  checkChecker,
  assertJustified,
  toCaseDto,
} from './underwriting.model.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./underwriting.model.js').Actor} Actor */
/** @typedef {import('./underwriting.repository.js').CaseRow} CaseRow */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').UnderwritingDecisionRequest>} DecisionBody */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').ScoreRequest>} ScoreBody */
/** @typedef {{ id: string, version: number }} CaseRef */

/**
 * @param {{ db: import('knex').Knex, applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   scoring: import('../scoring/index.js').ScoringService }} deps
 */
export function createUnderwritingService({ db, applications, scoring }) {
  /** @param {Actor} actor @returns {{ actorType: 'USER', userId: string, permissions: string[] }} */
  const asUser = (actor) => ({ actorType: 'USER', ...actor });

  /**
   * Locks the application, then the case (the lock order of every case action). @param {Tx} tx @param {string} orgId
   * @param {string} caseId @returns {Promise<CaseRow>}
   */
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

  /**
   * Saves the case change, audits it and records the idempotent response. @param {Tx} tx @param {string} orgId
   * @param {{ c: CaseRow, changes: Record<string, unknown>, action: string, actor: Actor, after?: Record<string, unknown> }} s
   */
  async function saveCase(tx, orgId, { c, changes, action, actor, after = {} }) {
    const saved = await repo.updateCase(tx, orgId, c.id, { ...changes, version: c.version + 1 });
    await audit.record(tx, {
      orgId,
      actorId: actor.userId,
      action,
      entityType: 'underwriting_case',
      entityId: c.id,
      before: { status: c.status },
      after: { status: saved.status, outcome: saved.outcome, ...after },
    });
    const dto = toCaseDto(saved, actor);
    await recordResponse(tx, orgId, dto);
    return dto;
  }

  const { ensureCase } = createCaseLifecycle({ applications });

  return {
    ensureCase,

    /**
     * Event consumer handler (loan_application.submitted): the application's case, created once, inside the event's
     * tenant and the consumer's dedupe transaction. An application withdrawn before the event arrives needs no case.
     * @param {Tx} tx @param {import('../../platform/outbox.js').Envelope} event
     */
    async onSubmitted(tx, event) {
      const orgId = event.organizationId;
      // Locked, so a withdrawal cannot commit between this read and the case insert (review round 1, finding 8).
      const app = await applications.lockInTx(tx, orgId, event.aggregateId).catch((err) => {
        if (err?.code === 'NOT_FOUND')
          throw new PoisonMessageError('the submitted application does not exist in its organization');
        throw err;
      });
      if (TERMINAL.includes(app.status)) return;
      await ensureCase(tx, orgId, app, { actorType: 'SYSTEM' });
    },

    /**
     * FR-ASM-01: SUBMITTED to IN_UNDERWRITING through IN_ASSESSMENT and ASSESSED, with the score (REFER with
     * POLICY_ONLY when no model serves) and the case queued with its recommendation.
     * @param {{ id: string, version: number, body: ScoreBody }} req @param {Actor} actor
     */
    assess({ id, version, body }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        await applications.applyInTx(tx, orgId, { id, action: 'start_assessment', version }, asUser(actor));
        const score = await scoring.scoreInTx(tx, orgId, { id, body }, actor);
        await applications.applyInTx(
          tx,
          orgId,
          { id, action: 'complete_assessment', version: null },
          asUser(actor),
        );
        const app = await applications.applyInTx(
          tx,
          orgId,
          { id, action: 'create_case', version: null },
          asUser(actor),
        );
        const c = await ensureCase(tx, orgId, app, { actorType: 'USER', userId: actor.userId });
        const saved = await repo.updateCase(tx, orgId, c.id, {
          status: 'QUEUED',
          recommendation: score.recommendation,
          score_id: score.id,
          version: c.version + 1,
        });
        await audit.record(tx, {
          orgId,
          actorId: actor.userId,
          action: 'underwriting_case.queued',
          entityType: 'underwriting_case',
          entityId: c.id,
          after: { recommendation: score.recommendation, scoreId: score.id },
        });
        const dto = {
          score,
          case: toCaseDto(saved, actor),
          application: applications.toDto(app, actor.permissions),
        };
        await recordResponse(tx, orgId, dto);
        return dto;
      });
    },

    /** FR-UW-02. @param {CaseRef} ref @param {Actor} actor */
    claim({ id, version }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        const c = await repo.lockCase(tx, orgId, id);
        if (!c) throw notFound('Underwriting case');
        checkClaim(c, version);
        const changes = { status: 'CLAIMED', assignee_id: actor.userId };
        return saveCase(tx, orgId, { c, changes, action: 'underwriting_case.claimed', actor });
      });
    },

    /** FR-UW-03 to FR-UW-05: the maker's decision on a case they claimed. @param {CaseRef & { body: DecisionBody }} req @param {Actor} actor */
    decide({ id, version, body }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        const c = await lockForAction(tx, orgId, id);
        checkMakerDecision(c, actor, version, body.decision);
        const override = isOverride(body.decision, c.recommendation);
        assertJustified(override, body.justification);
        await recordDecision(tx, orgId, c, {
          kind: body.decision,
          decided_by: actor.userId,
          reason_codes: body.reasonCodes,
          conditions: body.conditions ?? [],
          justification: body.justification ?? null,
          is_override: override,
          recommendation: c.recommendation,
        });
        const { action, outcome } = DECISIONS[body.decision];
        const reason = body.reasonCodes.join(', ');
        await applications.applyInTx(
          tx,
          orgId,
          { id: c.application_id, action, version: null, reason },
          asUser(actor),
        );
        const changes = outcome
          ? { status: 'DECIDED', outcome }
          : { status: 'PENDING_APPROVAL', maker_id: actor.userId, checker_id: null };
        const after = { decision: body.decision, reasonCodes: body.reasonCodes, isOverride: override };
        return saveCase(tx, orgId, { c, changes, action: 'underwriting_decision.recorded', actor, after });
      });
    },

    /**
     * FR-UW-04: a checker who is not the maker approves a referred case, or returns it to its maker with a reason.
     * An approval against a DECLINE recommendation is an override the checker must justify (finding 4).
     * @param {CaseRef & { approve: boolean, reason?: string, reasonCodes?: string[], justification?: string }} req
     * @param {Actor} actor
     */
    check({ id, version, approve, reason, reasonCodes, justification }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        const c = await lockForAction(tx, orgId, id);
        checkChecker(c, actor, version);
        const override = approve && isOverride('APPROVE', c.recommendation);
        assertJustified(override, justification);
        await recordDecision(tx, orgId, c, {
          kind: approve ? 'CHECKER_APPROVE' : 'CHECKER_RETURN',
          decided_by: actor.userId,
          maker_id: c.maker_id,
          reason_codes: reasonCodes ?? [approve ? 'CHECKER_APPROVED' : 'CHECKER_RETURNED'],
          justification: (approve ? justification : reason) ?? null,
          is_override: override,
          recommendation: c.recommendation,
        });
        const action = approve ? 'checker_approve' : 'checker_return';
        await applications.applyInTx(
          tx,
          orgId,
          { id: c.application_id, action, version: null, reason },
          asUser(actor),
        );
        const changes = approve
          ? { status: 'DECIDED', outcome: 'APPROVED', checker_id: actor.userId }
          : { status: 'CLAIMED', assignee_id: c.maker_id };
        const audited = approve ? 'underwriting_decision.checker_approved' : 'underwriting_decision.returned';
        return saveCase(tx, orgId, { c, changes, action: audited, actor, after: { makerId: c.maker_id } });
      });
    },
  };
}
/** @typedef {ReturnType<typeof createUnderwritingService>} UnderwritingService */
