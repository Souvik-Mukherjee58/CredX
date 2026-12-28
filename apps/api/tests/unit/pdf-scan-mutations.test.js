// Hostile content written in random ways: other white space, comments, name escapes, filter names, values moved into
// objects of their own, object streams, streams that hide them, and later versions of the file. None may be accepted.
// The same ways of writing, where they are valid, are used on ordinary content too, which must be accepted: the
// check would otherwise pass this test by refusing everything. All inputs are SYNTHETIC.
import { deflateSync } from 'node:zlib';
import fc from 'fast-check';
import { scanPdf } from '../../src/modules/documents/pdf-scan.js';
import { L, accepted, packedPdf, pageObjects, pdfOf, section, streamOf, updated } from '../helpers/pdf.js';

const N = (v) => ({ name: v });
const S = (v) => ({ text: v });
const R = (v) => ({ ref: v });
const action = (S_, more = {}) => ({ S: N(S_), ...more });
const annotation = (subtype, more) => ({ Subtype: N(subtype), Rect: [0, 0, 9, 9], ...more });

/** What the document does when it opens, or what one page holds. */
const HOSTILE = {
  'a script on opening': { catalog: { OpenAction: action('JavaScript', { JS: S('x') }) } },
  'a script by name': {
    catalog: { Names: { JavaScript: { Names: [S('a'), action('JavaScript', { JS: S('x') })] } } },
  },
  'a script on closing': { catalog: { AA: { WC: action('JavaScript', { JS: S('x') }) } } },
  'a script on a page': { page: { AA: { O: action('JavaScript', { JS: S('x') }) } } },
  'a script after a jump': {
    catalog: {
      OpenAction: action('GoTo', { D: [R(3), N('Fit')], Next: [action('JavaScript', { JS: S('x') })] }),
    },
  },
  'a program': { page: { Annots: [annotation('Link', { A: action('Launch', { F: S('calc.exe') }) })] } },
  'a program for one system': {
    page: { Annots: [annotation('Link', { A: action('Launch', { Win: { F: S('x') } }) })] },
  },
  'an attached file': {
    catalog: { Names: { EmbeddedFiles: { Names: [S('a'), { F: S('a'), EF: { F: R(3) } }] } } },
  },
  'a file on a page': { page: { Annots: [annotation('FileAttachment', { FS: { F: S('a') } })] } },
  'associated files': { catalog: { AF: [{ Type: N('Filespec'), F: S('a') }] } },
  'a form sent away': {
    page: { Annots: [annotation('Widget', { A: action('SubmitForm', { F: S('http://x') }) })] },
  },
  'data brought in': { page: { Annots: [annotation('Link', { A: action('ImportData', { F: S('a') }) })] } },
  'another file': { page: { Annots: [annotation('Link', { A: action('GoToR', { F: S('a.pdf') }) })] } },
  'a file inside': { page: { Annots: [annotation('Link', { A: action('GoToE', { T: { R: N('C') } }) })] } },
  'a script address': {
    page: { Annots: [annotation('Link', { A: action('URI', { URI: S('javascript:x') }) })] },
  },
  'rich media': { page: { Annots: [annotation('RichMedia', { RichMediaContent: {} })] } },
  'a film': { page: { Annots: [annotation('Movie', { Movie: { F: S('a') } })] } },
  'a rendition': { page: { Annots: [annotation('Screen', { A: action('Rendition', { OP: 0 }) })] } },
  'a 3D scene': { page: { Annots: [annotation('3D', { '3DD': R(3) })] } },
  'an XFA form': { catalog: { AcroForm: { Fields: [], XFA: S('x') } } },
  'a collection': { catalog: { Collection: { View: N('T') } } },
  'an unknown key': { catalog: { SomethingNew: 1 } },
};
const ORDINARY = {
  'a jump on opening': { catalog: { OpenAction: action('GoTo', { D: [R(3), N('Fit')] }) } },
  'a link': {
    page: { Annots: [annotation('Link', { A: action('URI', { URI: S('https://example.com') }) })] },
  },
  'a form': { catalog: { AcroForm: { Fields: [], SigFlags: 3 } } },
  'a font': {
    page: { Resources: { Font: { JS: { Type: N('Font'), Subtype: N('Type1'), BaseFont: N('Helvetica') } } } },
  },
};

/** Where random choices come from, in a list so that a failure shrinks. */
class Chance {
  /** @param {number[]} numbers */
  constructor(numbers) {
    this.numbers = numbers;
    this.at = 0;
  }
  /** @param {number} n one of 0 … n-1; 0, the plain way, once the list ends */
  pick(n) {
    const v = this.at < this.numbers.length ? this.numbers[this.at] : 0;
    this.at += 1;
    return v % n;
  }
}

const SPACES = [' ', '\n', '\t', '\r\n', '\0', '\f', '   ', ' \n\t '];
const COMMENTS = ['%x\n', '% >> endobj\n', '%/JS\r', '%(\n '];

/** Writes values as PDF text in random ways. */
class Writer {
  /** @param {Chance} chance @param {{ comments: boolean }} opts */
  constructor(chance, { comments }) {
    this.chance = chance;
    this.comments = comments;
    /** @type {Record<number, string>} values moved into objects of their own */
    this.moved = {};
    this.next = 100;
  }

  gap() {
    const space = SPACES[this.chance.pick(SPACES.length)];
    if (this.comments && this.chance.pick(6) === 5)
      return space + COMMENTS[this.chance.pick(COMMENTS.length)];
    return space;
  }

  /** @param {string} text */
  name(text) {
    const escape = (/** @type {string} */ c) => {
      const hex = c.charCodeAt(0).toString(16).padStart(2, '0');
      return `#${this.chance.pick(2) ? hex : hex.toUpperCase()}`;
    };
    return `/${[...text].map((c) => (this.chance.pick(5) === 4 ? escape(c) : c)).join('')}`;
  }

  /** @param {any} v @returns {string} */
  write(v) {
    if (typeof v === 'number') return String(v);
    if (Array.isArray(v))
      return this.move(`[${v.map((x) => this.gap() + this.write(x)).join('')}${this.gap()}]`);
    if ('name' in v) return this.name(v.name);
    if ('ref' in v) return `${v.ref} 0 R`;
    if ('text' in v) return this.chance.pick(3) === 2 ? `<${L(v.text).toString('hex')}>` : `(${v.text})`;
    const entries = Object.entries(v).map(
      ([k, x]) => `${this.gap()}${this.name(k)}${this.gap()}${this.write(x)}`,
    );
    return this.move(`<<${entries.join('')}${this.gap()}>>`);
  }

  /** Sometimes a value becomes an object of its own. @param {string} text */
  move(text) {
    if (this.chance.pick(4) !== 3) return text;
    this.next += 1;
    this.moved[this.next] = text;
    return `${this.next} 0 R`;
  }

  /** The catalog, the pages and what was moved. @param {{ catalog?: object, page?: object }} content */
  objects({ catalog = {}, page = {} }) {
    const top = (/** @type {object} */ v) => {
      const text = this.write(v);
      const ref = /^(\d+) 0 R$/.exec(text);
      if (!ref) return text;
      const body = this.moved[Number(ref[1])];
      delete this.moved[Number(ref[1])];
      return body;
    };
    const base = pageObjects();
    const one = top({ Type: N('Catalog'), Pages: R(2), ...catalog });
    const three = top({ Type: N('Page'), Parent: R(2), MediaBox: [0, 0, 9, 9], ...page });
    return { ...base, 1: one, 3: three, ...this.moved };
  }
}

const hex = (/** @type {Buffer} */ b) => L(`${b.toString('hex')}>`);
/** Ways to put the objects into a file; the first `valid` of them are ones any producer may use. */
const FILES = [
  (o) => pdfOf(o),
  (o) => packedPdf(o),
  (o) => packedPdf(o, { encode: (b) => b, dict: (n, f) => `/Type /ObjStm /N ${n} /First ${f}` }),
  (o) => updated(pdfOf(), o),
  // From here on the file breaks a rule somewhere.
  (o) => updated(pdfOf(o), pageObjects()), // the content is only in the earlier version
  (o) =>
    packedPdf(o, {
      encode: hex,
      dict: (n, f) => `/Type /ObjStm /N ${n} /First ${f} /Filter /ASCIIHexDecode`,
    }),
  (o) => packedPdf(o, { dict: (n, f) => `/Type /ObjStm /N ${n} /First ${f} /Filter /Fl` }),
  (o) => packedPdf(o, { dict: (n, f) => `/N ${n} /First ${f} /Filter [/FlateDecode]` }),
  (o) => packedPdf(o, { dict: (n, f) => `/Type /XObject /N ${n} /First ${f} /Filter /FlateDecode` }),
  (o) => pdfOf({ 50: streamOf('', section(o)) }), // a whole file in the data of a stream
  (o) =>
    pdfOf({
      50: `(${section(o)
        .toString('latin1')
        .replace(/[()\\]/g, '\\$&')})`,
    }),
  (o) => Buffer.concat([pdfOf(), section(o)]),
  (o) => pdfOf({ ...o, 3: `${o[3].slice(0, -2)} /Resources << /Font 1 0 R >> >>` }), // the catalog as free names
];
const VALID = 4;

const chances = fc.array(fc.nat(1000), { maxLength: 400 });
const content = (/** @type {Record<string, object>} */ from) => fc.constantFrom(...Object.keys(from));

describe('hostile content in random clothes', () => {
  it.each(Object.keys(HOSTILE))('%s is refused as it stands', (name) => {
    expect(
      accepted(scanPdf(pdfOf(new Writer(new Chance([]), { comments: false }).objects(HOSTILE[name])))),
    ).toBe(false);
  });

  it('is never accepted', () => {
    fc.assert(
      fc.property(
        content(HOSTILE),
        chances,
        fc.nat(FILES.length - 1),
        fc.boolean(),
        (name, numbers, file, comments) => {
          const objects = new Writer(new Chance(numbers), { comments }).objects(HOSTILE[name]);
          return !accepted(scanPdf(FILES[file](objects)));
        },
      ),
      { numRuns: 3000 },
    );
  });

  it('ordinary content in the same clothes is accepted', () => {
    fc.assert(
      fc.property(
        content(ORDINARY),
        chances,
        fc.nat(VALID - 1),
        fc.boolean(),
        (name, numbers, file, comments) => {
          const objects = new Writer(new Chance(numbers), { comments }).objects(ORDINARY[name]);
          const result = scanPdf(FILES[file](objects));
          expect(result).toMatchObject({ refused: null, activeContent: [] });
        },
      ),
      { numRuns: 1000 },
    );
  });

  it('a file with some bytes changed is refused, or holds nothing that was not checked', () => {
    // Whatever a change does to a hostile file, the names that make it hostile are still there to be found.
    const evil = pdfOf(
      new Writer(new Chance([]), { comments: false }).objects(HOSTILE['a script on opening']),
    );
    const at = evil.indexOf('/OpenAction');
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat(evil.length - 1), fc.nat(255)), { minLength: 1, maxLength: 4 }),
        (changes) => {
          const pdf = Buffer.from(evil);
          for (const [i, byte] of changes) if (i < at || i > at + 60) pdf[i] = byte;
          return !accepted(scanPdf(pdf));
        },
      ),
      { numRuns: 3000 },
    );
  });
});

it('a stream that hides behind another name of its filter is never read as clean', () => {
  const bodies = [deflateSync(L('1 0 << /S /JavaScript /JS (x) >>')), L('1 0 << /S /JavaScript /JS (x) >>')];
  fc.assert(
    fc.property(
      fc.constantFrom(...bodies),
      fc.subarray(['/Type /ObjStm', '/N 1', '/First 4'], { minLength: 1 }),
      fc.constantFrom(
        '',
        '/Filter /FlateDecode',
        '/Filter [/FlateDecode]',
        '/Filter /Fl',
        '/F /Fl',
        '/Filter null',
        '/Filter []',
      ),
      (body, keys, filter) => !accepted(scanPdf(pdfOf({ 8: streamOf(`${keys.join(' ')} ${filter}`, body) }))),
    ),
    { numRuns: 500 },
  );
});
