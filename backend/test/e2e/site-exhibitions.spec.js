// Exhibition plans (270): an account's own floor plans with walls, windows, light and the works placed — made, saved
// with a version (another window's save is refused), unsafe addresses and broken plans refused, shared by link or
// publicly (looked at without a login, copied by another account), private again.
const WebSocket = require('ws');
const { test, expect, sql } = require('./helpers');
const { PORT } = require('./env');

const H = { Origin: 'https://arthistory.piogino.ch' };
const call = async (user, method, path, form, status) => {
  const res = await user.request[method](`/site/exhibitions${path}`, { headers: H, ...(form ? { form } : {}) });
  expect(res.status(), `${method} ${path}`).toBe(status);
  return status === 204 ? null : res.json();
};
const entry = (url = '/artworks/100001/x') => ({ ref: 'artworks/x', type: 'artwork', title: 'X', url, image: 'https://upload.wikimedia.org/x.jpg' });
const wall = (id, a, b, extra = {}) => ({ id, a, b, t: 0.2, ...extra });
const plan = (items = [], extra = {}) => JSON.stringify({
  v: 1, wallHeight: 5,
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
  // the list carries the walls alone for its small floor plans
  const own = (await call(userA, 'get', '', null, 200)).exhibitions.find((e) => e.id === x.id);
  expect(own.outline.length).toBe(read.plan.walls.length);
  expect(own.outline[0]).toEqual([read.plan.walls[0].a.x, read.plan.walls[0].a.y, read.plan.walls[0].b.x, read.plan.walls[0].b.y]);
  expect(own.plan).toBeUndefined();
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

test('the planner\'s further fields (271): frames, light, visitors, benches, skylights, rails, room heights, the route — and what is refused', async ({ userA }) => {
  const { exhibition: x } = await call(userA, 'post', '', { title: 'Test exhibition fields' }, 201);
  expect(x.plan.wallHeight).toBe(5);   // rooms start 5 m high
  const full = plan([
    { ...work('a'), frame: { style: 'gold', w: 0.06, mat: 0.08, matColor: '#f7f4ec' }, sens: 'high', lux: 50, entry: { ...entry(), meta: { artist: 'Hodler', lender: 'Kunstmuseum Bern' }, size: { w: 0.9, h: 0.7, d: 0.03 }, sens: 'high' } },
    { id: 'b1', kind: 'bench', x: 4, y: 4, rot: 90, w: 1.8, d: 0.5, h: 0.45 },
    { id: 'k1', kind: 'skylight', x: 4, y: 3, w: 2, d: 2, h: 0.3 },
    { id: 'l1', kind: 'light', x: 2, y: 2, w: 0.4, d: 0.4, h: 0.8, power: 1.5 },   // a ceiling light (2026-12-13)
    { id: 'p1', kind: 'visitor', x: 3, y: 2, rot: 180, w: 0.48, d: 0.3, h: 1.72, color: '#3c4a63' },
    { id: 'p2', kind: 'visitor', x: 2, y: 4, w: 0.7, d: 1.2, h: 1.3, who: 'wheelchair' },
    { id: 'r1', kind: 'barrier', x: 5, y: 1, w: 2, d: 0.3, h: 0.9 },
    // a label's lettering (2026-12-15): white, small, centred on a dark panel
    { ...work('t'), kind: 'label', entry: null, at: 5, title: 'Caspar Wolf\nDer Untere Grindelwaldgletscher', text: '1774', color: '#23395b', ink: '#ffffff', size: 0.8, align: 'center' },
  ], { walls: [wall('w1', { x: 0, y: 0 }, { x: 8, y: 0 }, { rail: true }), wall('w2', { x: 8, y: 0 }, { x: 8, y: 6 })],
    rooms: [{ id: 'r1', name: 'Room 1', x: 4, y: 3, h: 7 }], route: ['r1'], showRoute: true, outside: 'city', gap: 0.8, passage: 2.4, narrow: 3, wallColor: '#d9cbb3' });
  const saved = (await call(userA, 'post', `/${x.id}`, { plan: full, version: '1' }, 200)).exhibition;
  expect(saved.work_count).toBe(1);
  const read = (await call(userA, 'get', `/${x.id}`, null, 200)).exhibition.plan;
  expect(read.items[0].frame.style).toBe('gold');
  expect(read.rooms[0].h).toBe(7);
  expect(read.outside).toBe('city');
  expect([read.passage, read.narrow, read.wallColor]).toEqual([2.4, 3, '#d9cbb3']);
  expect(read.items.find((i) => i.id === 'p2').who).toBe('wheelchair');
  expect(read.items.find((i) => i.id === 'l1').power).toBe(1.5);
  const t = read.items.find((i) => i.id === 't');
  expect([t.ink, t.size, t.align, t.title]).toEqual(['#ffffff', 0.8, 'center', 'Caspar Wolf\nDer Untere Grindelwaldgletscher']);
  for (const bad of [
    plan([{ ...work('a'), frame: { style: 'plastic', w: 0.05 } }]),
    plan([{ ...work('a'), sens: 'extreme' }]),
    plan([{ ...work('a'), entry: { ...entry(), meta: { artist: 1 } } }]),
    plan([{ id: 'z', kind: 'dragon', x: 1, y: 1, w: 1, d: 1, h: 1 }]),
    plan([], { outside: 'moon' }),
    plan([], { passage: 0.1 }),
    plan([], { narrow: 'long' }),
    plan([], { wallColor: 'red; x' }),
    plan([{ id: 'v1', kind: 'visitor', x: 1, y: 1, w: 0.7, d: 1.2, h: 1.3, who: 'robot' }]),
    plan([], { route: 'r1' }),
    plan([{ id: 'l2', kind: 'light', x: 1, y: 1, w: 0.4, d: 0.4, h: 0.05, power: 50 }]),
    plan([], { rooms: [{ id: 'r1', name: 'Room', x: 1, y: 1, h: 900 }] }),
    plan([{ ...work('t'), kind: 'label', entry: null, ink: 'white' }]),
    plan([{ ...work('t'), kind: 'label', entry: null, size: 9 }]),
    plan([{ ...work('t'), kind: 'label', entry: null, align: 'justify' }]),
  ]) await call(userA, 'post', `/${x.id}`, { plan: bad, version: '2' }, 422);
  await call(userA, 'post', `/${x.id}/delete`, {}, 204);
});

const socket = async (user, query, origin = H.Origin) => {
  const cookie = user ? (await user.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ') : '';
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/site/exhibitions/live?${query}`, { headers: { Host: `admin.localhost:${PORT}`, Origin: origin, ...(cookie ? { Cookie: cookie } : {}) } });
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

test('editing together (271): invitation, editors, live changes element by element, viewers and strangers', async ({ userA, userB, request }) => {
  const { exhibition: x } = await call(userA, 'post', '', { title: 'Test exhibition together' }, 201);
  await call(userA, 'post', `/${x.id}`, { plan: plan([work('a')]), version: '1' }, 200);
  await call(userB, 'get', `/${x.id}`, null, 404);
  const { edit_code: code } = await call(userA, 'post', `/${x.id}/invite`, { on: '1' }, 200);
  expect(code).toMatch(/^[A-Za-z0-9_-]{16}$/);
  expect((await request.get(`/site/shared/exhibitions/join/${code}`, { headers: H })).status()).toBe(401);
  const invite = await (await userB.request.get(`/site/shared/exhibitions/join/${code}`, { headers: H })).json();
  expect(invite).toEqual({ exhibition: expect.objectContaining({ title: 'Test exhibition together', work_count: 1 }), role: null });
  expect((await userB.request.post(`/site/shared/exhibitions/join/${code}`, { headers: H })).status()).toBe(200);
  // B edits: lists it, opens and saves it; can't share, invite or delete
  expect((await call(userB, 'get', '', null, 200)).editing.map((e) => e.id)).toContain(x.id);
  expect((await call(userB, 'get', `/${x.id}`, null, 200)).exhibition).toEqual(expect.objectContaining({ role: 'editor', version: 2, edit_code: null }));
  await call(userB, 'post', `/${x.id}`, { plan: plan([work('a'), vitrine]), version: '2' }, 200);
  await call(userB, 'post', `/${x.id}/share`, { visibility: 'public' }, 404);
  await call(userB, 'post', `/${x.id}/invite`, { on: '1' }, 404);
  await call(userB, 'post', `/${x.id}/delete`, {}, 204);
  expect(sql(`SELECT count(*) FROM account_exhibitions WHERE id = ${x.id}`)).toBe('1');
  const bId = (await call(userA, 'get', `/${x.id}/editors`, null, 200)).editors[0].id;

  // live: a wall moved by A reaches B; a work on a wall that isn't there is refused (A gets it back as it is)
  const a = await socket(userA, `plan=${x.id}`);
  const b = await socket(userB, `plan=${x.id}`);
  expect([a.status, b.status]).toEqual([101, 101]);
  expect((await b.next('init')).plan.items).toHaveLength(2);
  await a.next('init');
  const moved = wall('w2', { x: 8, y: 0 }, { x: 8, y: 9 });
  a.send({ t: 'ops', seq: 1, ops: [{ c: 'walls', id: 'w2', v: moved }, { c: 'set', id: 'outside', v: 'court' }, { c: 'items', id: 'q', v: { ...work('q'), wall: 'nowhere' } }] });
  const got = await b.next('ops');
  expect(got.ops.map((o) => o.id).sort()).toEqual(['outside', 'w2']);
  expect((await a.next('done')).refused).toEqual([{ c: 'items', id: 'q', v: null }]);
  // a viewer by the share link watches; changes refused
  const link = await call(userA, 'post', `/${x.id}/share`, { visibility: 'link' }, 200);
  const v = await socket(null, `code=${link.share_code}`);
  expect(v.status).toBe(101);
  expect(await v.next('init')).toEqual(expect.objectContaining({ canEdit: false }));
  v.send({ t: 'ops', seq: 1, ops: [{ c: 'set', id: 'gap', v: 1 }] });
  expect(await v.next('error')).toBeTruthy();
  // strangers
  expect((await socket(null, `plan=${x.id}`)).status).toBe(401);
  expect((await socket(userB, `plan=${x.id}`, 'https://evil.example')).status).toBe(403);
  expect((await socket(null, 'code=AAAAAAAAAAAA')).status).toBe(404);
  // saved by the server once everyone has gone, with a new version
  [a, b, v].forEach((c) => c.ws.close());
  await expect.poll(() => sql(`SELECT plan->>'outside' || ' ' || (plan->'walls'->1->'b'->>'y') FROM account_exhibitions WHERE id = ${x.id}`), { timeout: 8000 }).toBe('court 9');
  expect(Number(sql(`SELECT version FROM account_exhibitions WHERE id = ${x.id}`))).toBeGreaterThan(3);

  // removed: gone for B, B's socket refused; ending the link stops joining; leaving
  await call(userA, 'post', `/${x.id}/editors/${bId}/remove`, {}, 204);
  await call(userB, 'get', `/${x.id}`, null, 404);
  expect([401, 403, 404]).toContain((await socket(userB, `plan=${x.id}`)).status);
  await call(userA, 'post', `/${x.id}/invite`, { on: '0' }, 200);
  expect((await userB.request.post(`/site/shared/exhibitions/join/${code}`, { headers: H })).status()).toBe(404);
  const again = (await call(userA, 'post', `/${x.id}/invite`, { on: '1' }, 200)).edit_code;
  await userB.request.post(`/site/shared/exhibitions/join/${again}`, { headers: H });
  await call(userB, 'post', `/${x.id}/leave`, {}, 204);
  await call(userB, 'get', `/${x.id}`, null, 404);
  await call(userA, 'post', `/${x.id}/delete`, {}, 204);
});

test('round 3 (272): a floor plan image re-encoded and kept per plan (owner and editors only, copied with the plan); opening hours, roof, draft texts in the plan', async ({ userA, userB }) => {
  const { exhibition: x } = await call(userA, 'post', '', { title: 'Test exhibition traced' }, 201);
  const png = await require('sharp')({ create: { width: 300, height: 200, channels: 3, background: '#eeeeee' } }).png().toBuffer();
  const up = await call(userA, 'post', `/${x.id}/underlay`, { image: `data:image/png;base64,${png.toString('base64')}` }, 200);
  expect(up.underlay).toEqual(expect.objectContaining({ width: 300, height: 200, v: expect.stringMatching(/^[A-Za-z0-9_-]{8}$/) }));
  const got = await userA.request.get(`/site/exhibitions/${x.id}/underlay`, { headers: H });
  expect(got.status()).toBe(200);
  expect(got.headers()['content-type']).toContain('image/webp');   // stored as the server made it, never as sent
  // another account: neither sees nor replaces it; something that is no picture is refused
  expect((await userB.request.get(`/site/exhibitions/${x.id}/underlay`, { headers: H })).status()).toBe(404);
  await call(userB, 'post', `/${x.id}/underlay`, { image: `data:image/png;base64,${png.toString('base64')}` }, 404);
  await call(userA, 'post', `/${x.id}/underlay`, { image: 'data:image/svg+xml;base64,PHN2Zz4=' }, 422);
  await call(userA, 'post', `/${x.id}/underlay`, { image: `data:image/png;base64,${Buffer.from('not a png').toString('base64')}` }, 422);
  // the plan says where it lies; opening hours, days, the roof, a draft text
  const text = { id: 't', kind: 'text', wall: 'w1', side: 1, at: 2, y: 1.6, w: 1.2, h: 0.9, title: 'Room 1', text: 'Drafted.', draft: true };
  await call(userA, 'post', `/${x.id}`, { plan: plan([text], { underlay: { x: -1, y: -1, w: 24, h: 16, opacity: 0.4, v: up.underlay.v }, open: [9, 17.5], days: 280, roof: 0.6 }), version: '1' }, 200);
  const read = (await call(userA, 'get', `/${x.id}`, null, 200)).exhibition.plan;
  expect([read.underlay.w, read.open, read.days, read.roof, read.items[0].draft]).toEqual([24, [9, 17.5], 280, 0.6, true]);
  for (const bad of [{ underlay: { x: 0, y: 0, w: 0.1, h: 5, v: 'a' } }, { underlay: { x: 0, y: 0, w: 10, h: 5 } }, { open: [18, 9] }, { days: 400 }, { roof: 9 }]) {
    await call(userA, 'post', `/${x.id}`, { plan: plan([], bad), version: '2' }, 422);
  }
  // a copy keeps its image; removing it removes it
  const { exhibition: c } = await call(userA, 'post', `/${x.id}/copy`, {}, 201);
  expect((await userA.request.get(`/site/exhibitions/${c.id}/underlay`, { headers: H })).status()).toBe(200);
  await call(userA, 'post', `/${x.id}/underlay`, { image: '' }, 204);
  expect((await userA.request.get(`/site/exhibitions/${x.id}/underlay`, { headers: H })).status()).toBe(404);
});

test('floors and stairs (2026-12-14): floors kept with their walls, rooms and objects; a stair of a kind, wide; what is refused; the list\'s outline the ground floor\'s', async ({ userA }) => {
  const { exhibition: x } = await call(userA, 'post', '', { title: 'Test exhibition floors' }, 201);
  const stair = { id: 's1', kind: 'stair', stair: 'imperial', flight: 2.4, x: 4, y: 3, rot: 0, w: 5.6, d: 6.15, h: 5.4 };
  const upper = { floors: [{ id: 'f1', name: '1st floor' }, { id: 'f2', name: 'Attic', h: 3 }],
    walls: [wall('w1', { x: 0, y: 0 }, { x: 8, y: 0 }), wall('w2', { x: 8, y: 0 }, { x: 8, y: 6 }), wall('u1', { x: 0, y: 0 }, { x: 8, y: 0 }, { floor: 'f1' })],
    rooms: [{ id: 'r1', name: 'Room 1', x: 4, y: 3 }, { id: 'r2', name: 'Upstairs', x: 4, y: 3, floor: 'f1' }] };
  const full = plan([stair, { id: 'b1', kind: 'bench', x: 4, y: 4, w: 1.8, d: 0.5, h: 0.45, floor: 'f1' }, { ...work('a'), wall: 'u1' }], upper);
  await call(userA, 'post', `/${x.id}`, { plan: full, version: '1' }, 200);
  const read = (await call(userA, 'get', `/${x.id}`, null, 200)).exhibition.plan;
  expect(read.floors.map((f) => f.name)).toEqual(['1st floor', 'Attic']);
  expect(read.items.find((i) => i.id === 's1')).toMatchObject({ stair: 'imperial', flight: 2.4 });
  expect(read.items.find((i) => i.id === 'b1').floor).toBe('f1');
  expect(read.rooms.find((r) => r.id === 'r2').floor).toBe('f1');
  // the list's small floor plan: the ground floor's walls only
  const listed = (await call(userA, 'get', '', null, 200)).exhibitions.find((e) => e.id === x.id);
  expect(listed.outline).toHaveLength(2);
  for (const bad of [
    plan([{ ...stair, stair: 'ladder' }], upper),
    plan([{ ...stair, flight: 0.3 }], upper),
    plan([{ ...stair, flip: 'yes' }], upper),
    plan([{ id: 'b2', kind: 'bench', x: 1, y: 1, w: 1, d: 0.5, h: 0.45, stair: 'spiral' }], upper),
    plan([], { ...upper, floors: [{ id: 'f1', name: '' }] }),
    plan([], { ...upper, floors: [{ id: 'f1', name: 'A' }, { id: 'f1', name: 'B' }] }),
    plan([], { ...upper, floors: [{ id: 'f1', name: 'A', h: 100 }] }),
    plan([], { ...upper, floors: Array.from({ length: 13 }, (_, k) => ({ id: `f${k}`, name: `F${k}` })) }),
    plan([], { ...upper, rooms: [{ id: 'r9', name: 'X', x: 1, y: 1, floor: 5 }] }),
  ]) await call(userA, 'post', `/${x.id}`, { plan: bad, version: '2' }, 422);
  await call(userA, 'post', `/${x.id}/delete`, {}, 204);
});
