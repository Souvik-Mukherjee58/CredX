// password_reset_tokens: links an operator created for one user. Like users, they belong to no organization.

/** @typedef {import('knex').Knex | import('knex').Knex.Transaction} Q */
/**
 * @typedef {{ id: string, user_id: string, expires_at: Date, used_at: Date | null, revoked_at: Date | null }} ResetTokenRow
 */

/** @param {Q} q @param {Buffer} hash @returns {Promise<ResetTokenRow | undefined>} */
export const findResetToken = (q, hash) => q('password_reset_tokens').where({ token_hash: hash }).first();

/** @param {import('knex').Knex.Transaction} tx @param {Record<string, unknown>} row */
export async function insertResetToken(tx, row) {
  await tx('password_reset_tokens').insert(row);
}

/** @param {import('knex').Knex.Transaction} tx @param {string} id @param {Date} at */
export async function markResetTokenUsed(tx, id, at) {
  await tx('password_reset_tokens').where({ id }).update({ used_at: at });
}

/** Ends the user's link that nobody has used yet. @param {import('knex').Knex.Transaction} tx @param {string} userId @param {Date} at */
export async function revokeOpenResetToken(tx, userId, at) {
  await tx('password_reset_tokens')
    .where({ user_id: userId })
    .whereNull('used_at')
    .whereNull('revoked_at')
    .update({ revoked_at: at });
}
