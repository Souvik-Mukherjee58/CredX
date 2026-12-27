// A PDF written for fast web view (linearized) starts with a dictionary that leads to a hint stream, whose /S is a
// number. Only that stream may have one, and only with the keys and tables of a hint stream. All inputs are SYNTHETIC.
import { deflateSync } from 'node:zlib';
import { scanPdf } from '../../src/modules/documents/pdf-scan.js';
import {
  L,
  accepted,
  hintStream,
  hintTables,
  linearizedPdf,
  packed,
  pageObjects,
  pdfOf,
  streamOf,
  updated,
} from '../helpers/pdf.js';

const SCRIPT = '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (x) >> >>';
const LAUNCH = '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /Launch /F (x) >> >>';

/** Tables with one number changed. @param {number} at @param {number} value */
const tablesWith = (at, value) => {
  const data = hintTables();
  data.writeUInt16BE(value, at);
  return deflateSync(data);
};
/** @param {string} dict @param {Buffer} [data] */
const withHint = (dict, data) => linearizedPdf({ hint: hintStream({ dict, data }) });
const pack = packed({ 1: SCRIPT, 2: pageObjects()[2] });

it.each([
  ['compressed tables', linearizedPdf()],
  ['plain tables', withHint('/S 36', hintTables())],
  ['offsets of more tables', withHint('/P 0 /S 36 /O 40 /E 44 /T 48 /Filter /FlateDecode')],
  ['a change saved afterwards', updated(linearizedPdf(), { 9: '(one)' })],
])('a linearized file with %s is accepted', (_name, pdf) => {
  expect(scanPdf(pdf)).toEqual({ activeContent: [], pages: 1, refused: null, detail: '' });
});

const HOSTILE = {
  'a script': linearizedPdf({ more: { 1: SCRIPT } }),
  'a program to start': linearizedPdf({ more: { 1: LAUNCH } }),
  'a script added in a later version': updated(linearizedPdf(), { 1: SCRIPT }),
  'a /H that leads to another object': linearizedPdf({ h: (start) => `[${start + 200} 50]` }),
  'a /H that leads into the hint stream': linearizedPdf({ h: (start, n) => `[${start + 9} ${n - 9}]` }),
  'a /H that is too short': linearizedPdf({ h: (start) => `[${start} 40]` }),
  'a /H that covers more than the hint stream': linearizedPdf({ h: (start, n) => `[${start} ${n + 60}]` }),
  'a /H that leads past the end': linearizedPdf({ h: () => '[99999999 100]' }),
  'a /H that leads to an object without a stream': linearizedPdf({ hint: '<< /Type /Font >>' }),
  'a /H with two places': linearizedPdf({ h: (start, n) => `[${start} ${n} ${start} ${n}]` }),
  'a /H that is not a place': linearizedPdf({ h: () => '(x)' }),
  'no /H': linearizedPdf({ first: () => '<< /Linearized 1 /L 5000 /O 3 /E 900 /N 1 /T 1200 >>' }),
  'a hint stream nothing leads to': linearizedPdf({ first: () => '<< /L 5000 /N 1 >>' }),
  'a second stream with a number as /S': linearizedPdf({ more: { 9: hintStream() } }),
  'a hint stream that names a type': withHint('/Type /ObjStm /N 2 /First 9 /S 36 /Filter /FlateDecode'),
  'a hint stream with a key of another stream': withHint('/S 36 /Length1 5 /Filter /FlateDecode'),
  'a hint stream with a name as /S': withHint('/S /JavaScript /Filter /FlateDecode'),
  'a hint stream with a string as an offset': withHint('/S 36 /O (x) /Filter /FlateDecode'),
  'a hint stream with a reference as an offset': withHint('/S 36 /O 1 0 R /Filter /FlateDecode'),
  'a hint stream with a dictionary as an offset': withHint(
    '/S 36 /A << /S /JavaScript /JS (x) >> /Filter /FlateDecode',
  ),
  'a hint stream without /S': withHint('/P 0 /Filter /FlateDecode'),
  'an /S past the end of the tables': withHint('/S 37 /Filter /FlateDecode'),
  'an /S inside the page table': withHint('/S 35 /Filter /FlateDecode'),
  'an offset past the end of the tables': withHint('/S 36 /O 60 /Filter /FlateDecode'),
  'a negative offset': withHint('/S 36 /O -1 /Filter /FlateDecode'),
  'widths no table has': withHint('/S 36 /Filter /FlateDecode', tablesWith(8, 33)),
  'widths no table of shared objects has': withHint('/S 36 /Filter /FlateDecode', tablesWith(52, 33)),
  'objects in place of the tables': withHint('/S 36 /Filter /FlateDecode', deflateSync(pack.data)),
  'plain objects after the tables': withHint(
    '/S 36',
    Buffer.concat([hintTables(), L(`\n1 0 obj\n${SCRIPT}\nendobj\n`)]),
  ),
  'compressed objects after the tables': withHint(
    '/S 36 /Filter /FlateDecode',
    deflateSync(Buffer.concat([hintTables(), L(`\n1 0 obj\n${SCRIPT}\nendobj\n`)])),
  ),
  'tables that cannot be read': withHint('/S 36 /Filter /FlateDecode', L('x'.repeat(80))),
  'tables under a filter that hides them': withHint('/S 36 /Filter /ASCIIHexDecode', L('00'.repeat(60))),
};

it.each(Object.entries(HOSTILE))('a linearized file with %s is refused', (_name, pdf) => {
  expect(accepted(scanPdf(pdf))).toBe(false);
});

it.each([
  ['an object', pdfOf({ 9: '<< /S 36 >>' })],
  ['a stream', pdfOf({ 9: streamOf('/S 36', hintTables()) })],
  ['an action', pdfOf({ 1: '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S 36 >> >>' })],
  ['a hint stream of a file whose first object is another', pdfOf({ 9: hintStream() })],
  [
    'a stream that a later dictionary leads to',
    pdfOf({ 8: '<< /Linearized 1 /H [9 100] /L 1 >>', 9: hintStream() }),
  ],
])('a number as /S is refused in %s', (_name, pdf) => {
  expect(scanPdf(pdf)).toMatchObject({ refused: 'not allowed', detail: '/S' });
});
