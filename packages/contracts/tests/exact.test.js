// Exact values of constants, error messages and boundaries (quality run 2.10): each assertion pins a behaviour that a
// mutation-testing survivor showed was not checked. All values are synthetic.
import { money, add, subtract, compare, roundHalfEven, format, CurrencyMismatchError } from '../src/money.js';
import {
  amortize,
  dti,
  parseRate,
  logMajorUnits,
  majorUnits,
  ROUNDING_POLICY,
  DTI_CAP,
} from '../src/finance.js';
import { ScoreRequest, Ratio } from '../src/schemas.js';
import {
  ROLES,
  PERMISSIONS,
  PERMISSION_MATRIX,
  GRANT_TABLE,
  MFA_MANDATORY_ROLES,
  permissionsForRole,
  canGrant,
} from '../src/permissions.js';

/** The thrown error as [constructor name, message]. @param {() => unknown} fn */
function thrown(fn) {
  try {
    fn();
  } catch (e) {
    return e instanceof Error ? [e.name, e.message] : ['non-error', String(e)];
  }
  return ['none', ''];
}

describe('money: exact messages and boundaries', () => {
  it('names the error and both currencies', () => {
    const e = new CurrencyMismatchError('INR', 'USD');
    expect([e.name, e.message]).toEqual(['CurrencyMismatchError', 'Currency mismatch: INR and USD']);
    expect(thrown(() => compare(money(1n, 'INR'), money(1n, 'USD')))).toEqual([
      'CurrencyMismatchError',
      'Currency mismatch: INR and USD',
    ]);
    for (const op of [add, subtract])
      expect(thrown(() => op(money(1n, 'USD'), money(1n, 'INR')))).toEqual([
        'CurrencyMismatchError',
        'Currency mismatch: USD and INR',
      ]);
  });

  it('refuses currencies that are not exactly three upper-case letters', () => {
    const msg = ['TypeError', 'currency must be three upper-case letters'];
    expect(thrown(() => money(1n, 'INRX'))).toEqual(msg);
    expect(thrown(() => money(1n, 'XINR'))).toEqual(msg);
    expect(thrown(() => money(1n, 'inr'))).toEqual(msg);
    expect(money(1n, 'INR')).toEqual({ amountMinor: 1n, currency: 'INR' });
  });

  it('refuses amounts that are not integers or BigInts, with exact messages', () => {
    expect(thrown(() => money('1.5', 'INR'))).toEqual(['TypeError', 'amountMinor must be an integer string']);
    expect(thrown(() => money('12a', 'INR'))).toEqual(['TypeError', 'amountMinor must be an integer string']);
    expect(thrown(() => money('a12', 'INR'))).toEqual(['TypeError', 'amountMinor must be an integer string']);
    expect(thrown(() => money(/** @type {bigint} */ (/** @type {unknown} */ (5)), 'INR'))).toEqual([
      'TypeError',
      'amountMinor must be a BigInt or an integer string',
    ]);
    expect(money('-7', 'INR').amountMinor).toBe(-7n);
  });

  it('compare orders by amount', () => {
    expect(compare(money(1n, 'INR'), money(2n, 'INR'))).toBe(-1);
    expect(compare(money(2n, 'INR'), money(1n, 'INR'))).toBe(1);
    expect(compare(money(2n, 'INR'), money(2n, 'INR'))).toBe(0);
  });

  it('roundHalfEven handles every sign combination and refuses zero', () => {
    expect(thrown(() => roundHalfEven(1n, 0n))).toEqual(['RangeError', 'division by zero']);
    expect(roundHalfEven(7n, 2n)).toBe(4n);
    expect(roundHalfEven(-7n, 2n)).toBe(-4n);
    expect(roundHalfEven(7n, -2n)).toBe(-4n);
    expect(roundHalfEven(-7n, -2n)).toBe(4n);
    expect(roundHalfEven(-5n, 2n)).toBe(-2n);
    expect(roundHalfEven(0n, -3n)).toBe(0n);
    expect(roundHalfEven(-9n, 4n)).toBe(-2n);
    expect(roundHalfEven(9n, -4n)).toBe(-2n);
  });

  it('format groups the Indian way, takes strings or BigInts and prefixes other currencies', () => {
    expect(format({ amountMinor: 123456789n, currency: 'INR' })).toBe('₹12,34,567.89');
    expect(format({ amountMinor: '12345678901', currency: 'INR' })).toBe('₹12,34,56,789.01');
    expect(format({ amountMinor: '-100000', currency: 'INR' })).toBe('-₹1,000.00');
    expect(format({ amountMinor: 0n, currency: 'INR' })).toBe('₹0.00');
    expect(format({ amountMinor: 5n, currency: 'USD' })).toBe('USD 0.05');
    expect(format({ amountMinor: '1', currency: 'INR' })).toBe('₹0.01');
  });
});

describe('finance: exact messages and boundaries', () => {
  it('parseRate accepts only one digit, a point and six digits', () => {
    const msg = ['TypeError', 'rate must match ^[0-9]\\.[0-9]{6}$'];
    expect(thrown(() => parseRate('10.145000'))).toEqual(msg);
    expect(thrown(() => parseRate('0.1450001'))).toEqual(msg);
    expect(thrown(() => parseRate('x0.145000'))).toEqual(msg);
    expect(parseRate('0.145000')).toBe(145000n);
    expect(ROUNDING_POLICY).toBe('HALF_EVEN_LAST_INSTALMENT_ADJUSTED');
  });

  it('amortize refuses bad inputs with exact messages', () => {
    expect(thrown(() => amortize(0n, 1n, 12))).toEqual(['RangeError', 'principal must be positive']);
    expect(thrown(() => amortize(100n, -1n, 12))).toEqual(['RangeError', 'rate must not be negative']);
    const tenure = ['RangeError', 'tenure must be an integer >= 1'];
    expect(thrown(() => amortize(100n, 1n, 0))).toEqual(tenure);
    expect(thrown(() => amortize(100n, 1n, 1.5))).toEqual(tenure);
    expect(thrown(() => amortize(100n, 1n, 2.5))).toEqual(tenure);
    expect(amortize(100n, 0n, 1).schedule).toHaveLength(1);
  });

  it('amortize: when the due principal exactly equals the balance it is repaid in full', () => {
    // 2 instalments of 50 at zero interest: month 1 due 50 of balance 100, month 2 due 50 of balance 50.
    const r = amortize(100n, 0n, 2);
    expect(r.schedule.map((s) => [s.principal, s.closingBalance])).toEqual([
      [50n, 50n],
      [50n, 0n],
    ]);
  });

  it('dti refuses bad inputs with exact messages and allows zero obligations', () => {
    expect(thrown(() => dti(0n, 0n))).toEqual(['RangeError', 'income must be positive']);
    expect(thrown(() => dti(-1n, 0n))).toEqual(['RangeError', 'income must be positive']);
    const neg = ['RangeError', 'obligations must not be negative'];
    expect(thrown(() => dti(100n, -1n))).toEqual(neg);
    expect(thrown(() => dti(100n, 0n, -1n))).toEqual(neg);
    expect(dti(1n, 0n, 0n)).toEqual({ dti: '0.0000', capped: false });
    expect(dti(1n, 1000n)).toEqual({ dti: DTI_CAP, capped: true });
  });
});

describe('permissions: exact catalogue', () => {
  it('lists the seven system roles in order', () => {
    expect(ROLES).toEqual([
      'ORG_OWNER',
      'ORG_ADMIN',
      'CREDIT_ANALYST',
      'UNDERWRITER',
      'SENIOR_UNDERWRITER',
      'RISK_MANAGER',
      'AUDITOR',
    ]);
    expect(Object.isFrozen(ROLES)).toBe(true);
  });

  it('PERMISSIONS are exactly the matrix keys, and each role gets exactly the permissions naming it', () => {
    expect(PERMISSIONS).toEqual(Object.keys(PERMISSION_MATRIX));
    for (const role of ROLES)
      expect(permissionsForRole(role)).toEqual(
        Object.keys(PERMISSION_MATRIX).filter((p) => PERMISSION_MATRIX[p].includes(role)),
      );
    expect(permissionsForRole('NOBODY')).toEqual([]);
  });

  it('grant table and MFA roles are exact', () => {
    expect(GRANT_TABLE).toEqual({
      ORG_OWNER: [...ROLES],
      ORG_ADMIN: ['CREDIT_ANALYST', 'UNDERWRITER', 'AUDITOR'],
    });
    expect(canGrant('ORG_ADMIN', 'SENIOR_UNDERWRITER')).toBe(false);
    expect(canGrant('AUDITOR', 'AUDITOR')).toBe(false);
    expect(MFA_MANDATORY_ROLES).toEqual(['ORG_OWNER', 'ORG_ADMIN', 'SENIOR_UNDERWRITER', 'RISK_MANAGER']);
  });
});

describe('model inputs from money (ML feature log_income) and the score request', () => {
  it('logMajorUnits is the natural log of major units, floored at 1', () => {
    expect(logMajorUnits(7500000n)).toBe(Math.log(75000));
    expect(logMajorUnits(12345n)).toBe(Math.log(123.45));
    expect(logMajorUnits(199n)).toBe(Math.log(1.99));
    expect(logMajorUnits(100n)).toBe(0);
    expect(logMajorUnits(99n)).toBe(0);
    expect(logMajorUnits(0n)).toBe(0);
    expect([majorUnits(7500000n), majorUnits(12345n), majorUnits(99n), majorUnits(0n)]).toEqual([
      75000, 123.45, 0.99, 0,
    ]);
  });

  it('Ratio accepts 0 to 9.9999 with at most four places; ScoreRequest is strict', () => {
    expect(['0', '1', '0.3', '0.3500', '9.9999'].every((v) => Ratio.safeParse(v).success)).toBe(true);
    expect(['10', '0.35000', '.3', '-0.1', '0.'].some((v) => Ratio.safeParse(v).success)).toBe(false);
    const ok = {
      monthlyObligations: { amountMinor: '1', currency: 'INR' },
      bureau: { historyMonths: 0, delinquencies24m: 0, utilization: '0', inquiries6m: 0 },
    };
    expect(ScoreRequest.safeParse(ok).success).toBe(true);
    expect(ScoreRequest.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    for (const bad of [
      { historyMonths: 1201 },
      { delinquencies24m: 100 },
      { inquiries6m: -1 },
      { historyMonths: 1.5 },
    ])
      expect(ScoreRequest.safeParse({ ...ok, bureau: { ...ok.bureau, ...bad } }).success).toBe(false);
    expect(
      ScoreRequest.safeParse({
        ...ok,
        bureau: { ...ok.bureau, historyMonths: 1200, delinquencies24m: 99, inquiries6m: 99 },
      }).success,
    ).toBe(true);
  });
});
