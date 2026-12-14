// GridFS storage for document bytes (ADR-0005). Every file carries organizationId in its metadata and every read
// checks that tag against the tenant of the Postgres row, so a wrong storage_ref can never cross tenants.
import { GridFSBucket, ObjectId } from 'mongodb';
import { notFound } from '@credx/contracts/errors';

/** @typedef {{ organization_id: string, storage_ref: string }} StoredRef */

/** @param {import('mongodb').Db} mongo */
export function createDocumentStorage(mongo) {
  const bucket = new GridFSBucket(mongo, { bucketName: 'documents' });

  /** @param {StoredRef} ref */
  async function checkedId(ref) {
    const fileId = new ObjectId(ref.storage_ref);
    const [meta] = await bucket.find({ _id: fileId }).toArray();
    if (!meta || meta.metadata?.organizationId !== ref.organization_id) throw notFound('Document');
    return fileId;
  }

  return {
    /** @param {Buffer} data @param {string} filename @param {Record<string, string>} metadata @returns {Promise<ObjectId>} */
    store(data, filename, metadata) {
      return new Promise((resolve, reject) => {
        const up = bucket.openUploadStream(filename, { metadata });
        up.on('error', reject).on('finish', () => resolve(up.id));
        up.end(data);
      });
    },
    /** @param {ObjectId} id */
    remove: (id) => bucket.delete(id).catch(() => undefined),
    /** @param {StoredRef} ref */
    async open(ref) {
      return bucket.openDownloadStream(await checkedId(ref));
    },
  };
}
/** @typedef {ReturnType<typeof createDocumentStorage>} DocumentStorage */
