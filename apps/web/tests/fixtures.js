// SYNTHETIC test data for web component tests. Ids, names and identifiers are invented; the PAN is the
// documented example pattern and the phone uses an all-zero subscriber number, so neither matches a real person.
import { PERMISSION_MATRIX } from '@credx/contracts/permissions';

export const BASE = 'http://localhost/api/v1';
export const ORG_ID = '01900000-0000-7000-8000-000000000001';
export const USER_ID = '01900000-0000-7000-8000-000000000002';
export const BORROWER_ID = '01900000-0000-7000-8000-000000000010';
export const PRODUCT_ID = '01900000-0000-7000-8000-000000000020';
export const APP_ID = '01900000-0000-7000-8000-000000000030';
export const MEMBER_ID = '01900000-0000-7000-8000-000000000040';

/** Permissions of a system role, from the shared matrix. @param {string} role */
export const permissionsOf = (role) =>
  Object.entries(PERMISSION_MATRIX)
    .filter(([, roles]) => roles.includes(role))
    .map(([p]) => p);

/** @param {string} [role] */
export const session = (role = 'ORG_OWNER') => ({
  accessToken: 'test-access-token',
  tokenType: 'Bearer',
  expiresIn: 900,
  user: { id: USER_ID, email: 'owner@example.com', fullName: 'Owner Example' },
  organization: { id: ORG_ID, name: 'Example Lender', slug: 'example-lender', timeZone: 'Asia/Kolkata' },
  role,
  permissions: permissionsOf(role),
});

const at = '2026-12-01T10:00:00.000Z';
const inr = (/** @type {string} */ amountMinor) => ({ amountMinor, currency: 'INR' });

export const borrower = {
  id: BORROWER_ID,
  type: 'INDIVIDUAL',
  fullName: 'Asha Example',
  dateOfBirth: '1990-01-01',
  panMasked: 'XXXXXX234F',
  phoneMasked: 'XXXXXXXX0000',
  employmentType: 'SALARIED',
  declaredMonthlyIncome: inr('7500000'),
  status: 'ACTIVE',
  version: 1,
  createdAt: at,
  updatedAt: at,
};

export const product = {
  id: PRODUCT_ID,
  code: 'PL-1',
  name: 'Personal loan',
  description: null,
  minAmount: inr('1000000'),
  maxAmount: inr('100000000'),
  minTenureMonths: 6,
  maxTenureMonths: 60,
  minAnnualRate: '0.100000',
  maxAnnualRate: '0.240000',
  processingFeeRate: '0.000000',
  processingFeeFlat: inr('0'),
  eligibleBorrowerTypes: ['INDIVIDUAL'],
  makerApprovalLimit: null,
  status: 'ACTIVE',
  version: 1,
  createdAt: at,
  updatedAt: at,
};

/** @param {string} [status] */
export const application = (status = 'DRAFT') => ({
  id: APP_ID,
  referenceNo: 'APP-202612-TESTREF1',
  borrowerId: BORROWER_ID,
  productId: PRODUCT_ID,
  amount: inr('50000000'),
  tenureMonths: 36,
  purpose: 'Home renovation',
  status,
  allowedActions: status === 'DRAFT' ? ['submit', 'withdraw'] : [],
  version: 1,
  submittedAt: null,
  createdAt: at,
  updatedAt: at,
});

export const history = [
  {
    id: 'h1',
    fromStatus: null,
    toStatus: 'DRAFT',
    action: 'create',
    reason: null,
    actorType: 'USER',
    actorId: USER_ID,
    applicationVersion: 1,
    at,
  },
];

/** @param {string} [status] */
export const member = (status = 'ACTIVE') => ({
  userId: MEMBER_ID,
  email: 'analyst@example.com',
  fullName: 'Ravi Example',
  role: 'CREDIT_ANALYST',
  status,
  version: 3,
  createdAt: at,
});

export const organization = {
  id: ORG_ID,
  name: 'Example Lender',
  legalName: null,
  slug: 'example-lender',
  registrationIdentifiers: {},
  currency: 'INR',
  timeZone: 'Asia/Kolkata',
  status: 'ACTIVE',
  financialSettingsLocked: false,
  version: 2,
  createdAt: at,
  updatedAt: at,
};

/** @param {unknown} data */
export const envelope = (data) => ({ data, meta: { requestId: '01900000-0000-7000-8000-0000000000ff' } });
/** @param {unknown[]} data */
export const page = (data) => ({
  data,
  meta: { requestId: '01900000-0000-7000-8000-0000000000ff', nextCursor: null, limit: 25 },
});
/** @param {string} code @param {string} message @param {{ path: string, message: string }[]} [details] */
export const apiError = (code, message, details = []) => ({
  error: { code, message, details, requestId: '01900000-0000-7000-8000-0000000000ff' },
});

export const CASE_ID = '01900000-0000-7000-8000-000000000050';
export const SCORE_ID = '01900000-0000-7000-8000-000000000060';

/** An underwriting case. @param {Record<string, unknown>} [over] */
export const underwritingCase = (over = {}) => ({
  id: CASE_ID,
  applicationId: APP_ID,
  productId: PRODUCT_ID,
  status: 'QUEUED',
  recommendation: 'REFER',
  scoreId: SCORE_ID,
  amount: inr('50000000'),
  approvalLimit: null,
  assigneeId: null,
  makerId: null,
  checkerId: null,
  outcome: null,
  conditionsMetBy: null,
  conditionsMetAt: null,
  allowedActions: ['claim'],
  version: 2,
  createdAt: at,
  updatedAt: at,
  ...over,
});

/** A case as the list returns it. @param {Record<string, unknown>} [over] */
export const listedCase = (over = {}) => ({
  ...underwritingCase(),
  referenceNo: 'APP-202612-TESTREF1',
  applicationAmount: inr('50000000'),
  assigneeName: null,
  ...over,
});

export const score = {
  id: SCORE_ID,
  applicationId: APP_ID,
  model: null,
  pd: null,
  score: null,
  recommendation: 'REFER',
  flags: ['POLICY_ONLY', 'NO_ACTIVE_MODEL'],
  reasons: [{ code: 'NO_ACTIVE_MODEL', text: 'No approved model is serving; a human decides.' }],
  latencyMs: 3,
  createdAt: at,
};

/** The case detail the API returns. @param {Record<string, unknown>} [over] */
export const caseDetail = (over = {}) => ({
  case: underwritingCase(over),
  assigneeName: null,
  application: application('IN_UNDERWRITING'),
  score,
  decisions: [],
});

export const document = {
  id: '01900000-0000-7000-8000-000000000070',
  borrowerId: BORROWER_ID,
  applicationId: null,
  type: 'BANK_STATEMENT',
  status: 'UPLOADED',
  contentType: 'application/pdf',
  originalFilename: 'statement.pdf',
  sha256: 'a'.repeat(64),
  sizeBytes: 1024,
  failureReason: null,
  version: 1,
  createdAt: at,
  updatedAt: at,
};
