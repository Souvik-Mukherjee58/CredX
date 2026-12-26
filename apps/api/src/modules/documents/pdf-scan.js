// PDF scan at upload (11 Security architecture "File uploads", rule 3; quality run 2.8; R3-F-01). Pure and linear.
// - Structure comes from one forward pass of the PDF lexer (pdf-lexer.js): it understands comments, strings, nested
//   dictionaries and arrays, reads each stream dictionary once, caps dictionary size and nesting, and refuses
//   ambiguous structure. The API runs this scan in a worker thread with a time and memory limit (pdf-scan.pool.js).
// - Active content: /JS, /JavaScript, /EmbeddedFile, /Launch, /RichMedia and /XFA names are refused, after decoding
//   #xx escapes in names (for example /J#61vaScript). Names are matched over the raw bytes as well as inside object
//   streams, so a name in a string or a comment is refused too (fail closed).
// - Pages: page objects (/Type /Page, not /Pages) are counted against the 200-page limit.
// - Object streams (/ObjStm) hold objects a viewer reads, so their contents are scanned too. Fail closed: an object
//   stream is accepted only when it is unfiltered or plain /FlateDecode (one direct, unabbreviated filter and no
//   /DecodeParms) and inflates within the budget; anything else is refused. A stream dictionary with an indirect
//   /Filter or /Type is refused, since its kind cannot be known without resolving references.
// - Other streams (content, fonts, images, xref) cannot define objects; their bytes are covered by the raw name scan.
import { inflateSync } from 'node:zlib';
import { readStructure, decodeName, MAX_DICT_BYTES, MAX_DEPTH } from './pdf-lexer.js';

export { decodeName, MAX_DICT_BYTES, MAX_DEPTH };
export const MAX_PAGES = 200;
export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
export const MAX_STREAMS = 20_000;
const ACTIVE = new Set(['JS', 'JavaScript', 'EmbeddedFile', 'Launch', 'RichMedia', 'XFA']);
const NAME = /\/([^\s/<>[\]()%{}]+)/g;

/**
 * Why a PDF could not be checked. 'timed out' and 'too complex' come from the worker limits (pdf-scan.pool.js).
 * @typedef {'too large' | 'unreadable' | 'unsupported compression' | 'too many streams' | 'ambiguous' | 'timed out'
 *   | 'too complex' | null} Refusal
 */
/** @typedef {{ activeContent: string[], pages: number, refused: Refusal }} ScanResult */
/** @typedef {import('./pdf-dict.js').Dict} Dict */

/** Names and page objects in one piece of PDF text. @param {string} text @param {Set<string>} active */
function scanNames(text, active) {
  let pages = 0;
  let previous = '';
  for (const m of text.matchAll(NAME)) {
    const name = decodeName(m[1]);
    if (ACTIVE.has(name)) active.add(name);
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

/**
 * How to treat one stream: 'skip' (it cannot define objects), 'plain' or 'flate' (an object stream to scan), or a
 * refusal. @param {Dict | null} dict @returns {'skip' | 'plain' | 'flate' | Refusal}
 */
function kindOf(dict) {
  if (dict?.duplicate) return 'ambiguous'; // a viewer may take either value of a repeated key
  const type = valueOf(dict, 'Type');
  const filter = valueOf(dict, 'Filter');
  if (type === 'indirect' || filter === 'indirect') return 'unsupported compression';
  if (!(Array.isArray(type) && type.includes('ObjStm'))) return 'skip';
  return objectStreamKind(filter, valueOf(dict, 'DecodeParms'));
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
  return refused ?? kindOf(streams[0]?.dict ?? null);
}

/** @param {Buffer} data @param {number} budget @returns {Buffer | 'too large' | 'unreadable'} */
function inflate(data, budget) {
  try {
    return inflateSync(data, { maxOutputLength: budget + 1 });
  } catch (err) {
    return err instanceof RangeError ? 'too large' : 'unreadable';
  }
}

/** @param {Buffer} pdf @returns {ScanResult} */
export function scanPdf(pdf) {
  /** @type {Set<string>} */
  const active = new Set();
  let pages = scanNames(pdf.toString('latin1'), active);
  const result = (/** @type {Refusal} */ refused) => ({ activeContent: [...active].sort(), pages, refused });
  const { streams, refused } = readStructure(pdf, MAX_STREAMS);
  if (refused) return result(refused);
  let budget = MAX_INFLATED_BYTES;
  for (const s of streams) {
    const kind = kindOf(s.dict);
    if (kind === 'skip' || kind === 'plain') continue; // a plain object stream is already in the raw scan
    if (kind !== 'flate') return result(kind);
    const inflated = inflate(pdf.subarray(s.start, s.end), budget);
    if (typeof inflated === 'string') return result(inflated);
    budget -= inflated.length;
    if (budget < 0) return result('too large');
    pages += scanNames(inflated.toString('latin1'), active);
  }
  return result(null);
}
