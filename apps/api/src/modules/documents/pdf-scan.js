// PDF scan at upload (11 Security architecture "File uploads", rule 3; quality run 2.8). Pure, one forward pass.
// - Active content: /JS, /JavaScript, /EmbeddedFile, /Launch, /RichMedia and /XFA names are refused, after decoding
//   #xx escapes in names (for example /J#61vaScript).
// - Pages: page objects (/Type /Page, not /Pages) are counted against the 200-page limit.
// - Object streams (/ObjStm) hold objects a viewer reads, so their contents are scanned too. Fail closed: an object
//   stream is accepted only when it is unfiltered or plain /FlateDecode (one direct, unabbreviated filter and no
//   /DecodeParms) and inflates within the budget; anything else is refused. A stream dictionary with an indirect
//   /Filter or /Type is refused, since its kind cannot be known without resolving references.
// - Other streams (content, fonts, images, xref) cannot define objects; their bytes are covered by the plain scan.
// - Linear time (R2-F-02): object headers, `stream`, `endstream` and `endobj` are read in one regex pass, the dictionary
//   is the text from the object's first header to its `stream` keyword (a header-like string inside the dictionary is
//   ignored), and the number of streams is capped.
import { inflateSync } from 'node:zlib';

export const MAX_PAGES = 200;
export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
export const MAX_STREAMS = 20_000;
const ACTIVE = new Set(['JS', 'JavaScript', 'EmbeddedFile', 'Launch', 'RichMedia', 'XFA']);
const NAME = /\/([^\s/<>[\]()%{}]+)/g;
const TOKENS = /(\d+\s+\d+\s+obj\b)|\b(endobj)\b|\b(stream)(?:\r\n|\n|\r)|\b(endstream)\b/g;

/** @typedef {'too large' | 'unreadable' | 'unsupported compression' | 'too many streams' | null} Refusal */

/** Decodes `#xx` hex escapes in a PDF name. @param {string} raw */
export function decodeName(raw) {
  return raw.replace(/#([0-9A-Fa-f]{2})/g, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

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
 * The value of a dictionary key: its names (one, or the names of an array), or 'indirect' / 'other', or null when the
 * key is absent. @param {string} dict @param {string} key @returns {string[] | 'indirect' | 'other' | null}
 */
export function keyValue(dict, key) {
  for (const m of dict.matchAll(NAME)) {
    if (decodeName(m[1]) !== key) continue;
    const rest = dict.slice((m.index ?? 0) + m[0].length).trimStart();
    if (rest.startsWith('/')) return [decodeName(/^\/([^\s/<>[\]()%{}]+)/.exec(rest)?.[1] ?? '')];
    if (rest.startsWith('[')) {
      const close = rest.indexOf(']');
      return [...rest.slice(1, close === -1 ? rest.length : close).matchAll(NAME)].map((n) =>
        decodeName(n[1]),
      );
    }
    return /^\d+\s+\d+\s+R\b/.test(rest) ? 'indirect' : 'other';
  }
  return null;
}

/**
 * How to treat one stream: 'skip' (it cannot define objects), 'plain' or 'flate' (an object stream to scan), or a
 * refusal. @param {string} dict @returns {'skip' | 'plain' | 'flate' | Refusal}
 */
export function classify(dict) {
  const type = keyValue(dict, 'Type');
  const filter = keyValue(dict, 'Filter');
  if (type === 'indirect' || filter === 'indirect') return 'unsupported compression';
  if (!(Array.isArray(type) && type.includes('ObjStm'))) return 'skip';
  if (filter === null) return 'plain';
  const flate = Array.isArray(filter) && filter.length === 1 && filter[0] === 'FlateDecode';
  return flate && keyValue(dict, 'DecodeParms') === null ? 'flate' : 'unsupported compression';
}

/** @typedef {{ objStart: number, open: { dict: string, start: number } | null }} ScanState */

/**
 * One token of the forward pass; returns a stream when its `endstream` is reached. Tokens inside stream data are
 * ignored until then, and only the first object header of an object starts its dictionary.
 * @param {ScanState} state @param {RegExpMatchArray} m @param {string} text
 */
function step(state, m, text) {
  const at = m.index ?? 0;
  if (state.open) {
    if (!m[4]) return null;
    const stream = { ...state.open, end: at };
    state.open = null;
    return stream;
  }
  if (m[1] && state.objStart === -1) state.objStart = at;
  else if (m[2]) state.objStart = -1;
  else if (m[3]) {
    const from = state.objStart === -1 ? at : state.objStart;
    state.open = { dict: text.slice(from, at), start: at + m[0].length };
  }
  return null;
}

/**
 * Every stream with its dictionary, in one forward pass. @param {string} text
 * @returns {{ streams: { dict: string, start: number, end: number }[], tooMany: boolean }}
 */
function streamsOf(text) {
  /** @type {{ dict: string, start: number, end: number }[]} */
  const streams = [];
  /** @type {ScanState} */
  const state = { objStart: -1, open: null };
  for (const m of text.matchAll(TOKENS)) {
    const stream = step(state, m, text);
    if (!stream) continue;
    streams.push(stream);
    if (streams.length > MAX_STREAMS) return { streams, tooMany: true };
  }
  return { streams, tooMany: false };
}

/** @param {Buffer} data @param {number} budget @returns {Buffer | 'too large' | 'unreadable'} */
function inflate(data, budget) {
  try {
    return inflateSync(data, { maxOutputLength: budget + 1 });
  } catch (err) {
    return err instanceof RangeError ? 'too large' : 'unreadable';
  }
}

/** @param {Buffer} pdf @returns {{ activeContent: string[], pages: number, refused: Refusal }} */
export function scanPdf(pdf) {
  const text = pdf.toString('latin1');
  /** @type {Set<string>} */
  const active = new Set();
  let pages = scanNames(text, active);
  const result = (/** @type {Refusal} */ refused) => ({ activeContent: [...active].sort(), pages, refused });
  const { streams, tooMany } = streamsOf(text);
  if (tooMany) return result('too many streams');
  let budget = MAX_INFLATED_BYTES;
  for (const s of streams) {
    const kind = classify(s.dict);
    if (kind === 'skip' || kind === 'plain') continue; // a plain object stream is already in the text scan
    if (kind !== 'flate') return result(kind);
    const inflated = inflate(pdf.subarray(s.start, s.end), budget);
    if (typeof inflated === 'string') return result(inflated);
    budget -= inflated.length;
    if (budget < 0) return result('too large');
    pages += scanNames(inflated.toString('latin1'), active);
  }
  return result(null);
}
