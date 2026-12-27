// The tokens of a PDF, for the upload check (pdf-scan.js). One forward pass, each byte read once. Every byte must
// belong to a token of the format; what a viewer could read in two ways is refused.
export const MAX_DEPTH = 32;
/** PDF names stop at 127 bytes; each may be written as three (#xx). */
const MAX_NAME = 127;
const MAX_DIGITS = 15;

/**
 * Why a PDF was refused. 'timed out' and 'too complex' come from the worker limits (pdf-scan.pool.js).
 * @typedef {'malformed' | 'ambiguous' | 'incomplete' | 'not allowed' | 'encrypted' | 'too large' | 'unreadable'
 *   | 'unsupported compression' | 'too many streams' | 'timed out' | 'too complex'} Reason
 */

/** Why a file was not understood. `detail` names the thing in the file, never its content. */
export class PdfRefusal extends Error {
  /** @param {Reason} reason @param {string} [detail] */
  constructor(reason, detail = '') {
    super(reason);
    this.name = 'PdfRefusal';
    this.reason = reason;
    this.detail = detail;
  }
}

/** @param {{ reason: Reason }} why @returns {(detail?: string) => PdfRefusal} */
const refusing =
  ({ reason }) =>
  (detail) =>
    new PdfRefusal(reason, detail);

/** One maker of refusals per reason: `throw refusal.ambiguous('a key that is given twice')`. */
export const refusal = {
  malformed: refusing({ reason: 'malformed' }),
  ambiguous: refusing({ reason: 'ambiguous' }),
  incomplete: refusing({ reason: 'incomplete' }),
  notAllowed: refusing({ reason: 'not allowed' }),
  encrypted: refusing({ reason: 'encrypted' }),
  tooLarge: refusing({ reason: 'too large' }),
  unreadable: refusing({ reason: 'unreadable' }),
  unsupported: refusing({ reason: 'unsupported compression' }),
  tooManyStreams: refusing({ reason: 'too many streams' }),
};

/** @param {string} chars */
const table = (chars) => {
  const t = new Uint8Array(256);
  for (const c of chars) t[c.charCodeAt(0)] = 1;
  return t;
};
export const WS = table('\u0000\t\n\f\r ');
const DELIM = table('()<>[]{}/%');
const HEX = table('0123456789abcdefABCDEF');
const INT = /^[+-]?\d+$/;
const REAL = /^[+-]?(?:\d+\.\d*|\.\d+)$/;
const ESCAPE = /#([0-9A-Fa-f]{2})/g;

/** Decodes the #xx escapes of a name. @param {string} raw */
export const decodeName = (raw) =>
  raw.replace(ESCAPE, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16)));

/**
 * One token's value. A string keeps only where it stands.
 * @typedef {{ k: 'int' | 'real', v: number } | { k: 'name', v: string } | { k: 'string', start: number, end: number }
 *   | { k: 'word', v: string }} Atom
 */
/** @typedef {{ k: 'ref', v: number }} Ref */
/**
 * `names`, `ints`, `refs`: the items, when all are of that kind and the caller needs them.
 * @typedef {{ k: 'array', names: string[] | null, ints: number[] | null, refs: number[] | null }} ArrayValue
 */
/**
 * `problem`: the first name that is not allowed, which only a dictionary of free names may hold; `targets`: what the values
 * refer to, when every one is a reference or an empty dictionary.
 * @typedef {{ k: 'dict', entries: Map<string, Value>, problem: string | null, targets: number[] | null }} Dict
 */
/** @typedef {Atom | Ref | ArrayValue | Dict} Value */

export class Lexer {
  /** @param {Buffer} buf @param {number} [start] */
  constructor(buf, start = 0) {
    this.buf = buf;
    this.i = start;
  }

  atEnd() {
    return this.i >= this.buf.length;
  }

  /** Skips white space. */
  space() {
    const { buf } = this;
    while (WS[buf[this.i]] && this.i < buf.length) this.i += 1;
  }

  /** Skips white space and comments: between objects and inside them, never between the parts of one token group. */
  spaceAndComments() {
    const { buf } = this;
    for (;;) {
      this.space();
      if (buf[this.i] !== 0x25) return;
      while (this.i < buf.length && buf[this.i] !== 10 && buf[this.i] !== 13) this.i += 1;
    }
  }

  /** The characters up to the next white space or delimiter. */
  regular() {
    const { buf } = this;
    const start = this.i;
    while (this.i < buf.length && !WS[buf[this.i]] && !DELIM[buf[this.i]]) this.i += 1;
    return start;
  }

  /** @returns {{ k: 'name', v: string }} */
  name() {
    this.i += 1;
    const start = this.regular();
    if (this.i - start > MAX_NAME * 3) throw refusal.malformed('a name that is too long');
    const raw = this.buf.toString('latin1', start, this.i);
    if (!raw.includes('#')) return { k: 'name', v: raw };
    if (raw.replace(ESCAPE, '').includes('#')) throw refusal.malformed('a name escape');
    return { k: 'name', v: decodeName(raw) };
  }

  /** A number or keyword. @returns {Atom} */
  word() {
    const start = this.regular();
    if (this.i === start || this.i - start > MAX_NAME) throw refusal.malformed('unexpected bytes');
    const text = this.buf.toString('latin1', start, this.i);
    if (INT.test(text)) {
      if (text.length > MAX_DIGITS) throw refusal.malformed('a number that is too long');
      return { k: 'int', v: Number(text) };
    }
    return REAL.test(text) ? { k: 'real', v: Number(text) } : { k: 'word', v: text };
  }

  /** Reads exactly this keyword. @param {string} expected */
  keyword(expected) {
    this.space();
    const start = this.i;
    const { buf } = this;
    this.regular();
    if (buf.toString('latin1', start, Math.min(this.i, start + 16)) !== expected)
      throw refusal.malformed(`${expected} is missing`);
    return start;
  }

  /** @returns {number} */
  int() {
    this.space();
    const word = this.word();
    if (word.k !== 'int' || word.v < 0) throw refusal.malformed('a number is missing');
    return word.v;
  }

  /** `( … )` with balanced parentheses and escapes. @returns {Atom} */
  literal() {
    const { buf } = this;
    const start = this.i;
    let depth = 1;
    this.i += 1;
    while (this.i < buf.length && depth > 0) {
      const b = buf[this.i];
      if (b === 0x5c) this.i += 1;
      else if (b === 0x28) depth += 1;
      else if (b === 0x29) depth -= 1;
      this.i += 1;
    }
    if (depth > 0 || this.i > buf.length) throw refusal.malformed('a string that does not end');
    return { k: 'string', start, end: this.i };
  }

  /** `< … >`. @returns {Atom} */
  hex() {
    const { buf } = this;
    const start = this.i;
    this.i += 1;
    while (HEX[buf[this.i]] || WS[buf[this.i]]) this.i += 1;
    if (buf[this.i] !== 0x3e) throw refusal.malformed('a hexadecimal string');
    this.i += 1;
    return { k: 'string', start, end: this.i };
  }
}

/** @type {Record<string, string>} */
const ESCAPED = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

/** The bytes of a string token, one character each. @param {Buffer} buf @param {{ start: number, end: number }} s */
export function stringValue(buf, { start, end }) {
  const raw = buf.toString('latin1', start + 1, end - 1);
  if (buf[start] === 0x3c) {
    const digits = raw.replace(/[^0-9A-Fa-f]/g, '');
    return Buffer.from(digits.length % 2 ? `${digits}0` : digits, 'hex').toString('latin1');
  }
  return raw.replace(/\\(?:([0-7]{1,3})|(\r\n|[\s\S]))/g, (_m, octal, ch) => {
    if (octal) return String.fromCharCode(Number.parseInt(octal, 8) & 0xff);
    if (ch === '\n' || ch === '\r' || ch === '\r\n') return '';
    return ESCAPED[ch] ?? ch;
  });
}
