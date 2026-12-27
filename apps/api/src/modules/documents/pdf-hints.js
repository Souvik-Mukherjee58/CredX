// The hint stream of a PDF written for fast web view (linearized; ISO 32000-1, annex F), for the upload check. Its keys
// are offsets into its tables, so its /S is a number, which no other dictionary may have. Only the stream that /H of
// the very first object leads to is read by these rules; a /H that leads anywhere else is refused.
import { refusal } from './pdf-lexer.js';
import { isSpace } from './pdf-streams.js';

/** @typedef {import('./pdf-objects.js').Dict} Dict */

/** Where each table starts. /S (shared objects) is required; the page table stands at 0, /P. */
const OFFSETS = new Set(['P', 'S', 'T', 'O', 'A', 'E', 'V', 'I', 'C', 'L', 'R', 'B']);
const STREAM_KEYS = new Set(['Length', 'Filter', 'DecodeParms']);
/** The headers of the two tables every file has, and where each holds the width of a column in bits. */
const PAGES = { size: 36, widths: [8, 14, 20, 26, 28, 30, 32] };
const SHARED = { size: 24, widths: [16, 22] };
const MAX_WIDTH = 32;

/** @returns {never} */
const wrong = () => {
  throw refusal.ambiguous('the hint stream');
};

/** @param {Buffer} data @param {number} at @param {typeof PAGES} table */
function assertTable(data, at, { size, widths }) {
  if (at + size > data.length || widths.some((w) => data.readUInt16BE(at + w) > MAX_WIDTH)) wrong();
}

/** The numbers of a hint dictionary by key. @param {Dict} dict @returns {Map<string, number>} */
function offsetsOf({ entries }) {
  /** @type {Map<string, number>} */
  const offsets = new Map();
  for (const [key, value] of entries) {
    if (STREAM_KEYS.has(key)) continue;
    if (!OFFSETS.has(key) || value.k !== 'int') return wrong();
    offsets.set(key, value.v);
  }
  return offsets;
}

export class HintStream {
  constructor() {
    /** @type {{ start: number, end: number } | null} where /H says the hint stream is */
    this.place = null;
    this.found = false;
  }

  /** The first object of the file. @param {import('./pdf-objects.js').Value} value */
  announce(value) {
    if (value.k !== 'dict' || !value.entries.has('Linearized')) return;
    const h = value.entries.get('H');
    const [start, length] = (h?.k === 'array' && h.ints?.length === 2 && h.ints) || wrong();
    this.place = { start, end: start + length };
  }

  /** @param {number} start of an object */
  isAt(start) {
    return this.place?.start === start;
  }

  /** @param {Dict} dict @param {Buffer} data its decoded data */
  read(dict, data) {
    const offsets = offsetsOf(dict);
    const shared = offsets.get('S') ?? wrong();
    if ((offsets.get('P') ?? 0) !== 0 || shared < PAGES.size) wrong();
    for (const at of offsets.values()) if (at < 0 || at >= data.length) wrong();
    assertTable(data, 0, PAGES);
    assertTable(data, shared, SHARED);
    this.found = true;
  }

  /** The checks that need every object. @param {Buffer} buf @param {number} objectEnd just after `endobj` of the hint stream */
  verify(buf, objectEnd) {
    if (this.place && !(this.found && isSpace(buf, objectEnd, this.place.end))) wrong();
  }
}
