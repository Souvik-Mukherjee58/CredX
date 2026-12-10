// calculations module: stateless EMI with amortization schedule and DTI (FR-FIN-01, FR-FIN-02, NFR-FIN-02).
import { schemas } from '@credx/contracts';
import { amortize, dti, parseRate, ROUNDING_POLICY } from '@credx/contracts/finance';
import { businessRule, validation } from '@credx/contracts/errors';
import { sendData } from '../../http/router.js';

/** @param {{ principal: { amountMinor: string, currency: string }, annualRate: string, tenureMonths: number }} input */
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

/** @param {{ monthlyIncome: any, monthlyObligations: any, proposedEmi?: any }} input */
export function dtiResult(input) {
  const currencies = new Set(
    [input.monthlyIncome, input.monthlyObligations, input.proposedEmi].filter(Boolean).map((x) => x.currency),
  );
  if (currencies.size > 1) throw businessRule('All amounts must share one currency.');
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

export function createCalculationsModule() {
  /** @type {import('../../http/router.js').RouteDef[]} */
  const routes = [
    {
      method: 'post',
      path: '/calculations/emi',
      access: 'calculations:use',
      schemas: { body: schemas.EmiRequest },
      handler: (req, res) => sendData(res, 200, emiResult(req.valid.body)),
    },
    {
      method: 'post',
      path: '/calculations/dti',
      access: 'calculations:use',
      schemas: { body: schemas.DtiRequest },
      handler: (req, res) => sendData(res, 200, dtiResult(req.valid.body)),
    },
  ];
  return { routes };
}
