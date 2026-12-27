// What the API answers, shared by the API (its DTO functions return these types) and the web app (its endpoints promise
// them). The value lists are the ones the database allows; request schemas are in schemas.js.
import { z } from 'zod';

export const MemberStatus = z.enum(['ACTIVE', 'DEACTIVATED']);
export const OrganizationStatus = z.enum(['ACTIVE', 'SUSPENDED', 'OFFBOARDING', 'OFFBOARDED']);
export const BorrowerStatus = z.enum(['ACTIVE', 'DELETED']);
export const ProductStatus = z.enum(['ACTIVE', 'INACTIVE']);
export const DocumentStatus = z.enum(['UPLOADED', 'QUEUED', 'PROCESSING', 'PROCESSED', 'FAILED', 'REJECTED']);
export const DocumentFailure = z.enum([
  'NO_TEXT_LAYER',
  'ENCRYPTED_PDF',
  'PAGE_LIMIT_EXCEEDED',
  'UNSUPPORTED_LAYOUT',
  'CONSENT_REVOKED',
  'PROCESSING_ERROR',
]);
/** What a caller may do to an application now (`allowedActions`). */
export const ApplicationAction = z.enum(['submit', 'withdraw']);
/** What was done to an application (its history). */
export const ApplicationEvent = z.enum([
  'create',
  'submit',
  'withdraw',
  'start_assessment',
  'complete_assessment',
  'fail_assessment',
  'create_case',
  'refer_to_checker',
  'approve',
  'approve_with_conditions',
  'reject',
  'checker_approve',
  'checker_approve_with_conditions',
  'checker_return',
  'conditions_met',
  'expire',
  'book',
]);
export const Recommendation = z.enum(['APPROVE', 'DECLINE', 'REFER']);
/** Why a score has no model result. */
export const ScoreFlag = z.enum([
  'POLICY_ONLY',
  'MODEL_INTEGRITY',
  'NO_ACTIVE_MODEL',
  'SCORER_TIMEOUT',
  'DTI_UNDEFINED',
]);
export const CaseOutcome = z.enum(['APPROVED', 'CONDITIONALLY_APPROVED', 'REJECTED', 'WITHDRAWN']);
/** What a caller may do to an underwriting case now (`allowedActions`). */
export const CaseAction = z.enum([
  'claim',
  'assign',
  'approve',
  'approve_with_conditions',
  'reject',
  'refer_to_checker',
  'checker_approve',
  'checker_return',
  'conditions_met',
]);
export const DecisionKind = z.enum([
  'APPROVE',
  'APPROVE_WITH_CONDITIONS',
  'REJECT',
  'REFER_TO_CHECKER',
  'CHECKER_APPROVE',
  'CHECKER_RETURN',
]);

/** @typedef {z.output<typeof MemberStatus>} MemberStatusValue */
/** @typedef {z.output<typeof OrganizationStatus>} OrganizationStatusValue */
/** @typedef {z.output<typeof BorrowerStatus>} BorrowerStatusValue */
/** @typedef {z.output<typeof ProductStatus>} ProductStatusValue */
/** @typedef {z.output<typeof DocumentStatus>} DocumentStatusValue */
/** @typedef {z.output<typeof DocumentFailure>} DocumentFailureValue */
/** @typedef {z.output<typeof ApplicationAction>} ApplicationActionValue */
/** @typedef {z.output<typeof ApplicationEvent>} ApplicationEventValue */
/** @typedef {z.output<typeof Recommendation>} RecommendationValue */
/** @typedef {z.output<typeof ScoreFlag>} ScoreFlagValue */
/** @typedef {z.output<typeof CaseOutcome>} CaseOutcomeValue */
/** @typedef {z.output<typeof CaseAction>} CaseActionValue */
/** @typedef {z.output<typeof DecisionKind>} DecisionKindValue */

/** @typedef {import('./permissions.js').RoleName} RoleName */
/** @typedef {z.output<typeof import('./schemas.js').Money>} Money */
/** @typedef {z.output<typeof import('./schemas.js').ApplicationStatus>} ApplicationStatusValue */
/** @typedef {z.output<typeof import('./schemas.js').CaseStatus>} CaseStatusValue */
/** @typedef {z.output<typeof import('./schemas.js').BorrowerType>} BorrowerTypeValue */
/** @typedef {z.output<typeof import('./schemas.js').EmploymentType>} EmploymentTypeValue */
/** @typedef {z.output<typeof import('./schemas.js').DocumentType>} DocumentTypeValue */

/** @template T @typedef {{ data: T, meta: { requestId: string } }} One the body that carries one resource */
/** @template T @typedef {{ data: T[], meta: { requestId: string, nextCursor: string | null, limit: number } }} Page the body that carries one page of a list */

/**
 * @typedef {{ accessToken: string, tokenType: string, expiresIn: number,
 *   user: { id: string, email: string, fullName: string }, organization: { id: string, name: string, slug: string, timeZone: string },
 *   role: RoleName, permissions: string[] }} Session
 */
/**
 * @typedef {{ id: string, name: string, legalName: string | null, slug: string,
 *   registrationIdentifiers: Record<string, string>, currency: string, timeZone: string, status: OrganizationStatusValue,
 *   financialSettingsLocked: boolean, version: number, createdAt: string, updatedAt: string }} Organization
 */
/**
 * @typedef {{ userId: string, email: string, fullName: string, role: RoleName, status: MemberStatusValue,
 *   version: number, createdAt: string }} Member
 */
/**
 * @typedef {{ id: string, email: string, role: RoleName, expiresAt: string, status: 'PENDING', acceptUrl: string,
 *   createdAt: string }} Invitation
 */
/**
 * @typedef {{ id: string, type: BorrowerTypeValue, fullName: string, dateOfBirth: string, panMasked: string,
 *   pan?: string, phoneMasked: string | null, phone?: string, employmentType: EmploymentTypeValue,
 *   declaredMonthlyIncome: Money | null, status: BorrowerStatusValue, version: number, createdAt: string,
 *   updatedAt: string }} Borrower
 */
/**
 * @typedef {{ id: string, code: string, name: string, description: string | null, minAmount: Money, maxAmount: Money,
 *   minTenureMonths: number, maxTenureMonths: number, minAnnualRate: string, maxAnnualRate: string,
 *   processingFeeRate: string, processingFeeFlat: Money, eligibleBorrowerTypes: BorrowerTypeValue[],
 *   makerApprovalLimit: Money | null, status: ProductStatusValue, version: number, createdAt: string,
 *   updatedAt: string }} LoanProduct
 */
/**
 * @typedef {{ id: string, referenceNo: string, borrowerId: string, productId: string, amount: Money,
 *   tenureMonths: number, purpose: string, status: ApplicationStatusValue, allowedActions: ApplicationActionValue[],
 *   version: number, submittedAt: string | null, createdAt: string, updatedAt: string }} LoanApplication
 */
/**
 * @typedef {{ id: string, fromStatus: ApplicationStatusValue | null, toStatus: ApplicationStatusValue,
 *   action: ApplicationEventValue, reason: string | null, actorType: 'USER' | 'SYSTEM' | 'INTEGRATION',
 *   actorId: string | null, applicationVersion: number, at: string }} HistoryEntry
 */
/**
 * @typedef {{ id: string, borrowerId: string, applicationId: string | null, type: DocumentTypeValue,
 *   status: DocumentStatusValue, contentType: string, originalFilename: string, sha256: string, sizeBytes: number,
 *   failureReason: DocumentFailureValue | null, version: number, createdAt: string, updatedAt: string }} StoredDocument
 */
/**
 * @typedef {{ id: string, applicationId: string,
 *   model: { name: string | null, version: string, featureVersion: string | null } | null, pd: string | null,
 *   score: string | null, recommendation: RecommendationValue, flags: ScoreFlagValue[],
 *   reasons: { code: string, text: string }[], latencyMs: number, createdAt: string }} CreditScore
 */
/**
 * @typedef {{ id: string, applicationId: string, productId: string, status: CaseStatusValue,
 *   recommendation: RecommendationValue | null, scoreId: string | null, amount: Money | null,
 *   approvalLimit: Money | null, assigneeId: string | null, makerId: string | null, checkerId: string | null,
 *   outcome: CaseOutcomeValue | null, conditionsMetBy: string | null, conditionsMetAt: string | null,
 *   allowedActions: CaseActionValue[], version: number, createdAt: string, updatedAt: string }} UnderwritingCase
 */
/**
 * @typedef {{ id: string, kind: DecisionKindValue, decidedBy: string, decidedByName: string | null, makerId: string | null, reasonCodes: string[],
 *   conditions: string[], justification: string | null, isOverride: boolean, recommendation: RecommendationValue | null,
 *   createdAt: string }} UnderwritingDecision
 */
/**
 * @typedef {{ case: UnderwritingCase, assigneeName: string | null, application: LoanApplication, score: CreditScore | null,
 *   decisions: UnderwritingDecision[] }} UnderwritingCaseDetail
 */
/**
 * A case in the list, with what a person needs to pick one.
 * @typedef {UnderwritingCase & { referenceNo: string | null, applicationAmount: Money | null,
 *   assigneeName: string | null }} ListedCase
 */
/** @typedef {{ score: CreditScore, case: UnderwritingCase, application: LoanApplication }} Assessment */
/** @typedef {{ userId: string, fullName: string }} Assignee */
/**
 * @typedef {{ emi: Money, totalInterest: Money, totalPayable: Money,
 *   schedule: { instalmentNo: number, instalment: Money, principal: Money, interest: Money, closingBalance: Money }[],
 *   roundingPolicy: string }} EmiResult
 */
/** @typedef {{ dti: string, capped: boolean }} DtiResult */
/** @typedef {{ applicationsByStatus: Record<string, number>, borrowersTotal: number, generatedAt: string }} DashboardSummary */
