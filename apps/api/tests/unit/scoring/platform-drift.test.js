// FR-ML-03: the platform drift gauge has no value until enough applications were scored; its alert compares the PSI only.
import { createScoringService } from '../../../src/modules/scoring/scoring.service.js';
import { psi } from '../../../src/modules/scoring/drift.js';

const model = {
  name: 'm',
  version: '1.0.0',
  features: [{ name: 'dti', bins: [{ trainCount: 10 }, { trainCount: 90 }] }],
};
/** The gauge's source when `n` recent scores, all in the first bin, are stored. @param {number} n */
const driftOf = (n) =>
  createScoringService(
    /** @type {any} */ ({
      db: { raw: async () => ({ rows: Array(n).fill({ bins: [0] }) }) },
      models: { active: model, shadow: null, integrityError: null },
    }),
  ).platformDrift();

it('gives the PSI from 100 scores on, and nothing below', async () => {
  expect(await driftOf(99)).toEqual([]);
  expect(await driftOf(100)).toEqual([{ model: 'm@1.0.0', feature: 'dti', psi: psi([10, 90], [100, 0]) }]);
});
