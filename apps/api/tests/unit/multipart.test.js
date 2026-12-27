// Upload body parsing: parsing is linear and bounded on the main thread: at most MAX_PARTS
// parts and small text fields, so a 20 MB body of tiny parts is refused at once instead of building a huge object.
import { parseMultipart, MAX_PARTS, MAX_FIELD_BYTES } from '../../src/modules/documents/multipart.js';

const MB = 1024 * 1024;
/** @param {{ name: string, filename?: string, value: string }[]} parts @param {string} boundary */
const body = (parts, boundary = 'b0undary') =>
  Buffer.from(
    `${parts
      .map(
        (p) =>
          `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"${p.filename ? `; filename="${p.filename}"` : ''}\r\n\r\n${p.value}\r\n`,
      )
      .join('')}--${boundary}--\r\n`,
    'latin1',
  );
/**
 * The buffer with its indexOf calls counted, and the furthest match any returned. indexOf stops at its first match,
 * so the furthest match bounds how much of the body the parser examined. @param {Buffer} buffer
 */
function counted(buffer) {
  let calls = 0;
  let furthest = -1;
  const original = buffer.indexOf.bind(buffer);
  Object.defineProperty(buffer, 'indexOf', {
    value: (/** @type {Parameters<Buffer['indexOf']>} */ ...args) => {
      calls += 1;
      const at = original(...args);
      furthest = Math.max(furthest, at);
      return at;
    },
  });
  return { buffer, searches: () => calls, furthest: () => furthest };
}

/** @param {() => unknown} fn */
const refusal = (fn) => {
  try {
    fn();
    return null;
  } catch (err) {
    return (
      /** @type {{ code: string, details: { message: string }[] }} */ (err).details?.[0]?.message ?? 'thrown'
    );
  }
};

describe('multipart limits', () => {
  it('parses a normal upload: fields and one file', () => {
    const r = parseMultipart(
      body([
        { name: 'typeHint', value: 'BANK_STATEMENT' },
        { name: 'file', filename: 'a.pdf', value: '%PDF-1.4 x' },
      ]),
      'b0undary',
    );
    expect(r.fields).toEqual({ typeHint: 'BANK_STATEMENT' });
    expect(r.file?.data.toString()).toBe('%PDF-1.4 x');
  });

  it('finds the name of a part also when the file name comes first', () => {
    const text =
      '--b\r\nContent-Disposition: form-data; filename="a.csv"; name="file"\r\n\r\na,b\r\n--b--\r\n';
    expect(parseMultipart(Buffer.from(text), 'b').file?.filename).toBe('a.csv');
  });

  it(`more than ${MAX_PARTS} parts is refused, after bounded work even for 20 MB of tiny parts`, () => {
    expect(
      refusal(() =>
        parseMultipart(
          body(Array.from({ length: MAX_PARTS + 1 }, (_v, i) => ({ name: `f${i}`, value: 'x' }))),
          'b0undary',
        ),
      ),
    ).toBe('too many parts');
    for (const [b, text] of [
      ['a', '--a'.repeat((20 * MB) / 3)],
      [
        'b0undary',
        Array.from(
          { length: 400_000 },
          (_v, i) => `--b0undary\r\nContent-Disposition: form-data; name="k${i}"\r\n\r\nv\r\n`,
        ).join(''),
      ],
    ]) {
      // Bounded work, counted rather than timed: at most MAX_PARTS + 2 delimiter searches, and none of them
      // reaches past the first parts of the 20 MB body.
      const { buffer, searches, furthest } = counted(Buffer.from(text, 'latin1'));
      expect(refusal(() => parseMultipart(buffer, b))).toBe('too many parts');
      expect(searches()).toBeLessThanOrEqual(MAX_PARTS + 2);
      expect(furthest()).toBeLessThan(4096);
    }
  });

  it('stops at the part limit: a part after it is never read', () => {
    // The part after the limit holds an over-long field: a parser that read on would refuse it as "field too large".
    const parts = Array.from({ length: MAX_PARTS + 1 }, (_v, i) => ({ name: `f${i}`, value: 'x' }));
    const tail = { name: 'late', value: 'x'.repeat(MAX_FIELD_BYTES + 1) };
    expect(refusal(() => parseMultipart(body([...parts, tail]), 'b0undary'))).toBe('too many parts');
    expect(refusal(() => parseMultipart(body([tail]), 'b0undary'))).toBe('field too large');
  });

  it(`a text field over ${MAX_FIELD_BYTES} bytes is refused`, () => {
    expect(
      refusal(() =>
        parseMultipart(body([{ name: 'typeHint', value: 'x'.repeat(MAX_FIELD_BYTES + 1) }]), 'b0undary'),
      ),
    ).toBe('field too large');
  });
});
