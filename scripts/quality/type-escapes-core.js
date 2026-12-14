// Finds type escapes in JavaScript sources: loose JSDoc types, JSDoc casts and
// checker or coverage suppressions. Pure functions; the CLI is type-escapes.js.

/** @typedef {'looseType' | 'cast' | 'suppression'} EscapeKind */
/** @typedef {{ file: string, line: number, kind: EscapeKind, text: string }} Escape */
/** @typedef {{ file: string, source: string }} SourceFile */

const TYPE_TAG = /@(?:type|param|returns?|typedef|property|prop|template|satisfies|callback|this)\s*\{/g;
const LOOSE_TOKEN = /(^|[^\w$.])(\*|any|Object|Function)(?![\w$])/;
const CAST = /\/\*\*\s*@type\s*\{[^}]*\}\s*\*\/\s*\(/g;
const SUPPRESSION =
  /(eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck|istanbul\s+ignore|c8\s+ignore|v8\s+ignore)/g;

/**
 * Reads the brace-balanced type expression that starts at `open` (the index of `{`).
 * @param {string} source
 * @param {number} open
 * @returns {{ text: string, end: number }}
 */
export function readTypeExpression(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') depth -= 1;
    if (depth === 0) return { text: source.slice(open + 1, i), end: i };
  }
  return { text: source.slice(open + 1), end: source.length };
}

/** @param {string} source @param {number} index */
const lineOf = (source, index) => source.slice(0, index).split('\n').length;

/**
 * Removes string literal types ('a' | "b") so their contents are not read as tokens.
 * @param {string} type
 */
const withoutLiterals = (type) => type.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''");

/**
 * Removes the ` * ` that starts each continuation line of a multi-line JSDoc type, so it is not read as `*`.
 * @param {string} type
 */
const withoutContinuations = (type) => type.replace(/\n[ \t]*\*/g, ' ');

/** @param {SourceFile} f @returns {Escape[]} */
function looseTypes(f) {
  /** @type {Escape[]} */
  const out = [];
  for (const m of f.source.matchAll(TYPE_TAG)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    const { text } = readTypeExpression(f.source, open);
    if (LOOSE_TOKEN.test(withoutLiterals(withoutContinuations(text)))) {
      out.push({ file: f.file, line: lineOf(f.source, open), kind: 'looseType', text: `{${text}}` });
    }
  }
  return out;
}

/** @param {SourceFile} f @param {RegExp} re @param {EscapeKind} kind @returns {Escape[]} */
function matches(f, re, kind) {
  return [...f.source.matchAll(re)].map((m) => ({
    file: f.file,
    line: lineOf(f.source, m.index ?? 0),
    kind,
    text: m[0],
  }));
}

/**
 * @param {SourceFile[]} files
 * @returns {{ findings: Escape[], counts: Record<EscapeKind, number> }}
 */
export function scanTypeEscapes(files) {
  const findings = files.flatMap((f) => [
    ...looseTypes(f),
    ...matches(f, CAST, 'cast'),
    ...matches(f, SUPPRESSION, 'suppression'),
  ]);
  /** @type {Record<EscapeKind, number>} */
  const counts = { looseType: 0, cast: 0, suppression: 0 };
  for (const e of findings) counts[e.kind] += 1;
  return { findings, counts };
}
