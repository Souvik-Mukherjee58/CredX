// PDF structure reader for the upload scan. One forward pass over the bytes, each byte read once (stream data
// is skipped with a native search), so the work is linear in the input. It knows the token syntax that can hide
// structure: comments, literal strings with nested parentheses and escapes, hex strings, names with #xx escapes,
// nested dictionaries and arrays. It refuses ('ambiguous') what a viewer could read differently: an unterminated
// string, dictionary, array or stream, a stray or mismatched closing delimiter, a non-hex byte in a hex string, nesting
// past MAX_DEPTH, a dictionary over MAX_DICT_BYTES, and a direct /Length that disagrees with the first `endstream`.
import { DictReader, pageFacts, isEncrypted, decodeName } from './pdf-dict.js';
export { decodeName };
export const MAX_DICT_BYTES = 128 * 1024;
export const MAX_DEPTH = 32;
/** Atoms longer than this are never keys, filters or lengths we act on (PDF names stop at 127 bytes). */
const MAX_ATOM = 127;

/** @param {string} chars */
const table = (chars) => {
  const t = new Uint8Array(256);
  for (const c of chars) t[c.charCodeAt(0)] = 1;
  return t;
};
const WS = table('\u0000\t\n\f\r ');
const DELIM = table('()<>[]{}/%');
const HEX = table('0123456789abcdefABCDEF');
const ENDSTREAM = Buffer.from('endstream', 'latin1');
const INT = /^[+-]?\d+$/;

/** @typedef {import('./pdf-dict.js').Dict} Dict */
/** @typedef {{ dict: Dict | null, start: number, end: number }} Stream */
/**
 * `objects`: where the `obj` keyword stands outside every string, comment and stream. `maxCount`: the largest /Count.
 * @typedef {{ streams: Stream[], objects: Set<number>, pages: number, maxCount: number,
 *   refused: 'ambiguous' | 'too many streams' | 'encrypted' | null }} Structure
 */
class Lexer {
  /** @param {Buffer} buf @param {number} maxStreams */
  constructor(buf, maxStreams) {
    this.buf = buf;
    this.i = 0;
    this.maxStreams = maxStreams;
    /** @type {('[' | '<<')[]} */
    this.stack = [];
    /** @type {DictReader | null} the entries of the open top-level dictionary */
    this.reader = null;
    this.dictStart = -1;
    /** @type {Dict | null} the top-level dictionary that closed just before the current token */
    this.lastDict = null;
    /** @type {Stream[]} */
    this.streams = [];
    /** @type {Set<number>} */
    this.objects = new Set();
    /** @type {Structure['refused']} */
    this.refused = null;
    this.pages = 0;
    this.maxCount = 0;
    /** An indirect or repeated page-tree key; refused at the end, after streams are classified. */
    this.pageAmbiguous = false;
    /** An /Encrypt key: the scan would read ciphertext, so the file is refused. */
    this.encrypted = false;
  }

  /** A top-level dictionary closed: its page facts (pageFacts in pdf-dict.js). @param {Dict} dict */
  notePage(dict) {
    if (isEncrypted(dict)) this.encrypted = true;
    const facts = pageFacts(dict);
    if (facts.ambiguous) this.pageAmbiguous = true;
    if (facts.page) this.pages += 1;
    this.maxCount = Math.max(this.maxCount, facts.count);
  }

  /** @returns {Structure} */
  run() {
    const { buf } = this;
    while (this.i < buf.length && this.refused === null) {
      if (WS[buf[this.i]]) {
        this.i += 1;
        continue;
      }
      const before = this.lastDict;
      this.lastDict = null;
      HANDLERS[buf[this.i]](this, before);
      if (this.stack[0] === '<<' && this.i - this.dictStart > MAX_DICT_BYTES) this.refuse();
    }
    if (this.refused === null) this.refused = this.endRefusal();
    const { streams, objects, pages, maxCount, refused } = this;
    return { streams, objects, pages, maxCount, refused };
  }

  /** What the whole file is refused for once read: encryption, an open container, or ambiguous page structure. */
  endRefusal() {
    if (this.encrypted) return 'encrypted';
    return this.stack.length > 0 || this.pageAmbiguous ? 'ambiguous' : null;
  }

  refuse() {
    this.refused = 'ambiguous';
  }

  /** A string or other non-name value at the current depth. */
  value() {
    if (this.stack.length === 1) this.reader?.atTop('other', '');
    else this.reader?.spoil();
  }

  /** @param {Dict | null} before */
  comment(before) {
    const { buf } = this;
    while (this.i < buf.length && buf[this.i] !== 10 && buf[this.i] !== 13) this.i += 1;
    this.lastDict = before; // a comment between `>>` and `stream` changes nothing
  }

  literal() {
    const { buf } = this;
    let depth = 1;
    this.i += 1;
    while (this.i < buf.length && depth > 0) {
      const b = buf[this.i];
      if (b === 0x5c /* \ escapes the next byte */) this.i += 1;
      else if (b === 0x28) depth += 1;
      else if (b === 0x29) depth -= 1;
      this.i += 1;
    }
    if (depth > 0) this.refuse();
    else this.value();
  }

  angle() {
    if (this.buf[this.i + 1] === 0x3c) this.open('<<', 2);
    else this.hex();
  }

  hex() {
    const { buf } = this;
    this.i += 1;
    while (this.i < buf.length && (HEX[buf[this.i]] || WS[buf[this.i]])) this.i += 1;
    if (buf[this.i] !== 0x3e) return this.refuse();
    this.i += 1;
    this.value();
  }

  /** @param {'[' | '<<'} kind @param {number} width */
  open(kind, width) {
    if (this.stack.length >= MAX_DEPTH) return this.refuse();
    if (this.stack.length === 0 && kind === '<<') {
      this.reader = new DictReader();
      this.dictStart = this.i;
    } else if (this.stack.length === 1) this.reader?.open(kind);
    else this.reader?.spoil();
    this.stack.push(kind);
    this.i += width;
  }

  closeAngle() {
    if (this.buf[this.i + 1] !== 0x3e || this.stack.pop() !== '<<') return this.refuse();
    this.i += 2;
    if (this.stack.length > 0) return;
    if (this.i - this.dictStart > MAX_DICT_BYTES) return this.refuse();
    this.lastDict = this.reader ? this.reader.done() : null;
    this.reader = null;
    if (this.lastDict) this.notePage(this.lastDict);
  }

  closeArray() {
    if (this.stack.pop() !== '[') return this.refuse();
    if (this.stack.length === 1) this.reader?.closeArray();
    this.i += 1;
  }

  /** A name, number or keyword. @param {Dict | null} before */
  atom(before) {
    const { buf } = this;
    const start = this.i;
    const isName = buf[start] === 0x2f;
    if (isName) this.i += 1;
    while (this.i < buf.length && !WS[buf[this.i]] && !DELIM[buf[this.i]]) this.i += 1;
    if (isName) this.name(start, this.i - start);
    else this.word(start, before);
  }

  /** A number or keyword. @param {number} start @param {Dict | null} before */
  word(start, before) {
    const { stack, reader } = this;
    const text = this.i - start <= MAX_ATOM ? this.buf.toString('latin1', start, this.i) : '';
    if (stack.length === 0 && text === 'stream') this.stream(before);
    else if (stack.length === 0 && text === 'obj') this.objects.add(start);
    else if (stack.length > 1) reader?.spoil();
    else reader?.atTop(INT.test(text) ? 'int' : 'word', text);
  }

  /** @param {number} start @param {number} len */
  name(start, len) {
    const { reader, stack } = this;
    if (!reader) return;
    const depth = stack.length;
    if (depth > 2 || (depth === 2 && stack[1] !== '[')) return reader.spoil();
    const text = len <= MAX_ATOM ? decodeName(this.buf.toString('latin1', start + 1, this.i)) : '\u0000long';
    if (depth === 1) reader.atTop('name', text);
    else reader.arrayName(text);
  }

  /** The `stream` keyword: its data runs to the first `endstream`, checked against a direct /Length. @param {Dict | null} dict */
  stream(dict) {
    const { buf } = this;
    let start = this.i;
    if (buf[start] === 13 && buf[start + 1] === 10) start += 2;
    else if (buf[start] === 10 || buf[start] === 13) start += 1;
    const end = buf.indexOf(ENDSTREAM, start);
    if (end === -1 || disagrees(buf, start, end, dict)) return this.refuse();
    this.streams.push({ dict, start, end });
    if (this.streams.length > this.maxStreams) this.refused = 'too many streams';
    this.i = end + ENDSTREAM.length;
  }
}

/**
 * True when a direct /Length ends the data at an `endstream` after the first one: a viewer reading by length and this
 * scan reading to the first `endstream` would disagree about where the data ends.
 * @param {Buffer} buf @param {number} start @param {number} first @param {Dict | null} dict
 */
function disagrees(buf, start, first, dict) {
  const length = dict?.entries.get('Length');
  if (typeof length !== 'number' || start + length <= first) return false;
  let at = start + length;
  while (at < buf.length && WS[buf[at]]) at += 1;
  return buf.subarray(at, at + ENDSTREAM.length).equals(ENDSTREAM);
}

/** @type {((lexer: Lexer, before: Dict | null) => void)[]} the handler for each first byte of a token */
const HANDLERS = Array.from(
  { length: 256 },
  () => (/** @type {Lexer} */ l, /** @type {Dict | null} */ b) => l.atom(b),
);
HANDLERS[0x25] = (l, b) => l.comment(b); // %
HANDLERS[0x28] = (l) => l.literal(); // (
HANDLERS[0x3c] = (l) => l.angle(); // <
HANDLERS[0x3e] = (l) => l.closeAngle(); // >
HANDLERS[0x5b] = (l) => l.open('[', 1); // [
HANDLERS[0x5d] = (l) => l.closeArray(); // ]
HANDLERS[0x29] = (l) => l.refuse(); // a stray )
HANDLERS[0x7b] = (l) => {
  l.i += 1; // PostScript calculator braces carry no structure
};
HANDLERS[0x7d] = HANDLERS[0x7b];

/**
 * The streams of a PDF with their dictionaries, or a refusal. `maxStreams` caps the count.
 * @param {Buffer} buf @param {number} maxStreams @returns {Structure}
 */
export function readStructure(buf, maxStreams) {
  return new Lexer(buf, maxStreams).run();
}
