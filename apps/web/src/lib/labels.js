// The plain words for every value the API can send. Each list has the name of its contract list; a contract value
// without a label fails the type check and tests/labels.test.js.

/** @typedef {typeof import('@credx/contracts/schemas')} Schemas */
/** @typedef {typeof import('@credx/contracts/responses')} Responses */
/** @template {import('zod').ZodType} T @typedef {Record<Extract<import('zod').output<T>, string>, string>} LabelsOf */

const decisions = {
  APPROVE: 'Approve',
  APPROVE_WITH_CONDITIONS: 'Approve with conditions',
  REJECT: 'Reject',
  REFER_TO_CHECKER: 'Refer to a checker',
};

/** @satisfies {LabelsOf<Responses['MemberStatus']>} */
const MemberStatus = { ACTIVE: 'Active', DEACTIVATED: 'Deactivated' };

/** @satisfies {LabelsOf<Responses['OrganizationStatus']>} */
const OrganizationStatus = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  OFFBOARDING: 'Leaving',
  OFFBOARDED: 'Left',
};

/** @satisfies {LabelsOf<Responses['BorrowerStatus']>} */
const BorrowerStatus = { ACTIVE: 'Active', DELETED: 'Deleted' };

/** @satisfies {LabelsOf<Responses['ProductStatus']>} */
const ProductStatus = { ACTIVE: 'Active', INACTIVE: 'Inactive' };

/** @satisfies {LabelsOf<Responses['DocumentStatus']>} */
const DocumentStatus = {
  UPLOADED: 'Uploaded',
  QUEUED: 'Waiting to be read',
  PROCESSING: 'Being read',
  PROCESSED: 'Read',
  FAILED: 'Could not be read',
  REJECTED: 'Refused',
};

/** @satisfies {LabelsOf<Responses['DocumentFailure']>} */
const DocumentFailure = {
  NO_TEXT_LAYER: 'The PDF has no text, only pictures',
  ENCRYPTED_PDF: 'The PDF is encrypted',
  PAGE_LIMIT_EXCEEDED: 'Too many pages',
  UNSUPPORTED_LAYOUT: 'The layout is not supported',
  CONSENT_REVOKED: 'The borrower withdrew consent',
  PROCESSING_ERROR: 'Something went wrong while reading it',
};

/** @satisfies {LabelsOf<Responses['ApplicationAction']>} */
const ApplicationAction = { submit: 'Submit', withdraw: 'Withdraw' };

/** @satisfies {LabelsOf<Responses['ApplicationEvent']>} */
const ApplicationEvent = {
  create: 'Created',
  submit: 'Submitted',
  withdraw: 'Withdrawn',
  start_assessment: 'Assessment started',
  complete_assessment: 'Assessment completed',
  fail_assessment: 'Assessment failed',
  create_case: 'Sent to underwriting',
  refer_to_checker: 'Referred to a checker',
  approve: 'Approved',
  approve_with_conditions: 'Approved with conditions',
  reject: 'Rejected',
  checker_approve: 'Approved by a checker',
  checker_approve_with_conditions: 'Approved with conditions by a checker',
  checker_return: 'Returned by a checker',
  conditions_met: 'Conditions met',
  expire: 'Expired',
  book: 'Booked',
};

/** @satisfies {LabelsOf<Responses['Recommendation']>} */
const Recommendation = { APPROVE: 'Approve', DECLINE: 'Decline', REFER: 'Refer to a person' };

/** @satisfies {LabelsOf<Responses['ScoreFlag']>} */
const ScoreFlag = {
  POLICY_ONLY: 'Policy rules only',
  MODEL_INTEGRITY: 'The model failed its integrity check',
  NO_ACTIVE_MODEL: 'No active model',
  SCORER_TIMEOUT: 'The model did not answer in time',
  DTI_UNDEFINED: 'The borrower has no income to compare the debt with',
};

/** @satisfies {LabelsOf<Responses['CaseOutcome']>} */
const CaseOutcome = {
  APPROVED: 'Approved',
  CONDITIONALLY_APPROVED: 'Approved with conditions',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
};

/** @satisfies {LabelsOf<Responses['CaseAction']>} */
const CaseAction = {
  claim: 'Claim',
  assign: 'Assign',
  approve: decisions.APPROVE,
  approve_with_conditions: decisions.APPROVE_WITH_CONDITIONS,
  reject: decisions.REJECT,
  refer_to_checker: decisions.REFER_TO_CHECKER,
  checker_approve: 'Approve as checker',
  checker_return: 'Return to maker',
  conditions_met: 'Confirm conditions met',
};

/** @satisfies {LabelsOf<Responses['DecisionKind']>} */
const DecisionKind = {
  APPROVE: 'Approved',
  APPROVE_WITH_CONDITIONS: 'Approved with conditions',
  REJECT: 'Rejected',
  REFER_TO_CHECKER: 'Referred to a checker',
  CHECKER_APPROVE: 'Approved by a checker',
  CHECKER_RETURN: 'Returned by a checker',
};

/** @satisfies {LabelsOf<Schemas['RoleName']>} */
const RoleName = {
  ORG_OWNER: 'Owner',
  ORG_ADMIN: 'Administrator',
  CREDIT_ANALYST: 'Credit analyst',
  UNDERWRITER: 'Underwriter',
  SENIOR_UNDERWRITER: 'Senior underwriter',
  RISK_MANAGER: 'Risk manager',
  AUDITOR: 'Auditor',
};

/** @satisfies {LabelsOf<Schemas['BorrowerType']>} */
const BorrowerType = { INDIVIDUAL: 'Individual', SOLE_PROPRIETOR: 'Sole proprietor' };

/** @satisfies {LabelsOf<Schemas['EmploymentType']>} */
const EmploymentType = {
  SALARIED: 'Salaried',
  SELF_EMPLOYED: 'Self-employed',
  UNEMPLOYED: 'Unemployed',
  RETIRED: 'Retired',
  OTHER: 'Other',
};

/** @satisfies {LabelsOf<Schemas['DocumentType']>} */
const DocumentType = {
  BANK_STATEMENT: 'Bank statement',
  SALARY_SLIP: 'Salary slip',
  ITR: 'Income tax return',
  OTHER: 'Other',
  UNCLASSIFIED: 'Not classified',
};

/** @satisfies {LabelsOf<Schemas['ApplicationStatus']>} */
const ApplicationStatus = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  IN_ASSESSMENT: 'Being assessed',
  ASSESSED: 'Assessed',
  IN_UNDERWRITING: 'In underwriting',
  PENDING_APPROVAL: 'Waiting for a checker',
  APPROVED: 'Approved',
  CONDITIONALLY_APPROVED: 'Approved with conditions',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
  BOOKED: 'Booked',
};

/** @satisfies {LabelsOf<Schemas['CaseStatus']>} */
const CaseStatus = {
  NEW: 'New',
  QUEUED: 'Queued',
  CLAIMED: 'Claimed',
  PENDING_APPROVAL: 'Waiting for a checker',
  DECIDED: 'Decided',
  CLOSED: 'Closed',
};

/** @satisfies {LabelsOf<Schemas['MakerDecision']>} */
const MakerDecision = decisions;

export const LABELS = {
  MemberStatus,
  OrganizationStatus,
  BorrowerStatus,
  ProductStatus,
  DocumentStatus,
  DocumentFailure,
  ApplicationAction,
  ApplicationEvent,
  Recommendation,
  ScoreFlag,
  CaseOutcome,
  CaseAction,
  DecisionKind,
  RoleName,
  BorrowerType,
  EmploymentType,
  DocumentType,
  ApplicationStatus,
  CaseStatus,
  MakerDecision,
};

/** @typedef {keyof typeof LABELS} LabelList */

/** A code as words: "DTI_TOO_HIGH" is "DTI too high". @param {string} code */
export function words(code) {
  const text = code.replaceAll('_', ' ').toLowerCase();
  const sentence = text.charAt(0).toUpperCase() + text.slice(1);
  return sentence.replace(/\b(dti|emi|pan|itr)\b/gi, (m) => m.toUpperCase());
}

/** The label of a value; one this page does not know yet is shown as words. @param {LabelList} list @param {string} value */
export function labelOf(list, value) {
  /** @type {Record<string, string>} */
  const labels = LABELS[list];
  return Object.hasOwn(labels, value) ? labels[value] : words(value);
}

/** The choices of a Select over one list. @param {LabelList} list @returns {{ value: string, label: string }[]} */
export const optionsOf = (list) => Object.entries(LABELS[list]).map(([value, label]) => ({ value, label }));
