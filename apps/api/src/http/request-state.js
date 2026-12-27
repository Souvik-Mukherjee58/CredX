// Per-request state set by the pipeline (claims, auth, parsed input), kept outside the Express request object
// so that every reader is typed. Entries disappear with the request (WeakMap).

/** @typedef {import('./types.js').AuthContext} AuthContext */
/** @typedef {import('./types.js').TokenClaims} TokenClaims */
/** @typedef {import('./types.js').Valid<import('./types.js').RouteSchemas>} AnyValid */
/** @typedef {{ claims?: TokenClaims, auth?: AuthContext, valid?: AnyValid, onHandled?: () => void }} RequestState `onHandled` runs once the handler is done, whether or not the client is still there */

/** @type {WeakMap<import('express').Request, RequestState>} */
const states = new WeakMap();

/** @param {import('express').Request} req @returns {RequestState} */
export function stateOf(req) {
  let s = states.get(req);
  if (!s) {
    s = {};
    states.set(req, s);
  }
  return s;
}

/** @param {import('express').Request} req @returns {AnyValid} */
export function validOf(req) {
  return stateOf(req).valid ?? { body: undefined, query: undefined, params: undefined, headers: undefined };
}

/** @param {import('express').Request} req @returns {TokenClaims} */
export function claimsOf(req) {
  const claims = stateOf(req).claims;
  if (!claims) throw new Error('authenticate() has not run for this request');
  return claims;
}

/** @param {import('express').Request} req @returns {AuthContext} */
export function authOf(req) {
  const auth = stateOf(req).auth;
  if (!auth) throw new Error('tenantContext() has not run for this request');
  return auth;
}
