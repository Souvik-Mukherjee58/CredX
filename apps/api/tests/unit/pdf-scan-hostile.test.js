// PDF denial of service: the scan is linear in the input for every hostile shape, at increasing sizes up to the
// 20 MB upload limit (time grows like the size, not its square: a ratio, so the check holds under coverage
// instrumentation; wall-clock limits are in document-limits.test.js and the worker pool tests), and refuses structure it
// cannot read unambiguously. All inputs are SYNTHETIC byte strings.
import { deflateSync } from 'node:zlib';
import { scanPdf, MAX_DICT_BYTES, MAX_DEPTH } from '../../src/modules/documents/pdf-scan.js';

const MB = 1024 * 1024;
const SIZES_MB = [1, 5, 20];
/**
 * Linear growth: from 5 MB to 20 MB the time grows about 4x; a quadratic scan grows 16x. The fastest of two runs is
 * compared, so one scheduling hiccup cannot fail it, and very short runs are floored at 20 ms.
 */
const MAX_GROWTH = 9;

/** Repeats `unit` to `bytes` bytes, with an optional prefix and suffix. @param {string} unit @param {number} bytes */
const fill = (unit, bytes, prefix = '', suffix = '') =>
  Buffer.from(prefix + unit.repeat(Math.max(1, Math.floor(bytes / unit.length))) + suffix, 'latin1');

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

/**
 * Hostile shapes. Each builds a buffer of about `n` bytes; `refused` is the outcome the scan must give (null when the
 * input is readable, or the expected refusal).
 * @type {[string, (n: number) => Buffer, string | null][]}
 */
const SHAPES = [
  ['one run of digits (regex backtracking)', (n) => fill('1', n), null],
  ['digits then a run of spaces', (n) => fill(' ', n, '1 0', ' 1'), null],
  ['object headers without endobj', (n) => fill('1 0 obj ', n), null],
  ['stream keywords without endstream', (n) => fill('stream\n', n), 'ambiguous'],
  ['endstream keywords alone', (n) => fill('endstream ', n), null],
  [
    'many streams inside one object (dictionary re-read)',
    (n) => fill('stream\nx\nendstream\n', n, '1 0 obj << /Type /XObject >>'),
    'too many streams',
  ],
  ['one dictionary over the size cap', (n) => fill('/A 1 ', n, '1 0 obj << ', ' >> endobj'), 'ambiguous'],
  ['an unterminated dictionary', (n) => fill('/K /V ', n, '1 0 obj << '), 'ambiguous'],
  ['dictionaries nested past the depth cap', (n) => fill('<<', n), 'ambiguous'],
  ['arrays nested past the depth cap', (n) => fill('[', n), 'ambiguous'],
  ['an unterminated literal string', (n) => fill('(', n), 'ambiguous'],
  ['a literal string of escapes', (n) => fill('\\\\', n, '(', ')'), null],
  ['a long hex string', (n) => fill('0a', n, '<', '>'), null],
  ['a hex string with a non-hex byte', (n) => fill('0a', n, '<', 'zz>'), 'ambiguous'],
  ['obj keywords before long white space', (n) => fill(`obj${' '.repeat(4000)}`, n), null],
  ['comment lines', (n) => fill('% stream endstream ( << /JS\n', n), null],
  ['one very long name with escapes', (n) => fill('#41', n, '/'), null],
  ['many indirect references', (n) => fill('1 0 R ', n, '[', ']'), null],
  ['random bytes', (n) => noise(n), null],
];

describe('linear PDF scan on hostile input', () => {
  it.each(SHAPES)(
    '%s: linear up to 20 MB with a fixed outcome',
    (_name, build, refused) => {
      /** @type {Record<number, number>} */
      const ms = {};
      for (const mb of SIZES_MB) {
        const input = build(mb * MB);
        let best = Infinity;
        for (let run = 0; run < 2; run += 1) {
          const started = performance.now();
          const result = scanPdf(input);
          best = Math.min(best, performance.now() - started);
          // Random bytes may or may not hold a stray delimiter; every other shape has one outcome.
          if (_name !== 'random bytes') expect({ mb, refused: result.refused }).toEqual({ mb, refused });
        }
        ms[mb] = best;
      }
      const growth = Math.max(ms[20], 20) / Math.max(ms[5], 20);
      expect({ growth, linear: growth < MAX_GROWTH }).toMatchObject({
        linear: true,
      });
    },
    120_000,
  );
});

describe('ambiguous structure is refused', () => {
  /** A one-object PDF around `objects`. @param {string} objects */
  const pdf = (objects) => Buffer.from(`%PDF-1.5\n${objects}\n%%EOF\n`, 'latin1');
  /** An object stream whose data is `body`, with the given dictionary text. @param {string} dict @param {Buffer} body */
  const objStm = (dict, body) =>
    Buffer.concat([
      Buffer.from(`%PDF-1.5\n1 0 obj ${dict}\nstream\n`, 'latin1'),
      body,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
  const hidden = deflateSync(Buffer.from('2 0 << /Type /Page >> << /S /JavaScript /JS (x) >>', 'latin1'));

  it('a duplicate key in a stream dictionary is refused (a viewer may take either value)', () => {
    const dup = objStm(`<< /Type /XObject /Type /ObjStm /Filter /FlateDecode >>`, hidden);
    expect(scanPdf(dup).refused).toBe('ambiguous');
  });

  it('/ObjStm in a nested dictionary does not make the stream an object stream, and is not refused', () => {
    const nested = objStm(`<< /Type /XObject /Extra << /Type /ObjStm >> >>`, Buffer.from('plain data'));
    expect(scanPdf(nested).refused).toBeNull();
  });

  it('stream and endobj keywords inside strings and comments are not structure', () => {
    const text = pdf(
      '1 0 obj << /T (endobj stream \\) endstream) /U <656e646f626a> >>\n% stream\nendobj\n' +
        '2 0 obj << /Type /Page >> endobj',
    );
    expect(scanPdf(text)).toEqual({ activeContent: [], pages: 1, refused: null });
  });

  it('a direct /Length that disagrees with the first endstream is refused', () => {
    const data = Buffer.from('abc endstream def', 'latin1');
    const lying = objStm(`<< /Type /ObjStm /Length ${data.length} >>`, data);
    expect(scanPdf(lying).refused).toBe('ambiguous');
    const honest = objStm(`<< /Length 3 >>`, Buffer.from('abc', 'latin1'));
    expect(scanPdf(honest).refused).toBeNull();
  });

  it('a stream with no endstream, a stray closing delimiter and mismatched brackets are refused', () => {
    expect(scanPdf(pdf('1 0 obj << /Length 4 >>\nstream\nabcd')).refused).toBe('ambiguous');
    expect(scanPdf(pdf('1 0 obj >> endobj')).refused).toBe('ambiguous');
    expect(scanPdf(pdf('1 0 obj << /A [1 2 >> ] endobj')).refused).toBe('ambiguous');
  });

  it('the caps are exact: a dictionary at the cap and nesting at the depth limit pass, one more is refused', () => {
    const atCap = (size) => `1 0 obj <<${' '.repeat(size - 4)}>> endobj`;
    expect(scanPdf(pdf(atCap(MAX_DICT_BYTES))).refused).toBeNull();
    expect(scanPdf(pdf(atCap(MAX_DICT_BYTES + 1))).refused).toBe('ambiguous');
    const nest = (d) => `1 0 obj ${'['.repeat(d)}${']'.repeat(d)} endobj`;
    expect(scanPdf(pdf(nest(MAX_DEPTH))).refused).toBeNull();
    expect(scanPdf(pdf(nest(MAX_DEPTH + 1))).refused).toBe('ambiguous');
  });
});

describe('hiding active content and pages', () => {
  /** @param {string} body */
  const pdf = (body) => Buffer.from(`%PDF-1.5\n${body}\n%%EOF\n`, 'latin1');
  /** An object stream body deflated into a stream with the given dictionary. @param {string} dict @param {string} inner */
  const flate = (dict, inner) => {
    const data = deflateSync(Buffer.from(inner, 'latin1'));
    return Buffer.concat([
      Buffer.from(`%PDF-1.5\n1 0 obj ${dict.replace('LEN', String(data.length))}\nstream\n`, 'latin1'),
      data,
      Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
    ]);
  };
  const pageObjs = (/** @type {number} */ n, /** @type {(i: number) => string} */ obj) =>
    Array.from({ length: n }, (_v, i) => `${i + 10} 0 obj ${obj(i)} endobj`).join('\n');

  it('a NUL byte after a name (PDF whitespace) does not hide active content or pages', () => {
    const r = scanPdf(pdf('1 0 obj <<\0/Type\0/Action\0/S\0/JavaScript\0/JS\0(x)\0>> endobj'));
    expect(r.activeContent).toEqual(['JS', 'JavaScript']);
    expect(scanPdf(pdf(pageObjs(201, () => '<</Type\0/Page\0>>'))).pages).toBe(201);
  });

  it('a Flate stream with /N and /First is scanned as an object stream even without /Type /ObjStm', () => {
    const hidden = '5 0 << /S /JavaScript /JS (x) >>';
    expect(
      scanPdf(flate('<< /N 1 /First 4 /Filter /FlateDecode /Length LEN >>', hidden)).activeContent,
    ).toEqual(['JS', 'JavaScript']);
    expect(
      scanPdf(flate('<< /Type /XObject /N 1 /First 4 /Filter /FlateDecode /Length LEN >>', hidden)).refused,
    ).toBe(null);
    expect(scanPdf(flate('<< /N 1 0 R /First 4 /Filter /FlateDecode >>', hidden)).refused).toBe(
      'unsupported compression',
    );
  });

  it('a colour profile, which has /N too, is accepted; /N alone on an index of objects is still scanned', () => {
    const profile = noise(4096);
    profile.writeUInt32BE(profile.length, 0); // an ICC profile starts with its size
    profile.write('acsp', 36, 'latin1');
    const icc = '<< /N 3 /Alternate /DeviceRGB /Filter /FlateDecode /Length LEN >>';
    expect(scanPdf(flate(icc, profile.toString('latin1')))).toEqual({
      activeContent: [],
      pages: 0,
      refused: null,
    });
    const hidden = '5 0 << /S /JavaScript /JS (x) >>';
    for (const start of ['', '\0\n ', '%c\n', `${' '.repeat(2000)}`])
      expect(
        scanPdf(flate('<< /N 1 /Filter /FlateDecode /Length LEN >>', start + hidden)).activeContent,
      ).toEqual(['JS', 'JavaScript']);
  });

  it('pages are counted from dictionaries: comments between key and value, leaf pages without /Type, /Count', () => {
    expect(scanPdf(pdf(pageObjs(201, () => '<< /Type %/x\n/Page >>'))).pages).toBe(201);
    expect(scanPdf(pdf(pageObjs(201, () => '<< /Parent 2 0 R /MediaBox [0 0 1 1] >>'))).pages).toBe(201);
    expect(scanPdf(pdf('2 0 obj << /Type /Pages /Kids [] /Count 500 >> endobj')).pages).toBe(500);
    const inStream = Array.from({ length: 201 }, () => '<< /Type %c\n/Page >>').join('\n');
    expect(scanPdf(flate('<< /Type /ObjStm /N 201 /First 4 /Filter /FlateDecode >>', inStream)).pages).toBe(
      201,
    );
  });

  it('an indirect /Type, or a repeated /Type, is ambiguous and refused', () => {
    expect(scanPdf(pdf('10 0 obj << /Type 1000 0 R >> endobj\n1000 0 obj /Page endobj')).refused).toBe(
      'ambiguous',
    );
    expect(scanPdf(pdf('10 0 obj << /Type /Annot /Type /Page >> endobj')).refused).toBe('ambiguous');
  });
});

describe('encrypted PDFs', () => {
  it('a PDF with /Encrypt in its trailer or cross-reference stream is refused (the scan would read ciphertext)', () => {
    const trailer = Buffer.from(
      '%PDF-1.5\n1 0 obj << /Type /Page >> endobj\ntrailer << /Size 2 /Encrypt 5 0 R >>\n%%EOF\n',
    );
    expect(scanPdf(trailer).refused).toBe('encrypted');
    const xref = Buffer.from(
      '%PDF-1.5\n9 0 obj << /Type /XRef /Encrypt 5 0 R /Size 1 >>\nstream\n\nendstream\nendobj\n%%EOF\n',
    );
    expect(scanPdf(xref).refused).toBe('encrypted');
    expect(scanPdf(Buffer.from('%PDF-1.5\n1 0 obj << /T (/Encrypt) >> endobj\n%%EOF\n')).refused).toBeNull();
  });
});

describe('long names are not decoded, at no cost to detection', () => {
  it('the longest active name fully escaped (36 raw bytes) is still found', () => {
    const escaped = [...'EmbeddedFile'].map((ch) => `#${ch.charCodeAt(0).toString(16)}`).join('');
    expect(escaped).toHaveLength(36);
    expect(scanPdf(Buffer.from(`<< /Type /${escaped} >>`)).activeContent).toEqual(['EmbeddedFile']);
  });
});
