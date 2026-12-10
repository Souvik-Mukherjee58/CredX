// Minimal multipart/form-data reader for one upload (multer is outside this run's approved packages).
// The body is read with a hard byte limit, then split on the boundary. Fields are small; the file is one part.
import { validation } from '@credx/contracts/errors';

/** @param {import('node:stream').Readable} stream @param {number} limit @returns {Promise<Buffer>} */
export async function readLimited(stream, limit) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit)
      throw validation('Upload is larger than 20 MB.', [{ path: 'file', message: 'too large' }]);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** @param {string} header @returns {string} */
export function boundaryOf(header) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(header ?? '');
  if (!/^multipart\/form-data/i.test(header ?? '') || !m)
    throw validation('Expected multipart/form-data.', [{ path: 'file', message: 'missing' }]);
  return m[1] ?? m[2];
}

/**
 * @param {Buffer} body @param {string} boundary
 * @returns {{ fields: Record<string, string>, file: { filename: string, data: Buffer } | null }}
 */
export function parseMultipart(body, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  /** @type {Record<string, string>} */
  const fields = {};
  /** @type {{ filename: string, data: Buffer } | null} */
  let file = null;
  let start = body.indexOf(delimiter);
  while (start !== -1) {
    const next = body.indexOf(delimiter, start + delimiter.length);
    if (next === -1) break;
    const part = body.subarray(start + delimiter.length + 2, next - 2); // skip CRLF after delimiter, before next
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const headers = part.subarray(0, headerEnd).toString('utf8');
      const content = part.subarray(headerEnd + 4);
      const name = /name="([^"]*)"/i.exec(headers)?.[1];
      const filename = /filename="([^"]*)"/i.exec(headers)?.[1];
      if (name === 'file' && filename !== undefined) file = { filename, data: content };
      else if (name) fields[name] = content.toString('utf8');
    }
    start = next;
  }
  return { fields, file };
}

/**
 * Content type from magic bytes, never from the client header (FR-DOC-01).
 * @param {Buffer} data @param {string} filename @returns {'application/pdf' | 'text/csv' | null}
 */
export function sniffContentType(data, filename) {
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  const looksCsv =
    /\.csv$/i.test(filename) && !data.includes(0) && data.subarray(0, 4096).toString('utf8').includes(',');
  return looksCsv ? 'text/csv' : null;
}
