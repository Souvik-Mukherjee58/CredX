import {
  money,
  add,
  subtract,
  compare,
  roundHalfEven,
  format,
  fromJson,
  toJson,
  CurrencyMismatchError,
  isSupportedCurrency,
} from '../src/money.js';

describe('NFR-FIN-01 money helpers', () => {
  it('supports the currencies that exist and have two decimals', () => {
    expect(['INR', 'USD', 'JPY', 'KWD', 'ZZZ', 'inr', ''].filter(isSupportedCurrency)).toEqual([
      'INR',
      'USD',
    ]);
  });

  it('NFR-FIN-02 rounds half to even', () => {
    expect(roundHalfEven(5n, 2n)).toBe(2n);
    expect(roundHalfEven(7n, 2n)).toBe(4n);
    expect(roundHalfEven(-5n, 2n)).toBe(-2n);
    expect(roundHalfEven(5n, -2n)).toBe(-2n);
    expect(roundHalfEven(10n, 3n)).toBe(3n);
    expect(roundHalfEven(11n, 3n)).toBe(4n);
    expect(() => roundHalfEven(1n, 0n)).toThrow(RangeError);
  });

  it('NFR-FIN-05 refuses cross-currency arithmetic', () => {
    const a = money('100', 'INR');
    expect(add(a, money(50n, 'INR')).amountMinor).toBe(150n);
    expect(subtract(a, money(50n, 'INR')).amountMinor).toBe(50n);
    expect(compare(a, money(50n, 'INR'))).toBe(1);
    expect(compare(money(5n, 'INR'), a)).toBe(-1);
    expect(compare(a, a)).toBe(0);
    expect(() => add(a, money(1n, 'USD'))).toThrow(CurrencyMismatchError);
  });

  it('NFR-FIN-01 validates and round-trips JSON as strings', () => {
    expect(toJson(fromJson({ amountMinor: '9007199254740993', currency: 'INR' }))).toEqual({
      amountMinor: '9007199254740993',
      currency: 'INR',
    });
    expect(() => money('1.5', 'INR')).toThrow(TypeError);
    expect(() => money(1n, 'inr')).toThrow(TypeError);
    expect(() => money(/** @type {any} */ (1), 'INR')).toThrow(TypeError);
  });

  it('NFR-FIN-01 formats with Indian digit grouping', () => {
    expect(format({ amountMinor: '50000000', currency: 'INR' })).toBe('₹5,00,000.00');
    expect(format(money(-123456789n, 'INR'))).toBe('-₹12,34,567.89');
    expect(format(money(5n, 'USD'))).toBe('USD 0.05');
    // Beyond 2^53: the text of an API amount is never turned into a floating-point number.
    expect(format({ amountMinor: '-900719925474099301', currency: 'USD' })).toBe(
      '-USD 9,00,71,99,25,47,40,993.01',
    );
    expect(format(money(99900n, 'INR'))).toBe('₹999.00');
  });
});
