// FR-APP-01..04 pure rules of a loan application: reference numbers, DTO shapes, product bounds and
// transition checks, each value exact. All rows are synthetic.
import {
  referenceNo,
  toApplicationDto,
  toHistoryDto,
  assertWithinProduct,
  checkTransition,
} from '../../src/modules/loan-applications/model.js';
import {
  STATES,
  TERMINAL,
  USER_ACTIONS,
  REASON_REQUIRED,
} from '../../src/modules/loan-applications/state-machine.js';

/** The thrown error as { code, message, details }. @param {() => unknown} fn */
function thrown(fn) {
  try {
    fn();
  } catch (e) {
    const err = /** @type {{ code?: string, message: string, details?: unknown }} */ (e);
    return { code: err.code, message: err.message, details: err.details };
  }
  return null;
}

const at = new Date('2026-03-04T05:06:07.000Z');
const row = {
  id: 'a1',
  organization_id: 'o1',
  reference_no: 'APP-202603-ABCDEFGH',
  borrower_id: 'b1',
  product_id: 'p1',
  amount_minor: '5000000',
  currency: 'INR',
  tenure_months: 24,
  purpose: 'Synthetic purpose',
  status: 'DRAFT',
  version: 3,
  submitted_at: null,
  created_at: at,
  updated_at: new Date('2026-03-05T00:00:00.000Z'),
};

const product = {
  status: 'ACTIVE',
  minAmount: { amountMinor: '100000', currency: 'INR' },
  maxAmount: { amountMinor: '9000000', currency: 'INR' },
  minTenureMonths: 6,
  maxTenureMonths: 60,
  eligibleBorrowerTypes: ['INDIVIDUAL'],
};
const productDto = /** @type {import('../../src/modules/loan-products/index.js').ProductDto} */ (
  /** @type {unknown} */ (product)
);

describe('referenceNo', () => {
  it('is APP-<yyyymm>-<8 Crockford characters>, month zero-padded, in UTC', () => {
    expect(referenceNo(at)).toMatch(/^APP-202603-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
    expect(referenceNo(new Date('2026-11-30T23:59:59.000Z'))).toMatch(/^APP-202611-/);
    expect(referenceNo(new Date('2026-12-31T23:30:00.000-05:00'))).toMatch(/^APP-202701-/);
  });

  it('draws from the whole alphabet (no constant tail)', () => {
    const tails = new Set(Array.from({ length: 50 }, () => referenceNo(at).slice(-8)));
    expect(tails.size).toBe(50);
    const chars = new Set([...tails].join(''));
    expect(chars.size).toBeGreaterThan(20);
  });
});

describe('DTOs', () => {
  it('maps an application row field by field', () => {
    expect(toApplicationDto(row, ['applications:submit'])).toEqual({
      id: 'a1',
      referenceNo: 'APP-202603-ABCDEFGH',
      borrowerId: 'b1',
      productId: 'p1',
      amount: { amountMinor: '5000000', currency: 'INR' },
      tenureMonths: 24,
      purpose: 'Synthetic purpose',
      status: 'DRAFT',
      allowedActions: ['submit', 'withdraw'],
      version: 3,
      submittedAt: null,
      createdAt: '2026-03-04T05:06:07.000Z',
      updatedAt: '2026-03-05T00:00:00.000Z',
    });
    const submitted = toApplicationDto({ ...row, status: 'SUBMITTED', submitted_at: at }, []);
    expect([submitted.submittedAt, submitted.allowedActions]).toEqual(['2026-03-04T05:06:07.000Z', []]);
  });

  it('maps a history row field by field', () => {
    expect(
      toHistoryDto({
        id: 'h1',
        application_id: 'a1',
        organization_id: 'o1',
        from_status: 'DRAFT',
        to_status: 'SUBMITTED',
        action: 'submit',
        reason: null,
        actor_type: 'USER',
        actor_id: 'u1',
        application_version: 2,
        at,
      }),
    ).toEqual({
      id: 'h1',
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      action: 'submit',
      reason: null,
      actorType: 'USER',
      actorId: 'u1',
      applicationVersion: 2,
      at: '2026-03-04T05:06:07.000Z',
    });
  });
});

describe('assertWithinProduct', () => {
  const amount = (/** @type {string} */ m, currency = 'INR') => ({ amountMinor: m, currency });
  const rule = (/** @type {string} */ message) => ({ code: 'BUSINESS_RULE_VIOLATION', message, details: [] });

  it('accepts both bounds inclusively', () => {
    expect(thrown(() => assertWithinProduct(productDto, amount('100000'), 6, 'INDIVIDUAL'))).toBeNull();
    expect(thrown(() => assertWithinProduct(productDto, amount('9000000'), 60, 'INDIVIDUAL'))).toBeNull();
  });

  it('refuses each rule with its own message', () => {
    expect(
      thrown(() =>
        assertWithinProduct(
          /** @type {typeof productDto} */ ({ ...productDto, status: 'RETIRED' }),
          amount('100000'),
          6,
          'INDIVIDUAL',
        ),
      ),
    ).toEqual(rule('The loan product is not active.'));
    expect(thrown(() => assertWithinProduct(productDto, amount('100000', 'USD'), 6, 'INDIVIDUAL'))).toEqual(
      rule('Amount must be in the organization currency.'),
    );
    for (const m of ['99999', '9000001'])
      expect(thrown(() => assertWithinProduct(productDto, amount(m), 6, 'INDIVIDUAL'))).toEqual(
        rule('Amount is outside the product bounds.'),
      );
    for (const n of [5, 61])
      expect(thrown(() => assertWithinProduct(productDto, amount('100000'), n, 'INDIVIDUAL'))).toEqual(
        rule('Tenure is outside the product bounds.'),
      );
    expect(thrown(() => assertWithinProduct(productDto, amount('100000'), 6, 'SOLE_PROPRIETOR'))).toEqual(
      rule('The borrower type is not eligible for this product.'),
    );
  });
});

describe('checkTransition', () => {
  it('returns the next state; a null version skips the version check', () => {
    expect(checkTransition({ status: 'DRAFT', version: 3 }, 'submit', 3, {})).toBe('SUBMITTED');
    expect(checkTransition({ status: 'DRAFT', version: 3 }, 'submit', null, {})).toBe('SUBMITTED');
  });

  it('refuses a stale version with 409 VERSION_MISMATCH before anything else', () => {
    expect(thrown(() => checkTransition({ status: 'BOOKED', version: 3 }, 'submit', 2, {}))?.code).toBe(
      'VERSION_MISMATCH',
    );
  });

  it('refuses an illegal transition with its exact message', () => {
    expect(thrown(() => checkTransition({ status: 'BOOKED', version: 1 }, 'submit', 1, {}))).toEqual({
      code: 'INVALID_STATE_TRANSITION',
      message: 'Action submit is not allowed from BOOKED.',
      details: [],
    });
  });

  it('requires a reason for withdraw and accepts one', () => {
    expect(thrown(() => checkTransition({ status: 'DRAFT', version: 1 }, 'withdraw', 1, {}))).toEqual({
      code: 'VALIDATION_FAILED',
      message: 'A reason is required.',
      details: [{ path: 'reason', message: 'Required' }],
    });
    expect(checkTransition({ status: 'DRAFT', version: 1 }, 'withdraw', 1, { reason: 'Synthetic' })).toBe(
      'WITHDRAWN',
    );
  });
});

describe('state machine constants', () => {
  it('are exactly the 06 Domain model lists', () => {
    expect(STATES).toEqual([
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
    expect(TERMINAL).toEqual(['REJECTED', 'WITHDRAWN', 'EXPIRED', 'BOOKED']);
    expect(USER_ACTIONS).toEqual(['submit', 'withdraw']);
    expect(REASON_REQUIRED).toEqual(['withdraw', 'reject', 'checker_return', 'conditions_met']);
  });
});
