// The type-escape scanner behind the CI ratchet (scripts/quality/type-escapes.js).
import { scanTypeEscapes, readTypeExpression } from '../type-escapes-core.js';

/** @param {string} source */
const scan = (source) => scanTypeEscapes([{ file: 'x.js', source }]).counts;

describe('type-escape scanner', () => {
  it('finds loose JSDoc types: *, any, Object and Function', () => {
    expect(scan('/** @param {*} a */')).toMatchObject({ looseType: 1 });
    expect(scan('/** @type {Record<string, any>} */ let x;')).toMatchObject({ looseType: 1 });
    expect(scan('/** @returns {Object} */')).toMatchObject({ looseType: 1 });
    expect(scan('/** @param {Function} f */')).toMatchObject({ looseType: 1 });
  });

  it('ignores the continuation stars of a multi-line type and words inside string literals', () => {
    const multi = '/**\n * @typedef {{\n *   a: string,\n *   b: number\n * }} T\n */';
    expect(scan(multi)).toMatchObject({ looseType: 0 });
    expect(scan("/** @param {'any' | 'Object'} k */")).toMatchObject({ looseType: 0 });
    expect(scan('/** @param {ObjectId} id @param {FunctionLike} f */')).toMatchObject({ looseType: 0 });
  });

  it('counts casts and suppressions', () => {
    expect(scan('const a = /** @type {string} */ (b);')).toMatchObject({ cast: 1 });
    const suppressions = [
      '// eslint-disable-next-line',
      '// @ts-ignore',
      '// @ts-expect-error',
      '/* istanbul ignore next */',
      '/* v8 ignore next */',
    ];
    expect(scan(suppressions.join('\n'))).toMatchObject({ suppression: 5 });
  });

  it('reads a brace-balanced type expression', () => {
    const src = '{{ a: { b: string } }} rest';
    expect(readTypeExpression(src, 0).text).toBe('{ a: { b: string } }');
  });
});
