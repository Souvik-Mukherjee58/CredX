// FR-ML-02 / ADR-0019: the Node scorer reproduces the Python scorecard. The golden file was written by
// intelligence/credx_ml/train.py for model 1.1.0 (SYNTHETIC data): 200 out-of-time rows with PD, logit, score and
// reason codes. Every value must match within 1e-9, and the reason codes exactly.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  ModelDocument,
  score,
  binIndex,
  reasonCodes,
  recommend,
} from '../../../src/modules/scoring/scorer.js';
import { MODEL_DIR } from '../../../src/modules/scoring/index.js';

const fixture = path.resolve(import.meta.dirname, '..', '..', 'fixtures', 'scorer-golden.json');
const golden = JSON.parse(fs.readFileSync(fixture, 'utf8'));
const bytes = fs.readFileSync(path.join(MODEL_DIR, golden.model));
const model = ModelDocument.parse(JSON.parse(bytes.toString('utf8')));

describe('FR-ML-02 scorer golden file (Python = Node within 1e-9)', () => {
  it('the golden file belongs to the model file it names', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(golden.modelSha256);
    expect(golden.cases).toHaveLength(200);
  });

  it('reproduces PD, logit, score and reason codes for every golden case', () => {
    let worst = 0;
    for (const c of golden.cases) {
      const r = score(model, c.input);
      worst = Math.max(
        worst,
        Math.abs(r.pd - c.pd),
        Math.abs(r.logit - c.logit),
        Math.abs(r.score - c.score),
      );
      expect(r.reasons.map((x) => x.code)).toEqual(c.reasons);
    }
    expect(worst).toBeLessThan(1e-9);
  });
});

const feature = (/** @type {Partial<import('../../../src/modules/scoring/scorer.js').Feature>} */ f) => ({
  name: 'x',
  kind: /** @type {'numeric'} */ ('numeric'),
  reason: 'R',
  reasonText: 'Text',
  coefficient: 1,
  bins: [],
  ...f,
});
const bin = (
  /** @type {number | null} */ lower,
  /** @type {number | null} */ upper,
  points = 0,
  category = null,
) => ({
  lower,
  upper,
  category,
  woe: 0,
  points,
  trainCount: 1,
});

describe('scorer rules', () => {
  it('numeric bins are [lower, upper); a value outside every bin falls into the last', () => {
    const f = feature({ bins: [bin(null, 1), bin(1, 2), bin(2, 3)] });
    expect([0.5, 1, 1.999, 2, 3, 99].map((v) => binIndex(f, v))).toEqual([0, 1, 1, 2, 2, 2]);
  });

  it('categorical bins match exactly; an unknown category falls into the last (OTHER) bin', () => {
    const f = feature({
      kind: 'categorical',
      bins: [
        bin(null, null, 0, 'SALARIED'),
        bin(null, null, 0, 'SELF_EMPLOYED'),
        bin(null, null, 0, 'OTHER'),
      ],
    });
    expect(['SALARIED', 'SELF_EMPLOYED', 'OTHER', 'RETIRED', 'salaried'].map((v) => binIndex(f, v))).toEqual([
      0, 1, 2, 2, 2,
    ]);
  });

  it('reason codes: worst loss first, ties by feature order, none for a best bin, at most five', () => {
    const features = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((code) =>
      feature({
        name: code,
        reason: code,
        reasonText: `text ${code}`,
        bins: [bin(null, 1, 10), bin(1, null, 0)],
      }),
    );
    const m = /** @type {import('../../../src/modules/scoring/scorer.js').Model} */ ({ ...model, features });
    expect(reasonCodes(m, [0, 5, 0, 10, 0, 0, 0])).toEqual([
      { code: 'A', text: 'text A' },
      { code: 'C', text: 'text C' },
      { code: 'E', text: 'text E' },
      { code: 'F', text: 'text F' },
      { code: 'G', text: 'text G' },
    ]);
    expect(reasonCodes(m, [10, 10, 10, 10, 10, 10, 9.9999999999])).toEqual([]);
  });

  it('recommends DECLINE at or above the threshold and APPROVE below it', () => {
    expect(recommend(model, model.threshold)).toBe('DECLINE');
    expect(recommend(model, model.threshold - 1e-12)).toBe('APPROVE');
  });

  it('PD is the logistic of the logit and the score is base points plus bin points', () => {
    const r = score(model, golden.cases[0].input);
    expect(r.pd).toBe(1 / (1 + Math.exp(-r.logit)));
    expect(r.score).toBeCloseTo(model.basePoints + r.points.reduce((s, p) => s + p, 0), 9);
    expect(r.bins).toHaveLength(model.features.length);
  });
});

describe('mutation-testing gaps (quality run 2.10)', () => {
  it('numeric bins check both bounds: below every lower bound falls into the last bin', () => {
    expect([0.5, 1, 2.5].map((v) => binIndex(feature({ bins: [bin(1, 2), bin(2, 3)] }), v))).toEqual([
      1, 0, 1,
    ]);
    expect(binIndex(feature({ bins: [bin(null, 1), bin(1, 2)] }), -5)).toBe(0);
    expect(binIndex(feature({ bins: [bin(null, 1), bin(1, null), bin(5, 6)] }), 3)).toBe(1);
  });

  it('a loss of exactly 1e-9 is not a reason', () => {
    const features = ['A'].map((code) =>
      feature({ name: code, reason: code, reasonText: 't', bins: [bin(null, 1, 1e-9), bin(1, null, 0)] }),
    );
    const m = /** @type {import('../../../src/modules/scoring/scorer.js').Model} */ ({ ...model, features });
    expect(reasonCodes(m, [0])).toEqual([]);
  });

  it('the model document schema enforces semantic versions and non-empty names', () => {
    const doc = JSON.parse(bytes.toString('utf8'));
    for (const version of ['10.20.30', '1.0.0'])
      expect(ModelDocument.safeParse({ ...doc, version }).success).toBe(true);
    for (const version of ['1.0', 'x1.0.0', '1.0.0x', '1..0', ''])
      expect(ModelDocument.safeParse({ ...doc, version }).success).toBe(false);
    for (const field of ['name', 'featureVersion', 'reasonDictionaryVersion'])
      expect(ModelDocument.safeParse({ ...doc, [field]: '' }).success).toBe(false);
    expect(ModelDocument.safeParse(doc).success).toBe(true);
    expect(ModelDocument.safeParse({ ...doc, label: 'EXTERNAL' }).success).toBe(true);
    expect(ModelDocument.safeParse({ ...doc, label: '' }).success).toBe(false);
  });
});

describe('G3-F-01 feature parity with Python', () => {
  it('transformFeatures reproduces features.build on the Python golden file, edge rows included', async () => {
    const { transformFeatures, FEATURE_VERSION } = await import('../../../src/modules/scoring/records.js');
    const file = path.resolve(import.meta.dirname, '..', '..', 'fixtures', 'feature-golden.json');
    const featureGolden = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(featureGolden.featureVersion).toBe(FEATURE_VERSION);
    expect(featureGolden.cases).toHaveLength(205);
    let worst = 0;
    for (const c of featureGolden.cases) {
      const got = /** @type {Record<string, number | string>} */ (transformFeatures(c.raw));
      for (const [name, want] of Object.entries(c.features)) {
        if (typeof want === 'string') expect(got[name]).toBe(want);
        else worst = Math.max(worst, Math.abs(Number(got[name]) - want));
      }
    }
    expect(worst).toBeLessThan(1e-12);
  });

  it('every model in the registry uses the feature version this API implements', async () => {
    const { FEATURE_VERSION } = await import('../../../src/modules/scoring/records.js');
    expect(model.featureVersion).toBe(FEATURE_VERSION);
  });
});
