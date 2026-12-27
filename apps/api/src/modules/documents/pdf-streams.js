// The streams of a PDF for the upload check: where the data ends, what kind of stream it is, and the contents of the
// two kinds that hold structure (object streams and cross-reference streams).
import { inflateSync } from 'node:zlib';
import { WS, refusal } from './pdf-lexer.js';
import { FILTERS } from './pdf-allowed.js';

export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
const ENDSTREAM = Buffer.from('endstream', 'latin1');

/** @typedef {import('./pdf-objects.js').Dict} Dict */
/** @typedef {{ dict: Dict, start: number, end: number }} Stream `end`: where the space before `endstream` starts */

/** @param {Buffer} buf @param {number} from @param {number} to */
export function isSpace(buf, from, to) {
  for (let i = from; i < to; i += 1) if (!WS[buf[i]]) return false;
  return from <= to;
}

/**
 * Where the data of a stream starts and the first `endstream` after it. A direct /Length must name that same place; an
 * indirect one is compared once every object is read (`owedLength`).
 * @param {Buffer} buf @param {number} at just after the keyword `stream` @param {Dict} dict
 */
export function streamBounds(buf, at, dict) {
  let start = at;
  if (buf[start] === 13) start += 1;
  if (buf[start] !== 10) throw refusal.malformed('the start of a stream');
  start += 1;
  const next = buf.indexOf(ENDSTREAM, start);
  if (next === -1) throw refusal.malformed('a stream that does not end');
  const length = dict.entries.get('Length');
  if (length?.k === 'ref') return { start, end: next, next, owedLength: length.v };
  if (length?.k !== 'int') throw refusal.ambiguous('a stream without a length');
  if (!isSpace(buf, start + length.v, next))
    throw refusal.ambiguous('a stream that is not as long as it says');
  return { start, end: start + length.v, next, owedLength: null };
}

/** The lengths a stream may give: up to `endstream`, with or without the end of line before it. @param {Buffer} buf @param {number} start @param {number} next */
export function lengthsOf(buf, start, next) {
  const lengths = [next - start];
  for (let end = next - 1; end >= next - 2 && end >= start && WS[buf[end]]; end -= 1)
    lengths.push(end - start);
  return lengths;
}

/** The filters of a stream, in order. @param {Dict} dict @returns {string[]} */
function filtersOf({ entries }) {
  const filter = entries.get('Filter');
  if (filter === undefined) return [];
  const names = filter.k === 'name' ? [filter.v] : filter.k === 'array' ? filter.names : null;
  if (!names || names.some((n) => !FILTERS.has(n))) throw refusal.unsupported('the filter of a stream');
  return names;
}

/**
 * What a stream is. Only an object stream may have /First, and only that and a colour profile /N; only a cross-reference
 * stream may have /W and /Index: a viewer that is led to such a stream needs no more than those keys to read it.
 * @param {Dict} dict @returns {'objects' | 'xref' | 'profile' | 'data'}
 */
export function kindOf(dict) {
  const { entries } = dict;
  filtersOf(dict);
  if (entries.has('F')) throw refusal.unsupported('data in another file');
  const type = entries.get('Type');
  const name = type?.k === 'name' ? type.v : null;
  if (name === 'ObjStm') return 'objects';
  if (name === 'XRef') return 'xref';
  if (entries.has('First') || entries.has('W') || entries.has('Index'))
    throw refusal.ambiguous('a stream of an unclear kind');
  return entries.has('N') ? 'profile' : 'data';
}

/** @param {Buffer} data @param {{ left: number }} budget */
function inflate(data, budget) {
  let out;
  try {
    out = inflateSync(data, { maxOutputLength: budget.left + 1 });
  } catch (err) {
    throw (err instanceof RangeError ? refusal.tooLarge : refusal.unreadable)('compressed data');
  }
  budget.left -= out.length;
  if (budget.left < 0) throw refusal.tooLarge('compressed data');
  return out;
}

/**
 * The decoded data of a stream whose contents must be read: plain, or one /FlateDecode with or without a PNG predictor.
 * @param {Buffer} pdf @param {Stream} s @param {{ left: number }} budget @returns {Buffer}
 */
export function decode(pdf, { dict, start, end }, budget) {
  const raw = pdf.subarray(start, end);
  const filters = filtersOf(dict);
  const parms = dict.entries.get('DecodeParms');
  if (filters.length === 0 && parms === undefined) return raw;
  if (filters.length !== 1 || filters[0] !== 'FlateDecode')
    throw refusal.unsupported('the filter of a stream that holds structure');
  const data = inflate(raw, budget);
  if (parms === undefined) return data;
  if (parms.k !== 'dict') throw badParms();
  return unpredict(data, parms);
}

const badParms = () => refusal.unsupported('the filter parameters');

/** @param {Dict} parms @param {string} key @param {number} standard */
function intOf(parms, key, standard) {
  const v = parms.entries.get(key);
  if (v === undefined) return standard;
  if (v.k !== 'int') throw badParms();
  return v.v;
}

/** The bytes in a row of a PNG predictor of one byte per column, or null for no predictor. @param {Dict} parms */
function columnsOf(parms) {
  const predictor = intOf(parms, 'Predictor', 1);
  if (predictor === 1) return null;
  const columns = intOf(parms, 'Columns', 1);
  const plain = intOf(parms, 'Colors', 1) === 1 && intOf(parms, 'BitsPerComponent', 8) === 8;
  if (predictor < 10 || predictor > 15 || !plain || columns < 1) throw badParms();
  return columns;
}

/** @param {Buffer} data @param {Dict} parms */
function unpredict(data, parms) {
  const columns = columnsOf(parms);
  if (columns === null) return data;
  if (data.length % (columns + 1) !== 0) throw badParms();
  const rows = data.length / (columns + 1);
  const out = Buffer.alloc(rows * columns);
  for (let r = 0; r < rows; r += 1) {
    const from = r * (columns + 1);
    // Only the two row filters producers use for tables: none, and the difference from the row above.
    if (data[from] !== 0 && data[from] !== 2) throw badParms();
    data.copy(out, r * columns, from + 1, from + 1 + columns);
    if (data[from] === 2 && r > 0) addAbove(out, r * columns, columns);
  }
  return out;
}

/** @param {Buffer} out @param {number} at @param {number} columns */
function addAbove(out, at, columns) {
  for (let i = at; i < at + columns; i += 1) out[i] += out[i - columns];
}
