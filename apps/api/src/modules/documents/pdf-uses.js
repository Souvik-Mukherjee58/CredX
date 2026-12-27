// How the objects of a PDF use each other, for the upload check: names are free only where the format lets the producer
// choose them, and what stands where an action does must be an action a reader expects from a link.
import { refusal } from './pdf-lexer.js';
import { isStates } from './pdf-objects.js';
import { ACTIONS, ACTION_KEYS, LABELS } from './pdf-allowed.js';

/** @typedef {import('./pdf-objects.js').Dict} Dict */
/** @typedef {import('./pdf-objects.js').Place} Place */

/** How an object is used: as a dictionary of free names, as the states of an appearance, or as anything else. */
const USED = { label: 1, states: 2, other: 4 };
/** The first few names that are not allowed are enough. */
const MAX_NAMES = 10;

/** The /S of a dictionary. @param {Dict} dict @returns {string | null} */
function subjectOf({ entries }) {
  const s = entries.get('S');
  return s?.k === 'name' ? s.v : null;
}
/** @param {Place} place */
const isAction = ({ key }) => key !== null && ACTION_KEYS.has(key);

export class Uses {
  constructor() {
    /** @type {Set<string>} names that are not allowed */
    this.names = new Set();
    /** @type {Map<number, number>} how each object is referred to (USED) */
    this.uses = new Map();
    /** @type {{ num: number, dict: Dict }[]} objects with a name that only a dictionary of free names may hold */
    this.unnamed = [];
    /** @type {Set<number>} */
    this.mustBeStreams = new Set();
    /** @type {Set<number>} objects that are not streams */
    this.plain = new Set();
    /** @type {Set<number>} what stands where an action does */
    this.actionTargets = new Set();
    /** @type {Map<number, string>} the /S of each object whose /S is not an allowed action */
    this.subjects = new Map();
  }

  /** @param {string} name */
  blame(name) {
    this.names.add(name);
    if (this.names.size > MAX_NAMES) throw refusal.notAllowed();
  }

  /** A reference. @param {number} num @param {Place} place */
  onRef(num, place) {
    const label = place.direct && place.key !== null && LABELS.has(place.key);
    const use = label ? USED.label : isStates(place) ? USED.states : USED.other;
    this.uses.set(num, (this.uses.get(num) ?? 0) | use);
    if (isAction(place)) this.actionTargets.add(num);
  }

  /** A dictionary inside another value. @param {Dict} dict @param {Place} place */
  onDirect(dict, place) {
    if (isAction(place)) this.assertAction(subjectOf(dict));
    if (dict.problem !== null) this.assertStates(dict, isStates(place));
  }

  /** The dictionary of a stream, or a trailer: never one of free names. @param {Dict} dict */
  onFixed(dict) {
    if (dict.problem !== null) this.blame(dict.problem);
  }

  /** An object that is not a stream. @param {number} num @param {import('./pdf-objects.js').Value} value */
  onObject(num, value) {
    this.plain.add(num);
    if (value.k !== 'dict') return;
    if (value.problem !== null) this.unnamed.push({ num, dict: value });
    const subject = subjectOf(value);
    // Kept whatever a later version of the object says: which version counts is for the viewer to choose.
    if (subject !== null && !ACTIONS.has(subject)) this.subjects.set(num, subject);
  }

  /** @param {string | null} subject */
  assertAction(subject) {
    if (subject !== null && !ACTIONS.has(subject)) this.blame(subject);
  }

  /** Free names may be the states of an appearance, which lead to streams. @param {Dict} dict @param {boolean} states */
  assertStates(dict, states) {
    if (!states || !dict.targets) return this.blame(/** @type {string} */ (dict.problem));
    for (const num of dict.targets) this.mustBeStreams.add(num);
    return undefined;
  }

  /** The checks that need every object. */
  verify() {
    for (const { num, dict } of this.unnamed) {
      const use = this.uses.get(num);
      if (use !== USED.label) this.assertStates(dict, use === USED.states);
    }
    for (const num of this.mustBeStreams)
      if (this.plain.has(num)) throw refusal.ambiguous('the states of an appearance');
    for (const num of this.actionTargets) this.assertAction(this.subjects.get(num) ?? null);
  }
}
