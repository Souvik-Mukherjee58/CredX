// underwriting service (FR-ASM-01, FR-UW-01 to FR-UW-05, FR-UW-07): assessment, claim, assign, maker decisions and
// checker decisions. Every action is one transaction in the lock order of underwriting-steps.service.js (memberships,
// then the application, then the case), the case version is checked against If-Match, and the decision row, the
// application's state change with its history row, the audit events, the outbox event and the idempotency record
// commit together or not at all. Only these recorded human actions set a final outcome (FR-UW-07).
import { inTenantTx } from '../../platform/db.js';
import { recordResponse } from '../../platform/idempotency.js';
import * as audit from '../audit/index.js';
import * as repo from './underwriting.repository.js';
import { createCaseLifecycle } from './underwriting-cases.service.js';
import { createCaseSteps } from './underwriting-steps.service.js';
import { createCaseAssignment } from './underwriting-assignment.service.js';
import { createConditionsMet } from './underwriting-conditions.service.js';
import { PoisonMessageError } from '../../platform/stream-consumer.js';
import { TERMINAL } from '../loan-applications/index.js';
import {
  DECISIONS,
  isOverride,
  checkClaim,
  checkMakerDecision,
  checkChecker,
  CHECKER,
  assertJustified,
} from './underwriting.model.js';
import { toCaseDto } from './underwriting.dto.js';

/** @typedef {Parameters<import('../loan-applications/index.js').LoanApplicationsService['applyInTx']>[2]} TransitionRequest */
/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('./underwriting.model.js').Actor} Actor */
/** @typedef {import('./underwriting.repository.js').CaseRow} CaseRow */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').UnderwritingDecisionRequest>} DecisionBody */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').ScoreRequest>} ScoreBody */
/** @typedef {{ id: string, version: number }} CaseRef */

/**
 * @param {{ db: import('knex').Knex, applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   scoring: import('../scoring/index.js').ScoringService, members: import('../identity/index.js').MembersAccess,
 *   products: import('../loan-products/index.js').LoanProductsService }} deps
 */
export function createUnderwritingService({ db, applications, scoring, members, products }) {
  /** @param {Actor} actor @returns {{ actorType: 'USER', userId: string, permissions: string[] }} */
  const asUser = (actor) => ({ actorType: 'USER', ...actor });
  const steps = createCaseSteps({ applications, members });
  const { lockActor, lockForAction, recordDecision, saveCase } = steps;
  const assignment = createCaseAssignment({ db, applications, members, steps });
  const conditionsMet = createConditionsMet({ db, applications, steps });

  const { ensureCase } = createCaseLifecycle({ applications, scoring });

  /**
   * The maker of a case, share-locked before the application and case locks (the lock order): a returned case goes back
   * to its maker only while they can still decide; one who left after referring it sends it to the queue.
   * @param {Tx} tx @param {string} orgId @param {string} caseId @returns {Promise<string | null>} the maker who can decide
   */
  async function lockDecidingMaker(tx, orgId, caseId) {
    const makerId = (await repo.findCase(tx, orgId, caseId))?.maker_id;
    const maker = makerId ? await members.lockAccess(tx, orgId, makerId) : undefined;
    return maker?.status === 'ACTIVE' && maker.permissions.includes('underwriting:decide')
      ? (makerId ?? null)
      : null;
  }

  /** @param {boolean} approve @param {string[] | undefined} conditions */
  const checkerStep = (approve, conditions) =>
    !approve ? CHECKER.return : conditions?.length ? CHECKER.approveWithConditions : CHECKER.approve;

  /** @param {CaseRow} c @param {string | null} decidingMaker */
  const returnTo = (c, decidingMaker) =>
    c.maker_id && c.maker_id === decidingMaker
      ? { status: 'CLAIMED', assignee_id: c.maker_id }
      : { status: 'QUEUED', assignee_id: null };

  return {
    ensureCase,
    assign: assignment.assign,
    confirmConditions: conditionsMet.confirm,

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
        // The product first, before any audit write takes the tenant's chain head: a product update locks the product
        // and then the head, so the reverse order here could deadlock (review round 2, finding 4). The product id is
        // fixed once the application is submitted (database rule), so the unlocked read is safe.
        const submitted = await applications.findInTx(tx, orgId, id);
        const product = submitted ? await products.lockProductForCopy(tx, orgId, submitted.product_id) : null;
        /** @param {Omit<TransitionRequest, 'id'>} step */
        const move = (step) => applications.applyInTx(tx, orgId, { id, ...step }, asUser(actor));
        const started = await move({ action: 'start_assessment', version });
        const score = await scoring.scoreInTx(tx, orgId, { id, body }, actor);
        const assessed = await move({ action: 'complete_assessment', version: null, locked: started });
        const app = await move({ action: 'create_case', version: null, locked: assessed });
        const c = await ensureCase(tx, orgId, app, { actorType: 'USER', userId: actor.userId });
        // The amount and the product's maker approval limit are copied now and fixed from here (task 3).
        const terms = {
          amount_minor: app.amount_minor,
          currency: app.currency,
          approval_limit_minor: product?.makerApprovalLimit?.amountMinor ?? null,
        };
        const saved = await repo.updateCase(tx, orgId, c.id, {
          status: 'QUEUED',
          recommendation: score.recommendation,
          score_id: score.id,
          ...terms,
          version: c.version + 1,
        });
        await audit.record(tx, {
          orgId,
          actorId: actor.userId,
          action: 'underwriting_case.queued',
          entityType: 'underwriting_case',
          entityId: c.id,
          after: {
            recommendation: score.recommendation,
            scoreId: score.id,
            amountMinor: terms.amount_minor,
            approvalLimitMinor: terms.approval_limit_minor,
          },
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
        await lockActor(tx, orgId, actor, 'underwriting:claim');
        // The application before the case, like every case action and like withdraw (review round 1, finding 1).
        const { c } = await lockForAction(tx, orgId, id);
        checkClaim(c, version);
        const changes = { status: 'CLAIMED', assignee_id: actor.userId };
        return saveCase(tx, orgId, { c, changes, action: 'underwriting_case.claimed', actor });
      });
    },

    /** FR-UW-03 to FR-UW-05: the maker's decision on a case they claimed. @param {CaseRef & { body: DecisionBody }} req @param {Actor} actor */
    decide({ id, version, body }, actor) {
      return inTenantTx(db, async (tx, orgId) => {
        await lockActor(tx, orgId, actor, 'underwriting:decide');
        const { app, c } = await lockForAction(tx, orgId, id);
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
          { id: app.id, locked: app, action, version: null, reason },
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
     * With conditions the approval is conditional (task 4): the application becomes CONDITIONALLY_APPROVED.
     * @param {CaseRef & { approve: boolean, reason?: string, reasonCodes?: string[], justification?: string,
     *   conditions?: string[] }} req
     * @param {Actor} actor
     */
    check({ id, version, approve, reason, reasonCodes, justification, conditions }, actor) {
      const step = checkerStep(approve, conditions);
      return inTenantTx(db, async (tx, orgId) => {
        await lockActor(tx, orgId, actor, step.permission);
        const decidingMaker = approve ? null : await lockDecidingMaker(tx, orgId, id);
        const { app, c } = await lockForAction(tx, orgId, id);
        checkChecker(c, actor, version, await repo.makersOf(tx, orgId, c.id));
        const override = approve && isOverride('APPROVE', c.recommendation);
        assertJustified(override, justification);
        await recordDecision(tx, orgId, c, {
          kind: step.kind,
          decided_by: actor.userId,
          maker_id: c.maker_id,
          reason_codes: reasonCodes ?? [step.reasonCode],
          justification: (approve ? justification : reason) ?? null,
          conditions: conditions ?? [],
          is_override: override,
          recommendation: c.recommendation,
        });
        const saved = await applications.applyInTx(
          tx,
          orgId,
          { id: app.id, locked: app, action: step.action, version: null, reason },
          asUser(actor),
        );
        const changes = approve
          ? { status: 'DECIDED', outcome: saved.status, checker_id: actor.userId }
          : returnTo(c, decidingMaker);
        return saveCase(tx, orgId, {
          c,
          changes,
          action: step.audited,
          actor,
          after: { makerId: c.maker_id },
        });
      });
    },
  };
}
/** @typedef {ReturnType<typeof createUnderwritingService>} UnderwritingService */
