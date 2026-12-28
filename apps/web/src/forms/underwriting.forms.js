// Underwriting forms (FR-ASM-01, FR-UW-03 to FR-UW-05): assessment inputs, the maker's decision and the checker's
// return. Each request builder parses with the API's own request schema, so the two sides cannot drift.
import { z } from 'zod';
import { schemas } from '@credx/contracts';
import { rupees, wholeNumber, inr, ifPresent } from './fields.js';

/** Reason codes typed as "income_verified, low_dti": upper case, each once. @param {string} v */
export const codesOf = (v) => [
  ...new Set(
    v
      .split(/[\s,]+/)
      .map((s) => s.toUpperCase())
      .filter(Boolean),
  ),
];
/** Conditions, one per line. @param {string} v */
export const linesOf = (v) =>
  v
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

// The API's own limits (UnderwritingDecisionRequest), checked here to name the entry that breaks them.
const MAX_CODES = 10;
const MAX_CONDITIONS = 20;
const MAX_CONDITION_LENGTH = 500;

const reasonCodes = z.string().check((ctx) => {
  const codes = codesOf(ctx.value);
  const wrong = codes.filter((c) => !schemas.DecisionReasonCode.safeParse(c).success);
  const refuse = (/** @type {string} */ message) =>
    ctx.issues.push({ code: 'custom', input: ctx.value, message });
  if (codes.length === 0) refuse('At least one reason code is required');
  else if (wrong.length > 0)
    refuse(
      `Not a valid code: ${wrong.join(', ')}. A code starts with a letter and has 3 to 64 letters, digits or underscores, such as DTI_TOO_HIGH`,
    );
  else if (codes.length > MAX_CODES) refuse(`At most ${MAX_CODES} reason codes: you entered ${codes.length}`);
});

const conditions = z.string().check((ctx) => {
  const lines = linesOf(ctx.value);
  const long = lines.findIndex((l) => l.length > MAX_CONDITION_LENGTH);
  const refuse = (/** @type {string} */ message) =>
    ctx.issues.push({ code: 'custom', input: ctx.value, message });
  if (lines.length > MAX_CONDITIONS)
    refuse(`At most ${MAX_CONDITIONS} conditions: you entered ${lines.length}`);
  else if (long >= 0) refuse(`Condition ${long + 1} is longer than ${MAX_CONDITION_LENGTH} characters`);
});

/** Whether it is needed depends on the recommendation: the API decides, and its answer is shown at the box. */
const justification = z.string().trim().max(2000);

export const DecisionForm = z
  .object({
    decision: schemas.MakerDecision,
    reasonCodes,
    conditions,
    justification,
  })
  .refine((v) => v.decision !== 'APPROVE_WITH_CONDITIONS' || linesOf(v.conditions).length > 0, {
    path: ['conditions'],
    message: 'A conditional approval needs at least one condition',
  })
  .refine((v) => v.decision === 'APPROVE_WITH_CONDITIONS' || linesOf(v.conditions).length === 0, {
    path: ['conditions'],
    message:
      'Only a conditional approval records conditions: choose that decision, or empty this box and write them in the justification',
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

export const CheckerApproveForm = z.object({ conditions, justification });

/** A checker approval; conditions make it conditional. @param {z.output<typeof CheckerApproveForm>} v */
export const checkerApproveRequest = (v) => {
  const lines = linesOf(v.conditions);
  return schemas.CheckerApproveRequest.parse({
    ...(lines.length ? { conditions: lines } : {}),
    ...ifPresent('justification', v.justification),
  });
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

/** The bureau figures, as the API names them. */
export const BUREAU_FIELDS = Object.fromEntries(
  ['historyMonths', 'delinquencies24m', 'utilization', 'inquiries6m'].map((f) => [`bureau.${f}`, f]),
);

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
