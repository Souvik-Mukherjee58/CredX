// Optimistic concurrency (FR-APP-04): every mutable row carries an integer version checked against If-Match.
import { AppError } from '@credx/contracts/errors';

/** @param {number} current @param {number} expected */
export function assertVersion(current, expected) {
  if (current !== expected)
    throw new AppError('VERSION_MISMATCH', 'The resource was changed by someone else; reload and retry.');
}
