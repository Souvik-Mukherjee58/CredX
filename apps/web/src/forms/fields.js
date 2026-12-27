// Form field schemas shared by every form. Inputs arrive as strings; amounts stay minor-unit strings (ADR-0003).
import { z } from 'zod';
import { rupeesToMinor, percentToRate } from '../lib/money.js';

const AMOUNT_HINT = 'Enter a rupee amount such as 500000 or 5,00,000.50';

/** A required rupee amount. @param {string} label */
export const rupees = (label) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((v) => rupeesToMinor(v) !== null, AMOUNT_HINT);

/** An optional rupee amount ('' when left empty). */
export const optionalRupees = z
  .string()
  .trim()
  .refine((v) => v === '' || rupeesToMinor(v) !== null, AMOUNT_HINT);

/** A percentage such as 14.5 (at most 999.9999). */
export const percent = z
  .string()
  .trim()
  .refine((v) => percentToRate(v) !== null, 'Enter a percentage such as 14.5');

/** A whole number typed into a text or number input; left empty it is missing, never 0. @param {number} min @param {number} max */
export const wholeNumber = (min, max) =>
  z.string().trim().min(1, 'Required').transform(Number).pipe(z.number().int().min(min).max(max));

/** An optional text field: '' when empty. @param {number} max */
export const optionalText = (max) => z.string().trim().max(max);

/** A validated rupee amount as API money. Call only after the field schema accepted it. @param {string} text */
export function inr(text) {
  const amountMinor = rupeesToMinor(text);
  if (amountMinor === null) throw new Error(AMOUNT_HINT);
  return { amountMinor, currency: 'INR' };
}

/** A validated percentage as an API rate. @param {string} text */
export function rate(text) {
  const r = percentToRate(text);
  if (r === null) throw new Error('Enter a percentage such as 14.5');
  return r;
}

/** Spreads a key only when the value is not empty. @param {string} key @param {unknown} value */
export const ifPresent = (key, value) => (value === '' || value === undefined ? {} : { [key]: value });
