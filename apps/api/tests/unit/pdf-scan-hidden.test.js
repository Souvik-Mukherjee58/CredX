// PDFs that hide what a viewer would open: an attached file without its optional /Type, and an object kept in the data
// of another stream, where only the cross-reference leads. All inputs are SYNTHETIC.
import { deflateSync } from 'node:zlib';
import { scanPdf } from '../../src/modules/documents/pdf-scan.js';

/** @param {string} s */
const L = (s) => Buffer.from(s, 'latin1');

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
  ['/F /ASCIIHexDecode', hex],
  ['/F /FlateDecode', deflateSync],
  ['/Filter null /F /ASCIIHexDecode', hex],
  ['/FFilter /ASCIIHexDecode', hex],
  ['/Filter /FlateDecode /DP << /Predictor 12 >>', deflateSync],
])('an object stream whose encoding is under another key is refused: %s', (entry, encode) => {
  expect(scanPdf(withObjectStream(entry, encode)).refused).toBe('unsupported compression');
});

it('the same object stream under /Filter is read', () => {
  expect(scanPdf(withObjectStream('/Filter /FlateDecode', deflateSync)).activeContent).toContain(
    'JavaScript',
  );
});
