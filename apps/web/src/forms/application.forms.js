// Loan application forms (FR-APP-01, FR-APP-03, FR-APP-04).
import { z } from 'zod';
import { schemas } from '@credx/contracts';
import { rupees, wholeNumber, inr } from './fields.js';

const editable = {
  amount: rupees('Amount'),
  tenureMonths: wholeNumber(1, 600),
  purpose: schemas.Purpose,
};

export const ApplicationForm = z.object({
  borrowerId: z.string().min(1, 'Choose a borrower').pipe(schemas.Uuid),
  productId: z.string().min(1, 'Choose a loan product').pipe(schemas.Uuid),
  ...editable,
});
export const ApplicationEditForm = z.object(editable);

/** @param {z.output<typeof ApplicationForm>} v */
export const applicationCreateRequest = (v) =>
  schemas.LoanApplicationCreate.parse({
    borrowerId: v.borrowerId,
    productId: v.productId,
    amount: inr(v.amount),
    tenureMonths: v.tenureMonths,
    purpose: v.purpose,
  });

/** @param {z.output<typeof ApplicationEditForm>} v */
export const applicationUpdateRequest = (v) =>
  schemas.LoanApplicationUpdate.parse({
    amount: inr(v.amount),
    tenureMonths: v.tenureMonths,
    purpose: v.purpose,
  });

export const WithdrawForm = z.object({ reason: z.string().trim().min(1, 'A reason is required').max(1000) });

/** @param {z.output<typeof WithdrawForm>} v */
export const withdrawRequest = (v) => schemas.StateActionRequest.parse({ reason: v.reason });
