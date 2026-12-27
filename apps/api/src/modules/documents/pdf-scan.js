// PDF check at upload (11 Security architecture, "PDF check"): a file is accepted only when all of it is understood.
// - Every byte belongs to an object, a cross-reference section or white space and comments between them. An object that
//   a viewer could find anywhere else (in a string, a comment or the data of a stream) is refused.
// - Objects are numbers, names, strings, arrays, dictionaries and references. Every dictionary key, and the values that
//   decide what a dictionary does, are held against one list of what is allowed (pdf-allowed.js).
// - Object streams and cross-reference streams are decoded and read the same way (pdf-streams.js, pdf-xref.js). The
//   data of other streams (page content, fonts, images) is not read: it cannot hold objects.
// - Each entry of the cross-reference table must lead to the object it names.
// One forward pass over the bytes and one over each object stream, so the time is linear in the size. The API runs it in
// a worker thread with a time and a memory limit (pdf-scan.pool.js).
import { PdfRefusal, refusal } from './pdf-lexer.js';
import { ObjectReader } from './pdf-objects.js';
import { isActive } from './pdf-allowed.js';
import { decode, isSpace, kindOf, lengthsOf, streamBounds, MAX_INFLATED_BYTES } from './pdf-streams.js';
import { assertProfile, readIndex, INDEX } from './pdf-contents.js';
import { XrefEntries } from './pdf-xref.js';
import { Uses } from './pdf-uses.js';
import { PageTree } from './pdf-pages.js';
import { HintStream } from './pdf-hints.js';

export { decodeName, MAX_DEPTH } from './pdf-lexer.js';
export { MAX_INFLATED_BYTES };
export const MAX_PAGES = 200;
export const MAX_STREAMS = 20_000;

/** @typedef {import('./pdf-lexer.js').Reason} Reason */
/** @typedef {{ activeContent: string[], pages: number, refused: Reason | null, detail: string }} ScanResult */
/** @typedef {import('./pdf-objects.js').Dict} Dict */

/** An object or a trailer as a viewer that repairs a file looks for them: the keyword, then what it could hold. */
const STRUCTURE = /(?<![^\0\t\n\f\r \d<>[\]()%{}])(?:obj|trailer)(?=[\0\t\n\f\r ]*(?:<<|\[|%))/g;
const PRINTABLE = /^[\w.:-]{1,40}$/;

class Document {
  /** @param {Buffer} buf */
  constructor(buf) {
    this.buf = buf;
    this.uses = new Uses();
    this.reader = new ObjectReader(buf, this.uses);
    this.budget = { left: MAX_INFLATED_BYTES };
    this.xref = new XrefEntries();
    this.pages = new PageTree();
    this.streamCount = 0;
    this.objectStart = 0;
    this.hint = new HintStream();
    this.hintEnd = 0;
    /** @type {Map<number, number>} where each object starts */
    this.starts = new Map();
    /** @type {Map<number, number[]>} the objects in each object stream */
    this.packs = new Map();
    /** @type {Set<number>} where the keywords `obj` and `trailer` stand as structure */
    this.keywords = new Set();
    /** @type {Map<number, Set<number>>} the value of each object that is an integer */
    this.ints = new Map();
    /** @type {{ start: number, next: number, num: number, once: boolean }[]} streams whose length is another object */
    this.owed = [];
  }

  read() {
    const { buf, reader } = this;
    if (buf.toString('latin1', 0, 5) !== '%PDF-') throw refusal.malformed('the start of the file');
    for (;;) {
      reader.spaceAndComments();
      if (reader.atEnd()) break;
      const b = buf[reader.i];
      if (b >= 0x30 && b <= 0x39) this.object();
      else this.section();
    }
  }

  /** `n g obj … endobj` */
  object() {
    const { buf, reader } = this;
    this.objectStart = reader.i;
    const num = reader.int();
    reader.int();
    this.keywords.add(reader.keyword('obj'));
    this.starts.set(this.objectStart, num);
    const value = reader.value();
    if (this.starts.size === 1) this.hint.announce(value);
    reader.space();
    if (value.k === 'dict' && buf[reader.i] === 0x73) this.stream(num, value);
    else this.plain(num, value);
    reader.keyword('endobj');
    if (this.hint.isAt(this.objectStart)) this.hintEnd = reader.i;
  }

  /** An object that is not a stream. @param {number} num @param {import('./pdf-objects.js').Value} value */
  plain(num, value) {
    if (value.k === 'ref') throw refusal.ambiguous('an object that is only a reference');
    this.uses.onObject(num, value);
    if (value.k === 'int') this.ints.set(num, (this.ints.get(num) ?? new Set()).add(value.v));
    if (value.k === 'dict') this.pages.note(num, value);
  }

  /** @param {number} num @param {Dict} dict */
  stream(num, dict) {
    const { buf, reader } = this;
    reader.keyword('stream');
    const isHint = this.hint.isAt(this.objectStart);
    if (!isHint) this.uses.onFixed(dict);
    this.streamCount += 1;
    if (this.streamCount > MAX_STREAMS) throw refusal.tooManyStreams();
    const kind = isHint ? 'hint' : kindOf(dict);
    const { start, end, next, owedLength } = streamBounds(buf, reader.i, dict);
    // Contents that are read must have one length only, whatever version of the object that gives it is used.
    if (owedLength !== null) this.owed.push({ start, next, num: owedLength, once: kind !== 'data' });
    if (kind !== 'data') this.structure(num, kind, { dict, start, end });
    reader.i = next;
    reader.keyword('endstream');
  }

  /** @param {number} num @param {'objects' | 'xref' | 'profile' | 'hint'} kind @param {import('./pdf-streams.js').Stream} s */
  structure(num, kind, s) {
    const data = decode(this.buf, s, this.budget);
    if (kind === 'profile') assertProfile(data);
    else if (kind === 'hint') this.hints(s.dict, data);
    else if (kind === 'objects') this.packed(num, s.dict, data);
    else {
      this.xref.sections.add(this.objectStart);
      this.xref.readStream(data, s.dict);
      this.trailer(s.dict);
    }
  }

  /** The tables of a file written for fast web view; no object may follow them. @param {Dict} dict @param {Buffer} data */
  hints(dict, data) {
    this.hint.read(dict, data);
    if (data.toString('latin1').search(STRUCTURE) !== -1)
      throw refusal.ambiguous('an object in an unexpected place');
  }

  /** The objects of an object stream: its index, then each object exactly where the index says. @param {number} num @param {Dict} dict @param {Buffer} data */
  packed(num, dict, data) {
    const reader = new ObjectReader(data, this.uses);
    const { nums, offsets } = readIndex(reader, dict);
    nums.forEach((inner, i) => {
      if (!isSpace(data, reader.i, offsets[i])) throw refusal.ambiguous(INDEX);
      reader.i = offsets[i];
      this.plain(inner, reader.value());
    });
    if (!isSpace(data, reader.i, data.length)) throw refusal.ambiguous('an object stream');
    if (this.packs.has(num)) throw refusal.ambiguous('an object stream that is given twice');
    this.packs.set(num, nums);
  }

  /** A cross-reference table with its trailer, or `startxref`. */
  section() {
    const { reader } = this;
    const at = reader.i;
    const word = reader.word();
    if (word.k === 'word' && word.v === 'startxref') this.xref.links.push(reader.int());
    else if (word.k === 'word' && word.v === 'xref') {
      this.xref.sections.add(at);
      this.xref.readTable(reader);
      this.keywords.add(reader.keyword('trailer'));
      const dict = reader.value();
      if (dict.k !== 'dict') throw refusal.malformed('the trailer');
      this.uses.onFixed(dict);
      this.trailer(dict);
    } else throw refusal.malformed('unexpected bytes');
  }

  /** @param {Dict} dict a trailer, or the dictionary of a cross-reference stream */
  trailer({ entries }) {
    for (const key of ['Prev', 'XRefStm']) {
      const at = entries.get(key);
      if (at?.k === 'int') this.xref.links.push(at.v);
      else if (at) throw refusal.ambiguous('the trailer');
    }
    const root = entries.get('Root');
    if (root === undefined) return;
    if (root.k !== 'ref') throw refusal.ambiguous('the trailer');
    this.pages.roots.add(root.v);
  }

  /** @param {Document['owed'][number]} owed */
  assertLength({ start, next, num, once }) {
    const given = this.ints.get(num);
    const right = lengthsOf(this.buf, start, next).some((length) => given?.has(length));
    if (!right || (once && given?.size !== 1))
      throw refusal.ambiguous('a stream that is not as long as it says');
  }

  /** The checks that need every object. */
  finish() {
    const { buf } = this;
    this.xref.verify(buf, this);
    this.pages.verify();
    this.hint.verify(buf, this.hintEnd);
    for (const m of buf.toString('latin1').matchAll(STRUCTURE))
      if (!this.keywords.has(m.index)) throw refusal.ambiguous('an object in an unexpected place');
    for (const owed of this.owed) this.assertLength(owed);
    this.uses.verify();
  }
}

/** @param {Document} doc @returns {{ refused: Reason | null, detail: string }} */
function outcome(doc) {
  try {
    doc.read();
    doc.finish();
    return { refused: null, detail: '' };
  } catch (err) {
    if (err instanceof PdfRefusal) return { refused: err.reason, detail: err.detail };
    throw err;
  }
}

/** @param {Buffer} pdf @returns {ScanResult} */
export function scanPdf(pdf) {
  const doc = new Document(pdf);
  const { refused, detail } = outcome(doc);
  const names = [...doc.uses.names].sort();
  const activeContent = names.filter(isActive);
  const others = names
    .filter((n) => !isActive(n))
    .map((n) => (PRINTABLE.test(n) ? `/${n}` : 'an unusual name'));
  const pages = doc.pages.count();
  if ((refused && refused !== 'not allowed') || others.length === 0)
    return { activeContent, pages, refused, detail };
  return { activeContent, pages, refused: 'not allowed', detail: [...new Set(others)].join(', ') };
}
