// Byte-level PDF scan at upload (11 Security architecture "File uploads", rule 3; quality run 2.8). Pure.
// - Active content: /JS, /JavaScript, /EmbeddedFile and /Launch names are refused, after decoding #xx escapes in
//   names (for example /J#61vaScript).
// - Pages: visible page objects (/Type /Page, not /Pages) are counted against the 200-page limit.
// - Compressed streams (G2-F-04): every /FlateDecode stream, object streams (/ObjStm) included, is inflated and scanned
//   the same way, so names hidden in compressed objects are seen. The total inflated size is capped (a decompression
//   bomb is refused) and a compressed stream that does not inflate is refused rather than skipped.
import { inflateSync, constants } from 'node:zlib';

export const MAX_PAGES = 200;
export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
const ACTIVE = new Set(['JS', 'JavaScript', 'EmbeddedFile', 'Launch']);
const NAME = /\/([^\s/<>[\]()%{}]+)/g;
const STREAM = /\bstream\r?\n/g;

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
 * The raw bytes of every Flate-compressed stream: the dictionary is the text between the stream keyword and the
 * nearest `obj` before it. @param {Buffer} pdf @param {string} text
 */
function flateStreams(pdf, text) {
  /** @type {Buffer[]} */
  const out = [];
  for (const m of text.matchAll(STREAM)) {
    const start = (m.index ?? 0) + m[0].length;
    const dict = text.slice(Math.max(text.lastIndexOf('obj', m.index), 0), m.index);
    const end = text.indexOf('endstream', start);
    if (end === -1) continue;
    const names = [...dict.matchAll(NAME)].map((n) => decodeName(n[1]));
    if (names.includes('FlateDecode')) out.push(pdf.subarray(start, end));
  }
  return out;
}

/** @param {Buffer} pdf @returns {{ activeContent: string[], pages: number, refused: 'too large' | 'unreadable' | null }} */
export function scanPdf(pdf) {
  const text = pdf.toString('latin1');
  /** @type {Set<string>} */
  const active = new Set();
  let pages = scanNames(text, active);
  let budget = MAX_INFLATED_BYTES;
  for (const raw of flateStreams(pdf, text)) {
    let inflated;
    try {
      inflated = inflateSync(raw, { maxOutputLength: budget + 1, finishFlush: constants.Z_SYNC_FLUSH });
    } catch (err) {
      const tooLarge =
        err instanceof RangeError ||
        (err instanceof Error && 'code' in err && err.code === 'ERR_BUFFER_TOO_LARGE');
      return { activeContent: [...active].sort(), pages, refused: tooLarge ? 'too large' : 'unreadable' };
    }
    budget -= inflated.length;
    if (budget < 0) return { activeContent: [...active].sort(), pages, refused: 'too large' };
    pages += scanNames(inflated.toString('latin1'), active);
  }
  return { activeContent: [...active].sort(), pages, refused: null };
}
