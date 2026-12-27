// The member and invitation shapes the API returns.

/** @typedef {import('./identity.repository.js').MemberView} MemberView */

/** @param {MemberView} row @returns {import('@credx/contracts/responses').Member} */
export function toMemberDto(row) {
  return {
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role_name,
    status: row.status,
    version: row.version,
    createdAt: row.created_at.toISOString(),
  };
}

/** @param {import('./identity.repository.js').InvitationView} inv @param {import('@credx/contracts/responses').RoleName} role @param {string} acceptUrl @returns {import('@credx/contracts/responses').Invitation} */
export function toInvitationDto(inv, role, acceptUrl) {
  return {
    id: inv.id,
    email: inv.email,
    role,
    expiresAt: inv.expires_at.toISOString(),
    status: 'PENDING',
    acceptUrl,
    createdAt: inv.created_at.toISOString(),
  };
}
