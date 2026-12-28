// Zod request schemas shared by the API and the web app. Mirrors docs/api/openapi.v1.json; every object is strict,
// so unknown keys, including organizationId, fail with 400 VALIDATION_FAILED (multi-tenancy layer 1).
import { z } from 'zod';
import { ROLES } from './permissions.js';
import { isCalendarDate, isValidTimeZone } from './dates.js';
import { isSupportedCurrency } from './money.js';

export const Uuid = z.uuid().toLowerCase(); // as the API writes ids: two spellings of one id compare as equal
export const Money = z.strictObject({
  amountMinor: z.string().regex(/^[0-9]{1,18}$/, 'must be a non-negative integer string'),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export const Rate = z.string().regex(/^[0-9]\.[0-9]{6}$/, 'must be a decimal with 6 places');
export const BusinessDate = z.string().refine(isCalendarDate, 'must be a valid YYYY-MM-DD date');
export const RoleName = z.enum(ROLES);
export const BorrowerType = z.enum(['INDIVIDUAL', 'SOLE_PROPRIETOR']);
export const EmploymentType = z.enum(['SALARIED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'RETIRED', 'OTHER']);
export const DocumentType = z.enum(['BANK_STATEMENT', 'SALARY_SLIP', 'ITR', 'OTHER', 'UNCLASSIFIED']);
export const ApplicationStatus = z.enum([
  'DRAFT',
  'SUBMITTED',
  'IN_ASSESSMENT',
  'ASSESSED',
  'IN_UNDERWRITING',
  'PENDING_APPROVAL',
  'APPROVED',
  'CONDITIONALLY_APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
  'BOOKED',
]);
export const Email = z.email().max(254);
export const Password = z.string().min(12).max(128);
export const TimeZone = z.string().refine(isValidTimeZone, 'must be an IANA time zone');
export const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);
export const Pan = z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'must be a PAN such as ABCDE1234F');
export const Phone = z.string().regex(/^\+[1-9][0-9]{7,14}$/, 'must be E.164, for example +910000000000');
export const Name = z.string().trim().min(1).max(200);
const OrganizationCurrency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .refine(isSupportedCurrency, 'must be an ISO 4217 currency with two decimals, such as INR');
const nonEmpty = (/** @type {Record<string, unknown>} */ v) => Object.keys(v).length > 0;

export const RegisterOrganizationRequest = z.strictObject({
  organization: z.strictObject({
    name: Name,
    slug: Slug,
    currency: OrganizationCurrency.default('INR'),
    timeZone: TimeZone.default('Asia/Kolkata'),
  }),
  owner: z.strictObject({ fullName: Name, email: Email, password: Password }),
});

export const LoginRequest = z.strictObject({
  email: Email,
  password: z.string().min(1).max(128),
  organizationSlug: Slug.optional(),
});

export const PasswordChangeRequest = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: Password,
});
export const PasswordResetRequest = z.strictObject({ token: z.string().max(200), newPassword: Password });

export const InvitationCreate = z.strictObject({ email: Email, role: RoleName });
export const UserCreateRequest = InvitationCreate;
export const AcceptInvitationRequest = z.strictObject({
  token: z.string().min(32).max(128),
  fullName: Name.optional(),
  password: z.string().min(1).max(128),
});
export const RoleChangeRequest = z.strictObject({ role: RoleName });

export const OrganizationUpdate = z
  .strictObject({
    name: Name.optional(),
    legalName: z.string().max(300).nullable().optional(),
    registrationIdentifiers: z.record(z.string().max(64), z.string().max(128)).optional(),
    currency: OrganizationCurrency.optional(),
    timeZone: TimeZone.optional(),
  })
  .refine(nonEmpty, 'at least one field is required');

export const BorrowerCreate = z.strictObject({
  type: BorrowerType,
  fullName: Name,
  dateOfBirth: BusinessDate.describe('Not in the future or over 130 years ago'),
  pan: Pan,
  phone: Phone.optional(),
  employmentType: EmploymentType,
  declaredMonthlyIncome: Money.optional(),
});
export const BorrowerUpdate = z
  .strictObject({
    fullName: Name.optional(),
    dateOfBirth: BorrowerCreate.shape.dateOfBirth.optional(),
    phone: Phone.optional(),
    employmentType: EmploymentType.optional(),
    declaredMonthlyIncome: Money.nullable().optional(),
  })
  .refine(nonEmpty, 'at least one field is required');
export const BorrowerSearchRequest = z
  .strictObject({ pan: Pan.optional(), phone: Phone.optional() })
  .refine((v) => Object.keys(v).length === 1, 'exactly one of pan or phone is required');

const productFields = {
  name: Name,
  minAmount: Money,
  maxAmount: Money,
  minTenureMonths: z.int().min(1).max(600),
  maxTenureMonths: z.int().min(1).max(600),
  minAnnualRate: Rate,
  maxAnnualRate: Rate,
  processingFeeRate: Rate.optional(),
  processingFeeFlat: Money.optional(),
  eligibleBorrowerTypes: z.array(BorrowerType).min(1),
  /** Above it a maker must refer to a checker; null or absent means no limit. */
  makerApprovalLimit: Money.nullable().optional(),
};
export const LoanProductCreate = z.strictObject({
  code: z.string().regex(/^[A-Z0-9_-]{2,32}$/),
  ...productFields,
  description: z.string().max(1000).optional(),
});
export const LoanProductUpdate = z
  .strictObject({
    name: productFields.name.optional(),
    minAmount: Money.optional(),
    maxAmount: Money.optional(),
    minTenureMonths: productFields.minTenureMonths.optional(),
    maxTenureMonths: productFields.maxTenureMonths.optional(),
    minAnnualRate: Rate.optional(),
    maxAnnualRate: Rate.optional(),
    processingFeeRate: Rate.optional(),
    processingFeeFlat: Money.optional(),
    eligibleBorrowerTypes: productFields.eligibleBorrowerTypes.optional(),
    makerApprovalLimit: productFields.makerApprovalLimit,
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    description: z.string().max(1000).optional(),
  })
  .refine(nonEmpty, 'at least one field is required');

export const Purpose = z.string().trim().min(1).max(500);
export const LoanApplicationCreate = z.strictObject({
  borrowerId: Uuid,
  productId: Uuid,
  amount: Money,
  tenureMonths: z.int().min(1).max(600),
  purpose: Purpose,
});
export const LoanApplicationUpdate = z
  .strictObject({
    productId: Uuid.optional(),
    amount: Money.optional(),
    tenureMonths: z.int().min(1).max(600).optional(),
    purpose: Purpose.optional(),
  })
  .refine(nonEmpty, 'at least one field is required');
export const StateActionRequest = z.strictObject({ reason: z.string().trim().min(1).max(1000).optional() });

export const EmiRequest = z.strictObject({
  principal: Money,
  annualRate: Rate,
  tenureMonths: z.int().min(1).max(600),
});
export const DtiRequest = z.strictObject({
  monthlyIncome: Money,
  monthlyObligations: Money,
  proposedEmi: Money.optional(),
});

/** A model ratio such as utilization: a decimal string with up to 4 places, 0 to 9.9999 (09 "Feature definitions"). */
export const Ratio = z.string().regex(/^[0-9](\.[0-9]{1,4})?$/, 'must be a decimal such as 0.3500');
/** FR-ASM-02: inputs for a PD score that the application does not hold (bureau-like fields, SYNTHETIC in tests). */
export const ScoreRequest = z.strictObject({
  monthlyObligations: Money,
  bureau: z.strictObject({
    historyMonths: z.int().min(0).max(1200),
    delinquencies24m: z.int().min(0).max(99),
    utilization: Ratio,
    inquiries6m: z.int().min(0).max(99),
  }),
});

// Underwriting (FR-UW-01 to FR-UW-05): human decisions on a case, with reason codes, conditions and justification.
export const DecisionReasonCode = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]{2,63}$/, 'must be an upper-case code such as DTI_TOO_HIGH');
export const CaseStatus = z.enum(['NEW', 'QUEUED', 'CLAIMED', 'PENDING_APPROVAL', 'DECIDED', 'CLOSED']);
export const MakerDecision = z.enum(['APPROVE', 'APPROVE_WITH_CONDITIONS', 'REJECT', 'REFER_TO_CHECKER']);
const Condition = z.string().trim().min(1).max(500);
export const UnderwritingDecisionRequest = z
  .strictObject({
    decision: MakerDecision,
    reasonCodes: z.array(DecisionReasonCode).min(1).max(10),
    conditions: z.array(Condition).max(20).optional(),
    justification: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((d) => d.decision !== 'APPROVE_WITH_CONDITIONS' || (d.conditions?.length ?? 0) > 0, {
    path: ['conditions'],
    message: 'a conditional approval needs at least one condition',
  })
  .refine((d) => d.decision === 'APPROVE_WITH_CONDITIONS' || !d.conditions?.length, {
    path: ['conditions'],
    message: 'conditions belong to a conditional approval only',
  });
export const CheckerApproveRequest = z.strictObject({
  reasonCodes: z.array(DecisionReasonCode).min(1).max(10).optional(),
  justification: z.string().trim().min(1).max(2000).optional(),
  /** Conditions make it a conditional approval. */
  conditions: z.array(Condition).min(1).max(20).optional(),
});
/** Confirms that the conditions of a conditional approval are met. */
export const ConditionsMetRequest = z.strictObject({ reason: z.string().trim().min(1).max(1000) });
export const CheckerReturnRequest = z.strictObject({
  reason: z.string().trim().min(1).max(1000),
  reasonCodes: z.array(DecisionReasonCode).min(1).max(10).optional(),
});
/** Moves a claimed case to another member who can decide, or back to the queue (null). */
export const CaseAssignRequest = z.strictObject({ assigneeId: Uuid.nullable() });

export const ListQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(200).optional(),
  sort: z.enum(['createdAt', '-createdAt']).default('-createdAt'),
});
export const IdParams = z.strictObject({ id: Uuid });

// Headers. Objects are not strict: requests carry many other headers. Each named header maps to an error code
// when it is missing or malformed (HEADER_ERRORS), so the 412, 409 and 403 contracts of 08 stay unchanged.
const Version = z.string().regex(/^(?:W\/)?"?\d{1,9}"?$/);
export const IfMatchHeaders = z.object({
  'if-match': Version.transform((v) => Number(/\d+/.exec(v)?.[0])),
});
export const CsrfHeaders = z.object({ 'x-csrf': z.string().min(1).max(200) });
export const IdempotencyHeaders = z.object({
  'idempotency-key': z.string().regex(/^[A-Za-z0-9_-]{8,128}$/, 'must be 8-128 URL-safe characters'),
});

/** @type {Readonly<Record<string, { missing: import('./errors.js').ErrorCode, invalid: import('./errors.js').ErrorCode }>>} */
export const HEADER_ERRORS = Object.freeze({
  'if-match': { missing: 'PRECONDITION_FAILED', invalid: 'VERSION_MISMATCH' },
  'x-csrf': { missing: 'FORBIDDEN', invalid: 'FORBIDDEN' },
  'idempotency-key': { missing: 'VALIDATION_FAILED', invalid: 'VALIDATION_FAILED' },
});
