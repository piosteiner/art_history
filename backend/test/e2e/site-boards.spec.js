// Boards (268): an account's own canvases — made, saved with a version (another window's save is refused), shared by
// link or publicly (looked at without a login, copied by another account), private again; unsafe addresses refused.
const WebSocket = require('ws');
const { test, expect, sql } = require('./helpers');
const { PORT } = require('./env');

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

// Editing together (269): an invitation link makes editors (they save and rename, never share or delete); the board's
// socket carries every change to everyone in one order, refuses strangers and other sites, lets a shared link watch.
const socket = async (user, query, origin = H.Origin) => {
  const cookie = user ? (await user.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ') : '';
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/site/boards/live?${query}`, { headers: { Host: `admin.localhost:${PORT}`, Origin: origin, ...(cookie ? { Cookie: cookie } : {}) } });
  const got = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  const status = await new Promise((resolve) => {
    ws.once('open', () => resolve(101));
    ws.once('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.once('error', () => resolve(0));
  });
  const next = (t) => expect.poll(() => got.find((m) => m.t === t && !m.seen), { timeout: 5000 }).toBeTruthy()
    .then(() => { const m = got.find((x) => x.t === t && !x.seen); m.seen = true; return m; });
  return { ws, status, next, send: (m) => ws.send(JSON.stringify(m)) };
};

test('editing together: invitation, editors, live changes in one order, viewers and strangers', async ({ userA, userB, request }) => {
  const { board } = await call(userA, 'post', '', { title: 'Test board together' }, 201);
  await call(userA, 'post', `/${board.id}`, { doc: doc([note('n')]), version: '1' }, 200);
  // before an invitation: not B's
  await call(userB, 'get', `/${board.id}`, null, 404);
  const { edit_code: code } = await call(userA, 'post', `/${board.id}/invite`, { on: '1' }, 200);
  expect(code).toMatch(/^[A-Za-z0-9_-]{16}$/);
  expect((await request.get(`/site/shared/boards/join/${code}`, { headers: H })).status()).toBe(401);
  const invite = await (await userB.request.get(`/site/shared/boards/join/${code}`, { headers: H })).json();
  expect(invite).toEqual({ board: expect.objectContaining({ title: 'Test board together', node_count: 1 }), role: null });
  expect(invite.board.id).toBeUndefined();
  expect((await userB.request.post(`/site/shared/boards/join/${code}`, { headers: H })).status()).toBe(200);
  // B: an editor — lists it, opens and saves it; can't share, invite, remove or delete
  expect((await call(userB, 'get', '', null, 200)).editing.map((b) => b.id)).toContain(board.id);
  const asB = (await call(userB, 'get', `/${board.id}`, null, 200)).board;
  expect(asB).toEqual(expect.objectContaining({ role: 'editor', version: 2, edit_code: null }));
  expect((await call(userA, 'get', `/${board.id}`, null, 200)).board).toEqual(expect.objectContaining({ role: 'owner', edit_code: code }));
  await call(userB, 'post', `/${board.id}`, { doc: doc([note('n'), note('m')]), version: '2' }, 200);
  await call(userB, 'post', `/${board.id}/share`, { visibility: 'public' }, 404);
  await call(userB, 'post', `/${board.id}/invite`, { on: '1' }, 404);
  await call(userB, 'post', `/${board.id}/delete`, {}, 204);
  expect(sql(`SELECT count(*) FROM account_boards WHERE id = ${board.id}`)).toBe('1');
  const eds = await call(userA, 'get', `/${board.id}/editors`, null, 200);
  expect(eds.editors).toHaveLength(1);
  const bId = eds.editors[0].id;

  // live: both in, a change from A reaches B (and comes back to A in the same order), B's pointer reaches A
  const a = await socket(userA, `board=${board.id}`);
  const b = await socket(userB, `board=${board.id}`);
  expect([a.status, b.status]).toEqual([101, 101]);
  const initB = await b.next('init');
  expect(initB).toEqual(expect.objectContaining({ canEdit: true }));
  expect(initB.doc.nodes).toHaveLength(2);
  await a.next('init');
  a.send({ t: 'ops', seq: 1, ops: [{ k: 'n', id: 'x', v: { ...note('x'), data: { text: 'Live', color: 'blue' } } }] });
  expect((await b.next('ops')).ops[0].id).toBe('x');
  expect((await a.next('ops')).seq).toBe(1);
  b.send({ t: 'cursor', x: 10, y: 20 });
  expect(await a.next('cursor')).toEqual(expect.objectContaining({ x: 10, y: 20 }));
  // a viewer by the share link watches; changes refused
  const link = await call(userA, 'post', `/${board.id}/share`, { visibility: 'link' }, 200);
  const v = await socket(null, `code=${link.share_code}`);
  expect(v.status).toBe(101);
  expect(await v.next('init')).toEqual(expect.objectContaining({ canEdit: false }));
  v.send({ t: 'ops', seq: 1, ops: [{ k: 'n', id: 'y', v: note('y') }] });
  expect(await v.next('error')).toBeTruthy();
  // strangers: no login, another site, a board not theirs, a wrong code
  expect((await socket(null, `board=${board.id}`)).status).toBe(401);
  expect((await socket(userB, `board=${board.id}`, 'https://evil.example')).status).toBe(403);
  expect((await socket(null, 'code=AAAAAAAAAAAA')).status).toBe(404);
  // saved by the server once everyone has gone
  [a, b, v].forEach((c) => c.ws.close());
  await expect.poll(() => sql(`SELECT doc->'nodes' @> '[{"id": "x"}]' FROM account_boards WHERE id = ${board.id}`), { timeout: 8000 }).toBe('t');

  // the owner removes B: gone from B's list and B's socket refused; a new link; ending it stops joining
  await call(userA, 'post', `/${board.id}/editors/${bId}/remove`, {}, 204);
  await call(userB, 'get', `/${board.id}`, null, 404);
  expect([401, 403, 404]).toContain((await socket(userB, `board=${board.id}`)).status);
  await call(userA, 'post', `/${board.id}/invite`, { on: '0' }, 200);
  expect((await userB.request.post(`/site/shared/boards/join/${code}`, { headers: H })).status()).toBe(404);
  // leaving: B joins again with a new link, then leaves
  const again = (await call(userA, 'post', `/${board.id}/invite`, { on: '1' }, 200)).edit_code;
  expect(again).not.toBe(code);
  await userB.request.post(`/site/shared/boards/join/${again}`, { headers: H });
  await call(userB, 'post', `/${board.id}/leave`, {}, 204);
  await call(userB, 'get', `/${board.id}`, null, 404);
  await call(userA, 'post', `/${board.id}/delete`, {}, 204);
});
