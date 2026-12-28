// Borrower forms (FR-BOR-01 to FR-BOR-03). PAN and phone use the API's own patterns.
import { z } from 'zod';
import { dates, schemas } from '@credx/contracts';
import { optionalRupees, inr, ifPresent } from './fields.js';

const PanInput = z.string().trim().toUpperCase().pipe(schemas.Pan);
const PhoneInput = z
  .string()
  .transform((v) => v.replace(/\s/g, ''))
  .pipe(z.union([z.literal(''), schemas.Phone]));

const shared = {
  fullName: schemas.Name,
  dateOfBirth: schemas.BusinessDate,
  employmentType: schemas.EmploymentType,
  income: optionalRupees,
};

export const BorrowerForm = z.object({ ...shared, pan: PanInput, phone: PhoneInput });
export const BorrowerEditForm = z.object(shared);

/**
 * The API's rule for a new date of birth, on the organization's date at the moment of the check. A saved value may stay.
 * @param {string} timeZone @param {string} [saved]
 */
const birthDate = (timeZone, saved) =>
  schemas.BusinessDate.superRefine((value, ctx) => {
    const today = dates.businessDate(new Date(), timeZone);
    const message = value === saved ? undefined : dates.birthDateProblem(value, today);
    if (message) ctx.addIssue({ code: 'custom', message });
  });

/** @param {string} timeZone */
export const borrowerFormIn = (timeZone) => BorrowerForm.extend({ dateOfBirth: birthDate(timeZone) });
/** @param {string} timeZone @param {string} saved the saved date of birth */
export const borrowerEditFormIn = (timeZone, saved) =>
  BorrowerEditForm.extend({ dateOfBirth: birthDate(timeZone, saved) });

/** Where the API's name of a field differs from the form's. */
export const BORROWER_FIELDS = { declaredMonthlyIncome: 'income' };

/** @param {z.output<typeof BorrowerEditForm>} v */
const common = (v) => ({
  fullName: v.fullName,
  dateOfBirth: v.dateOfBirth,
  employmentType: v.employmentType,
});

/** @param {z.output<typeof BorrowerForm>} v */
export const borrowerCreateRequest = (v) =>
  schemas.BorrowerCreate.parse({
    type: 'INDIVIDUAL',
    ...common(v),
    ...(v.income ? { declaredMonthlyIncome: inr(v.income) } : {}),
    pan: v.pan,
    ...ifPresent('phone', v.phone),
  });

/** An emptied income removes the saved one. @param {z.output<typeof BorrowerEditForm>} v */
export const borrowerUpdateRequest = (v) =>
  schemas.BorrowerUpdate.parse({ ...common(v), declaredMonthlyIncome: v.income ? inr(v.income) : null });

/** Exact PAN when it looks like one, otherwise a phone number. @param {{ exact: string }} v */
function searchBody(v) {
  const upper = v.exact.toUpperCase();
  return schemas.Pan.safeParse(upper).success ? { pan: upper } : { phone: v.exact.replace(/\s/g, '') };
}

export const SearchForm = z.object({
  exact: z
    .string()
    .trim()
    .refine(
      (exact) => schemas.BorrowerSearchRequest.safeParse(searchBody({ exact })).success,
      'Enter a whole PAN, such as ABCDE1234F, or a phone number with its country code, such as +910000000000',
    ),
});

/** @param {z.output<typeof SearchForm>} v */
export const searchRequest = (v) => schemas.BorrowerSearchRequest.parse(searchBody(v));
