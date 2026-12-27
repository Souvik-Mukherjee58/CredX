// FP-14: a new date of birth is not in the future on the organization's date, nor impossibly old.
import { createTestApp, registerOrg, bearer } from '../helpers/harness.js';

const DAY = 24 * 60 * 60 * 1000;
/** The next 20:00 UTC, when it is a day later in India than in New York. */
const NOW = new Date(Math.floor(Date.now() / DAY) * DAY + 20 * 60 * 60 * 1000);
if (NOW.getTime() < Date.now()) NOW.setTime(NOW.getTime() + DAY);
/** A day from `NOW`, in UTC. @param {number} days @param {number} [years] */
const day = (days, years = 0) =>
  new Date(Date.UTC(NOW.getUTCFullYear() + years, NOW.getUTCMonth(), NOW.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);
const TODAY_IN_INDIA = day(1);
const TODAY_IN_NEW_YORK = day(0);
let t, o;
beforeAll(async () => {
  t = await createTestApp({}, { now: () => NOW });
  o = await registerOrg(t.api());
});
afterAll(() => t.close());

let n = 1000;
const create = (dateOfBirth, token = o.token) =>
  t
    .api()
    .post('/api/v1/borrowers')
    .set(bearer(token))
    .send({
      type: 'INDIVIDUAL',
      fullName: 'Asha Example',
      dateOfBirth,
      pan: `ABCDE${(n += 1)}F`,
      employmentType: 'SALARIED',
    });
const patch = (b, body) =>
  t
    .api()
    .patch(`/api/v1/borrowers/${b.id}`)
    .set(bearer(o.token))
    .set('If-Match', `"${b.version}"`)
    .send(body);
const refusal = (r) => [r.status, r.body.error?.code, r.body.error?.details?.[0]];
const refused = (message) => [400, 'VALIDATION_FAILED', { path: 'dateOfBirth', message }];
const FUTURE = refused('must not be in the future');
const OLD = refused('must be within the last 130 years');

it('accepts today, any age and the oldest possible year, and refuses what lies outside', async () => {
  for (const date of [TODAY_IN_INDIA, '2020-02-29', day(1, -130)])
    expect((await create(date)).status).toBe(201);
  expect(refusal(await create(day(2)))).toEqual(FUTURE);
  expect(refusal(await create(day(0, -130)))).toEqual(OLD);
  expect(refusal(await create('0199-01-01'))).toEqual(OLD);
});

it("uses the organization's own date", async () => {
  const ny = await registerOrg(t.api());
  await t.admin('organizations').where({ id: ny.orgId }).update({ time_zone: 'America/New_York' });
  expect((await create(TODAY_IN_NEW_YORK, ny.token)).status).toBe(201);
  expect(refusal(await create(TODAY_IN_INDIA, ny.token))).toEqual(FUTURE);
});

it('refuses a wrong new date on a change; a wrong saved one stays readable and editable', async () => {
  const b = (await create('1990-01-01')).body.data;
  expect(refusal(await patch(b, { dateOfBirth: '2999-01-01' }))).toEqual(FUTURE);
  await t.admin('borrowers').where({ id: b.id }).update({ date_of_birth: '2999-01-01' });
  const read = await t.api().get(`/api/v1/borrowers/${b.id}`).set(bearer(o.token));
  expect([read.status, read.body.data.dateOfBirth]).toEqual([200, '2999-01-01']);
  const same = await patch(b, { fullName: 'Asha Renamed', dateOfBirth: '2999-01-01' });
  expect([same.status, same.body.data.fullName]).toEqual([200, 'Asha Renamed']);
  expect(refusal(await patch(same.body.data, { dateOfBirth: '2999-01-02' }))).toEqual(FUTURE);
  expect((await patch(same.body.data, { dateOfBirth: '1990-01-01' })).status).toBe(200);
});
