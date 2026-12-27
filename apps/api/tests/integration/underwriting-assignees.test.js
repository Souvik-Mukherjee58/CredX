// The members a case may be assigned to, page by page: nobody is out of reach (A4).
import { randomUUID } from 'node:crypto';
import { bearer } from '../helpers/harness.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

describe('GET /underwriting/assignees', () => {
  it('reaches every member who can decide, past the 200 of one page, without repeating anyone', async () => {
    const world = await createUnderwritingWorld();
    const { admin } = world.t;
    const orgId = world.o.orgId;
    const like = await admin('memberships')
      .where({ organization_id: orgId, user_id: world.as.UNDERWRITER.userId })
      .first();
    const people = Array.from({ length: 205 }, (_, i) => ({
      id: randomUUID(),
      // Pairs share a name, so the second key of the order is needed too.
      full_name: `Bulk ${String(Math.floor(i / 2)).padStart(3, '0')}`,
    }));
    const owner = await admin('users').where({ id: world.as.UNDERWRITER.userId }).first();
    await admin('users').insert(people.map((p) => ({ ...owner, ...p, email: `bulk-${p.id}@example.com` })));
    await admin('memberships').insert(people.map((p) => ({ ...like, id: randomUUID(), user_id: p.id })));
    const get = (/** @type {string} */ query) =>
      world.t
        .api()
        .get(`/api/v1/underwriting/assignees${query}`)
        .set(bearer(world.as.SENIOR_UNDERWRITER.token));

    const first = await get('');
    expect(first.body.data).toHaveLength(200);
    /** @type {string[]} */
    const ids = first.body.data.map((/** @type {{ userId: string }} */ m) => m.userId);
    let cursor = first.body.meta.nextCursor;
    while (cursor) {
      const page = await get(`?limit=3&cursor=${encodeURIComponent(cursor)}`);
      expect(page.status).toBe(200);
      ids.push(...page.body.data.map((/** @type {{ userId: string }} */ m) => m.userId));
      cursor = page.body.meta.nextCursor;
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(people.every((p) => ids.includes(p.id))).toBe(true);
    expect((await get('?cursor=rubbish')).status).toBe(400);
    await world.t.close();
  });
});
