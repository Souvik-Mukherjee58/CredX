// FR-ASM-02 / FR-ML-03: model inputs, the scorer time budget, stored shapes and drift (PSI), with exact values.
import {
  featuresOf,
  within,
  outcomeFields,
  toScoreDto,
  shadowJson,
  shadowColumns,
  SCORABLE,
} from '../../../src/modules/scoring/records.js';
import { psi, level, featureDrift, PSI_WARN, PSI_ALERT } from '../../../src/modules/scoring/drift.js';

const body = {
  monthlyObligations: { amountMinor: '1500000', currency: 'INR' },
  bureau: { historyMonths: 60, delinquencies24m: 1, utilization: '0.3500', inquiries6m: 2 },
};
const app = {
  amountMinor: '50000000',
  tenureMonths: 36,
  maxAnnualRate: '0.240000',
  incomeMinor: '7500000',
  employmentType: 'SALARIED',
};

describe('FR-ASM-02 model inputs', () => {
  it('derives each feature from the application, product, borrower and request', () => {
    // EMI of 5,00,000.00 at 24 % over 36 months is 19,616.44; (15,000 + 19,616.44) / 75,000 = 0.461553 -> 0.4616.
    expect(featuresOf(app, body)).toEqual({
      dti: 0.4616,
      utilization: 0.35,
      delinquencies_24m: 1,
      inquiries_6m: 2,
      history_months: 60,
      log_income: Math.log(75000),
      employment_type: 'SALARIED',
    });
  });

  it('clips DTI at 5 and utilization at 1.5, as in training', () => {
    const f = featuresOf(
      { ...app, incomeMinor: '100' },
      { ...body, bureau: { ...body.bureau, utilization: '9.9999' } },
    );
    expect([f.dti, f.utilization, f.log_income]).toEqual([5, 1.5, 0]);
  });

  it('has no inputs for a borrower without any income: there is no DTI', () => {
    expect(featuresOf({ ...app, incomeMinor: '0' }, body)).toBeNull();
  });

  it('only submitted, undecided applications may be scored', () => {
    expect(SCORABLE).toEqual([
      'SUBMITTED',
      'IN_ASSESSMENT',
      'ASSESSED',
      'IN_UNDERWRITING',
      'PENDING_APPROVAL',
    ]);
  });
});

describe('scorer time budget', () => {
  it('returns the result when it arrives in time and null when it does not', async () => {
    const fast = { pd: 0.1, logit: 0, score: 1, points: [], bins: [], reasons: [] };
    expect(await within(async () => fast, 50)).toBe(fast);
    const slow = () => new Promise((resolve) => setTimeout(() => resolve(fast), 100));
    expect(await within(/** @type {any} */ (slow), 10)).toBeNull();
  });
});

describe('stored shapes', () => {
  it('a REFER without a model stores no PD, score, reasons or bins', () => {
    expect(outcomeFields({ model: null, result: null, flags: ['POLICY_ONLY', 'NO_ACTIVE_MODEL'] })).toEqual({
      model_name: null,
      model_version: null,
      feature_version: null,
      pd: null,
      score: null,
      recommendation: 'REFER',
      flags: ['POLICY_ONLY', 'NO_ACTIVE_MODEL'],
      reasons: '[]',
      bins: [],
    });
  });

  it('a served result stores the model, PD, score, recommendation, reasons and bins', () => {
    const model = /** @type {any} */ ({ name: 'm', version: '1.0.0', featureVersion: '1', threshold: 0.2 });
    const result = {
      pd: 0.25,
      logit: 0,
      score: 512.5,
      points: [],
      bins: [1, 0],
      reasons: [{ code: 'R', text: 'T' }],
    };
    expect(outcomeFields({ model, result, flags: [] })).toEqual({
      model_name: 'm',
      model_version: '1.0.0',
      feature_version: '1',
      pd: '0.25',
      score: '512.5',
      recommendation: 'DECLINE',
      flags: [],
      reasons: '[{"code":"R","text":"T"}]',
      bins: [1, 0],
    });
    expect(shadowJson(null)).toBeNull();
    expect(shadowJson({ a: 1 })).toBe('{"a":1}');
    expect(shadowColumns(null)).toEqual({ shadow: null, shadow_version: null });
    expect(shadowColumns({ version: '1.1.0' })).toEqual({
      shadow: '{"version":"1.1.0"}',
      shadow_version: '1.1.0',
    });
  });

  it('the DTO hides the bins and the shadow result', () => {
    const at = new Date('2026-12-15T00:00:00.000Z');
    const dto = toScoreDto(
      /** @type {any} */ ({
        id: 's1',
        application_id: 'a1',
        model_name: null,
        model_version: null,
        feature_version: null,
        pd: null,
        score: null,
        recommendation: 'REFER',
        flags: ['POLICY_ONLY'],
        reasons: [],
        bins: [],
        shadow: { pd: 0.1 },
        latency_ms: 3,
        created_at: at,
      }),
    );
    expect(dto).toEqual({
      id: 's1',
      applicationId: 'a1',
      model: null,
      pd: null,
      score: null,
      recommendation: 'REFER',
      flags: ['POLICY_ONLY'],
      reasons: [],
      latencyMs: 3,
      createdAt: '2026-12-15T00:00:00.000Z',
    });
    const served = toScoreDto(
      /** @type {any} */ ({
        model_name: 'credx-pd',
        model_version: '1.2.0',
        feature_version: '1',
        created_at: at,
      }),
    );
    expect(served.model).toEqual({ name: 'credx-pd', version: '1.2.0', featureVersion: '1' });
  });
});

describe('FR-ML-03 drift', () => {
  it('PSI matches the formula, is 0 for identical shares or empty samples, and floors empty bins', () => {
    expect(psi([50, 50], [50, 50])).toBe(0);
    expect(psi([50, 50], [0, 0])).toBe(0);
    expect(psi([0, 0], [1, 1])).toBe(0);
    expect(psi([50, 50], [80, 20])).toBeCloseTo(0.3 * Math.log(0.8 / 0.5) + -0.3 * Math.log(0.2 / 0.5), 12);
    expect(psi([100, 0], [50, 50])).toBeCloseTo(
      (0.5 - 1) * Math.log(0.5 / 1) + (0.5 - 1e-6) * Math.log(0.5 / 1e-6),
      9,
    );
  });

  it('levels: below 0.10 normal, 0.10 to 0.25 warning, above 0.25 alert', () => {
    expect([PSI_WARN, PSI_ALERT]).toEqual([0.1, 0.25]);
    expect([0, 0.0999, 0.1, 0.25, 0.2501].map(level)).toEqual([
      'normal',
      'normal',
      'warning',
      'warning',
      'alert',
    ]);
  });

  it('featureDrift counts live bins per feature and ignores out-of-range indexes', () => {
    const model = /** @type {any} */ ({
      features: [
        { name: 'a', bins: [{ trainCount: 50 }, { trainCount: 50 }] },
        { name: 'b', bins: [{ trainCount: 10 }, { trainCount: 90 }] },
      ],
    });
    const drift = featureDrift(model, [
      [0, 1],
      [1, 1],
      [0, 7],
      [1, -1],
    ]);
    expect(drift.map((d) => d.feature)).toEqual(['a', 'b']);
    expect(drift[0].psi).toBe(0);
    expect(drift[1].psi).toBeCloseTo(psi([10, 90], [0, 2]), 12);
  });

  it('featureDrift raises no level on too few scores: chance alone moves their PSI', () => {
    const model = /** @type {any} */ ({
      features: [{ name: 'a', bins: [{ trainCount: 10 }, { trainCount: 90 }] }],
    });
    const drifted = (/** @type {number} */ n) => featureDrift(model, Array(n).fill([0]))[0];
    expect(drifted(100).level).toBe('alert');
    expect(drifted(99).level).toBe('normal');
    expect(drifted(99).psi).toBe(drifted(100).psi); // the number itself is still given
    // An index the model does not know is no score to go by.
    expect(featureDrift(model, [...Array(99).fill([0]), [7]])[0].level).toBe('normal');
  });
});

describe('mutation-testing gaps', () => {
  it('within clears its timer once the scorer answers', async () => {
    vi.useFakeTimers();
    try {
      const fast = { pd: 0.1, logit: 0, score: 1, points: [], bins: [], reasons: [] };
      expect(await within(async () => fast, 50)).toBe(fast);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a model without a result is still REFER', () => {
    const model = /** @type {any} */ ({ name: 'm', version: '1.0.0', featureVersion: '1', threshold: 0.2 });
    expect(
      outcomeFields({ model, result: null, flags: ['POLICY_ONLY', 'SCORER_TIMEOUT'] }).recommendation,
    ).toBe('REFER');
  });

  it('featureDrift counts exactly the valid bin indexes and measures uneven counts', () => {
    const model = /** @type {any} */ ({
      features: [{ name: 'a', bins: [{ trainCount: 50 }, { trainCount: 50 }] }],
    });
    const drift = featureDrift(model, [[0], [0], [0], [1], [2], [-1], [0.5], [Number.NaN]]);
    expect(drift[0].counted).toBe(4);
    expect(drift[0].psi).toBeCloseTo(psi([50, 50], [3, 1]), 12);
    expect(drift[0].psi).toBeCloseTo(0.25 * Math.log(0.75 / 0.5) + -0.25 * Math.log(0.25 / 0.5), 12);
  });
});
