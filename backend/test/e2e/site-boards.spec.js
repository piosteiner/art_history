// Boards (268): an account's own canvases — made, saved with a version (another window's save is refused), shared by
// link or publicly (looked at without a login, copied by another account), private again; unsafe addresses refused.
const { test, expect, sql } = require('./helpers');

const H = { Origin: 'https://arthistory.piogino.ch' };
const call = async (user, method, path, form, status) => {
  const res = await user.request[method](`/site/boards${path}`, { headers: H, ...(form ? { form } : {}) });
  expect(res.status(), `${method} ${path}`).toBe(status);
  return status === 204 ? null : res.json();
};
const doc = (nodes, edges = []) => JSON.stringify({ v: 1, nodes, edges, grid: { show: true, snap: true } });
const card = (id, x, url = '/artworks/100001/x') => ({ id, type: 'entry', position: { x, y: 0 }, width: 240,
  data: { entry: { ref: 'artworks/x', type: 'artwork', title: 'X', url, image: 'https://upload.wikimedia.org/x.jpg' } } });
const note = (id) => ({ id, type: 'note', position: { x: 0, y: 300 }, width: 200, height: 200, data: { text: 'Idea', color: 'yellow' } });
test.afterAll(() => sql("DELETE FROM account_boards WHERE title LIKE 'Test board%'"));

test('own boards: made, saved with a version, conflicting save refused, unsafe addresses refused, copied, deleted', async ({ userA, userB, request }) => {
  const { board } = await call(userA, 'post', '', { title: 'Test board Arles' }, 201);
  expect(board).toEqual(expect.objectContaining({ title: 'Test board Arles', version: 1, node_count: 0, visibility: 'private' }));
  const saved = (await call(userA, 'post', `/${board.id}`, { doc: doc([card('a', 0), note('b')], [{ id: 'l', type: 'line', source: 'a', target: 'b', data: { label: 'idea' } }]), version: '1' }, 200)).board;
  expect(saved).toEqual(expect.objectContaining({ version: 2, node_count: 2 }));
  const read = (await call(userA, 'get', `/${board.id}`, null, 200)).board;
  expect(read.doc.edges[0].data.label).toBe('idea');
  // another window still at version 1: refused, told the version now
  const stale = await call(userA, 'post', `/${board.id}`, { doc: doc([]), version: '1' }, 409);
  expect(stale).toEqual({ error: 'changed_elsewhere', board: expect.objectContaining({ version: 2 }) });
  // a new name alone needs no version
  expect((await call(userA, 'post', `/${board.id}`, { title: 'Test board Arles 1888' }, 200)).board).toEqual(expect.objectContaining({ title: 'Test board Arles 1888', version: 2 }));
  // what could harm a viewer of a shared board: script addresses, data: pictures; lines to nothing; not a board at all
  await call(userA, 'post', `/${board.id}`, { doc: doc([card('a', 0, 'javascript:alert(1)')]), version: '2' }, 422);
  await call(userA, 'post', `/${board.id}`, { doc: doc([{ id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { src: 'data:image/png;base64,AAAA' } }]), version: '2' }, 422);
  await call(userA, 'post', `/${board.id}`, { doc: doc([note('b')], [{ id: 'l', source: 'b', target: 'gone' }]), version: '2' }, 422);
  await call(userA, 'post', `/${board.id}`, { doc: '{"nodes": 1}', version: '2' }, 422);
  // a timeline (step 2): kept with its years and rows, refused without years
  const tl = { id: 't', type: 'timeline', position: { x: 0, y: 0 }, width: 1600, height: 480, data: { title: 'Arles', from: 1885, to: 1891, lanes: ['Vincent', 'Paul'] } };
  await call(userA, 'post', `/${board.id}`, { doc: doc([{ ...tl, data: { title: 'x', from: 'soon', to: 1891 } }]), version: '2' }, 422);
  const withTl = (await call(userA, 'post', `/${board.id}`, { doc: doc([card('a', 0), note('b'), tl], [{ id: 'l', type: 'line', source: 'a', target: 'b', data: { label: 'idea' } }]), version: '2' }, 200)).board;
  expect(withTl).toEqual(expect.objectContaining({ version: 3, node_count: 3 }));
  expect((await call(userA, 'get', `/${board.id}`, null, 200)).board.doc.nodes[2].data).toEqual(tl.data);
  // only the owner's: another account doesn't see, change or delete it; no login: nothing
  expect((await call(userB, 'get', '', null, 200)).boards.map((b) => b.id)).not.toContain(board.id);
  await call(userB, 'get', `/${board.id}`, null, 404);
  await call(userB, 'post', `/${board.id}`, { title: 'x' }, 404);
  await call(userB, 'post', `/${board.id}/delete`, {}, 204);
  expect(sql(`SELECT count(*) FROM account_boards WHERE id = ${board.id}`)).toBe('1');
  expect((await request.get('/site/boards', { headers: H })).status()).toBe(401);
  await call(userA, 'post', '', { title: ' ' }, 422);
  // a copy of one's own
  const copy = (await call(userA, 'post', `/${board.id}/copy`, {}, 201)).board;
  expect(copy).toEqual(expect.objectContaining({ title: 'Test board Arles 1888 (copy)', node_count: 3 }));
  expect((await call(userA, 'get', '', null, 200)).boards.map((b) => b.id)).toEqual(expect.arrayContaining([board.id, copy.id]));
  await call(userA, 'post', `/${copy.id}/delete`, {}, 204);
  await call(userA, 'post', `/${board.id}/delete`, {}, 204);
  expect(sql(`SELECT count(*) FROM account_boards WHERE id IN (${board.id}, ${copy.id})`)).toBe('0');
});

test('shared boards: by link without a login, listed when public, copied by another account, private ends the link', async ({ userA, userB, request }) => {
  const { board } = await call(userA, 'post', '', { title: 'Test board shared' }, 201);
  await call(userA, 'post', `/${board.id}`, { doc: doc([note('n')]), version: '1' }, 200);
  const link = await call(userA, 'post', `/${board.id}/share`, { visibility: 'link' }, 200);
  expect(link.share_code).toMatch(/^[A-Za-z0-9_-]{12}$/);
  const look = await request.get(`/site/shared/boards/${link.share_code}`, { headers: H });
  expect(look.status()).toBe(200);
  const seen = (await look.json()).board;
  expect(seen).toEqual(expect.objectContaining({ title: 'Test board shared', mine: false }));
  expect(seen.id).toBeUndefined();
  expect(seen.doc.nodes[0].data.text).toBe('Idea');
  // a link isn't listed; public is
  const listed = async () => (await (await request.get('/site/shared/boards', { headers: H })).json()).boards.map((b) => b.share_code);
  expect(await listed()).not.toContain(link.share_code);
  const pub = await call(userA, 'post', `/${board.id}/share`, { visibility: 'public' }, 200);
  expect(pub.share_code).toBe(link.share_code);   // the same link stays
  expect(await listed()).toContain(link.share_code);
  // another account takes a copy of its own; a visitor can't
  expect((await request.post(`/site/shared/boards/${link.share_code}/copy`, { headers: H })).status()).toBe(401);
  const res = await userB.request.post(`/site/shared/boards/${link.share_code}/copy`, { headers: H });
  expect(res.status()).toBe(201);
  const theirs = (await res.json()).board;
  expect((await call(userB, 'get', `/${theirs.id}`, null, 200)).board.doc.nodes).toHaveLength(1);
  // private: the link is gone for good
  await call(userA, 'post', `/${board.id}/share`, { visibility: 'private' }, 200);
  expect((await request.get(`/site/shared/boards/${link.share_code}`, { headers: H })).status()).toBe(404);
  await call(userA, 'post', `/${board.id}/share`, { visibility: 'nobody' }, 422);
  await call(userB, 'post', `/${theirs.id}/delete`, {}, 204);
  await call(userA, 'post', `/${board.id}/delete`, {}, 204);
});
