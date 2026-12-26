// Master-key rotation (Privacy and consent "Encryption and keys", NFR-SEC-08, key rotation runbook): re-wraps every
// tenant data key (DEK) still wrapped with another master key under the current one. The DEK itself does not change,
// so no field ciphertext or blind index changes. Dry run by default. Each tenant is re-wrapped in its own transaction
// under a row lock, and the new wrap is opened and compared with the old DEK before it is written. Platform-wide by
// design; it logs only organization ids and key ids, never key material.
import { timingSafeEqual } from 'node:crypto';
import * as repo from './organizations.repository.js';
import { inOrgTx } from '../../platform/db.js';

/**
 * @param {import('knex').Knex} db @param {import('../../platform/crypto.js').KeyRing} keyRing
 * @param {{ execute: boolean, orgIds?: string[] }} opts
 * @returns {Promise<{ execute: boolean, toKeyId: string, rewrapped: { orgId: string, fromKeyId: string }[] }>}
 */
export async function rotateMasterKey(db, keyRing, { execute, orgIds }) {
  const pending = await repo.wrappedWithOtherKey(db, keyRing.masterKeyId, orgIds);
  /** @type {{ orgId: string, fromKeyId: string }[]} */
  const rewrapped = [];
  for (const row of pending) {
    // An unknown key id stops the run at this tenant (earlier ones are done; a rerun continues). A dry run opens
    // every pending key first, so it finds a missing retiring key before anything is written.
    const current = await inOrgTx(db, row.id, (tx) => repo.findById(tx, row.id));
    if (!current) continue;
    const dek = keyRing.openDek(current.dek_wrapped);
    if (execute) {
      await inOrgTx(db, row.id, async (tx) => {
        const locked = await repo.lockById(tx, row.id);
        if (!locked || locked.dek_key_id === keyRing.masterKeyId) return; // deleted, or another run got there first
        const next = keyRing.wrapDek(keyRing.openDek(locked.dek_wrapped));
        if (!timingSafeEqual(keyRing.openDek(next.wrapped), dek))
          throw new Error(`re-wrapped data key of ${row.id} does not open to the same key`);
        await repo.replaceDataKeyWrap(tx, row.id, next);
      });
    }
    rewrapped.push({ orgId: row.id, fromKeyId: row.dek_key_id });
  }
  keyRing.clearCache();
  return { execute, toKeyId: keyRing.masterKeyId, rewrapped };
}
