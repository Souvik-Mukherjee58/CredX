// Display and input helpers. Money stays a minor-unit string; no JavaScript number touches it (ADR-0003).
export { format as formatMoney } from '@credx/contracts/money';

/** "5,00,000.50" -> "50000050"; null when the text is not a valid amount. @param {string} text */
export function rupeesToMinor(text) {
  const clean = String(text).replace(/[,\s₹]/g, '');
  const m = /^(\d{1,16})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!m) return null;
  const minor = `${m[1]}${(m[2] ?? '').padEnd(2, '0')}`.replace(/^0+(?=\d)/, '');
  return minor;
}

/** "50000050" -> "500000.50" for an input field. @param {string} minor */
export function minorToRupees(minor) {
  const s = String(minor).padStart(3, '0');
  return `${s.slice(0, -2)}.${s.slice(-2)}`;
}

/** "14.5" percent -> "0.145000"; null when invalid. @param {string} text */
export function percentToRate(text) {
  const m = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(String(text).trim());
  if (!m) return null;
  const micro = BigInt(`${m[1]}${(m[2] ?? '').padEnd(4, '0')}`);
  if (micro > 9999999n) return null;
  const s = micro.toString().padStart(7, '0');
  return `${s.slice(0, -6)}.${s.slice(-6)}`;
}

/** "0.145000" -> "14.5" @param {string} rate */
export function rateToPercent(rate) {
  const micro = BigInt(rate.replace('.', ''));
  const s = micro.toString().padStart(5, '0');
  return `${s.slice(0, -4)}.${s.slice(-4)}`.replace(/\.?0+$/, '') || '0';
}
