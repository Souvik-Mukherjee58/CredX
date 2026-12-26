// Reads the direct entries of one PDF stream dictionary as the lexer's tokens go by (R3-F-01). Each token is seen once;
// nothing is re-read. Values kept: a name, an array of names, an integer, 'indirect' (`n g R`) or 'other'.

/** @typedef {string[] | 'indirect' | 'other' | number} Value */
/** @typedef {{ entries: Map<string, Value>, duplicate: boolean }} Dict */
/** @typedef {'name' | 'int' | 'word' | 'other'} Kind */

export class DictReader {
  constructor() {
    /** @type {Map<string, Value>} */
    this.entries = new Map();
    this.duplicate = false;
    /** @type {string | null} the key whose value is being read */
    this.key = null;
    /** @type {(number | null)[]} integers of the current value, to recognise `n g R` (null: too long to be one) */
    this.ints = [];
    /** @type {string[] | null} the names of an array value, or null when it is not an array of names only */
    this.names = null;
  }

  /** @param {string} key @param {Value} value */
  set(key, value) {
    if (this.entries.has(key)) this.duplicate = true;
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
    return { entries: this.entries, duplicate: this.duplicate };
  }
}
