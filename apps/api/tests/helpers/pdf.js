// SYNTHETIC PDFs for tests: whole files with a catalog, a page tree and correct cross-reference data, so that a test
// changes exactly one thing.
import { deflateSync } from 'node:zlib';

/** @typedef {Record<number, string | Buffer>} Objects number -> body */

/** @param {string} s */
export const L = (s) => Buffer.from(s, 'latin1');
/** @param {string | Buffer} s */
const bytes = (s) => (typeof s === 'string' ? L(s) : s);

/** A stream object with its length. @param {string} dict entries @param {string | Buffer} data */
export const streamOf = (dict, data) =>
  Buffer.concat([L(`<< ${dict} /Length ${bytes(data).length} >>\nstream\n`), bytes(data), L('\nendstream')]);

/** The catalog, the page tree and `n` pages: objects 1, 2 and 3 to n + 2. @param {number} [n] @returns {Objects} */
export const pageObjects = (n = 1) => ({
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: `<< /Type /Pages /Kids [${Array.from({ length: n }, (_v, i) => `${i + 3} 0 R`).join(' ')}] /Count ${n} >>`,
  ...Object.fromEntries(
    Array.from({ length: n }, (_v, i) => [i + 3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>']),
  ),
});

/**
 * Objects, one after the other, with a cross-reference table and a trailer.
 * @param {Objects} objects @param {{ before?: Buffer, trailer?: string, between?: string }} [opts]
 */
export function section(objects, { before = L('%PDF-1.7\n'), trailer = '/Root 1 0 R', between = '' } = {}) {
  const parts = [before];
  let at = before.length;
  const rows = [];
  for (const [n, body] of Object.entries(objects)) {
    const object = Buffer.concat([L(`${n} 0 obj\n`), bytes(body), L(`\nendobj\n${between}`)]);
    rows.push(`${n} 1\n${String(at).padStart(10, '0')} 00000 n \n`);
    parts.push(object);
    at += object.length;
  }
  parts.push(L(`xref\n0 1\n0000000000 65535 f \n${rows.join('')}trailer\n<< /Size 9999 ${trailer} >>\n`));
  parts.push(L(`startxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}

/** A whole one-page PDF with more objects; objects 1 to 3 may be replaced. @param {Objects} [more] @param {{ pages?: number, trailer?: string, between?: string }} [opts] */
export const pdfOf = (more = {}, { pages = 1, ...opts } = {}) =>
  section({ ...pageObjects(pages), ...more }, opts);

/** A valid PDF whose bytes differ for each `mark`. @param {string} mark */
export const smallPdf = (mark) => pdfOf({ 9: `(${mark})` });

/** A change saved after the end of a file: new versions of objects, with their own table. @param {Buffer} pdf @param {Objects} objects */
export function updated(pdf, objects) {
  const prev = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(pdf.toString('latin1'))?.[1]);
  return section(objects, { before: pdf, trailer: `/Root 1 0 R /Prev ${prev}` });
}

/** The index and data of an object stream. @param {Objects} objects */
export function packed(objects) {
  let index = '';
  let data = '';
  for (const [n, body] of Object.entries(objects)) {
    index += `${n} ${data.length} `;
    data += `${body}\n`;
  }
  return { n: Object.keys(objects).length, first: index.length, data: L(index + data) };
}

/** @param {number} type @param {number} a @param {number} b */
function row(type, a, b) {
  const out = Buffer.alloc(7);
  out[0] = type;
  out.writeUInt32BE(a, 1);
  out.writeUInt16BE(b, 5);
  return out;
}

/**
 * A PDF whose objects are in object stream 900 and whose table is stream 901; `loose` objects stand on their own.
 * @param {Objects} objects @param {{ loose?: Objects, dict?: (n: number, first: number) => string,
 *   encode?: (data: Buffer) => Buffer }} [opts]
 */
export function packedPdf(
  objects,
  {
    loose = {},
    encode = deflateSync,
    dict = (n, first) => `/Type /ObjStm /N ${n} /First ${first} /Filter /FlateDecode`,
  } = {},
) {
  const pack = packed(objects);
  let out = L('%PDF-1.7\n');
  /** @type {Record<number, Buffer>} */
  const rows = { 0: row(0, 0, 65535) };
  Object.keys(objects).forEach((n, i) => (rows[Number(n)] = row(2, 900, i)));
  const all = { ...loose, 900: streamOf(dict(pack.n, pack.first), encode(pack.data)) };
  for (const [n, body] of Object.entries(all)) {
    rows[Number(n)] = row(1, out.length, 0);
    out = Buffer.concat([out, L(`${n} 0 obj\n`), bytes(body), L('\nendobj\n')]);
  }
  rows[901] = row(1, out.length, 0);
  const index = Object.keys(rows)
    .map((n) => `${n} 1`)
    .join(' ');
  const table = streamOf(
    `/Type /XRef /Size 9999 /W [1 4 2] /Index [${index}] /Root 1 0 R /Filter /FlateDecode`,
    deflateSync(Buffer.concat(Object.values(rows))),
  );
  return Buffer.concat([out, L('901 0 obj\n'), table, L(`\nendobj\nstartxref\n${out.length}\n%%EOF\n`)]);
}

/** Whether the upload route would take the file. @param {import('../../src/modules/documents/pdf-scan.js').ScanResult} r */
export const accepted = (r) => r.refused === null && r.activeContent.length === 0 && r.pages <= 200;

/** The tables of a hint stream: a page table of 36 bytes, then a table of shared objects of 24. */
export const hintTables = () => {
  const data = Buffer.alloc(60);
  data.writeUInt32BE(1, 0);
  return data;
};

/** Object 21, a hint stream. @param {{ dict?: string, data?: Buffer | string }} [opts] */
export const hintStream = ({ dict = '/S 36 /Filter /FlateDecode', data = deflateSync(hintTables()) } = {}) =>
  streamOf(dict, data);

/**
 * A PDF written for fast web view: object 20 stands first and leads to the hint stream, object 21.
 * @param {{ hint?: Buffer | string, more?: Objects, h?: (start: number, length: number) => string,
 *   first?: (h: string) => string }} [opts]
 */
export function linearizedPdf({
  hint = hintStream(),
  more = {},
  h = (start, length) => `[${start} ${length}]`,
  first = (range) => `<< /Linearized 1 /L 5000 /H ${range} /O 3 /E 900 /N 1 /T 1200 >>`,
} = {}) {
  const head = L('%PDF-1.7\n20 0 obj\n');
  const hintObject = Buffer.concat([L('21 0 obj\n'), bytes(hint), L('\nendobj\n')]);
  const WIDTH = 160;
  const start = head.length + WIDTH + '\nendobj\n'.length;
  const before = Buffer.concat([
    head,
    L(first(h(start, hintObject.length)).padEnd(WIDTH)),
    L('\nendobj\n'),
    hintObject,
  ]);
  const rows = `20 1\n0000000009 00000 n \n21 1\n${String(start).padStart(10, '0')} 00000 n \n`;
  const at = before.length;
  const table = L(`xref\n${rows}trailer\n<< /Size 30 /Root 1 0 R >>\nstartxref\n0\n%%EOF\n`);
  return section(
    { ...pageObjects(), ...more },
    { before: Buffer.concat([before, table]), trailer: `/Root 1 0 R /Prev ${at}` },
  );
}
