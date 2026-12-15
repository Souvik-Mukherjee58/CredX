// EMI, amortization and DTI with exact rational arithmetic (FR-FIN-01, FR-FIN-02, NFR-FIN-02).
// Rates are decimal strings with 6 places ("0.145000"), held as BigInt micro-units.
// EMI = P r (1+r)^n / ((1+r)^n - 1) with r = R / 12 is evaluated exactly as a fraction of BigInts,
// so the only rounding is half-even at the points the financial-data architecture names.
import { roundHalfEven } from './money.js';

/** @typedef {import('./money.js').Money} Money */
/** @typedef {{ instalmentNo: number, instalment: bigint, principal: bigint, interest: bigint, closingBalance: bigint }} ScheduleRow */

const RATE = /^[0-9]\.[0-9]{6}$/;
export const RATE_SCALE = 1_000_000n;
const MONTHS = 12n;
export const ROUNDING_POLICY = 'HALF_EVEN_LAST_INSTALMENT_ADJUSTED';

/** @param {string} rate @returns {bigint} micro-units */
export function parseRate(rate) {
  if (!RATE.test(rate)) throw new TypeError('rate must match ^[0-9]\\.[0-9]{6}$');
  return BigInt(rate.replace('.', ''));
}

/** @param {bigint} micro @returns {string} */
export function formatRate(micro) {
  const s = micro.toString().padStart(7, '0');
  return `${s.slice(0, -6)}.${s.slice(-6)}`;
}

/**
 * @param {bigint} principal minor units, > 0
 * @param {bigint} rateMicro annual rate in micro-units
 * @param {number} tenureMonths integer >= 1
 * @returns {bigint} EMI in minor units
 */
export function emi(principal, rateMicro, tenureMonths) {
  assertInputs(principal, rateMicro, tenureMonths);
  const n = BigInt(tenureMonths);
  if (rateMicro === 0n) return roundHalfEven(principal, n);
  const d = RATE_SCALE * MONTHS; // r = rateMicro / d
  const growth = (d + rateMicro) ** n; // (1 + r)^n = growth / d^n
  const base = d ** n;
  return roundHalfEven(principal * rateMicro * growth, d * (growth - base));
}

/** @param {bigint} principal @param {bigint} rateMicro @param {number} tenureMonths */
function assertInputs(principal, rateMicro, tenureMonths) {
  if (principal <= 0n) throw new RangeError('principal must be positive');
  if (rateMicro < 0n) throw new RangeError('rate must not be negative');
  if (!Number.isInteger(tenureMonths) || tenureMonths < 1)
    throw new RangeError('tenure must be an integer >= 1');
}

/**
 * Reducing-balance schedule. The final instalment absorbs the residual so total principal equals P.
 * @param {bigint} principal
 * @param {bigint} rateMicro
 * @param {number} tenureMonths
 * @returns {{ emi: bigint, totalInterest: bigint, totalPayable: bigint, schedule: ScheduleRow[] }}
 */
export function amortize(principal, rateMicro, tenureMonths) {
  const instalmentAmount = emi(principal, rateMicro, tenureMonths);
  const d = RATE_SCALE * MONTHS;
  /** @type {ScheduleRow[]} */
  const schedule = [];
  let balance = principal;
  let totalInterest = 0n;
  for (let k = 1; k <= tenureMonths; k += 1) {
    const interest = roundHalfEven(balance * rateMicro, d);
    // Never repay more than is owed: for tiny principals the rounded EMI can exceed the balance before the last
    // month, which would leave a negative balance and a negative final instalment (found by fast-check).
    const due = instalmentAmount - interest;
    const principalPart = k === tenureMonths || due > balance ? balance : due;
    balance -= principalPart;
    totalInterest += interest;
    schedule.push({
      instalmentNo: k,
      instalment: principalPart + interest,
      principal: principalPart,
      interest,
      closingBalance: balance,
    });
  }
  return { emi: instalmentAmount, totalInterest, totalPayable: principal + totalInterest, schedule };
}

/**
 * Natural log of an amount in major units, floored at 1 (ML feature `log_income`, 09 "Feature definitions"). A model
 * input, never money: the one place minor units become a float, and the result is never stored or returned.
 * @param {bigint} amountMinor minor units of a two-decimal currency
 */
export function logMajorUnits(amountMinor) {
  return Math.log(Math.max(majorUnits(amountMinor), 1));
}

/**
 * An amount in major units as a float (ML features only; never stored, returned or used in money maths).
 * @param {bigint} amountMinor minor units of a two-decimal currency
 */
export function majorUnits(amountMinor) {
  return Number(amountMinor / 100n) + Number(amountMinor % 100n) / 100;
}

export const DTI_CAP = '999.9999';
const DTI_SCALE = 10_000n;
const DTI_CAP_SCALED = 10_000_000n; // 1000.0000

/**
 * DTI = (obligations + proposed EMI) / income, half-even to 4 places; capped on the rounded value.
 * @param {bigint} income minor units, > 0
 * @param {bigint} obligations minor units, >= 0
 * @param {bigint} [proposedEmi] minor units, >= 0
 * @returns {{ dti: string, capped: boolean }}
 */
export function dti(income, obligations, proposedEmi = 0n) {
  if (income <= 0n) throw new RangeError('income must be positive');
  if (obligations < 0n || proposedEmi < 0n) throw new RangeError('obligations must not be negative');
  const scaled = roundHalfEven((obligations + proposedEmi) * DTI_SCALE, income);
  if (scaled >= DTI_CAP_SCALED) return { dti: DTI_CAP, capped: true };
  const s = scaled.toString().padStart(5, '0');
  return { dti: `${s.slice(0, -4)}.${s.slice(-4)}`, capped: false };
}

/**
 * Processing fee = amount x rate (half-even) + flat fee.
 * @param {bigint} amount @param {bigint} feeRateMicro @param {bigint} flat
 */
export function processingFee(amount, feeRateMicro, flat) {
  return roundHalfEven(amount * feeRateMicro, RATE_SCALE) + flat;
}
