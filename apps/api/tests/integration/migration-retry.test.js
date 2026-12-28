// A deployment that stops while an index is being built CONCURRENTLY leaves it invalid: kept up to date by every write
// and used by no query. Running the migrations again must build it, not take it for done.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createTestApp } from '../helpers/harness.js';
import { lockWaiter, pause, until } from '../helpers/waits.js';
import { migrate } from '../../scripts/migrate.js';

const MIGRATION = '20261228000005_case_queue_indexes.js';
const INDEX = 'idx_underwriting_cases_organization_id_created_at_id';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const run = () => migrate(String(process.env.MIGRATION_DATABASE_URL));
const isValid = async () =>
  (await t.admin.raw('SELECT indisvalid FROM pg_index WHERE indexrelid = to_regclass(?)', [INDEX])).rows;

it('an index left invalid by a stopped migration is built when the migrations run again', async () => {
  const { up } = await import(`../../migrations/${MIGRATION}`);
  await t.admin.raw(`DROP INDEX CONCURRENTLY ${INDEX}`);
  await t.admin('knex_migrations').where({ name: MIGRATION }).delete();
  // The build waits for an open transaction that writes to the table, until the deployment gives up.
  const open = await t.admin.transaction();
  await open.raw('LOCK TABLE underwriting_cases IN ROW EXCLUSIVE MODE');
  const connection = await t.admin.client.acquireConnection();
  await connection.query("SET statement_timeout = '500ms'");
  await expect(up({ raw: (sql) => connection.query(sql) })).rejects.toMatchObject({ code: '57014' });
  await connection.query('RESET statement_timeout');
  t.admin.client.releaseConnection(connection);
  await open.rollback();
  expect(await isValid()).toEqual([{ indisvalid: false }]);

  expect(await run()).toHaveLength(1);
  expect(await isValid()).toEqual([{ indisvalid: true }]);
  expect(await run()).toEqual([]);
});

it('a second migration process leaves alone the index that the first one is still building', async () => {
  await t.admin.raw(`DROP INDEX CONCURRENTLY ${INDEX}`);
  await t.admin('knex_migrations').where({ name: MIGRATION }).delete();
  const open = await t.admin.transaction();
  await open.raw('LOCK TABLE underwriting_cases IN ROW EXCLUSIVE MODE');
  const first = run();
  await until(async () => (await isValid())[0]?.indisvalid === false);
  const second = run().catch((err) => err);
  // The second one refuses, or (as it once did) waits to drop the index.
  await Promise.race([second, lockWaiter(t.admin, ['relation', 'virtualxid'], 2)]);
  await open.rollback();
  expect(await first).toHaveLength(1);
  expect(await second).toMatchObject({ message: expect.stringContaining('another migration') });
  expect(await isValid()).toEqual([{ indisvalid: true }]);
});

/** The command in a process of its own, as a deployment runs it. */
function startCommand() {
  const child = spawn(process.execPath, ['scripts/migrate.js'], {
    cwd: path.resolve(import.meta.dirname, '../..'),
    env: { ...process.env, NODE_OPTIONS: '' },
    stdio: 'ignore',
  });
  return { child, exit: new Promise((resolve) => child.once('exit', resolve)) };
}
const knexLock = async () => (await t.admin('knex_migrations_lock').first()).is_locked;

it('a killed migration process does not block the next one', async () => {
  await t.admin.raw(`DROP INDEX CONCURRENTLY ${INDEX}`);
  await t.admin('knex_migrations').where({ name: MIGRATION }).delete();
  const open = await t.admin.transaction();
  await open.raw('LOCK TABLE underwriting_cases IN ROW EXCLUSIVE MODE');
  const killed = startCommand();
  await until(async () => (await isValid())[0]?.indisvalid === false);
  killed.child.kill('SIGKILL');
  await killed.exit;
  await open.rollback();
  expect(await knexLock()).toBe(1); // nobody was left to give it back
  // PostgreSQL ends the session of the killed process a moment later; until then the next one is refused.
  /** @type {string[] | null} */
  let applied = null;
  while (applied === null)
    applied = await run().catch((err) => {
      if (!String(err).includes('another migration')) throw err;
      return pause(50).then(() => null);
    });
  expect(applied).toHaveLength(1);
  expect([await isValid(), await knexLock()]).toEqual([[{ indisvalid: true }], 0]);
});

it('the lock of a migration by the previous version, which knows only the lock of knex, is respected', async () => {
  await t.admin('knex_migrations_lock').update({ is_locked: 1 });
  const other = await t.admin.transaction(); // it is at work
  try {
    await expect(run()).rejects.toThrow(/locked/);
    expect(await knexLock()).toBe(1);
  } finally {
    await other.rollback();
    await t.admin('knex_migrations_lock').update({ is_locked: 0 });
  }
});
