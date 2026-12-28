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

const newPasswordTwice = { newPassword: schemas.Password, repeated: z.string() };
/** @type {[(v: { newPassword: string, repeated: string }) => boolean, { path: string[], message: string }]} */
const REPEATED = [
  (v) => v.newPassword === v.repeated,
  { path: ['repeated'], message: 'The two new passwords differ' },
];

export const PasswordForm = z
  .object({
    currentPassword: z.string().min(1, 'Password is required').max(128),
    ...newPasswordTwice,
  })
  .refine(...REPEATED)
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ['newPassword'],
    message: 'Choose a password you are not using now',
  });

/** @param {z.output<typeof PasswordForm>} v */
export const passwordRequest = (v) =>
  schemas.PasswordChangeRequest.parse({ currentPassword: v.currentPassword, newPassword: v.newPassword });

export const ResetForm = z.object(newPasswordTwice).refine(...REPEATED);

/** @param {z.output<typeof ResetForm>} v @param {string} token */
export const resetRequest = (v, token) =>
  schemas.PasswordResetRequest.parse({ token, newPassword: v.newPassword });

export const AcceptForm = z.object({
  fullName: optionalText(200),
  password: z.string().min(1, 'Password is required').max(128),
});

/** The token in the fragment of a link that was given to someone; empty when the link was cut short. @param {string} hash */
export function linkToken(hash) {
  const token = new URLSearchParams(hash.slice(1)).get('token');
  return schemas.AcceptInvitationRequest.shape.token.safeParse(token).data ?? '';
}

/** @param {z.output<typeof AcceptForm>} v @param {string} token */
export const acceptRequest = (v, token) =>
  schemas.AcceptInvitationRequest.parse({
    token,
    password: v.password,
    ...ifPresent('fullName', v.fullName),
  });
