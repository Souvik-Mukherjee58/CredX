// The cross-reference data of a PDF for the upload check: every entry must lead to the object it names, at a place the
// check has read. A viewer that follows the table then sees the same objects, and nothing else.
import { refusal, WS } from './pdf-lexer.js';

const MISMATCH = 'the cross-reference table';
/** @returns {never} */
const mismatch = () => {
  throw refusal.ambiguous(MISMATCH);
};

/** White space a table may point to before an object: the end of the line above. */
const MAX_LEAD = 4;

/** Where a viewer lands: the first byte at or after `at` that is not white space. @param {Buffer} buf @param {number} at */
function landing(buf, at) {
  let i = at;
  while (i < at + MAX_LEAD && WS[buf[i]]) i += 1;
  return i;
}

/** The widths of the columns and the numbers of the objects. @param {import('./pdf-objects.js').Dict} dict */
function shapeOf({ entries }) {
  const widths = listOf(entries.get('W'));
  const size = entries.get('Size');
  if (widths?.length !== 3 || widths.some((n) => n < 0 || n > 6) || size?.k !== 'int') return mismatch();
  const ranges = entries.has('Index') ? listOf(entries.get('Index')) : [0, size.v];
  if (!ranges || ranges.length % 2 !== 0) return mismatch();
  return { widths, ranges };
}

/** @param {import('./pdf-objects.js').Value | undefined} value */
const listOf = (value) => (value?.k === 'array' ? value.ints : null);

export class XrefEntries {
  constructor() {
    /** @type {{ num: number, at: number }[]} objects standing on their own */
    this.plain = [];
    /** @type {{ num: number, stream: number, index: number }[]} objects in an object stream */
    this.packed = [];
    /** @type {Set<number>} where a section starts */
    this.sections = new Set();
    /** @type {number[]} what startxref, /Prev and /XRefStm point to */
    this.links = [];
  }

  /** The entries after the keyword `xref`, up to `trailer`. @param {import('./pdf-lexer.js').Lexer} lexer */
  readTable(lexer) {
    for (;;) {
      lexer.space();
      const b = lexer.buf[lexer.i];
      if (!(b >= 0x30 && b <= 0x39)) return;
      const first = lexer.int();
      const count = lexer.int();
      for (let n = 0; n < count; n += 1) this.tableEntry(lexer, first + n);
    }
  }

  /** @param {import('./pdf-lexer.js').Lexer} lexer @param {number} num */
  tableEntry(lexer, num) {
    const at = lexer.int();
    lexer.int();
    lexer.space();
    const kind = lexer.word();
    if (kind.k !== 'word' || (kind.v !== 'n' && kind.v !== 'f')) mismatch();
    if (kind.v === 'n') this.plain.push({ num, at });
  }

  /** The rows of a cross-reference stream. @param {Buffer} data @param {import('./pdf-objects.js').Dict} dict */
  readStream(data, dict) {
    const { widths, ranges } = shapeOf(dict);
    let row = 0;
    for (let r = 0; r < ranges.length; r += 2)
      for (let n = 0; n < ranges[r + 1]; n += 1, row += 1) this.row(data, row, widths, ranges[r] + n);
    // Nothing may follow the last row but the end of a line.
    if (data.length - row * (widths[0] + widths[1] + widths[2]) > 2) mismatch();
  }

  /** @param {Buffer} data @param {number} row @param {number[]} w @param {number} num */
  row(data, row, w, num) {
    let at = row * (w[0] + w[1] + w[2]);
    if (w[0] + w[1] === 0 || at + w[0] + w[1] + w[2] > data.length) mismatch();
    const [type, a, b] = w.map((size) => {
      const v = size === 0 ? null : data.readUIntBE(at, size);
      at += size;
      return v;
    });
    if (type === null || type === 1) this.plain.push({ num, at: a ?? 0 });
    else if (type === 2) this.packed.push({ num, stream: a ?? 0, index: b ?? 0 });
    else if (type !== 0) mismatch();
  }

  /**
   * @param {Buffer} buf @param {{ starts: Map<number, number>, packs: Map<number, number[]> }} read what the check has
   *   read: the object number at each place, and the object numbers in each object stream
   */
  verify(buf, { starts, packs }) {
    for (const { num, at } of this.plain) if (starts.get(landing(buf, at)) !== num) mismatch();
    for (const { num, stream, index } of this.packed) if (packs.get(stream)?.[index] !== num) mismatch();
    // The first part of a file made for the web says 0: its table is found at the start.
    for (const at of this.links) if (at !== 0 && !this.sections.has(landing(buf, at))) mismatch();
  }
}
