// A store that is down takes its own metrics with it and no others: the alert on 5xx answers must work during an outage.
// A metric that cannot be read is absent, never 0 and never the last value: both would say that all is well.
import { createTestApp } from '../helpers/harness.js';
import { createTcpProxy } from '../helpers/tcp-proxy.js';

const REQUESTS = 'credx_http_requests_total{';
const FROM_POSTGRES = 'credx_outbox_oldest_unpublished_age_seconds';
const FROM_REDIS = 'credx_stream_consumer_lag';

/** True when the metric has a value, not only its HELP and TYPE lines. @param {string} text @param {string} name */
const has = (text, name) => new RegExp(`^${name}(\\{| )`, 'm').test(text);

it.each([
  { store: 'Redis', variable: 'REDIS_URL', port: 6379, lost: FROM_REDIS, kept: FROM_POSTGRES },
  { store: 'PostgreSQL', variable: 'DATABASE_URL', port: 5432, lost: FROM_POSTGRES, kept: FROM_REDIS },
])(
  '$store down: the other metrics are served, its own have no value until it is back',
  async ({ variable, port, lost, kept }) => {
    const proxy = await createTcpProxy(process.env[variable] ?? '', port);
    const t = await createTestApp({ [variable]: proxy.url() });
    try {
      const scrape = async () => {
        const res = await t.api().get('/metrics');
        expect(res.status).toBe(200);
        expect(res.text).toContain(REQUESTS);
        return res.text;
      };
      await t.api().get('/healthz');
      const before = await scrape();
      expect([has(before, lost), has(before, kept)]).toEqual([true, true]);
      await proxy.cut();
      const during = await scrape();
      expect([has(during, lost), has(during, kept)]).toEqual([false, true]);
      await proxy.restore();
      while (!has(await scrape(), lost)) await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      await t.close();
      await proxy.close();
    }
  },
  60_000,
);
