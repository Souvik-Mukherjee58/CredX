// Start-up against a Redis that is slow to accept connections (a cold container, a busy CI runner). The public auth
// routes fail closed when Redis does not answer within 250 ms, so an app that served requests before its Redis
// connection was ready refused the first registration with 503.
import net from 'node:net';
import { createTestApp, registerOrg } from '../helpers/harness.js';

const CONNECT_DELAY_MS = 600;
/** @type {net.Server} */
let proxy;
/** @type {Awaited<ReturnType<typeof createTestApp>> | undefined} */
let t;

beforeAll(async () => {
  const target = new URL(process.env.REDIS_URL ?? '');
  proxy = net.createServer((client) => {
    client.on('error', () => client.destroy());
    client.pause();
    setTimeout(() => {
      const upstream = net.connect(Number(target.port || 6379), target.hostname);
      upstream.on('error', () => client.destroy());
      client.on('close', () => upstream.destroy());
      client.pipe(upstream).pipe(client);
    }, CONNECT_DELAY_MS);
  });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', () => resolve(undefined)));
  const { port } = /** @type {net.AddressInfo} */ (proxy.address());
  t = await createTestApp({ REDIS_URL: `redis://127.0.0.1:${port}${target.pathname}` });
});
afterAll(async () => {
  await t?.close();
  proxy.close();
});

it('the first registration after start-up succeeds, because start-up waited for Redis', async () => {
  const org = await registerOrg(/** @type {NonNullable<typeof t>} */ (t).api());
  expect(org.orgId).toBeTruthy();
});
