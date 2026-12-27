// Error codes and their HTTP statuses (08 API architecture, error model). Codes are part of the contract.

export const ERROR_STATUS = Object.freeze({
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_STATE_TRANSITION: 409,
  VERSION_MISMATCH: 409,
  DUPLICATE: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  PRECONDITION_FAILED: 412,
  PAYLOAD_TOO_LARGE: 413,
  BUSINESS_RULE_VIOLATION: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
});

/** @typedef {keyof typeof ERROR_STATUS} ErrorCode */
/** @typedef {{ path: string, message: string }} ErrorDetail */

export class AppError extends Error {
  /**
   * @param {ErrorCode} code
   * @param {string} message safe for clients: no PII, no internals
   * @param {ErrorDetail[]} [details]
   */
  constructor(code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.details = details;
  }
}

/** @param {string} [what] */
export const notFound = (what = 'Resource') => new AppError('NOT_FOUND', `${what} not found.`);
/** @param {string} message */
export const forbidden = (message = 'You do not have permission for this action.') =>
  new AppError('FORBIDDEN', message);
/** @param {string} message @param {ErrorDetail[]} [details] */
export const businessRule = (message, details = []) =>
  new AppError('BUSINESS_RULE_VIOLATION', message, details);
/** @param {string} message @param {ErrorDetail[]} [details] */
export const validation = (message, details = []) => new AppError('VALIDATION_FAILED', message, details);
/** @param {string} message */
export const conflict = (message) => new AppError('CONFLICT', message);
/** @param {string} message */
export const duplicate = (message) => new AppError('DUPLICATE', message);
export const unauthenticated = () => new AppError('UNAUTHENTICATED', 'Authentication failed.');

/**
 * The single error envelope of 08 API architecture. Every error response, including 404 for unknown routes and
 * 503 from /readyz, is built here, so no response can carry a stack trace or an internal field.
 * @param {ErrorCode} code @param {string} message @param {ErrorDetail[]} details @param {string} requestId
 */
export function errorEnvelope(code, message, details, requestId) {
  return { error: { code, message, details, requestId } };
}
