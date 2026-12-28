// Types shared by the HTTP layer and every module's routes (types only; no runtime code).
// A route's handler receives req.valid typed from its Zod schemas (z.output), so no handler needs `any`.

/** @typedef {import('zod').ZodType} Schema */
/** @typedef {{ body?: Schema, query?: Schema, params?: Schema, headers?: Schema }} RouteSchemas */
/** @typedef {'get' | 'post' | 'patch' | 'delete'} Method */
/** @typedef {'auth' | 'upload' | 'refresh' | 'credentials'} LimitGroup */

/**
 * The parsed value of one request part, or unknown when the route has no schema for it.
 * @template {RouteSchemas} S
 * @template {keyof RouteSchemas} K
 * @typedef {S extends Record<K, infer Z> ? (Z extends Schema ? import('zod').output<Z> : unknown) : unknown} Part
 */

/**
 * @template {RouteSchemas} S
 * @typedef {{ body: Part<S, 'body'>, query: Part<S, 'query'>, params: Part<S, 'params'>, headers: Part<S, 'headers'> }} Valid
 */

/**
 * The verified caller: token claims plus the role and permissions loaded at tenantContext.
 * @typedef {{ userId: string, orgId: string, sessionId: string, roleVersion: number, jti: string, role: string, permissions: string[] }} AuthContext
 */
/** @typedef {{ userId: string, orgId: string, sessionId: string, roleVersion: number, jti: string }} TokenClaims */

/** @template {RouteSchemas} [S=RouteSchemas] @typedef {import('express').Request & { valid: Valid<S> }} PublicRequest */
/** @template {RouteSchemas} [S=RouteSchemas] @typedef {PublicRequest<S> & { auth: AuthContext }} ApiRequest */
/** @typedef {import('express').Response} ApiResponse */
/** @typedef {Promise<void> | void} HandlerResult */

/**
 * A secured route as written in a module: access is 'session' or a catalogue permission.
 * @template {RouteSchemas} S
 * @typedef {{ method: Method, path: string, access: string, limit?: LimitGroup, tenantScoped?: boolean,
 *   idempotent?: number, schemas?: S, handler: (req: ApiRequest<S>, res: ApiResponse) => HandlerResult }} SecuredSpec
 */

/**
 * A public route as written in a module (no authentication; IP rate limit, the refresh budget when limit is 'refresh').
 * @template {RouteSchemas} S
 * @typedef {{ method: Method, path: string, limit?: LimitGroup, schemas?: S,
 *   handler: (req: PublicRequest<S>, res: ApiResponse) => HandlerResult }} PublicSpec
 */

/**
 * A route in the route table. `kind` tells the router which pipeline to build.
 * @typedef {{ kind: 'secured', method: Method, path: string, access: string, limit?: LimitGroup,
 *   tenantScoped?: boolean, idempotent?: number, schemas?: RouteSchemas,
 *   handler(req: ApiRequest, res: ApiResponse): HandlerResult }} SecuredRoute
 * @typedef {{ kind: 'public', method: Method, path: string, access: 'public', limit?: LimitGroup,
 *   tenantScoped?: boolean, schemas?: RouteSchemas, handler(req: PublicRequest, res: ApiResponse): HandlerResult }} PublicRoute
 * @typedef {SecuredRoute | PublicRoute} RouteDef
 */

export {};
