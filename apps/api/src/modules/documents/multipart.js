// Minimal multipart/form-data reader for one upload (multer is outside this run's approved packages).
// The body is read with a hard byte limit, then split on the boundary. Fields are small; the file is one part.
import { isUtf8 } from 'node:buffer';
import { validation } from '@credx/contracts/errors';

/**
 * Reads at most `limit` bytes. The rest of a request that is too large is read and dropped: ending it here would reset
 * the connection before the client, still sending, sees the answer.
 * @param {import('node:stream').Readable} stream @param {number} limit @returns {Promise<Buffer>}
 */
export async function readLimited(stream, limit) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) break;
    chunks.push(chunk);
  }
  if (size > limit) {
    stream.resume();
    throw validation('Upload is larger than 20 MB.', [{ path: 'file', message: 'too large' }]);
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

/** An upload has one file and a few short fields; more parts, or a longer field, is refused before it costs anything. */
export const MAX_PARTS = 10;
export const MAX_FIELD_BYTES = 1024;
const HEADER_END = Buffer.from([13, 10, 13, 10]);

/** @param {string} message */
const tooMuch = (message) => validation('The upload has an invalid form.', [{ path: 'file', message }]);

/**
 * One part: the file (`name="file"` with a filename) or a named text field of at most MAX_FIELD_BYTES; null without
 * headers. @param {Buffer} part
 */
function parsePart(part) {
  const headerEnd = part.subarray(0, MAX_FIELD_BYTES).indexOf(HEADER_END);
  if (headerEnd === -1) return null;
  const headers = part.subarray(0, headerEnd).toString('utf8');
  const content = part.subarray(headerEnd + 4);
  const name = /[;\s]name="([^"]*)"/i.exec(headers)?.[1];
  const filename = /filename="([^"]*)"/i.exec(headers)?.[1];
  if (name === 'file' && filename !== undefined) return { file: { filename, data: content } };
  if (name && content.length > MAX_FIELD_BYTES) throw tooMuch('field too large');
  return { name, value: content.toString('utf8') };
}

/**
 * Linear and bounded: at most MAX_PARTS parts and MAX_FIELD_BYTES per text field.
 * @param {Buffer} body @param {string} boundary
 * @returns {{ fields: Record<string, string>, file: { filename: string, data: Buffer } | null }}
 */
export function parseMultipart(body, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  /** @type {Record<string, string>} */
  const fields = Object.create(null);
  /** @type {{ filename: string, data: Buffer } | null} */
  let file = null;
  let parts = 0;
  let start = body.indexOf(delimiter);
  while (start !== -1) {
    const next = body.indexOf(delimiter, start + delimiter.length);
    if (next === -1) break;
    parts += 1;
    if (parts > MAX_PARTS) throw tooMuch('too many parts');
    const part = body.subarray(start + delimiter.length + 2, next - 2); // skip CRLF after delimiter, before next
    const parsed = parsePart(part);
    if (parsed?.file) file = parsed.file;
    else if (parsed?.name) fields[parsed.name] = parsed.value;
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
    /\.csv$/i.test(filename) &&
    !data.includes(0) &&
    isUtf8(data) &&
    data.subarray(0, 4096).toString('utf8').includes(',');
  return looksCsv ? 'text/csv' : null;
}
