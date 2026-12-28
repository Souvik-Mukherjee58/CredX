// PDF denial of service: the check is linear in the input for every hostile shape, at increasing sizes up to the
// 20 MB upload limit (time grows like the size, not its square: a ratio, so the check holds under coverage
// instrumentation; wall-clock limits are in document-limits.test.js and the worker pool tests), and refuses structure it
// cannot read unambiguously. All inputs are SYNTHETIC byte strings.
import { scanPdf, MAX_DEPTH, MAX_STREAMS } from '../../src/modules/documents/pdf-scan.js';
import { L, pdfOf, packedPdf, pageObjects, streamOf, section, accepted } from '../helpers/pdf.js';

const MB = 1024 * 1024;
const SIZES_MB = [1, 5, 20];
/**
 * Linear growth: from 5 MB to 20 MB the time grows about 4x; a quadratic check grows 16x. The fastest of two runs is
 * compared, and very short runs are floored at 20 ms. On a busy machine one run can take three times as long as another,
 * so a growth that looks too large is measured again: more runs bring both times closer to the real ones, and a
 * quadratic check stays too slow in all of them.
 */
const MAX_GROWTH = 9;
const MAX_ROUNDS = 6;

/** Repeats `unit` to about `bytes` bytes. @param {string} unit @param {number} bytes */
const fill = (unit, bytes) => unit.repeat(Math.max(1, Math.floor(bytes / unit.length)));
/** Object 9 of a whole PDF. @param {string} body */
const object = (body) => pdfOf({ 9: body });
/** Bytes at the top level of a whole PDF, after its objects. @param {string} text */
const loose = (text) => Buffer.concat([pdfOf(), L(text)]);

/** Deterministic pseudo-random bytes (xorshift), so a failure can be reproduced. @param {number} bytes */
function noise(bytes) {
  const out = Buffer.alloc(bytes);
  let x = 0x9e3779b9;
  for (let i = 0; i < bytes; i += 1) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  return out;
}

/** `n` bytes of small objects with one number each. @param {number} n @param {(i: number) => string} one */
function objects(n, one) {
  let text = '';
  for (let i = 0; text.length < n; i += 1) text += one(i);
  return text;
}

/**
 * Hostile shapes. Each builds a file of about `n` bytes; `refused` is the outcome the check must give.
 * @type {[string, (n: number) => Buffer, string | null][]}
 */
const SHAPES = [
  ['one run of digits', (n) => object(fill('1', n)), 'malformed'],
  ['an array of numbers', (n) => object(`[${fill('1 ', n)}]`), null],
  ['digits then a run of spaces', (n) => object(`[1 0${fill(' ', n)} 1]`), null],
  ['long gaps between numbers', (n) => object(`[${fill(`1${' '.repeat(4000)}`, n)}]`), null],
  ['object headers without endobj', (n) => loose(fill('1 0 obj ', n)), 'malformed'],
  ['one object number given again and again', (n) => loose(fill('7 0 obj 5 endobj\n', n)), null],
  ['stream keywords without endstream', (n) => loose(fill('stream\n', n)), 'malformed'],
  ['endstream keywords alone', (n) => loose(fill('endstream ', n)), 'malformed'],
  [
    'many streams',
    (n) => loose(objects(n, (i) => `${i + 10} 0 obj <</Length 0>>\nstream\n\nendstream endobj\n`)),
    'too many streams',
  ],
  ['a dictionary of many keys', (n) => object(`<<${objects(n, (i) => `/K${i} 1 `)}>>`), 'not allowed'],
  ['an unterminated dictionary', (n) => loose(`9 0 obj << /T [${fill('/V ', n)}`), 'malformed'],
  ['dictionaries nested past the depth cap', (n) => object(fill('<</K ', n)), 'ambiguous'],
  ['arrays nested past the depth cap', (n) => object(fill('[', n)), 'ambiguous'],
  ['an unterminated literal string', (n) => object(fill('(', n)), 'malformed'],
  ['a literal string of escapes', (n) => object(`(${fill('\\\\', n)})`), null],
  ['a long hex string', (n) => object(`<${fill('0a', n)}>`), null],
  ['a hex string with a non-hex byte', (n) => object(`<${fill('0a', n)}zz>`), 'malformed'],
  ['obj keywords before long white space', (n) => object(`(${fill(`obj${' '.repeat(4000)}`, n)})`), null],
  ['comment lines', (n) => loose(fill('% stream endstream ( << /JS\n', n)), null],
  ['one very long name with escapes', (n) => object(`/${fill('#41', n)}`), 'malformed'],
  ['many indirect references', (n) => object(`[${fill('1 0 R ', n)}]`), null],
  [
    'a stream with a far end and an indirect length',
    (n) => loose(`9 0 obj <</Length 8 0 R>>\nstream\n${fill('\n', n)}endstream endobj 8 0 obj 1 endobj`),
    'ambiguous',
  ],
  [
    'many table entries that point at one run of spaces',
    (n) =>
      loose(`${fill(' ', n / 2)}\nxref\n0 ${Math.floor(n / 40)}\n${fill('0000000900 00000 n \n', n / 2)}`),
    'malformed',
  ],
  ['numbers in an object stream', (n) => packedPdf({ ...pageObjects(), 9: `[${fill('1 ', n)}]` }), null],
  ['random bytes in a stream', (n) => pdfOf({ 9: streamOf('', noise(n)) }), null],
];

describe('linear PDF check on hostile input', () => {
  it.each(SHAPES)(
    '%s: linear up to 20 MB with a fixed outcome',
    (_name, build, refused) => {
      const inputs = SIZES_MB.map((mb) => ({ mb, input: build(mb * MB), ms: Infinity }));
      let growth = Infinity;
      for (let round = 0; round < MAX_ROUNDS && growth >= MAX_GROWTH; round += 1) {
        for (const size of inputs) {
          for (let run = 0; run < 2; run += 1) {
            const started = performance.now();
            const result = scanPdf(size.input);
            size.ms = Math.min(size.ms, performance.now() - started);
            const { mb } = size;
            expect({ mb, refused: result.refused, detail: result.detail }).toMatchObject({ mb, refused });
          }
        }
        growth = Math.max(inputs[2].ms, 20) / Math.max(inputs[1].ms, 20);
      }
      expect({ growth, linear: growth < MAX_GROWTH }).toMatchObject({ linear: true });
    },
    120_000,
  );
});

describe('ambiguous structure is refused', () => {
  const reason = (/** @type {Buffer} */ pdf) => scanPdf(pdf).refused;
  const scan = (/** @type {string | Buffer} */ body) => reason(pdfOf({ 9: body }));

  it('a whole PDF is accepted, and without its end, table, trailer, catalog or pages it is not', () => {
    const whole = pdfOf();
    expect(scanPdf(whole)).toEqual({ activeContent: [], pages: 1, refused: null, detail: '' });
    const text = whole.toString('latin1');
    expect(reason(L(text.slice(0, text.indexOf('xref'))))).toBe('incomplete');
    expect(reason(L(text.replace('/Root 1 0 R', '')))).toBe('incomplete');
    expect(reason(L(text.replace('/Root 1 0 R', '/Root 3 0 R')))).toBe('incomplete');
    expect(reason(L(text.replace('/Pages 2 0 R', '/Pages 3 0 R')))).toBe('incomplete');
    expect(reason(L(text.replace('[3 0 R]', '[1 0 R]')))).toBe('incomplete');
    expect(reason(L(` ${text}`))).toBe('malformed');
  });

  it('a key given twice, in any dictionary at any depth, is refused (a viewer may take either value)', () => {
    expect(scan('<< /T 1 /T 2 >>')).toBe('ambiguous');
    expect(scan('[<< /T << /T 1 /#54 2 >> >>]')).toBe('ambiguous');
    expect(scan(streamOf('/Type /XObject /Type /ObjStm /Filter /FlateDecode', 'x'))).toBe('ambiguous');
  });

  it('keywords of the format inside strings are text; an object header there, or in a comment, is refused', () => {
    expect(scan('<< /T (endobj stream \\) endstream) /TU <656e646f626a> >>')).toBeNull();
    expect(scan('(1 0 obj << /S /JavaScript >> endobj)')).toBe('ambiguous');
    expect(scan('(trailer << /Root << >> >>)')).toBe('ambiguous');
    expect(reason(pdfOf({}, { between: '% 8 0 obj << >> endobj\n' }))).toBe('ambiguous');
    expect(scan('<< /T % a comment (<<\r 1 % and /T one more\n >>')).toBeNull();
    expect(scan('<< /T 1 0 % a comment\n R >>')).toBe('malformed');
  });

  it('a length that disagrees with the data is refused, direct or not', () => {
    const lying = (/** @type {string} */ length) =>
      `<< /Length ${length} >>\nstream\nabc endstream def\nendstream`;
    expect(scan(lying('17'))).toBe('ambiguous');
    expect(scan(lying('3'))).toBe('malformed');
    expect(scan('<< >>\nstream\nabc\nendstream')).toBe('ambiguous');
    const indirect = (/** @type {string} */ n) =>
      reason(pdfOf({ 8: n, 9: '<< /Length 8 0 R >>\nstream\nabc\nendstream' }));
    expect([indirect('3'), indirect('4')]).toEqual([null, null]); // with or without the end of the line
    expect([indirect('2'), indirect('5'), indirect('(3)')]).toEqual(Array(3).fill('ambiguous'));
  });

  it('a stream with no endstream, a stray closing delimiter and mismatched brackets are refused', () => {
    expect(reason(L('%PDF-1.5\n1 0 obj << /Length 4 >>\nstream\nabcd'))).toBe('malformed');
    for (const body of ['>>', ')', ']', '<< /T [1 2 >> ]', '[1 2', '<< /T >>', '{ }', '<< 1 2 >>', 'foo'])
      expect([body, scan(body)]).toEqual([body, 'malformed']);
  });

  it('nesting at the depth limit passes, one more is refused', () => {
    const nest = (/** @type {number} */ d) => scan('['.repeat(d) + ']'.repeat(d));
    expect([nest(MAX_DEPTH), nest(MAX_DEPTH + 1)]).toEqual([null, 'ambiguous']);
  });

  it('the stream limit is exact', () => {
    const many = (/** @type {number} */ n) =>
      Object.fromEntries(Array.from({ length: n }, (_v, i) => [i + 10, streamOf('', '')]));
    expect(reason(pdfOf(many(MAX_STREAMS)))).toBeNull();
    expect(reason(pdfOf(many(MAX_STREAMS + 1)))).toBe('too many streams');
  });

  it('a table that leads anywhere but to the object it names is refused', () => {
    const text = pdfOf({ 9: '(x)' }).toString('latin1');
    const entry = /9 1\n(\d{10}) 00000 n/;
    const at = Number(entry.exec(text)?.[1]);
    const moved = (/** @type {number} */ to) =>
      reason(L(text.replace(entry, `9 1\n${String(to).padStart(10, '0')} 00000 n`)));
    expect(moved(at)).toBeNull();
    expect(moved(at - 1)).toBeNull(); // the end of the line above
    expect([moved(at + 1), moved(9), moved(0), moved(1e9)]).toEqual(Array(4).fill('ambiguous'));
    expect(reason(L(text.replace(/startxref\n\d+/, `startxref\n${at}`)))).toBe('ambiguous');
  });

  it('an indirect or unknown /Type, and an object that is only a reference, are refused', () => {
    expect(accepted(scanPdf(pdfOf({ 9: '<< /Type 8 0 R >>', 8: '/Page' })))).toBe(false);
    expect(scan('<< /Type /Annot /Type /Page >>')).toBe('ambiguous');
    expect(scan('1 0 R')).toBe('ambiguous');
  });
});

describe('the number of pages is the number a viewer shows', () => {
  const pages = (/** @type {Buffer} */ pdf) => scanPdf(pdf).pages;

  it('counts pages in the file, in object streams, and the /Count of the tree', () => {
    expect(pages(pdfOf({}, { pages: 201 }))).toBe(201);
    expect(pages(packedPdf(pageObjects(201)))).toBe(201);
    expect(pages(pdfOf({ 2: '<< /Type /Pages /Kids [3 0 R] /Count 500 >>' }))).toBe(500);
    expect(pages(pdfOf({ 3: '<<\0/Type\0/P#61ge\0/Parent 2 0 R\0>>' }))).toBe(1);
  });

  it('a page without a type, or used twice, is refused', () => {
    const refused = (/** @type {Record<number, string>} */ more) => scanPdf(pdfOf(more)).refused;
    expect(refused({ 9: '<< /Parent 2 0 R /MediaBox [0 0 1 1] >>' })).toBe('ambiguous');
    expect(refused({ 2: '<< /Type /Pages /Kids [3 0 R 3 0 R] /Count 1 >>' })).toBe('ambiguous');
    expect(refused({ 9: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' })).toBe('ambiguous');
    expect(refused({ 2: '<< /Type /Pages /Kids 9 0 R /Count 1 >>', 9: '[3 0 R]' })).toBe('ambiguous');
  });
});

describe('encrypted PDFs', () => {
  it('a PDF with /Encrypt in its trailer or cross-reference stream is refused', () => {
    const trailer = section(pageObjects(), { trailer: '/Root 1 0 R /Encrypt 5 0 R' });
    expect(scanPdf(trailer).refused).toBe('encrypted');
    expect(scanPdf(pdfOf({ 9: streamOf('/Type /XRef /Encrypt 5 0 R /Size 1', '') })).refused).toBe(
      'encrypted',
    );
    expect(scanPdf(pdfOf({ 9: '<< /T (/Encrypt) >>' })).refused).toBeNull();
  });
});
