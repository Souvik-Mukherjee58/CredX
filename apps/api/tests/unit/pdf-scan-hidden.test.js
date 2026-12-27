// PDFs that hide what a viewer would open: an attached file without its optional /Type, and an object kept in the data
// of another stream, where only the cross-reference leads. All inputs are SYNTHETIC.
import { deflateSync } from 'node:zlib';
import { scanPdf } from '../../src/modules/documents/pdf-scan.js';
import { L, accepted, packedPdf, pageObjects, pdfOf, streamOf } from '../helpers/pdf.js';

/** Assembles a PDF with a classic xref. `objects`: number -> body. @param {Record<number, Buffer>} objects @param {string} trailer */
function build(objects, trailer) {
  const parts = [L('%PDF-1.5\n')];
  let at = parts[0].length;
  const offs = {};
  for (const [n, body] of Object.entries(objects)) {
    offs[n] = at;
    const o = Buffer.concat([L(`${n} 0 obj\n`), body, L('\nendobj\n')]);
    parts.push(o);
    at += o.length;
  }
  return { buf: Buffer.concat(parts), at, offs, trailer };
}

it('a PDF with an attached file is refused when its stream leaves out the optional /Type', () => {
  const { buf, at, offs } = build(
    {
      1: L('<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(evil.exe) 4 0 R] >> >> >>'),
      2: L('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
      3: L('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'),
      4: L('<< /Type /Filespec /F (evil.exe) /UF (evil.exe) /EF << /F 5 0 R >> >>'),
      5: L('<< /Length 9 >>\nstream\nMZpayload\nendstream'),
    },
    '',
  );
  const xref = Object.values(offs)
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('');
  const pdf = Buffer.concat([
    buf,
    L(`xref\n0 6\n0000000000 65535 f \n${xref}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`),
  ]);
  expect(scanPdf(pdf).activeContent).toContain('EmbeddedFiles');
});

it.each([
  ['plain', '9 0 obj'],
  ['a comment, then a space', '9 0 %x\n obj'],
  ['a comment, then a tab', '9 0 %x\n\tobj'],
  ['a comment, then a form feed and a line', '9 0 %x\r\f\nobj'],
])('an object stream hidden inside another stream is refused: %s', (_shape, header) => {
  // Object 9 is a compressed object stream (page content font, catalog with OpenAction JavaScript) whose bytes lie in the data of stream 8.
  const objs = [
    [1, '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [
      3,
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    ],
    [4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
  ];
  let index = '';
  let data = '';
  for (const [n, body] of objs) {
    index += `${n} ${data.length} `;
    data += `${body} `;
  }
  const z = deflateSync(L(index + data));
  const inner = Buffer.concat([
    L(
      `${header}\n<< /Type /ObjStm /N ${objs.length} /First ${index.length} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`,
    ),
    z,
    L('\n'),
  ]);
  const head = L('%PDF-1.5\n');
  const outerHead = L(`8 0 obj\n<< /Length ${inner.length} >>\nstream\n`);
  const o8 = head.length;
  const o9 = o8 + outerHead.length;
  const text = 'BT /F1 12 Tf 20 100 Td (HIDDEN PAGE WAS READ) Tj ET';
  const five = L(`5 0 obj\n<< /Length ${text.length} >>\nstream\n${text}\nendstream\nendobj\n`);
  const upTo = Buffer.concat([head, outerHead, inner, L('endstream\nendobj\n')]);
  const o5 = upTo.length;
  const o10 = o5 + five.length;
  const row = (t, a, b) => {
    const x = Buffer.alloc(7);
    x[0] = t;
    x.writeUInt32BE(a, 1);
    x.writeUInt16BE(b, 5);
    return x;
  };
  const rows = Buffer.concat([
    row(0, 0, 65535),
    row(2, 9, 0),
    row(2, 9, 1),
    row(2, 9, 2),
    row(2, 9, 3),
    row(1, o5, 0),
    row(0, 0, 0),
    row(0, 0, 0),
    row(1, o8, 0),
    row(1, o9, 0),
    row(1, o10, 0),
  ]);
  const pdf = Buffer.concat([
    upTo,
    five,
    L(`10 0 obj\n<< /Type /XRef /Size 11 /W [1 4 2] /Root 1 0 R /Length ${rows.length} >>\nstream\n`),
    rows,
    L(`\nendstream\nendobj\nstartxref\n${o10}\n%%EOF\n`),
  ]);
  expect(scanPdf(pdf).refused).toBe('ambiguous');
});

/** A PDF whose catalog and pages are in an object stream with `filterEntry` in its dictionary. @param {string} filterEntry @param {(b: Buffer) => Buffer} encode */
function withObjectStream(filterEntry, encode) {
  const objs = [
    [1, '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> >>'],
    [2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [
      3,
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    ],
    [4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],
  ];
  let index = '',
    data = '';
  for (const [n, b] of objs) {
    index += `${n} ${data.length} `;
    data += `${b} `;
  }
  const z = encode(L(index + data));
  let out = L('%PDF-1.5\n');
  const add = (b) => {
    const at = out.length;
    out = Buffer.concat([out, b]);
    return at;
  };
  const o9 = add(
    Buffer.concat([
      L(
        `9 0 obj\n<< /Type /ObjStm /N 4 /First ${index.length} ${filterEntry} /Length ${z.length} >>\nstream\n`,
      ),
      z,
      L('\nendstream\nendobj\n'),
    ]),
  );
  const text = 'BT /F1 12 Tf 20 100 Td (HIDDEN PAGE WAS READ) Tj ET';
  const o5 = add(L(`5 0 obj\n<< /Length ${text.length} >>\nstream\n${text}\nendstream\nendobj\n`));
  const o10 = out.length;
  const row = (t, a, b) => {
    const x = Buffer.alloc(7);
    x[0] = t;
    x.writeUInt32BE(a, 1);
    x.writeUInt16BE(b, 5);
    return x;
  };
  const rows = Buffer.concat([
    row(0, 0, 65535),
    row(2, 9, 0),
    row(2, 9, 1),
    row(2, 9, 2),
    row(2, 9, 3),
    row(1, o5, 0),
    row(0, 0, 0),
    row(0, 0, 0),
    row(0, 0, 0),
    row(1, o9, 0),
    row(1, o10, 0),
  ]);
  add(
    Buffer.concat([
      L(`10 0 obj\n<< /Type /XRef /Size 11 /W [1 4 2] /Root 1 0 R /Length ${rows.length} >>\nstream\n`),
      rows,
      L(`\nendstream\nendobj\nstartxref\n${o10}\n%%EOF\n`),
    ]),
  );
  return out;
}

/** Without an end marker: the data ends with the stream. @param {Buffer} b */
const hex = (b) => L(b.toString('hex'));

it.each([
  ['/F /ASCIIHexDecode', hex, 'unsupported compression'],
  ['/F /FlateDecode', deflateSync, 'unsupported compression'],
  ['/Filter null /F /ASCIIHexDecode', hex, 'unsupported compression'],
  ['/FFilter /ASCIIHexDecode', hex, 'malformed'],
  ['/Filter /FlateDecode /DP << /Predictor 12 >>', deflateSync, 'not allowed'],
])('an object stream whose encoding is under another key is refused: %s', (entry, encode, reason) => {
  expect(scanPdf(withObjectStream(entry, encode)).refused).toBe(reason);
});

it('the same object stream under /Filter is read', () => {
  expect(scanPdf(withObjectStream('/Filter /FlateDecode', deflateSync)).activeContent).toContain(
    'JavaScript',
  );
});

describe('object streams that do not say what they are, or are encoded another way', () => {
  const evil = {
    ...pageObjects(),
    1: '<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (x) >> >>',
  };
  const plain = (b) => b;
  const hexed = (b) => L(`${b.toString('hex')}>`);
  it.each([
    ['no /Type', (n, f) => `/N ${n} /First ${f} /Filter /FlateDecode`, deflateSync],
    ['another /Type', (n, f) => `/Type /XObject /N ${n} /First ${f} /Filter /FlateDecode`, deflateSync],
    ['only /N', (n) => `/N ${n} /Filter /FlateDecode`, deflateSync],
    ['only /First', (_n, f) => `/First ${f} /Filter /FlateDecode`, deflateSync],
    ['an indirect /N', (_n, f) => `/Type /ObjStm /N 7 0 R /First ${f} /Filter /FlateDecode`, deflateSync],
    ['an indirect /Type', (n, f) => `/Type 7 0 R /N ${n} /First ${f} /Filter /FlateDecode`, deflateSync],
    ['an indirect /Filter', (n, f) => `/Type /ObjStm /N ${n} /First ${f} /Filter 9 0 R`, deflateSync],
    ['a hexadecimal filter', (n, f) => `/Type /ObjStm /N ${n} /First ${f} /Filter /ASCIIHexDecode`, hexed],
    ['an abbreviated filter', (n, f) => `/Type /ObjStm /N ${n} /First ${f} /Filter /Fl`, deflateSync],
    [
      'two filters',
      (n, f) => `/Type /ObjStm /N ${n} /First ${f} /Filter [/FlateDecode /ASCIIHexDecode]`,
      (b) => deflateSync(hexed(b)),
    ],
    [
      'a predictor',
      (n, f) =>
        `/Type /ObjStm /N ${n} /First ${f} /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >>`,
      deflateSync,
    ],
    ['no filter', (n, f) => `/Type /ObjStm /N ${n} /First ${f}`, plain],
    [
      'a name that is not known',
      (n, f) => `/Type /ObjStm /N ${n} /First ${f} /Filter /FlateDecode /X 1`,
      deflateSync,
    ],
  ])('%s: refused', (_name, dict, encode) => {
    expect(accepted(scanPdf(packedPdf(evil, { dict, encode })))).toBe(false);
  });

  it('an index that leads into a string of another object is refused', () => {
    const data = '1 0 2 60 3 110 9 1 (<< /S /JavaScript /JS (x) >>)';
    const pdf = pdfOf({ 8: streamOf('/Type /ObjStm /N 1 /First 4', '9 1 (<< /S /JavaScript /JS (x) >>)') });
    expect(scanPdf(pdf).refused).toBe('ambiguous');
    expect(accepted(scanPdf(pdfOf({ 8: streamOf('/Type /ObjStm /N 4 /First 18', data) })))).toBe(false);
  });

  it('white space or a comment before the index, and bytes between its objects, are refused or read', () => {
    const inner = '5 0 << /S /JavaScript /JS (x) >>';
    for (const start of ['', '\0\n ', '%c\n', ' '.repeat(2000)]) {
      const body = deflateSync(L(start + inner));
      expect(accepted(scanPdf(pdfOf({ 8: streamOf('/N 1 /Filter /FlateDecode', body) })))).toBe(false);
    }
    const gap = packedPdf({ ...pageObjects(), 9: '(a) (b)' });
    expect(scanPdf(gap).refused).toBe('ambiguous');
  });
});

describe('colour profiles, which have /N too', () => {
  const profile = (/** @type {(b: Buffer) => void} */ change = () => {}) => {
    const b = Buffer.alloc(4096, 7);
    b.writeUInt32BE(b.length, 0);
    b.write('lcms\x02\x10\0\0mntrRGB XYZ ', 4, 'latin1');
    b.write('acsp', 36, 'latin1');
    change(b);
    return pdfOf({ 8: streamOf('/N 3 /Alternate /DeviceRGB /Filter /FlateDecode', deflateSync(b)) });
  };
  it('are accepted only with the header of one', () => {
    expect(accepted(scanPdf(profile()))).toBe(true);
    for (const at of [0, 8, 12, 36])
      expect(scanPdf(profile((b) => b.write('1 0 ', at))).refused).toBe('ambiguous');
  });
});

describe('names that are free stay free only where they stand', () => {
  it('a font may have any name; the same dictionary used as anything else may not', () => {
    const font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
    const page = (resources) =>
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources << /Font ${resources} >> >>`;
    expect(accepted(scanPdf(pdfOf({ 3: page('<< /JS 8 0 R /AA 8 0 R >>'), 8: font })))).toBe(true);
    expect(accepted(scanPdf(pdfOf({ 3: page('7 0 R'), 7: '<< /AA 8 0 R >>', 8: font })))).toBe(true);
    const twice = { 3: page('7 0 R'), 7: '<< /AA 8 0 R >>', 8: font, 9: '[7 0 R]' };
    expect(scanPdf(pdfOf(twice)).refused).toBe('not allowed');
    const catalog = { 1: '<< /Type /Catalog /Pages 2 0 R /AA << /WC 8 0 R >> >>', 3: page('1 0 R'), 8: font };
    expect(accepted(scanPdf(pdfOf(catalog)))).toBe(false);
  });

  it('the states of an appearance are streams', () => {
    const widget = (n) => `<< /Subtype /Widget /Rect [0 0 1 1] /AP << /N ${n} >> >>`;
    const form = streamOf('/Subtype /Form /BBox [0 0 1 1]', '');
    expect(accepted(scanPdf(pdfOf({ 7: widget('<< /Yes 8 0 R /Off 8 0 R >>'), 8: form })))).toBe(true);
    expect(accepted(scanPdf(pdfOf({ 7: widget('6 0 R'), 6: '<< /Yes 8 0 R >>', 8: form })))).toBe(true);
    expect(accepted(scanPdf(pdfOf({ 7: widget('<< /Yes 8 0 R >>'), 8: '<< /T 1 >>' })))).toBe(false);
    expect(accepted(scanPdf(pdfOf({ 7: widget('<< /Yes (x) >>') })))).toBe(false);
  });
});

it.each([
  ['(https://example.com/a?b=c:d)', true],
  ['(mailto:help@example.com)', true],
  ['(www.example.com)', true],
  ['<68747470733a2f2f6578616d706c652e636f6d>', true],
  ['(javascript:alert\\(1\\))', false],
  ['(java\\163cript:x)', false],
  ['(\\\nfile:///c:/x)', false],
  ['(\tjavascript:x)', false],
  ['<66696c653a2f2f78>', false],
  ['8 0 R', false],
])('a link to %s: accepted is %s', (address, ok) => {
  const link = `<< /Subtype /Link /Rect [0 0 1 1] /A << /S /URI /URI ${address} >> >>`;
  expect(accepted(scanPdf(pdfOf({ 7: link, 8: '(x)' })))).toBe(ok);
});

describe('an action behind a reference', () => {
  const go = (next) => `<< /S /GoTo /D [3 0 R /Fit] /Next ${next} >>`;
  const opens = (action) => `<< /Type /Catalog /Pages 2 0 R /OpenAction ${action} >>`;
  const hide = '<< /S /Hide /T (x) >>';

  it.each([
    ['itself', { 9: hide }],
    ['in an array', { 9: `[${hide}]` }],
    ['in an array of references', { 9: '[10 0 R]', 10: hide }],
    ['after an allowed one', { 9: `[${go('10 0 R')}]`, 10: `[${hide}]` }],
  ])('is refused when it is not allowed: %s', (_where, objects) => {
    expect(scanPdf(pdfOf({ 1: opens(go('9 0 R')), ...objects })).refused).toBe('not allowed');
  });

  it('is accepted when it is allowed, as is an array that only names a page', () => {
    expect(accepted(scanPdf(pdfOf({ 1: opens(go('9 0 R')), 9: `[${go('10 0 R')}]`, 10: go('[]') })))).toBe(
      true,
    );
    expect(accepted(scanPdf(pdfOf({ 1: opens('9 0 R'), 9: '[3 0 R /Fit]' })))).toBe(true);
  });
});
