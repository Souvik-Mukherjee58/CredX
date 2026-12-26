// Underwriting forms (FR-ASM-01, FR-UW-03 to FR-UW-05): assessment inputs, the maker's decision and the checker's
// return. Each request builder parses with the API's own request schema, so the two sides cannot drift.
import { z } from 'zod';
import { schemas } from '@credx/contracts';
import { rupees, wholeNumber, inr, ifPresent } from './fields.js';

/** Reason codes typed as "income_verified, low dti": upper case, separated by commas or spaces. @param {string} v */
export const codesOf = (v) =>
  v
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
/** Conditions, one per line. @param {string} v */
export const linesOf = (v) =>
  v
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

export const DecisionForm = z
  .object({
    decision: schemas.MakerDecision,
    reasonCodes: z
      .string()
      .refine((v) => codesOf(v).length > 0, 'At least one reason code is required')
      .refine(
        (v) => codesOf(v).every((c) => schemas.DecisionReasonCode.safeParse(c).success),
        'Use codes of letters, digits and underscores, such as DTI_TOO_HIGH',
      ),
    conditions: z.string(),
    justification: z.string().trim().max(2000),
  })
  .refine((v) => v.decision !== 'APPROVE_WITH_CONDITIONS' || linesOf(v.conditions).length > 0, {
    path: ['conditions'],
    message: 'A conditional approval needs at least one condition',
  });

/** @param {z.output<typeof DecisionForm>} v */
export const decisionRequest = (v) =>
  schemas.UnderwritingDecisionRequest.parse({
    decision: v.decision,
    reasonCodes: codesOf(v.reasonCodes),
    ...(v.decision === 'APPROVE_WITH_CONDITIONS' ? { conditions: linesOf(v.conditions) } : {}),
    ...ifPresent('justification', v.justification),
  });

export const CheckerReturnForm = z.object({
  reason: z.string().trim().min(1, 'A reason is required').max(1000),
});

/** @param {z.output<typeof CheckerReturnForm>} v */
export const checkerReturnRequest = (v) => schemas.CheckerReturnRequest.parse({ reason: v.reason });

/** A checker approval; conditions typed one per line make it conditional (task 4). @param {string} conditionsText */
export const checkerApproveRequest = (conditionsText) => {
  const conditions = linesOf(conditionsText);
  return schemas.CheckerApproveRequest.parse(conditions.length ? { conditions } : {});
};

export const ConditionsMetForm = z.object({
  reason: z.string().trim().min(1, 'A reason is required').max(1000),
});

/** @param {z.output<typeof ConditionsMetForm>} v */
export const conditionsMetRequest = (v) => schemas.ConditionsMetRequest.parse({ reason: v.reason });

const RATIO = /^[0-9](\.[0-9]{1,4})?$/;

export const AssessmentForm = z.object({
  monthlyObligations: rupees('Monthly obligations'),
  historyMonths: wholeNumber(0, 1200),
  delinquencies24m: wholeNumber(0, 99),
  utilization: z
    .string()
    .trim()
    .refine((v) => RATIO.test(v) && Number(v) <= 1.5, 'Enter a ratio from 0 to 1.5, such as 0.35'),
  inquiries6m: wholeNumber(0, 99),
});

/** A ratio such as "0.3" as the API's four-place decimal "0.3000", by string, never through a float. @param {string} v */
export const ratio = (v) => {
  const [whole, fraction = ''] = v.trim().split('.');
  return `${whole}.${fraction.padEnd(4, '0')}`;
};

/** @param {z.output<typeof AssessmentForm>} v */
export const assessmentRequest = (v) =>
  schemas.ScoreRequest.parse({
    monthlyObligations: inr(v.monthlyObligations),
    bureau: {
      historyMonths: v.historyMonths,
      delinquencies24m: v.delinquencies24m,
      utilization: ratio(v.utilization),
      inquiries6m: v.inquiries6m,
    },
  });
