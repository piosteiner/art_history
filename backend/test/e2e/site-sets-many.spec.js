// A selection into a study set at once, and sets and start-map views connected (265, owner 2026-12-09): a filtered list
// becomes a new set or goes into one (owner and full rights only, unknown entries counted, at most MAX_ITEMS); a saved
// view can show a set — one of the account's own or one it is a member of.
const { test, expect, sql } = require('./helpers');

const H = { Origin: 'https://arthistory.piogino.ch' };
const call = async (user, method, path, form, status = 200) => {
  const res = await user.request[method](`/site${path}`, { headers: H, ...(form ? { form } : {}) });
  expect(res.status()).toBe(status);
  return status === 204 ? null : res.json();
};
const cleanup = () => sql(`DELETE FROM account_views WHERE name LIKE 'Test many%'; DELETE FROM study_sets WHERE name LIKE 'Test many%';
  UPDATE admin_users SET public_name = NULL WHERE public_name LIKE 'Test Many %';
  DELETE FROM artworks WHERE slug LIKE 'test-many-%'; DELETE FROM artists WHERE slug LIKE 'test-many-%'`);
test.beforeAll(() => {
  cleanup();
  sql(`INSERT INTO artists (slug, name) VALUES ('test-many-a', 'Amalie Manyfold'), ('test-many-b', 'Bruno Manyfold');
       INSERT INTO artworks (slug, title, creator_id) VALUES ('test-many-work', 'The Many', entity_id('artist', 'test-many-a'))`);
});
test.afterAll(cleanup);

test('a selection: a new set made with it, more added at once; unknown entries counted, twice = once', async ({ userA }) => {
  const made = await call(userA, 'post', '/sets', { name: 'Test many Swiss', entries: 'artist:test-many-a,artist:test-many-b,artist:no-such-one,nonsense:ignored' }, 201);
  expect(made.set.count).toBe(2);
  expect(made.added).toEqual({ count: 2, added: 2, unknown: 1 });
  const more = await call(userA, 'post', `/sets/${made.set.id}/items/many`, { entries: 'artist:test-many-a,artwork:test-many-work' });
  expect(more).toEqual({ count: 3, added: 1, unknown: 0 });
  await call(userA, 'post', `/sets/${made.set.id}/items/many`, { entries: '' }, 422);
  const { items } = await call(userA, 'get', `/sets/${made.set.id}`);
  expect(items.map((i) => i.slug)).toEqual(['test-many-a', 'test-many-b', 'test-many-work']);
});

test('adding many: a member with full rights may, viewers and approval members may not, strangers see nothing', async ({ userA, userB }) => {
  const { set } = await call(userA, 'post', '/sets', { name: 'Test many shared' }, 201);
  await call(userA, 'post', `/sets/${set.id}/share`, { visibility: 'shared', public_name: 'Test Many Owner' });
  await call(userB, 'post', `/sets/${set.id}/items/many`, { entries: 'artist:test-many-a' }, 404);
  const join = async (rights) => {
    sql(`DELETE FROM study_set_members WHERE set_id = ${set.id}`);
    const { link } = await call(userA, 'post', `/sets/${set.id}/links`, { rights }, 201);
    await call(userB, 'post', `/shared/join/${link.code}`, { public_name: 'Test Many Member' }, 201);
  };
  await join('approval');
  await call(userB, 'post', `/sets/${set.id}/items/many`, { entries: 'artist:test-many-a' }, 403);
  await join('full');
  expect((await call(userB, 'post', `/sets/${set.id}/items/many`, { entries: 'artist:test-many-a,artist:test-many-b' })).count).toBe(2);
});

test('a view shows a set: own or a member\'s set only, cleared with an empty value; a long query is kept', async ({ userA, userB }) => {
  const { set } = await call(userA, 'post', '/sets', { name: 'Test many viewed', entries: 'artist:test-many-a' }, 201);
  const long = `artists=${Array.from({ length: 400 }, (_, i) => `test-many-artist-number-${i}`).join(',')}`;   // ≈ 11,000 characters
  const { view } = await call(userA, 'post', '/views', { name: 'Test many view', query: long, set_id: set.id }, 201);
  expect(view).toEqual(expect.objectContaining({ set_id: String(set.id), set_name: 'Test many viewed', query: new URLSearchParams(long).toString() }));
  // another account can't point its view at a set it isn't a member of
  await call(userB, 'post', '/views', { name: 'Test many theirs', query: 'all=', set_id: set.id }, 422);
  const cleared = (await call(userA, 'post', `/views/${view.id}`, { set_id: '' })).view;
  expect(cleared.set_id).toBeNull();
  expect((await call(userA, 'post', `/views/${view.id}`, { set_id: set.id })).view.set_name).toBe('Test many viewed');
  // the set deleted: the view stays, without it
  await call(userA, 'post', `/sets/${set.id}/delete`, {}, 204);
  expect((await call(userA, 'get', '/views')).views.find((v) => v.id === view.id).set_id).toBeNull();
});
