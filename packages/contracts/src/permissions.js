// Permission catalogue, system-role matrix and grant table (Authorization doc; 03 permission matrix; FR-IAM-07, FR-IAM-12).

/**
 * A frozen list whose element type is the union of its literal values.
 * @template {string} T @param {T[]} values @returns {readonly T[]}
 */
const literals = (...values) => Object.freeze(values);

export const ROLES = literals(
  'ORG_OWNER',
  'ORG_ADMIN',
  'CREDIT_ANALYST',
  'UNDERWRITER',
  'SENIOR_UNDERWRITER',
  'RISK_MANAGER',
  'AUDITOR',
);
/** @typedef {typeof ROLES[number]} RoleName */

const O = 'ORG_OWNER';
const A = 'ORG_ADMIN';
const C = 'CREDIT_ANALYST';
const U = 'UNDERWRITER';
const S = 'SENIOR_UNDERWRITER';
const R = 'RISK_MANAGER';
const X = 'AUDITOR';

/** Permission -> roles holding it, exactly as the 03 permission matrix. @type {Record<string, string[]>} */
export const PERMISSION_MATRIX = {
  'org:read': [O, A, C, U, S, R, X],
  'org:update': [O, A],
  'users:read': [O, A, X],
  'users:invite': [O, A],
  'users:manage': [O, A],
  'borrowers:read': [O, C, U, S, R, X],
  'borrowers:write': [O, C],
  'consents:manage': [O, C],
  'documents:read': [O, C, U, S, X],
  'documents:write': [O, C],
  'transactions:recategorize': [O, C],
  'profiles:read': [O, C, U, S, R, X],
  'profiles:create': [O, C],
  'products:read': [O, A, C, U, S, R, X],
  'products:manage': [O, A],
  'applications:read': [O, C, U, S, R, X],
  'applications:create': [O, C],
  'applications:write': [O, C],
  'applications:submit': [O, C],
  'calculations:use': [O, C, U, S, R],
  'dashboard:read': [O, A, C, U, S, R, X],
  'policies:read': [O, A, U, S, R, X],
  'policies:manage': [O, A],
  'policies:publish': [O, R],
  'assessments:run': [O, C, R],
  'assessments:read': [O, C, U, S, R, X],
  'underwriting:read': [O, U, S, R, X],
  'underwriting:claim': [O, U, S],
  'underwriting:assign': [O, S],
  'underwriting:decide': [O, U, S],
  'underwriting:approve-as-checker': [O, S],
  'underwriting:return': [O, S],
  'audit:read': [O, X],
  'reports:create': [O, R],
  'reports:read': [O, R, X],
  'portfolio:read': [O, R, X],
  'models:read': [O, R, X],
  'models:approve': [O, R],
  'pii:read': [O],
};

export const PERMISSIONS = Object.freeze(Object.keys(PERMISSION_MATRIX));

/** @param {string} role @returns {string[]} */
export function permissionsForRole(role) {
  return PERMISSIONS.filter((p) => PERMISSION_MATRIX[p].includes(role));
}

/** Which system roles each role may grant (FR-IAM-12 grant table). @type {Record<string, string[]>} */
export const GRANT_TABLE = {
  ORG_OWNER: [...ROLES],
  // ORG_ADMIN cannot grant SENIOR_UNDERWRITER (PA-F-24, safest option pending the owner): no maker-checker pair.
  ORG_ADMIN: [C, U, X],
};

/** @param {string} granter @param {string} role */
export function canGrant(granter, role) {
  return (GRANT_TABLE[granter] ?? []).includes(role);
}

/** Roles that must enrol in MFA (FR-IAM-09, OD-11 recommendation). */
export const MFA_MANDATORY_ROLES = Object.freeze([O, A, S, R]);
