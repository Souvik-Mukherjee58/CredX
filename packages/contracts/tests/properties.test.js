// Property-based tests (fast-check) for money, EMI, DTI and rounding (NFR-FIN-02, quality run 2.9). Each property
// runs on hundreds of generated cases; a failure prints the smallest counterexample.
import fc from 'fast-check';
import { emi, amortize, dti, DTI_CAP } from '../src/finance.js';
import { roundHalfEven, money, add, subtract, compare } from '../src/money.js';

const principal = fc.bigInt({ min: 1n, max: 10_000_000_000n }); // up to 10 crore rupees in paise
const rate = fc.bigInt({ min: 0n, max: 600_000n }); // 0% to 60% a year, micro-units
const tenure = fc.integer({ min: 1, max: 360 });
const RUNS = { numRuns: 300 };

describe('NFR-FIN-02 EMI and amortization properties', () => {
  it('EMI is never negative (it rounds to zero only when principal / tenure is at most half a paisa)', () => {
    fc.assert(
      fc.property(principal, rate, tenure, (p, r, n) => {
        const e = emi(p, r, n);
        return e >= 0n && (e > 0n || 2n * p <= BigInt(n));
      }),
      RUNS,
    );
  });

  it('no instalment, principal part or balance is ever negative (regression for 3 paise over 5 months)', () => {
    fc.assert(
      fc.property(principal, rate, tenure, (p, r, n) =>
        amortize(p, r, n).schedule.every(
          (row) => row.instalment >= 0n && row.principal >= 0n && row.closingBalance >= 0n,
        ),
      ),
      RUNS,
    );
    expect(amortize(3n, 0n, 5).schedule.map((row) => row.instalment)).toEqual([1n, 1n, 1n, 0n, 0n]);
    expect(emi(1n, 0n, 2)).toBe(0n); // exactly half a paisa rounds to the even neighbour, 0
  });

  it('the schedule repays the principal exactly and its instalments sum to principal plus interest', () => {
    fc.assert(
      fc.property(principal, rate, tenure, (p, r, n) => {
        const a = amortize(p, r, n);
        const principalPaid = a.schedule.reduce((s, row) => s + row.principal, 0n);
        const paid = a.schedule.reduce((s, row) => s + row.instalment, 0n);
        return (
          a.schedule.length === n &&
          principalPaid === p &&
          paid === a.totalPayable &&
          a.totalPayable === p + a.totalInterest &&
          a.schedule[n - 1].closingBalance === 0n &&
          a.schedule.every((row) => row.interest >= 0n && row.principal >= 0n)
        );
      }),
      RUNS,
    );
  });

  // Each month rounds twice (the EMI and that month's interest, half a paisa each), so the balance can drift by up
  // to one paisa a month; the final instalment absorbs that drift compounded at the loan rate. Bound: the future
  // value of one paisa a month, plus one. Every earlier instalment is at most the EMI.
  it('the final instalment differs from the EMI by no more than the compounded rounding error', () => {
    fc.assert(
      fc.property(principal, rate, tenure, (p, r, n) => {
        const a = amortize(p, r, n);
        const monthly = Number(r) / 12_000_000;
        const growth = monthly === 0 ? n : ((1 + monthly) ** n - 1) / monthly;
        const bound = growth + 1;
        const gap = Number(a.schedule[n - 1].instalment - a.emi);
        return a.schedule.slice(0, -1).every((row) => row.instalment <= a.emi) && Math.abs(gap) <= bound;
      }),
      RUNS,
    );
  });

  it('EMI does not fall when the rate rises', () => {
    fc.assert(
      fc.property(principal, rate, rate, tenure, (p, r1, r2, n) => {
        const [lo, hi] = r1 <= r2 ? [r1, r2] : [r2, r1];
        return emi(p, lo, n) <= emi(p, hi, n);
      }),
      RUNS,
    );
  });

  it('EMI does not rise when the tenure grows', () => {
    fc.assert(
      fc.property(principal, rate, tenure, tenure, (p, r, n1, n2) => {
        const [short, long] = n1 <= n2 ? [n1, n2] : [n2, n1];
        return emi(p, r, long) <= emi(p, r, short);
      }),
      RUNS,
    );
  });

  it('EMI does not fall when the principal grows', () => {
    fc.assert(
      fc.property(principal, principal, rate, tenure, (p1, p2, r, n) => {
        const [lo, hi] = p1 <= p2 ? [p1, p2] : [p2, p1];
        return emi(lo, r, n) <= emi(hi, r, n);
      }),
      RUNS,
    );
  });
});

describe('NFR-FIN-02 DTI properties', () => {
  const amount = fc.bigInt({ min: 0n, max: 100_000_000_000n });
  const income = fc.bigInt({ min: 1n, max: 100_000_000_000n });

  it('DTI is a 4-place decimal between 0 and the cap, capped exactly when it would exceed it', () => {
    fc.assert(
      fc.property(income, amount, amount, (i, o, e) => {
        const r = dti(i, o, e);
        const value = Number(r.dti);
        return (
          /^\d+\.\d{4}$/.test(r.dti) &&
          value >= 0 &&
          value <= Number(DTI_CAP) &&
          (r.capped === (r.dti === DTI_CAP) || !r.capped)
        );
      }),
      RUNS,
    );
  });

  it('DTI does not fall when obligations grow, and does not rise when income grows', () => {
    fc.assert(
      fc.property(income, income, amount, amount, (i1, i2, o1, o2) => {
        const [oLo, oHi] = o1 <= o2 ? [o1, o2] : [o2, o1];
        const [iLo, iHi] = i1 <= i2 ? [i1, i2] : [i2, i1];
        const byObligation = Number(dti(i1, oLo).dti) <= Number(dti(i1, oHi).dti);
        const byIncome = Number(dti(iHi, o1).dti) <= Number(dti(iLo, o1).dti);
        return byObligation && byIncome;
      }),
      RUNS,
    );
  });

  it('zero obligations and zero EMI give 0.0000', () => {
    fc.assert(
      fc.property(income, (i) => dti(i, 0n, 0n).dti === '0.0000'),
      RUNS,
    );
  });
});

describe('NFR-FIN-01 rounding and money properties', () => {
  const num = fc.bigInt({ min: -1_000_000_000_000n, max: 1_000_000_000_000n });
  const den = fc.bigInt({ min: 1n, max: 1_000_000n });

  it('half-even rounding is within half a unit, and exact ties go to the even neighbour', () => {
    fc.assert(
      fc.property(num, den, (n, d) => {
        const q = roundHalfEven(n, d);
        const twice = 2n * (n - q * d); // 2 x remainder, compared with d to avoid fractions
        const within = twice <= d && twice >= -d;
        const tie = twice === d || twice === -d;
        return within && (!tie || q % 2n === 0n);
      }),
      RUNS,
    );
  });

  it('rounding an exact multiple returns the exact quotient', () => {
    fc.assert(
      fc.property(num, den, (n, d) => roundHalfEven(n * d, d) === n),
      RUNS,
    );
  });

  it('add and subtract are inverse, commutative, and keep the currency', () => {
    const minor = fc.bigInt({ min: 0n, max: 10n ** 15n }).map(String);
    fc.assert(
      fc.property(minor, minor, (a, b) => {
        const x = money(a, 'INR');
        const y = money(b, 'INR');
        const sum = add(x, y);
        return (
          compare(add(x, y), add(y, x)) === 0 && compare(subtract(sum, y), x) === 0 && sum.currency === 'INR'
        );
      }),
      RUNS,
    );
  });
});
