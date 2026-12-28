// The page tree of a PDF for the upload check: a catalog, page nodes and pages that say what they are, each used once,
// so that the number of pages is the number a viewer shows.
import { refusal } from './pdf-lexer.js';

/** @typedef {import('./pdf-objects.js').Dict} Dict */

/** @param {string} detail @returns {never} */
const ambiguous = (detail) => {
  throw refusal.ambiguous(detail);
};
/** @param {Dict} dict */
const typeOf = ({ entries }) => {
  const type = entries.get('Type');
  return type?.k === 'name' ? type.v : null;
};

export class PageTree {
  constructor() {
    /** @type {Set<number>} */
    this.roots = new Set();
    /** @type {Map<number, number | null>} each catalog and its page tree */
    this.catalogs = new Map();
    /** @type {Set<number>} */
    this.nodes = new Set();
    /** @type {Set<number>} */
    this.leaves = new Set();
    /** @type {Map<number, number>} the parent of each page and node */
    this.parents = new Map();
    this.largestCount = 0;
  }

  /** @param {number} num @param {Dict} dict an object that is not a stream */
  note(num, dict) {
    const { entries } = dict;
    const type = typeOf(dict);
    if (type === 'Catalog') this.catalog(num, entries.get('Pages'));
    else if (type === 'Pages') this.node(num, entries);
    else if (type === 'Page') this.leaves.add(num);
    // A viewer would take it for a page.
    else if (type === null && entries.has('Parent') && (entries.has('MediaBox') || entries.has('Resources')))
      ambiguous('a page without a type');
  }

  /** @param {number} num @param {import('./pdf-objects.js').Value | undefined} pages */
  catalog(num, pages) {
    if (pages?.k !== 'ref') return ambiguous('the page tree');
    this.catalogs.set(num, pages.v);
    return undefined;
  }

  /** @param {number} num @param {Dict['entries']} entries */
  node(num, entries) {
    this.nodes.add(num);
    const kids = entries.get('Kids');
    const count = entries.get('Count');
    if (kids?.k !== 'array' || !kids.refs || count?.k !== 'int') return ambiguous('the page tree');
    this.largestCount = Math.max(this.largestCount, count.v);
    if (new Set(kids.refs).size !== kids.refs.length) return ambiguous('a page that is used twice');
    for (const kid of kids.refs) {
      if ((this.parents.get(kid) ?? num) !== num) ambiguous('a page that is used twice');
      this.parents.set(kid, num);
    }
    return undefined;
  }

  /** The checks that need every object. */
  verify() {
    if (this.roots.size === 0) throw refusal.incomplete('the trailer');
    for (const root of this.roots) {
      const pages = this.catalogs.get(root);
      if (pages === undefined) throw refusal.incomplete('the catalog');
      if (pages === null || !this.nodes.has(pages)) throw refusal.incomplete('the page tree');
    }
    for (const kid of this.parents.keys())
      if (!this.nodes.has(kid) && !this.leaves.has(kid)) throw refusal.incomplete('a page');
  }

  count() {
    return Math.max(this.leaves.size, this.largestCount);
  }
}
