import { amortize, emi, dti, parseRate, formatRate, processingFee, DTI_CAP } from '../src/finance.js';

const sum = (/** @type {bigint[]} */ xs) => xs.reduce((a, b) => a + b, 0n);

/** Both identities of the rounding policy. @param {bigint} p @param {ReturnType<typeof amortize>} r */
function assertIdentities(p, r) {
  expect(sum(r.schedule.map((s) => s.principal))).toBe(p);
  expect(sum(r.schedule.map((s) => s.instalment))).toBe(p + r.totalInterest);
  expect(r.schedule.at(-1)?.closingBalance).toBe(0n);
}

describe('FR-FIN-01 NFR-FIN-02 EMI golden cases', () => {
  it('FR-FIN-01 G1: 5,00,000 at 14.5% for 36 months', () => {
    const r = amortize(50000000n, parseRate('0.145000'), 36);
    expect(r.emi).toBe(1721049n);
    expect(r.totalInterest).toBe(11957758n);
    expect(r.totalPayable).toBe(61957758n);
    const last = r.schedule[35];
    expect([last.instalment, last.principal, last.interest]).toEqual([1721043n, 1700495n, 20548n]);
    assertIdentities(50000000n, r);
  });

  it('FR-FIN-01 G2: zero rate, final instalment absorbs the residual', () => {
    const r = amortize(10000000n, 0n, 12);
    expect(r.emi).toBe(833333n);
    expect(r.totalInterest).toBe(0n);
    expect(r.schedule.slice(0, 11).every((s) => s.instalment === 833333n)).toBe(true);
    expect(r.schedule[11].instalment).toBe(833337n);
    assertIdentities(10000000n, r);
  });

  it('FR-FIN-01 G3: full schedule to the paisa', () => {
    const r = amortize(25000000n, parseRate('0.240000'), 6);
    expect(r.schedule.map((s) => [s.instalment, s.principal, s.interest])).toEqual([
      [4463145n, 3963145n, 500000n],
      [4463145n, 4042408n, 420737n],
      [4463145n, 4123256n, 339889n],
      [4463145n, 4205721n, 257424n],
      [4463145n, 4289836n, 173309n],
      [4463147n, 4375634n, 87513n],
    ]);
    expect(r.totalInterest).toBe(1778872n);
    assertIdentities(25000000n, r);
  });

  it('NFR-FIN-02 holds both identities over many inputs', () => {
    for (const [p, rate, n] of [
      [1n, '0.999999', 1],
      [123456789n, '0.075500', 240],
      [99999999999n, '0.180000', 600],
      [7n, '0.010000', 7],
    ]) {
      assertIdentities(
        /** @type {bigint} */ (p),
        amortize(
          /** @type {bigint} */ (p),
          parseRate(/** @type {string} */ (rate)),
          /** @type {number} */ (n),
        ),
      );
    }
  });

  it('FR-FIN-01 rejects invalid inputs', () => {
    expect(() => emi(0n, 0n, 12)).toThrow(RangeError);
    expect(() => emi(1n, -1n, 12)).toThrow(RangeError);
    expect(() => emi(1n, 0n, 0)).toThrow(RangeError);
    expect(() => emi(1n, 0n, 1.5)).toThrow(RangeError);
    expect(() => parseRate('14.5')).toThrow(TypeError);
  });

  it('FR-FIN-01 formats and parses rates and fees exactly', () => {
    expect(formatRate(parseRate('0.145000'))).toBe('0.145000');
    expect(formatRate(5n)).toBe('0.000005');
    expect(processingFee(50000000n, parseRate('0.010000'), 50000n)).toBe(550000n);
  });
});

describe('FR-FIN-02 DTI golden cases', () => {
  it('FR-FIN-02 D1 to D4', () => {
    expect(dti(5000000n, 1500000n, 1721049n)).toEqual({ dti: '0.6442', capped: false });
    expect(dti(100n, 10000000n)).toEqual({ dti: DTI_CAP, capped: true });
    expect(dti(3000000n, 0n)).toEqual({ dti: '0.0000', capped: false });
    expect(dti(100000n, 99999996n)).toEqual({ dti: '999.9999', capped: true });
  });

  it('FR-FIN-02 rejects zero income and negative obligations', () => {
    expect(() => dti(0n, 1n)).toThrow(RangeError);
    expect(() => dti(1n, -1n)).toThrow(RangeError);
  });
});
