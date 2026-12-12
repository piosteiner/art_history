// Exhibition plans (270): an account's own floor plans with walls, windows, light and the works placed — made, saved
// with a version (another window's save is refused), unsafe addresses and broken plans refused, shared by link or
// publicly (looked at without a login, copied by another account), private again.
const { test, expect, sql } = require('./helpers');

const H = { Origin: 'https://arthistory.piogino.ch' };
const call = async (user, method, path, form, status) => {
  const res = await user.request[method](`/site/exhibitions${path}`, { headers: H, ...(form ? { form } : {}) });
  expect(res.status(), `${method} ${path}`).toBe(status);
  return status === 204 ? null : res.json();
};
const entry = (url = '/artworks/100001/x') => ({ ref: 'artworks/x', type: 'artwork', title: 'X', url, image: 'https://upload.wikimedia.org/x.jpg' });
const wall = (id, a, b, extra = {}) => ({ id, a, b, t: 0.2, ...extra });
const plan = (items = [], extra = {}) => JSON.stringify({
  v: 1, wallHeight: 4,
  walls: [wall('w1', { x: 0, y: 0 }, { x: 8, y: 0 }, { color: '#9c2f2a' }), wall('w2', { x: 8, y: 0 }, { x: 8, y: 6 })],
  openings: [{ id: 'o1', wall: 'w1', kind: 'window', at: 2, w: 1.4, h: 1.6, sill: 0.9 }],
  rooms: [{ id: 'r1', name: 'Room 1', x: 4, y: 3 }],
  light: { ambient: 1, kelvin: 3500, daylight: 1, hour: 14, spots: 1 },
  items,
  ...extra,
});
const work = (id, url) => ({ id, kind: 'work', wall: 'w1', side: 1, at: 5, y: 1.55, w: 0.9, h: 0.7, entry: entry(url), spot: true });
const vitrine = { id: 'v', kind: 'vitrine', x: 4, y: 3, rot: 0, w: 1.2, d: 0.6, h: 0.9, entries: [entry(), entry()] };
test.afterAll(() => sql("DELETE FROM account_exhibitions WHERE title LIKE 'Test exhibition%'"));

test('own plans: made, saved with a version, conflicting save refused, broken plans refused, copied, deleted', async ({ userA, userB, request }) => {
  const { exhibition: x } = await call(userA, 'post', '', { title: 'Test exhibition Arles' }, 201);
  expect(x).toEqual(expect.objectContaining({ title: 'Test exhibition Arles', version: 1, work_count: 0, visibility: 'private' }));
  const saved = (await call(userA, 'post', `/${x.id}`, { plan: plan([work('a'), vitrine]), version: '1' }, 200)).exhibition;
  expect(saved).toEqual(expect.objectContaining({ version: 2, work_count: 3 }));
  const read = (await call(userA, 'get', `/${x.id}`, null, 200)).exhibition;
  expect(read.plan.walls[0].color).toBe('#9c2f2a');
  expect(read.plan.openings[0]).toEqual(expect.objectContaining({ kind: 'window', sill: 0.9 }));
  expect(read.plan.light.hour).toBe(14);
  // another window still at version 1: refused, told the version now
  const stale = await call(userA, 'post', `/${x.id}`, { plan: plan(), version: '1' }, 409);
  expect(stale).toEqual({ error: 'changed_elsewhere', exhibition: expect.objectContaining({ version: 2 }) });
  // a new name alone needs no version
  expect((await call(userA, 'post', `/${x.id}`, { title: 'Test exhibition Arles 1888' }, 200)).exhibition).toEqual(expect.objectContaining({ title: 'Test exhibition Arles 1888', version: 2 }));
  // what could harm a viewer of a shared plan or break the 3D view
  await call(userA, 'post', `/${x.id}`, { plan: plan([work('a', 'javascript:alert(1)')]), version: '2' }, 422);
  await call(userA, 'post', `/${x.id}`, { plan: plan([], { walls: [wall('w1', { x: 0, y: 0 }, { x: 8, y: 0 }, { color: 'red;x' })] }), version: '2' }, 422);
  await call(userA, 'post', `/${x.id}`, { plan: plan([], { light: { ambient: 99, kelvin: 3500, daylight: 1, hour: 14, spots: 1 } }), version: '2' }, 422);
  await call(userA, 'post', `/${x.id}`, { plan: plan([{ ...work('a'), wall: 'gone' }]), version: '2' }, 422);
  await call(userA, 'post', `/${x.id}`, { plan: '{"walls": 1}', version: '2' }, 422);
  // only the owner's: another account doesn't see, change or delete it; no login: nothing
  expect((await call(userB, 'get', '', null, 200)).exhibitions.map((e) => e.id)).not.toContain(x.id);
  await call(userB, 'get', `/${x.id}`, null, 404);
  await call(userB, 'post', `/${x.id}`, { title: 'x' }, 404);
  await call(userB, 'post', `/${x.id}/delete`, {}, 204);
  expect(sql(`SELECT count(*) FROM account_exhibitions WHERE id = ${x.id}`)).toBe('1');
  expect((await request.get('/site/exhibitions', { headers: H })).status()).toBe(401);
  await call(userA, 'post', '', { title: ' ' }, 422);
  // a copy of one's own
  const copy = (await call(userA, 'post', `/${x.id}/copy`, {}, 201)).exhibition;
  expect(copy).toEqual(expect.objectContaining({ title: 'Test exhibition Arles 1888 (copy)', work_count: 3 }));
  await call(userA, 'post', `/${copy.id}/delete`, {}, 204);
  await call(userA, 'post', `/${x.id}/delete`, {}, 204);
  expect(sql(`SELECT count(*) FROM account_exhibitions WHERE id IN (${x.id}, ${copy.id})`)).toBe('0');
});

test('shared plans: by link without a login, listed when public, copied by another account, private ends the link', async ({ userA, userB, request }) => {
  const { exhibition: x } = await call(userA, 'post', '', { title: 'Test exhibition shared' }, 201);
  await call(userA, 'post', `/${x.id}`, { plan: plan([work('a')]), version: '1' }, 200);
  const link = await call(userA, 'post', `/${x.id}/share`, { visibility: 'link' }, 200);
  expect(link.share_code).toMatch(/^[A-Za-z0-9_-]{12}$/);
  const look = await request.get(`/site/shared/exhibitions/${link.share_code}`, { headers: H });
  expect(look.status()).toBe(200);
  const seen = (await look.json()).exhibition;
  expect(seen).toEqual(expect.objectContaining({ title: 'Test exhibition shared', mine: false }));
  expect(seen.id).toBeUndefined();
  expect(seen.plan.items[0].entry.title).toBe('X');
  const listed = async () => (await (await request.get('/site/shared/exhibitions', { headers: H })).json()).exhibitions.map((e) => e.share_code);
  expect(await listed()).not.toContain(link.share_code);
  await call(userA, 'post', `/${x.id}/share`, { visibility: 'public' }, 200);
  expect(await listed()).toContain(link.share_code);
  expect((await request.post(`/site/shared/exhibitions/${link.share_code}/copy`, { headers: H })).status()).toBe(401);
  const res = await userB.request.post(`/site/shared/exhibitions/${link.share_code}/copy`, { headers: H });
  expect(res.status()).toBe(201);
  const theirs = (await res.json()).exhibition;
  expect((await call(userB, 'get', `/${theirs.id}`, null, 200)).exhibition.plan.items).toHaveLength(1);
  await call(userA, 'post', `/${x.id}/share`, { visibility: 'private' }, 200);
  expect((await request.get(`/site/shared/exhibitions/${link.share_code}`, { headers: H })).status()).toBe(404);
  await call(userB, 'post', `/${theirs.id}/delete`, {}, 204);
  await call(userA, 'post', `/${x.id}/delete`, {}, 204);
});
