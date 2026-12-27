// Stateless EMI with amortization schedule and DTI (FR-FIN-01, FR-FIN-02, NFR-FIN-02). Money maths lives in
// packages/contracts; this file only validates inputs and shapes results.
import { amortize, dti, parseRate, ROUNDING_POLICY } from '@credx/contracts/finance';
import { businessRule, validation } from '@credx/contracts/errors';

/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').EmiRequest>} EmiInput */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').DtiRequest>} DtiInput */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').Money>} Money */

/** @param {EmiInput} input @returns {import('@credx/contracts/responses').EmiResult} */
export function emiResult(input) {
  const principal = BigInt(input.principal.amountMinor);
  if (principal <= 0n)
    throw validation('Principal must be positive.', [
      { path: 'principal.amountMinor', message: 'must be > 0' },
    ]);
  const currency = input.principal.currency;
  const r = amortize(principal, parseRate(input.annualRate), input.tenureMonths);
  /** @param {bigint} v */
  const m = (v) => ({ amountMinor: v.toString(), currency });
  return {
    emi: m(r.emi),
    totalInterest: m(r.totalInterest),
    totalPayable: m(r.totalPayable),
    schedule: r.schedule.map((s) => ({
      instalmentNo: s.instalmentNo,
      instalment: m(s.instalment),
      principal: m(s.principal),
      interest: m(s.interest),
      closingBalance: m(s.closingBalance),
    })),
    roundingPolicy: ROUNDING_POLICY,
  };
}

/** @param {DtiInput} input @returns {import('@credx/contracts/responses').DtiResult} */
export function dtiResult(input) {
  /** @type {Money[]} */
  const amounts = [input.monthlyIncome, input.monthlyObligations];
  if (input.proposedEmi) amounts.push(input.proposedEmi);
  if (new Set(amounts.map((x) => x.currency)).size > 1)
    throw businessRule('All amounts must share one currency.');
  const income = BigInt(input.monthlyIncome.amountMinor);
  if (income <= 0n)
    throw validation('Monthly income must be positive.', [
      { path: 'monthlyIncome.amountMinor', message: 'must be > 0' },
    ]);
  return dti(
    income,
    BigInt(input.monthlyObligations.amountMinor),
    input.proposedEmi ? BigInt(input.proposedEmi.amountMinor) : 0n,
  );
}
