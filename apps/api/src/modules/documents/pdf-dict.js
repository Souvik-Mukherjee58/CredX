// Reads the direct entries of one PDF stream dictionary as the lexer's tokens go by (R3-F-01). Each token is seen once;
// nothing is re-read. Values kept: a name, an array of names, an integer, 'indirect' (`n g R`) or 'other'.

/** Decodes `#xx` hex escapes in a PDF name. @param {string} raw */
export function decodeName(raw) {
  return raw.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** @typedef {string[] | 'indirect' | 'other' | number} Value */
/** @typedef {{ entries: Map<string, Value>, duplicate: boolean, repeated: Set<string> }} Dict */
/** @typedef {'name' | 'int' | 'word' | 'other'} Kind */

export class DictReader {
  constructor() {
    /** @type {Map<string, Value>} */
    this.entries = new Map();
    this.duplicate = false;
    /** @type {Set<string>} keys that appear more than once */
    this.repeated = new Set();
    /** @type {string | null} the key whose value is being read */
    this.key = null;
    /** @type {(number | null)[]} integers of the current value, to recognise `n g R` (null: too long to be one) */
    this.ints = [];
    /** @type {string[] | null} the names of an array value, or null when it is not an array of names only */
    this.names = null;
  }

  /** @param {string} key @param {Value} value */
  set(key, value) {
    if (this.entries.has(key)) {
      this.duplicate = true;
      this.repeated.add(key);
    }
    this.entries.set(key, value);
    this.key = null;
    this.ints = [];
  }

  /** Pending integers that did not end in `R`: a lone integer is the value, anything else is 'other'. */
  settleInts() {
    const lone = this.ints.length === 1 && this.ints[0] !== null;
    if (this.key !== null) this.set(this.key, lone ? Number(this.ints[0]) : 'other');
  }

  /** A token at the dictionary's own level. @param {Kind} kind @param {string} text @returns {void} */
  atTop(kind, text) {
    if (this.key === null) {
      if (kind === 'name') this.key = text;
      return;
    }
    if (kind === 'int') return this.pushInt(text);
    if (kind === 'word' && text === 'R' && this.ints.length === 2) return this.set(this.key, 'indirect');
    if (this.ints.length > 0) {
      this.settleInts();
      return this.atTop(kind, text); // the integers were the value; this token starts the next entry
    }
    this.set(this.key, kind === 'name' ? [text] : 'other');
  }

  /** @param {string} text */
  pushInt(text) {
    this.ints.push(text.length > 15 ? null : Number(text));
    if (this.ints.length > 2 && this.key !== null) this.set(this.key, 'other');
  }

  /** A container opens as a value. @param {'[' | '<<'} kind */
  open(kind) {
    if (this.ints.length > 0) this.settleInts();
    if (this.key === null) return;
    if (kind === '[') this.names = [];
    else this.set(this.key, 'other');
  }

  /** A name directly inside an array value. @param {string} text */
  arrayName(text) {
    this.names?.push(text);
  }

  /** Anything other than a name inside a nested value: the value is not an array of names. */
  spoil() {
    this.names = null;
  }

  /** The array value closed. */
  closeArray() {
    if (this.key !== null) this.set(this.key, this.names ?? 'other');
    this.names = null;
  }

  /** @returns {Dict} */
  done() {
    if (this.ints.length > 0) this.settleInts();
    return { entries: this.entries, duplicate: this.duplicate, repeated: this.repeated };
  }
}

/** Keys whose repetition or indirection changes what a viewer sees as a page. */
const PAGE_KEYS = ['Type', 'Count', 'Kids', 'Parent'];

/** An indirect /Type, or a repeated page-tree key. @param {Dict} dict */
const isAmbiguousPage = (dict) =>
  dict.entries.get('Type') === 'indirect' || PAGE_KEYS.some((k) => dict.repeated.has(k));

/** A page-tree leaf with no /Type: a /Parent, no /Kids, and page content keys. @param {Dict} dict */
const isLeaf = ({ entries: e }) =>
  !e.has('Type') && e.has('Parent') && !e.has('Kids') && (e.has('Resources') || e.has('MediaBox'));

/** A trailer or cross-reference stream naming an encryption dictionary: the objects are ciphertext. @param {Dict} dict */
export const isEncrypted = (dict) => dict.entries.has('Encrypt');

/**
 * What one top-level dictionary means for the page limit: a page when a viewer would show it as one (/Type /Page, or
 * a page-tree leaf with no /Type: a /Parent, no /Kids, and page content keys); the /Count of a /Pages node; ambiguous
 * when /Type or another page-tree key is indirect or repeated.
 * @param {Dict} dict @returns {{ page: boolean, count: number, ambiguous: boolean }}
 */
export function pageFacts(dict) {
  const e = dict.entries;
  const type = e.get('Type');
  const count = e.get('Count');
  const pages = Array.isArray(type) && type.includes('Pages');
  return {
    page: (Array.isArray(type) && type.includes('Page')) || isLeaf(dict),
    count: pages && typeof count === 'number' ? count : 0,
    ambiguous: isAmbiguousPage(dict) || (pages && count === 'indirect'),
  };
}
