// Schema parity: every web form validates with the same Zod schemas as the API, and every body it builds
// passes the API's request schema (quality run 1.6). A drift between the two sides fails here.
import { schemas } from '@credx/contracts';
import * as authForms from '../src/forms/auth.forms.js';
import * as borrowerForms from '../src/forms/borrower.forms.js';
import * as applicationForms from '../src/forms/application.forms.js';
import * as adminForms from '../src/forms/admin.forms.js';
import * as calculatorForms from '../src/forms/calculator.forms.js';
import * as underwritingForms from '../src/forms/underwriting.forms.js';
import * as f from './fixtures.js';

/** Each form: its schema, a valid synthetic input, the request builder and the API schema it must satisfy. */
const CASES = [
  {
    name: 'register',
    form: authForms.RegisterForm,
    input: {
      orgName: 'Example Lender',
      slug: 'example-lender',
      fullName: 'Owner Example',
      email: 'owner@example.com',
      password: 'correct-horse-battery-staple',
    },
    build: authForms.registerRequest,
    api: schemas.RegisterOrganizationRequest,
  },
  {
    name: 'login',
    form: authForms.LoginForm,
    input: { email: 'owner@example.com', password: 'x', organizationSlug: '' },
    build: authForms.loginRequest,
    api: schemas.LoginRequest,
  },
  {
    name: 'accept invitation',
    form: authForms.AcceptForm,
    input: { fullName: '', password: 'x' },
    build: (/** @type {never} */ v) => authForms.acceptRequest(v, 'a'.repeat(43)),
    api: schemas.AcceptInvitationRequest,
  },
  {
    name: 'borrower create',
    form: borrowerForms.BorrowerForm,
    input: {
      fullName: 'Asha Example',
      dateOfBirth: '1990-01-01',
      pan: 'abcde1234f',
      phone: '',
      employmentType: 'SALARIED',
      income: '75,000.50',
    },
    build: borrowerForms.borrowerCreateRequest,
    api: schemas.BorrowerCreate,
  },
  {
    name: 'borrower update',
    form: borrowerForms.BorrowerEditForm,
    input: { fullName: 'Asha Example', dateOfBirth: '1990-01-01', employmentType: 'RETIRED', income: '' },
    build: borrowerForms.borrowerUpdateRequest,
    api: schemas.BorrowerUpdate,
  },
  {
    name: 'borrower search',
    form: borrowerForms.SearchForm,
    input: { exact: '+910000000000' },
    build: borrowerForms.searchRequest,
    api: schemas.BorrowerSearchRequest,
  },
  {
    name: 'application create',
    form: applicationForms.ApplicationForm,
    input: {
      borrowerId: f.BORROWER_ID,
      productId: f.PRODUCT_ID,
      amount: '500000',
      tenureMonths: '36',
      purpose: 'Home renovation',
    },
    build: applicationForms.applicationCreateRequest,
    api: schemas.LoanApplicationCreate,
  },
  {
    name: 'application update',
    form: applicationForms.ApplicationEditForm,
    input: { amount: '600000', tenureMonths: '12', purpose: 'Home renovation' },
    build: applicationForms.applicationUpdateRequest,
    api: schemas.LoanApplicationUpdate,
  },
  {
    name: 'withdraw',
    form: applicationForms.WithdrawForm,
    input: { reason: 'Postponed' },
    build: applicationForms.withdrawRequest,
    api: schemas.StateActionRequest,
  },
  {
    name: 'organization',
    form: adminForms.OrganizationForm,
    input: { name: 'Example Lender', legalName: 'Example Lender Pvt Ltd' },
    build: adminForms.organizationRequest,
    api: schemas.OrganizationUpdate,
  },
  {
    name: 'invite',
    form: adminForms.InviteForm,
    input: { email: 'a@example.com', role: 'AUDITOR' },
    build: adminForms.inviteRequest,
    api: schemas.InvitationCreate,
  },
  {
    name: 'role change',
    form: adminForms.RoleForm,
    input: { role: 'UNDERWRITER' },
    build: adminForms.roleRequest,
    api: schemas.RoleChangeRequest,
  },
  {
    name: 'product',
    form: adminForms.ProductForm,
    input: {
      code: 'pl-1',
      name: 'Personal loan',
      minAmount: '10000',
      maxAmount: '1000000',
      minTenure: '6',
      maxTenure: '60',
      minRate: '10',
      maxRate: '24.5',
      makerApprovalLimit: '500000',
    },
    build: adminForms.productRequest,
    api: schemas.LoanProductCreate,
  },
  {
    name: 'product limit',
    form: adminForms.LimitForm,
    input: { productId: '01900000-0000-7000-8000-000000000003', limit: '250000' },
    build: (/** @type {{ limit: string }} */ v) => adminForms.limitRequest(v.limit),
    api: schemas.LoanProductUpdate,
  },
  {
    name: 'EMI',
    form: calculatorForms.EmiForm,
    input: { principal: '500000', rate: '14.5', tenure: '36' },
    build: calculatorForms.emiRequest,
    api: schemas.EmiRequest,
  },
  {
    name: 'DTI',
    form: calculatorForms.DtiForm,
    input: { income: '100000', obligations: '', emi: '5000' },
    build: calculatorForms.dtiRequest,
    api: schemas.DtiRequest,
  },
  {
    name: 'underwriting decision (conditional approval)',
    form: underwritingForms.DecisionForm,
    input: {
      decision: 'APPROVE_WITH_CONDITIONS',
      reasonCodes: 'income_verified, low_dti',
      conditions: ['Salary slips', 'Bank statement'].join('\n'),
      justification: '',
    },
    build: underwritingForms.decisionRequest,
    api: schemas.UnderwritingDecisionRequest,
  },
  {
    name: 'underwriting decision (override with justification)',
    form: underwritingForms.DecisionForm,
    input: {
      decision: 'REJECT',
      reasonCodes: 'DTI_TOO_HIGH',
      conditions: 'ignored',
      justification: 'Verified',
    },
    build: underwritingForms.decisionRequest,
    api: schemas.UnderwritingDecisionRequest,
  },
  {
    name: 'checker return',
    form: underwritingForms.CheckerReturnForm,
    input: { reason: 'Verify employer' },
    build: underwritingForms.checkerReturnRequest,
    api: schemas.CheckerReturnRequest,
  },
  {
    name: 'assessment',
    form: underwritingForms.AssessmentForm,
    input: {
      monthlyObligations: '15,000',
      historyMonths: '60',
      delinquencies24m: '0',
      utilization: '1.5',
      inquiries6m: '1',
    },
    build: underwritingForms.assessmentRequest,
    api: schemas.ScoreRequest,
  },
];

describe('schema parity: web forms and API request schemas', () => {
  it.each(CASES)(
    '$name: a valid form value builds a body the API schema accepts unchanged',
    ({ form, input, build, api }) => {
      const body = build(form.parse(input));
      expect(api.safeParse(body).success).toBe(true);
      expect(api.parse(body)).toEqual(body);
    },
  );

  it('forms reuse the API field schemas themselves, not copies', () => {
    expect(authForms.RegisterForm.shape.slug).toBe(schemas.Slug);
    expect(authForms.RegisterForm.shape.email).toBe(schemas.Email);
    expect(authForms.RegisterForm.shape.password).toBe(schemas.Password);
    expect(borrowerForms.BorrowerForm.shape.dateOfBirth).toBe(schemas.BusinessDate);
    expect(borrowerForms.BorrowerForm.shape.employmentType).toBe(schemas.EmploymentType);
    expect(applicationForms.ApplicationForm.shape.purpose).toBe(schemas.Purpose);
    expect(adminForms.InviteForm.shape.role).toBe(schemas.RoleName);
  });

  it.each([
    ['PAN', borrowerForms.BorrowerForm.shape.pan, 'ABC123', schemas.Pan],
    ['phone', borrowerForms.BorrowerForm.shape.phone, '12345', schemas.Phone],
    ['slug', authForms.RegisterForm.shape.slug, 'Bad Slug', schemas.Slug],
    ['password', authForms.RegisterForm.shape.password, 'short', schemas.Password],
    ['product code', adminForms.ProductForm.shape.code, 'x', schemas.LoanProductCreate.shape.code],
  ])('the form rejects the %s the API rejects', (_n, formField, bad, apiField) => {
    expect(formField.safeParse(bad).success).toBe(false);
    expect(apiField.safeParse(bad).success).toBe(false);
  });

  it.each([
    ['amount with three decimals', '12.345'],
    ['negative amount', '-1'],
    ['words', 'five lakh'],
  ])('money fields reject a %s', (_n, bad) => {
    expect(applicationForms.ApplicationEditForm.shape.amount.safeParse(bad).success).toBe(false);
  });

  it('tenure bounds match the API (1 to 600 months)', () => {
    const tenure = applicationForms.ApplicationEditForm.shape.tenureMonths;
    expect([
      tenure.safeParse('0').success,
      tenure.safeParse('1').success,
      tenure.safeParse('600').success,
      tenure.safeParse('601').success,
    ]).toEqual([false, true, true, false]);
    expect(schemas.LoanApplicationCreate.shape.tenureMonths.safeParse(601).success).toBe(false);
  });

  it('the largest amount the form accepts is still a valid API amount (18 digits)', () => {
    const body = calculatorForms.emiRequest(
      calculatorForms.EmiForm.parse({ principal: '9999999999999999.99', rate: '0', tenure: '1' }),
    );
    expect(body.principal.amountMinor).toBe('999999999999999999');
    expect(schemas.EmiRequest.safeParse(body).success).toBe(true);
  });
});
