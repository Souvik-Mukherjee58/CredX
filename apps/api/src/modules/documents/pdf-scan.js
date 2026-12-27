// PDF scan at upload (11 Security architecture "File uploads", rule 3). Pure and linear.
// - Structure comes from one forward pass of the PDF lexer (pdf-lexer.js): it understands comments, strings, nested
//   dictionaries and arrays, reads each stream dictionary once, caps dictionary size and nesting, and refuses
//   ambiguous structure. The API runs this scan in a worker thread with a time and memory limit (pdf-scan.pool.js).
// - Active content: /JS, /JavaScript, /Launch, /RichMedia and /XFA names, and what attaches a file (/EmbeddedFile,
//   /EmbeddedFiles, /FileAttachment, and /EF before a dictionary or a reference), are refused, after decoding
//   #xx escapes in names (for example /J#61vaScript). Names are matched over the raw bytes as well as inside object
//   streams, so a name in a string or a comment is refused too (fail closed).
// - Pages: page objects (/Type /Page, not /Pages) are counted against the 200-page limit.
// - Object streams (/ObjStm) hold objects a viewer reads, so their contents are scanned too. Fail closed: an object
//   stream is accepted only when it is unfiltered or plain /FlateDecode (one direct, unabbreviated filter and no
//   /DecodeParms) and inflates within the budget; anything else is refused. A stream dictionary with an indirect
//   /Filter or /Type is refused, since its kind cannot be known without resolving references.
// - Other streams (content, fonts, images, xref) are skipped; the raw name scan covers their bytes. A viewer goes where the
//   cross-reference table points, which could be inside one, or inside a comment or a string: an object that starts
//   there is refused.
import { inflateSync } from 'node:zlib';
import { readStructure, decodeName, MAX_DICT_BYTES, MAX_DEPTH } from './pdf-lexer.js';

export { decodeName, MAX_DICT_BYTES, MAX_DEPTH };
export const MAX_PAGES = 200;
export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
export const MAX_STREAMS = 20_000;
const MAX_RAW_NAME = 36;
const ACTIVE = new Set([
  'JS',
  'JavaScript',
  'EmbeddedFile',
  'EmbeddedFiles',
  'FileAttachment',
  'Launch',
  'RichMedia',
  'XFA',
]);
/** The value of /EF: a dictionary or a reference. Two letters alone also occur by chance in compressed data. */
const FILES_VALUE = /[\0\t\n\f\r ]*(?:<<|%|\d+[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R)/y;
/**
 * An object that may be a stream: the keyword `obj`, then a dictionary (or a comment before one). Only a stream can keep
 * names from the pass over the raw bytes.
 */
const OBJECT = /(?<![^\0\t\n\f\r \d<>[\]()%{}])obj(?=[\0\t\n\f\r ]*(?:<<|%))/g;
// A name ends at PDF whitespace (which includes NUL, unlike JavaScript's \s) or a delimiter.
const NAME = /\/([^\0\t\n\f\r /<>[\]()%{}]+)/g;

/**
 * Why a PDF could not be checked. 'timed out' and 'too complex' come from the worker limits (pdf-scan.pool.js).
 * @typedef {'too large' | 'unreadable' | 'unsupported compression' | 'too many streams' | 'ambiguous' | 'encrypted' | 'timed out'
 *   | 'too complex' | null} Refusal
 */
/** @typedef {{ activeContent: string[], pages: number, refused: Refusal }} ScanResult */
/** @typedef {import('./pdf-dict.js').Dict} Dict */

/** @param {string} text @param {number} at where the value of an /EF starts */
function attachesFile(text, at) {
  FILES_VALUE.lastIndex = at;
  return FILES_VALUE.test(text);
}

/** Whether a possible stream object starts where the lexer saw none. @param {string} text @param {Set<number>} seen */
function hidesObject(text, seen) {
  for (const m of text.matchAll(OBJECT)) if (!seen.has(m.index)) return true;
  return false;
}

/** Names and page objects in one piece of PDF text. @param {string} text @param {Set<string>} active */
function scanNames(text, active) {
  let pages = 0;
  let previous = '';
  for (const m of text.matchAll(NAME)) {
    // No name the scan looks for is longer than 12 characters, and each takes at most 3 raw bytes (#xx), so a longer
    // raw name is never decoded: a 20 MB name of escapes costs a pass, not 7 million replacements.
    const name = m[1].length > MAX_RAW_NAME ? '' : decodeName(m[1]);
    if (ACTIVE.has(name) || (name === 'EF' && attachesFile(text, m.index + m[0].length))) active.add(name);
    if (name === 'Page' && previous === 'Type') pages += 1;
    previous = name;
  }
  return pages;
}

/**
 * The value of a stream dictionary key: its names (one, or the names of an array), or 'indirect' / 'other', or null
 * when the key is absent. @param {Dict | null} dict @param {string} key @returns {string[] | 'indirect' | 'other' | null}
 */
function valueOf(dict, key) {
  const v = dict?.entries.get(key);
  if (v === undefined) return null;
  return typeof v === 'number' ? 'other' : v;
}

/** Data kept in another file, and the short names some viewers take for /Filter and /DecodeParms. */
const OTHER_ENCODING = ['F', 'FFilter', 'FDecodeParms', 'DP'];

/**
 * How to treat one stream: 'skip' (it cannot define objects), 'plain' or 'flate' (an object stream to scan), or a
 * refusal. @param {Dict | null} dict @returns {'skip' | 'plain' | 'flate' | Refusal}
 */
function kindOf(dict) {
  if (dict?.duplicate) return 'ambiguous'; // a viewer may take either value of a repeated key
  const type = valueOf(dict, 'Type');
  const filter = valueOf(dict, 'Filter');
  if (type === 'indirect' || filter === 'indirect') return 'unsupported compression';
  const objStm = isObjectStream(dict, type);
  if (objStm !== true) return objStm ? objStm : 'skip';
  if (OTHER_ENCODING.some((key) => valueOf(dict, key) !== null)) return 'unsupported compression';
  return objectStreamKind(filter, valueOf(dict, 'DecodeParms'));
}

/** What an object stream starts with, after white space: the first pair of its index, or a comment before it. */
const INDEX_START = /^[\0\t\n\f\r ]*(?:%|[+-]?\d+(?:[\0\t\n\f\r ]+[+-]?\d|[\0\t\n\f\r ]*%))/;

/**
 * A colour profile (ICCBased) has /N, its number of colours, but neither /First nor /Type /ObjStm. It is told from an
 * object stream with those keys left out by its data, which does not start with an index: no viewer can read objects
 * from it. @param {Dict | null} dict @param {string} text its data
 */
const isColourProfile = (dict, text) =>
  valueOf(dict, 'Type') === null && valueOf(dict, 'First') === null && !INDEX_START.test(text);

/**
 * A viewer reads an object stream through the cross-reference stream and needs only /N and /First, so a stream with
 * either one is treated as an object stream whatever its /Type says (but see isColourProfile); an indirect /N or
 * /First cannot be checked.
 * @param {Dict | null} dict @param {ReturnType<typeof valueOf>} type @returns {boolean | 'unsupported compression'}
 */
function isObjectStream(dict, type) {
  const n = valueOf(dict, 'N');
  const first = valueOf(dict, 'First');
  if (n === 'indirect' || first === 'indirect') return 'unsupported compression';
  return (Array.isArray(type) && type.includes('ObjStm')) || n !== null || first !== null;
}

/** @param {ReturnType<typeof valueOf>} filter @param {ReturnType<typeof valueOf>} parms */
function objectStreamKind(filter, parms) {
  if (filter === null) return 'plain';
  const flate = Array.isArray(filter) && filter.length === 1 && filter[0] === 'FlateDecode';
  return flate && parms === null ? 'flate' : 'unsupported compression';
}

/**
 * Classifies the first stream dictionary in `text` (for tests and callers holding dictionary text).
 * @param {string} text @returns {'skip' | 'plain' | 'flate' | Refusal}
 */
export function classify(text) {
  const { streams, refused } = readStructure(Buffer.from(`${text}\nstream\n\nendstream`, 'latin1'), 1);
  const kind = streams[0] ? kindOf(streams[0].dict) : 'skip';
  return kind === 'skip' ? (refused ?? kind) : kind;
}

/** @param {Buffer} data @param {number} budget @returns {Buffer | 'too large' | 'unreadable'} */
function inflate(data, budget) {
  try {
    return inflateSync(data, { maxOutputLength: budget + 1 });
  } catch (err) {
    return err instanceof RangeError ? 'too large' : 'unreadable';
  }
}

/**
 * The contents of one object stream to scan: the plain data, or the data inflated within the budget; or a refusal.
 * @param {Buffer} pdf @param {import('./pdf-lexer.js').Stream} s @param {'plain' | 'flate'} kind @param {number} budget
 */
const contentsOf = (pdf, s, kind, budget) =>
  kind === 'plain' ? pdf.subarray(s.start, s.end) : inflate(pdf.subarray(s.start, s.end), budget);

/**
 * Scans one stream: an object stream's contents are name-scanned and lexed; any other stream is skipped.
 * @param {Buffer} pdf @param {import('./pdf-lexer.js').Stream} s
 * @param {{ budget: { left: number }, active: Set<string>, count: { raw: number },
 *   lex: (data: Buffer, nested: boolean) => { refused: Refusal } }} st
 * @returns {Refusal}
 */
function scanStream(pdf, s, { budget, active, count, lex }) {
  const kind = kindOf(s.dict);
  if (kind === 'skip') return null;
  if (kind !== 'flate' && kind !== 'plain') return kind;
  const data = contentsOf(pdf, s, kind, budget.left);
  if (typeof data === 'string') return data;
  const text = data.toString('latin1');
  if (kind === 'flate') {
    budget.left -= data.length;
    if (budget.left < 0) return 'too large';
    count.raw += scanNames(text, active);
  }
  if (isColourProfile(s.dict, text)) return null;
  return lex(data, true).refused;
}

/** @param {Buffer} pdf @returns {ScanResult} */
export function scanPdf(pdf) {
  /** @type {Set<string>} */
  const active = new Set();
  // Pages two ways, keeping the larger: name pairs in the raw bytes, and dictionaries read by the lexer (which sees
  // through comments, leaf pages without /Type and the page tree's /Count).
  const text = pdf.toString('latin1');
  const count = { raw: scanNames(text, active), lexed: 0, tree: 0 };
  const result = (/** @type {Refusal} */ refused) => ({
    activeContent: [...active].sort(),
    pages: Math.max(count.raw, count.lexed, count.tree),
    refused,
  });
  /** Adds one lexed piece; a refusal, or a stream or object where none can be, stops the scan. @param {Buffer} data @param {boolean} nested */
  const lex = (data, nested) => {
    const s = readStructure(data, MAX_STREAMS);
    count.lexed += s.pages;
    count.tree = Math.max(count.tree, s.maxCount);
    const hiding = nested ? s.streams.length > 0 : hidesObject(text, s.objects);
    return { streams: s.streams, refused: s.refused ?? (hiding ? 'ambiguous' : null) };
  };
  const top = lex(pdf, false);
  if (top.refused) return result(top.refused);
  const budget = { left: MAX_INFLATED_BYTES };
  for (const s of top.streams) {
    const refused = scanStream(pdf, s, { budget, active, count, lex });
    if (refused) return result(refused);
  }
  return result(null);
}
