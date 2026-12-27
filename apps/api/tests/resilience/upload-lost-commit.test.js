// An upload whose transaction was committed but whose answer never arrived: the stored file must survive, because the
// row that points to it does. A sweep removes the bytes of an upload that did not commit.
import { createTestApp, registerOrg, bearer, seedLending } from '../helpers/harness.js';
import { createTcpProxy } from '../helpers/tcp-proxy.js';
import { until } from '../helpers/waits.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let cutOff;
/** @type {Awaited<ReturnType<typeof createTcpProxy>>} */
let postgres;

beforeAll(async () => {
  t = await createTestApp();
  postgres = await createTcpProxy(process.env.DATABASE_URL ?? '', 5432);
  cutOff = await createTestApp({ DATABASE_URL: postgres.url() });
});
afterAll(async () => {
  await cutOff.close();
  await postgres.close();
  await t.close();
});

it('the file of a committed upload can still be downloaded', async () => {
  const o = await registerOrg(t.api());
  const { borrower } = await seedLending(t.api(), o.token, 'LOSTC1234F');
  const csv = Buffer.from('date,amount\n2026-01-01,5\n');
  const upload = (/** @type {typeof t} */ app) =>
    app
      .api()
      .post(`/api/v1/borrowers/${borrower.id}/documents`)
      .set(bearer(o.token))
      .attach('file', csv, 'statement.csv')
      .then((res) => res);
  const rows = () => t.admin('documents').where({ borrower_id: borrower.id });

  postgres.holdRepliesAfter('COMMIT;', 'document.uploaded');
  const unanswered = upload(cutOff);
  await until(async () => (await rows()).length > 0);
  await postgres.cut();
  expect((await unanswered).status).toBe(503);

  const [saved] = await rows();
  const download = await t.api().get(`/api/v1/documents/${saved.id}/content`).set(bearer(o.token));
  expect(download.status).toBe(200);
  expect(download.text).toBe(csv.toString());
  // The retry the 503 asks for says the file is there, and it is.
  expect((await upload(t)).body.error.code).toBe('DUPLICATE');
}, 30_000);
