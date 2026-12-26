// Upload body parsing (review round 1, finding 7): parsing is linear and bounded on the main thread: at most MAX_PARTS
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

  it(`more than ${MAX_PARTS} parts is refused, quickly even for 20 MB of tiny parts`, () => {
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
      const started = performance.now();
      expect(refusal(() => parseMultipart(Buffer.from(text, 'latin1'), b))).toBe('too many parts');
      expect(performance.now() - started).toBeLessThan(100);
    }
  });

  it(`a text field over ${MAX_FIELD_BYTES} bytes is refused`, () => {
    expect(
      refusal(() =>
        parseMultipart(body([{ name: 'typeHint', value: 'x'.repeat(MAX_FIELD_BYTES + 1) }]), 'b0undary'),
      ),
    ).toBe('field too large');
  });
});
