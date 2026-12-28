// What the upload check reads inside two kinds of stream: the index of an object stream, and the header of a colour
// profile, which is told from an object stream by it.
import { refusal } from './pdf-lexer.js';
import { isSpace } from './pdf-streams.js';

/** What is wrong when the index of an object stream does not lead to its objects. */
export const INDEX = 'the index of an object stream';

/**
 * The object numbers and the places of the objects in an object stream; the reader is left at the first one.
 * @param {import('./pdf-lexer.js').Lexer} reader @param {import('./pdf-objects.js').Dict} dict
 */
export function readIndex(reader, { entries }) {
  const n = entries.get('N');
  const first = entries.get('First');
  if (n?.k !== 'int' || first?.k !== 'int' || first.v > reader.buf.length) throw refusal.ambiguous(INDEX);
  /** @type {number[]} */
  const nums = [];
  /** @type {number[]} */
  const offsets = [];
  for (let i = 0; i < n.v; i += 1) {
    nums.push(reader.int());
    offsets.push(first.v + reader.int());
  }
  if (!isSpace(reader.buf, reader.i, first.v)) throw refusal.ambiguous(INDEX);
  reader.i = first.v;
  return { nums, offsets };
}

const PROFILE_CLASS = /^(?:scnr|mntr|prtr|link|spac|abst|nmcl)$/;

/**
 * A colour profile has /N, its number of colours. An object stream with its other keys left out has it too, so the data
 * must be a profile: its size, a version, a class and the signature `acsp` at their places in the header.
 * @param {Buffer} data
 */
export function assertProfile(data) {
  const isProfile =
    data.length >= 128 &&
    data.readUInt32BE(0) <= data.length &&
    data[8] >= 2 &&
    data[8] <= 5 &&
    PROFILE_CLASS.test(data.toString('latin1', 12, 16)) &&
    data.toString('latin1', 36, 40) === 'acsp';
  if (!isProfile) throw refusal.ambiguous('a stream of an unclear kind');
}
