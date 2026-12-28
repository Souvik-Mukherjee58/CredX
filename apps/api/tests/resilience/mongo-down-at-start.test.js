// A process that starts while MongoDB is down serves everything that needs no document (runbook "MongoDB down"), and
// documents as soon as MongoDB is back, without a restart.
import { createTestApp, registerOrg, bearer, seedLending } from '../helpers/harness.js';
import { smallPdf } from '../helpers/pdf.js';
import { createTcpProxy } from '../helpers/tcp-proxy.js';
import { pause } from '../helpers/waits.js';

it('starts without MongoDB, answers 503 for documents only, and recovers by itself', async () => {
  const proxy = await createTcpProxy(process.env.MONGO_URL ?? '', 27017);
  await proxy.cut();
  const t = await createTestApp({ MONGO_URL: proxy.url() });
  try {
    const o = await registerOrg(t.api());
    const { borrower } = await seedLending(t.api(), o.token, 'MONGS1234F');
    const upload = () =>
      t
        .api()
        .post(`/api/v1/borrowers/${borrower.id}/documents`)
        .set(bearer(o.token))
        .attach('file', smallPdf('start'), 'statement.pdf');
    const refused = await upload();
    expect([refused.status, refused.headers['retry-after']]).toEqual([503, '5']);
    expect((await t.api().get('/readyz')).body.error.details).toEqual([{ path: 'mongo', message: 'down' }]);
    await proxy.restore();
    let status = 0;
    while (status !== 201) {
      status = (await upload()).status;
      expect([201, 503]).toContain(status);
      if (status !== 201) await pause(300);
    }
  } finally {
    await t.close();
    await proxy.close();
  }
}, 90_000);
