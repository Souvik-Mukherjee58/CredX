// Organization, member and loan-product forms (FR-ORG-02, FR-IAM-05, FR-IAM-07, FR-PRD-01).
import { z } from 'zod';
import { schemas } from '@credx/contracts';
import { rupees, optionalRupees, percent, wholeNumber, optionalText, inr, rate } from './fields.js';

export const OrganizationForm = z.object({ name: schemas.Name, legalName: optionalText(300) });

/** An emptied legal name removes the saved one. @param {z.output<typeof OrganizationForm>} v */
export const organizationRequest = (v) =>
  schemas.OrganizationUpdate.parse({ name: v.name, legalName: v.legalName || null });

export const InviteForm = z.object({ email: schemas.Email, role: schemas.RoleName });

/** @param {z.output<typeof InviteForm>} v */
export const inviteRequest = (v) => schemas.InvitationCreate.parse(v);

export const RoleForm = z.object({ role: schemas.RoleName });

/** @param {z.output<typeof RoleForm>} v */
export const roleRequest = (v) => schemas.RoleChangeRequest.parse(v);

export const ProductForm = z.object({
  code: z.string().trim().toUpperCase().pipe(schemas.LoanProductCreate.shape.code),
  name: schemas.Name,
  minAmount: rupees('Minimum amount'),
  maxAmount: rupees('Maximum amount'),
  minTenure: wholeNumber(1, 600),
  maxTenure: wholeNumber(1, 600),
  minRate: percent,
  maxRate: percent,
  makerApprovalLimit: optionalRupees,
});

/** Where the API's name of a field differs from the form's. */
export const PRODUCT_FIELDS = {
  minTenureMonths: 'minTenure',
  maxTenureMonths: 'maxTenure',
  minAnnualRate: 'minRate',
  maxAnnualRate: 'maxRate',
};

/** @param {z.output<typeof ProductForm>} v */
export const productRequest = (v) =>
  schemas.LoanProductCreate.parse({
    code: v.code,
    name: v.name,
    minAmount: inr(v.minAmount),
    maxAmount: inr(v.maxAmount),
    minTenureMonths: v.minTenure,
    maxTenureMonths: v.maxTenure,
    minAnnualRate: rate(v.minRate),
    maxAnnualRate: rate(v.maxRate),
    eligibleBorrowerTypes: ['INDIVIDUAL'],
    ...(v.makerApprovalLimit ? { makerApprovalLimit: inr(v.makerApprovalLimit) } : {}),
  });

export const LimitForm = z.object({
  productId: z.string().min(1, 'Choose a product'),
  limit: rupees('Limit'),
});

/** The new limit of a product; null removes it. @param {string | null} limit */
export const limitRequest = (limit) =>
  schemas.LoanProductUpdate.parse({ makerApprovalLimit: limit === null ? null : inr(limit) });
