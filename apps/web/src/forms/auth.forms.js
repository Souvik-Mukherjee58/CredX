// Registration, login and invitation forms. Each request builder parses with the API's own schema.
import { z } from 'zod';
import { schemas } from '@credx/contracts';
import { optionalText, ifPresent } from './fields.js';

export const RegisterForm = z.object({
  orgName: schemas.Name,
  slug: schemas.Slug,
  fullName: schemas.Name,
  email: schemas.Email,
  password: schemas.Password,
});

/** @param {z.output<typeof RegisterForm>} v */
export const registerRequest = (v) =>
  schemas.RegisterOrganizationRequest.parse({
    organization: { name: v.orgName, slug: v.slug },
    owner: { fullName: v.fullName, email: v.email, password: v.password },
  });

export const LoginForm = z.object({
  email: schemas.Email,
  password: z.string().min(1, 'Password is required').max(128),
  organizationSlug: z.union([z.literal(''), schemas.Slug]).optional(),
});

/** @param {z.output<typeof LoginForm>} v */
export const loginRequest = (v) =>
  schemas.LoginRequest.parse({
    email: v.email,
    password: v.password,
    ...ifPresent('organizationSlug', v.organizationSlug),
  });

export const PasswordForm = z
  .object({
    currentPassword: z.string().min(1, 'Password is required').max(128),
    newPassword: schemas.Password,
    repeated: z.string(),
  })
  .refine((v) => v.newPassword === v.repeated, {
    path: ['repeated'],
    message: 'The two new passwords differ',
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'Choose a password you are not using now',
  });

/** @param {z.output<typeof PasswordForm>} v */
export const passwordRequest = (v) =>
  schemas.PasswordChangeRequest.parse({ currentPassword: v.currentPassword, newPassword: v.newPassword });

export const AcceptForm = z.object({
  fullName: optionalText(200),
  password: z.string().min(1, 'Password is required').max(128),
});

/** @param {z.output<typeof AcceptForm>} v @param {string} token */
export const acceptRequest = (v, token) =>
  schemas.AcceptInvitationRequest.parse({
    token,
    password: v.password,
    ...ifPresent('fullName', v.fullName),
  });
