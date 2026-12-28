import { birthDateProblem, businessDate, isValidTimeZone, isCalendarDate } from '../src/dates.js';
import { permissionsForRole, canGrant, PERMISSIONS, PERMISSION_MATRIX } from '../src/permissions.js';
import { schemas } from '../src/index.js';

describe('NFR-FIN-06 business dates', () => {
  it('NFR-FIN-06 converts an instant to the Asia/Kolkata business date across midnight', () => {
    expect(businessDate(new Date('2026-01-31T19:00:00Z'), 'Asia/Kolkata')).toBe('2026-02-01');
    expect(businessDate(new Date('2026-01-31T18:29:59Z'), 'Asia/Kolkata')).toBe('2026-01-31');
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Mars/Base')).toBe(false);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2024-02-29')).toBe(true);
    expect(isCalendarDate('29-02-2024')).toBe(false);
  });
});

describe('FR-IAM-07 FR-IAM-12 permissions', () => {
  it('FR-IAM-07 gives ORG_OWNER every permission and pii:read only to ORG_OWNER', () => {
    expect(permissionsForRole('ORG_OWNER')).toEqual(PERMISSIONS);
    expect(PERMISSION_MATRIX['pii:read']).toEqual(['ORG_OWNER']);
    expect(PERMISSIONS.every((p) => /^[a-z-]+:[a-z-]+$/.test(p))).toBe(true);
  });

  it('FR-IAM-12 applies the grant table', () => {
    expect(canGrant('ORG_OWNER', 'ORG_OWNER')).toBe(true);
    expect(['ORG_OWNER', 'ORG_ADMIN', 'RISK_MANAGER'].some((r) => canGrant('ORG_ADMIN', r))).toBe(false);
    expect(canGrant('ORG_ADMIN', 'UNDERWRITER')).toBe(true);
    // Safest option: the checker role is granted only by an ORG_OWNER.
    expect(canGrant('ORG_ADMIN', 'SENIOR_UNDERWRITER')).toBe(false);
    expect(canGrant('ORG_OWNER', 'SENIOR_UNDERWRITER')).toBe(true);
    expect(canGrant('AUDITOR', 'AUDITOR')).toBe(false);
  });

  it('FR-ORG-01 strict schemas reject organizationId', () => {
    const r = schemas.BorrowerUpdate.safeParse({ fullName: 'A Example', organizationId: 'x' });
    expect(r.success).toBe(false);
    expect(
      schemas.BorrowerSearchRequest.safeParse({ pan: 'ABCDE1234F', phone: '+910000000000' }).success,
    ).toBe(false);
  });
});

describe('birthDateProblem', () => {
  it.each([
    ['2026-07-01', undefined],
    ['2026-07-02', 'must not be in the future'],
    ['1896-07-01', undefined],
    ['1896-06-30', 'must be within the last 130 years'],
    ['0001-01-01', 'must be within the last 130 years'],
    ['', undefined],
    ['2026-02-30', undefined],
  ])('%s on 2026-07-01: %s', (value, problem) => {
    expect(birthDateProblem(value, '2026-07-01')).toBe(problem);
  });
});
