// EMI and DTI calculator forms (FR-FIN-01, FR-FIN-02). The API does the maths; the form only shapes input.
import { z } from 'zod';
import { schemas } from '@credx/contracts';
import { rupees, optionalRupees, percent, wholeNumber, inr, rate } from './fields.js';

export const EmiForm = z.object({
  principal: rupees('Principal'),
  rate: percent,
  tenure: wholeNumber(1, 600),
});

/** @param {z.output<typeof EmiForm>} v */
export const emiRequest = (v) =>
  schemas.EmiRequest.parse({ principal: inr(v.principal), annualRate: rate(v.rate), tenureMonths: v.tenure });

export const DtiForm = z.object({
  income: rupees('Monthly income'),
  obligations: optionalRupees,
  emi: optionalRupees,
});

/** @param {z.output<typeof DtiForm>} v */
export const dtiRequest = (v) =>
  schemas.DtiRequest.parse({
    monthlyIncome: inr(v.income),
    monthlyObligations: inr(v.obligations || '0'),
    ...(v.emi ? { proposedEmi: inr(v.emi) } : {}),
  });
