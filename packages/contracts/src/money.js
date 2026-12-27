// Money as integer minor units (ADR-0003, NFR-FIN-01, NFR-FIN-02, NFR-FIN-05).
// Every amount is a BigInt of minor units plus an ISO 4217 currency. No Number arithmetic on money.

/** @typedef {{ amountMinor: bigint, currency: string }} Money */
/** @typedef {{ amountMinor: string, currency: string }} MoneyJson */

const CURRENCY = /^[A-Z]{3}$/;
const MINOR = /^-?[0-9]+$/;

export class CurrencyMismatchError extends Error {
  /** @param {string} a @param {string} b */
  constructor(a, b) {
    super(`Currency mismatch: ${a} and ${b}`);
    this.name = 'CurrencyMismatchError';
  }
}

/**
 * @param {bigint | string} amountMinor
 * @param {string} currency
 * @returns {Money}
 */
export function money(amountMinor, currency) {
  if (!CURRENCY.test(currency)) throw new TypeError('currency must be three upper-case letters');
  if (typeof amountMinor === 'string') {
    if (!MINOR.test(amountMinor)) throw new TypeError('amountMinor must be an integer string');
    return { amountMinor: BigInt(amountMinor), currency };
  }
  if (typeof amountMinor !== 'bigint')
    throw new TypeError('amountMinor must be a BigInt or an integer string');
  return { amountMinor, currency };
}

/** @param {MoneyJson} json @returns {Money} */
export function fromJson(json) {
  return money(json.amountMinor, json.currency);
}

/** @param {Money} m @returns {MoneyJson} */
export function toJson(m) {
  return { amountMinor: m.amountMinor.toString(), currency: m.currency };
}

/** @param {Money} a @param {Money} b */
function sameCurrency(a, b) {
  if (a.currency !== b.currency) throw new CurrencyMismatchError(a.currency, b.currency);
}

/** @param {Money} a @param {Money} b @returns {Money} */
export function add(a, b) {
  sameCurrency(a, b);
  return { amountMinor: a.amountMinor + b.amountMinor, currency: a.currency };
}

/** @param {Money} a @param {Money} b @returns {Money} */
export function subtract(a, b) {
  sameCurrency(a, b);
  return { amountMinor: a.amountMinor - b.amountMinor, currency: a.currency };
}

/** @param {Money} a @param {Money} b @returns {-1 | 0 | 1} */
export function compare(a, b) {
  sameCurrency(a, b);
  if (a.amountMinor === b.amountMinor) return 0;
  return a.amountMinor < b.amountMinor ? -1 : 1;
}

/**
 * Divides two integers and rounds half to even (banker's rounding), the single rounding mode (NFR-FIN-02).
 * @param {bigint} numerator
 * @param {bigint} denominator
 * @returns {bigint}
 */
export function roundHalfEven(numerator, denominator) {
  if (denominator === 0n) throw new RangeError('division by zero');
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  let q = n / d;
  const twiceRemainder = (n % d) * 2n;
  if (twiceRemainder > d || (twiceRemainder === d && q % 2n === 1n)) q += 1n;
  return negative ? -q : q;
}

/** Groups an integer string the Indian way: 1,23,45,678. @param {string} digits */
function groupIndian(digits) {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** @type {Record<string, string>} */
const SYMBOLS = { INR: '₹' };

/** A code of ISO 4217 whose unit has a hundred parts, as `format` and the web forms assume. @param {string} code */
export const isSupportedCurrency = (code) =>
  Intl.supportedValuesOf('currency').includes(code) &&
  new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions()
    .maximumFractionDigits === 2;

/**
 * Display formatting only; never feeds back into calculation. Assumes two minor digits.
 * @param {Money | MoneyJson} m
 * @returns {string}
 */
export function format(m) {
  const value = typeof m.amountMinor === 'bigint' ? m.amountMinor : BigInt(m.amountMinor);
  const negative = value < 0n;
  const abs = (negative ? -value : value).toString().padStart(3, '0');
  const whole = groupIndian(abs.slice(0, -2));
  const symbol = SYMBOLS[m.currency] ?? `${m.currency} `;
  return `${negative ? '-' : ''}${symbol}${whole}.${abs.slice(-2)}`;
}
