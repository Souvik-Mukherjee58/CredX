// Layer and boundary rules (05 System architecture "Module boundaries"; quality run 1.3 and 3.4).
// Run: npm run check:deps. Each rule names the document rule it enforces.
const API = '^apps/api/src/';
const MOD = `${API}modules/`;

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'No import cycles.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'modules-only-through-index',
      severity: 'error',
      comment: 'A module imports another module only through its index.js (ADR-0001).',
      from: { path: `${MOD}([^/]+)/` },
      to: { path: `${MOD}([^/]+)/`, pathNot: [`${MOD}$1/`, `${MOD}[^/]+/index[.]js$`] },
    },
    {
      name: 'repositories-only-from-services',
      severity: 'error',
      comment:
        'Allow-list (QR1-F-09, QR2-F-04): anywhere in apps/api/src, only *.service.js, *.transitions.js and sessions.js may import a repository; routes, facades, the composition root and anything else may not.',
      from: {
        path: API,
        pathNot: ['[.]service[.]js$', '[.]transitions[.]js$', '/sessions[.]js$', '[.]repository[.]js$'],
      },
      to: { path: '[.]repository[.]js$' },
    },
    {
      name: 'repositories-are-leaves',
      severity: 'error',
      comment: 'A repository imports no service, route or HTTP code.',
      from: { path: '[.]repository[.]js$' },
      to: { path: ['[.]service[.]js$', 'routes[.]js$', `${API}http/`, `${MOD}[^/]+/index[.]js$`] },
    },
    {
      name: 'services-not-to-http',
      severity: 'error',
      comment: 'Services and domain rules do not depend on the HTTP layer.',
      from: { path: MOD, pathNot: [`${MOD}[^/]+/(index|routes)[.]js$`, '[.]routes[.]js$'] },
      to: { path: `${API}http/` },
    },
    {
      name: 'platform-is-a-leaf',
      severity: 'error',
      comment: 'Platform code imports no module or HTTP code.',
      from: { path: `${API}platform/` },
      to: { path: [`${API}modules/`, `${API}http/`] },
    },
    {
      name: 'http-not-to-modules',
      severity: 'error',
      comment: 'The HTTP layer does not know the modules; the composition root wires them.',
      from: { path: `${API}http/` },
      to: { path: `${API}modules/` },
    },
    {
      name: 'db-drivers-only-in-platform-and-repositories',
      severity: 'error',
      comment:
        'knex, pg, mongodb and ioredis are imported only by platform code, repositories and storage adapters.',
      from: { path: API, pathNot: [`${API}platform/`, '[.]repository[.]js$', '[.]storage[.]js$'] },
      to: { path: 'node_modules/(knex|pg|mongodb|ioredis)/' },
    },
    {
      name: 'contracts-are-independent',
      severity: 'error',
      comment: 'packages/contracts imports nothing from the apps.',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'web-not-to-api',
      severity: 'error',
      comment: 'The web app talks to the API over HTTP only.',
      from: { path: '^apps/web/' },
      to: { path: '^apps/api/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['coverage', 'dist'] },
    moduleSystems: ['es6'],
  },
};
