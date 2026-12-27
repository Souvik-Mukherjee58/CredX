// The objects of a PDF for the upload check: numbers, names, strings, arrays, dictionaries and references, nothing
// else. Each dictionary is held against the allow-list (pdf-allowed.js) as it closes; nothing is kept but what the
// checks across objects need.
import { Lexer, refusal, MAX_DEPTH } from './pdf-lexer.js';
import { LABELS, STATES, disallowed } from './pdf-allowed.js';

/** @typedef {import('./pdf-lexer.js').Dict} Dict */
/** @typedef {import('./pdf-lexer.js').Value} Value */
/** @typedef {import('./pdf-lexer.js').ArrayValue} ArrayValue */
/** Where a value stands: under which key, and whether directly. @typedef {{ key: string | null, direct: boolean }} Place */
/**
 * What is told while reading: a reference and its place, and a dictionary inside another value and its place.
 * @typedef {{ onRef: (num: number, place: Place) => void, onDirect: (dict: Dict, place: Place) => void }} Listener
 */

const CONSTANTS = new Set(['true', 'false', 'null']);
/** Arrays whose items the checks need. */
const LISTED = new Set(['Filter', 'W', 'Index', 'Kids', 'H', 'Procsets']);
/** @type {Place} */
const NOWHERE = { key: null, direct: true };

/** Collects the items of an array while they are all of one kind. */
class Items {
  /** @param {boolean} kept */
  constructor(kept) {
    /** @type {string[] | null} */
    this.names = kept ? [] : null;
    /** @type {number[] | null} */
    this.ints = kept ? [] : null;
    /** @type {number[] | null} */
    this.refs = kept ? [] : null;
  }

  /** @param {Value} value */
  add(value) {
    if (value.k === 'name') this.names?.push(value.v);
    else this.names = null;
    if (value.k === 'int') this.ints?.push(value.v);
    else this.ints = null;
    if (value.k === 'ref') this.refs?.push(value.v);
    else this.refs = null;
  }
}

export class ObjectReader extends Lexer {
  /** @param {Buffer} buf @param {Listener} listener @param {number} [start] */
  constructor(buf, listener, start = 0) {
    super(buf, start);
    this.listener = listener;
    this.depth = 0;
  }

  /** The next value. @param {Place} [place] @returns {Value} */
  value(place = NOWHERE) {
    this.spaceAndComments();
    const { buf } = this;
    switch (buf[this.i]) {
      case 0x2f:
        return this.name();
      case 0x28:
        return this.literal();
      case 0x5b:
        return this.array(place);
      case 0x3c:
        return buf[this.i + 1] === 0x3c ? this.dictionary(place) : this.hex();
      default:
        return this.number(place);
    }
  }

  /** A number, a constant, or the three tokens of a reference. @param {Place} place @returns {Value} */
  number(place) {
    const first = this.word();
    if (first.k === 'word' && !CONSTANTS.has(first.v)) throw refusal.malformed('an unknown keyword');
    if (first.k !== 'int' || first.v < 0) return first;
    const after = this.i;
    if (this.isReference()) {
      this.listener.onRef(first.v, place);
      return { k: 'ref', v: first.v };
    }
    this.i = after;
    return first;
  }

  /** Whether ` g R` follows an integer. Looks at most one short token ahead, so an array of numbers stays linear. */
  isReference() {
    const { buf } = this;
    this.space();
    const start = this.i;
    while (buf[this.i] >= 0x30 && buf[this.i] <= 0x39 && this.i - start < 6) this.i += 1;
    if (this.i === start) return false;
    const digitsEnd = this.i;
    this.space();
    if (this.i === digitsEnd || buf[this.i] !== 0x52) return false;
    const r = this.regular();
    return this.i === r + 1;
  }

  deeper() {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) throw refusal.ambiguous('nesting that is too deep');
  }

  /** @param {Place} place @returns {ArrayValue} */
  array(place) {
    this.deeper();
    this.i += 1;
    const items = new Items(place.direct && place.key !== null && LISTED.has(place.key));
    const inside = { key: place.key, direct: false };
    for (;;) {
      this.spaceAndComments();
      if (this.buf[this.i] === 0x5d) break;
      items.add(this.value(inside));
    }
    this.i += 1;
    this.depth -= 1;
    return { k: 'array', names: items.names, ints: items.ints, refs: items.refs };
  }

  /** @param {Place} place @returns {Dict} */
  dictionary(place) {
    this.deeper();
    this.i += 2;
    const free = place.direct && place.key !== null && LABELS.has(place.key);
    /** @type {Dict} */
    const dict = { k: 'dict', entries: new Map(), problem: null, targets: [] };
    for (;;) {
      this.spaceAndComments();
      if (this.buf[this.i] !== 0x2f) break;
      this.entry(dict, free);
    }
    if (this.buf[this.i] !== 0x3e || this.buf[this.i + 1] !== 0x3e) throw refusal.malformed('a dictionary');
    this.i += 2;
    this.depth -= 1;
    if (free) dict.problem = null;
    if (place !== NOWHERE) this.listener.onDirect(dict, place);
    return dict;
  }

  /** One key and its value. In a dictionary of free names the key means nothing. @param {Dict} dict @param {boolean} free */
  entry(dict, free) {
    const key = this.name().v;
    if (key === 'Encrypt') throw refusal.encrypted();
    if (dict.entries.has(key)) throw refusal.ambiguous('a key that is given twice');
    const value = this.value({ key: free ? null : key, direct: true });
    dict.entries.set(key, value);
    if (value.k === 'ref') dict.targets?.push(value.v);
    else if (!isEmpty(value)) dict.targets = null;
    if (!free) dict.problem ??= disallowed(key, value, this.buf);
  }
}

/** A form may give a state without a drawing as `<< >>`. @param {Value} value */
const isEmpty = (value) => value.k === 'dict' && value.entries.size === 0;

/** Whether every key of this dictionary may be any name because of where it stands. @param {Place} place */
export const isStates = (place) => place.direct && place.key !== null && STATES.has(place.key);
