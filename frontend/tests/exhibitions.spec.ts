// Exhibition plans on the site (views/exhibitions/, backend routes/site-exhibitions.js, 270): the admin host is a
// stand-in (VITE_ADMIN_BASE=http://admin.test) answered here by a small in-memory account; the database's search and
// artworks come from the live API through the dev server's proxy, read only.
import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';

interface Fake { id: string; title: string; plan: Record<string, unknown>; version: number; visibility: 'private' | 'link' | 'public'; share_code: string | null }
const CODE = 'ExHiB0123456';
const SHOTS = process.env.XP_SHOTS;

async function account(page: Page, seed?: Record<string, unknown>) {
  const xs: Fake[] = seed ? [{ id: '1', title: 'Seeded', plan: seed, version: 1, visibility: 'private', share_code: null }] : [];
  const saves: Record<string, unknown>[] = [];
  const made: { kind: 'board' | 'set'; title: string; doc?: unknown; entries?: string }[] = [];
  let next = xs.length + 1;
  const underlay: { data: Buffer | null; n: number } = { data: null, n: 0 };
  const cors = () => ({ 'access-control-allow-origin': new URL(page.url() || 'http://localhost:5180').origin, 'access-control-allow-credentials': 'true' });
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors() });
  type W = { a: { x: number; y: number }; b: { x: number; y: number } };
  const meta = (x: Fake) => ({ id: x.id, title: x.title, work_count: 0, visibility: x.visibility, share_code: x.share_code, created_at: '2026-12-12T10:00:00Z', updated_at: '2026-12-12T10:00:00Z',
    outline: ((x.plan.walls ?? []) as W[]).map((w) => [w.a.x, w.a.y, w.b.x, w.b.y]) });
  await page.route(/^http:\/\/admin\.test\/site\//, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors() });
    const path = new URL(req.url()).pathname.replace(/^\/site/, '');
    const form = new URLSearchParams(req.postData() ?? '');
    if (path.startsWith('/shared/exhibitions/')) {
      const x = xs.find((y) => y.share_code === path.split('/')[3]);
      if (!x) return json(route, { error: 'not_found' }, 404);
      return json(route, { exhibition: { title: x.title, owner: 'Hanna', plan: x.plan, work_count: 1, updated_at: '2026-12-12T10:00:00Z', mine: false } });
    }
    // one study set of two artworks and an artist (works from a set)
    if (path === '/sets' && req.method() === 'GET') return json(route, { sets: [{ id: '7', name: 'Hodler and friends', count: 3, visibility: 'private', code: null, topic: null, description: null, created_at: '2026-12-12T10:00:00Z', updated_at: '2026-12-12T10:00:00Z' }], public_name: 'Tester', topics: [], invitations: [] });
    if (path === '/sets/7') return json(route, { set: { id: '7', name: 'Hodler and friends', count: 3, visibility: 'private', code: null }, items: [
      { type: 'artwork', slug: 'bildnis-augustine-dupin', name: 'Bildnis Augustine Dupin', subtitle: 'Ferdinand Hodler, c. 1888', image: null, own: false, added_at: '2026-12-12T10:00:00Z' },
      { type: 'artwork', slug: 'the-starry-night', name: 'The Starry Night', subtitle: 'Vincent van Gogh, 1889', image: null, own: false, added_at: '2026-12-12T10:00:00Z' },
      { type: 'artist', slug: 'ferdinand-hodler', name: 'Ferdinand Hodler', subtitle: null, image: null, own: false, added_at: '2026-12-12T10:00:00Z' },
    ] });
    // one board of two artworks and an artist (works from a board); boards and sets made from an exhibition are kept
    if (path === '/boards' && req.method() === 'GET') return json(route, { boards: [{ id: '3', title: 'Hodler board', node_count: 3, visibility: 'private', share_code: null, created_at: '2026-12-12T10:00:00Z', updated_at: '2026-12-12T10:00:00Z' }], editing: [] });
    if (path === '/boards/3' && req.method() === 'GET') return json(route, { board: { id: '3', title: 'Hodler board', node_count: 3, visibility: 'private', share_code: null, version: 4, role: 'owner', edit_code: null, owner: 'Tester', doc: { v: 1, edges: [], nodes: [
      { id: 'a', type: 'entry', position: { x: 0, y: 0 }, width: 240, data: { entry: { ref: 'artist/ferdinand-hodler', type: 'artist', title: 'Ferdinand Hodler', url: '/artists/ferdinand-hodler' } } },
      { id: 'b', type: 'entry', position: { x: 300, y: 0 }, width: 240, data: { entry: { ref: 'artwork/bildnis-augustine-dupin', type: 'artwork', title: 'Bildnis Augustine Dupin', url: '/artworks/bildnis-augustine-dupin' } } },
      { id: 'c', type: 'entry', position: { x: 600, y: 0 }, width: 240, data: { entry: { ref: 'artwork/the-starry-night', type: 'artwork', title: 'The Starry Night', url: '/artworks/the-starry-night' } } },
      { id: 'n', type: 'note', position: { x: 0, y: 400 }, width: 200, height: 200, data: { text: 'a note' } },
    ] } } });
    if (path === '/boards' && req.method() === 'POST') return json(route, { board: { id: '8', title: form.get('title'), doc: { v: 1, nodes: [], edges: [] }, version: 1, node_count: 0, visibility: 'private', share_code: null } }, 201);
    if (path === '/boards/8' && req.method() === 'POST') { made.push({ kind: 'board', title: '', doc: JSON.parse(form.get('doc')!) as unknown }); return json(route, { board: { id: '8', title: 'x', version: 2, updated_at: '2026-12-12T10:00:00Z', node_count: 1 } }); }
    if (path === '/sets' && req.method() === 'POST') { made.push({ kind: 'set', title: form.get('name')!, entries: form.get('entries')! }); return json(route, { set: { id: '9', name: form.get('name') }, added: { count: 2, added: 2, unknown: 0 } }, 201); }
    if (path === '/me') return json(route, { username: 'tester', role: 'member', cms: false, public_name: 'Tester' });
    if (path === '/exhibitions' && req.method() === 'GET') return json(route, { exhibitions: xs.map(meta), editing: [] });
    if (/^\/exhibitions\/\d+\/editors$/.test(path)) return json(route, { owner: 'Tester', editors: [] });
    if (path === '/exhibitions' && req.method() === 'POST') {
      const x: Fake = { id: String(next++), title: form.get('title')!, plan: { v: 1, wallHeight: 5, walls: [], openings: [], rooms: [], items: [] }, version: 1, visibility: 'private', share_code: null };
      xs.push(x);
      return json(route, { exhibition: { ...meta(x), plan: x.plan, version: 1 } }, 201);
    }
    // the floor plan image (272): kept as sent, given back as it came
    const um = /^\/exhibitions\/(\d+)\/underlay$/.exec(path);
    if (um && req.method() === 'POST') {
      const img = form.get('image') ?? '';
      if (!img) { underlay.data = null; return route.fulfill({ status: 204, headers: cors() }); }
      underlay.data = Buffer.from(img.split(',')[1], 'base64'); underlay.n++;
      return json(route, { underlay: { v: `u${underlay.n}`, width: 800, height: 400 } });
    }
    if (um) return underlay.data ? route.fulfill({ status: 200, contentType: 'image/jpeg', body: underlay.data, headers: cors() }) : json(route, { error: 'not_found' }, 404);
    const m = /^\/exhibitions\/(\d+)(\/share)?$/.exec(path);
    const x = m ? xs.find((y) => y.id === m[1]) : undefined;
    if (!m || !x) return json(route, { error: 'not_found' }, 404);
    if (m[2]) { x.visibility = form.get('visibility') as Fake['visibility']; x.share_code = x.visibility === 'private' ? null : CODE; return json(route, { visibility: x.visibility, share_code: x.share_code }); }
    if (req.method() === 'GET') return json(route, { exhibition: { ...meta(x), plan: x.plan, version: x.version, role: 'owner', edit_code: null, owner: 'Tester' } });
    if (form.has('plan')) {
      if (form.get('version') !== String(x.version)) return json(route, { error: 'changed_elsewhere', exhibition: { version: x.version } }, 409);
      x.plan = JSON.parse(form.get('plan')!) as Record<string, unknown>; x.version++; saves.push(x.plan);
    }
    if (form.has('title')) x.title = form.get('title')!;
    return json(route, { exhibition: { id: x.id, title: x.title, version: x.version, updated_at: '2026-12-12T11:00:00Z', work_count: 0 } });
  });
  // the live socket stays silent here (the page keeps saving over HTTP); the test of editing together plays it
  await page.routeWebSocket(/^ws:\/\/admin\.test\/site\/exhibitions\/live/, () => undefined);
  await page.routeWebSocket(/^ws:\/\/admin\.test\/site\/boards\/live/, () => undefined);
  return { xs, saves, made };
}
type SavedPlan = {
  wallHeight: number; wallColor?: string; walls: { id: string; color?: string }[]; openings: { kind: string }[]; rooms: unknown[]; light?: { hour?: number };
  items: { id: string; kind: string; entry?: { ref: string; meta?: { lender?: string } }; w: number; h: number; frame?: { style: string; w: number; mat?: number }; sens?: string }[];
};
const last = (saves: Record<string, unknown>[]) => saves.at(-1) as unknown as SavedPlan | undefined;

/** the planner panel's tabs (owner 2026-12-12) */
const tabTo = (page: Page, name: string) => page.locator('.xp-ptab', { hasText: name }).click();

test('an exhibition: two rooms from a preset, a window, a wall painted; in 3D a work hung at its real size by walking up to a wall; the light changed', async ({ page }) => {
  test.setTimeout(120000);
  const { saves } = await account(page);
  await page.goto('/exhibitions');
  await page.getByLabel('Name of a new exhibition').fill('Van Gogh in two rooms');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/exhibitions\/1$/);
  await expect(page.locator('.xp-empty')).toContainText('An empty floor');
  await page.getByRole('button', { name: 'Two rooms with a passage' }).click();
  await expect(page.locator('.xp-plan-svg .xp-wall')).toHaveCount(7);
  await expect(page.locator('.xp-plan-svg .xp-room')).toHaveText(['Room 1', 'Room 2']);
  await expect.poll(() => last(saves)?.walls.length).toBe(7);
  // a window in the first room's top wall
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  const top = page.locator('.xp-plan-svg .xp-wall').first();
  const b = (await top.boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height / 2);
  await expect(page.locator('.xp-panel h3')).toHaveText('Window');
  await expect.poll(() => last(saves)?.openings.some((o) => o.kind === 'window')).toBe(true);
  // the wall painted red (one of the museum colours)
  await page.mouse.click(b.x + b.width * 0.2, b.y + b.height / 2);
  await expect(page.locator('.xp-panel h3')).toHaveText('Wall 1');
  await page.locator('.xp-panel button.xp-swatch[data-col="color"][data-val="#a33b2b"]').click();
  await expect.poll(() => last(saves)?.walls.some((w) => w.color === '#a33b2b')).toBe(true);
  await expect(page.getByRole('button', { name: 'Back to the walls\' colour' })).toBeVisible();
  // a colour for all the walls (the whole plan's panel): the wall painted on its own keeps red
  // Esc: back to the tab open before (Works), then Rooms
  await page.keyboard.press('Escape');
  await expect(page.locator('.xp-ptab[aria-selected="true"]')).toHaveText('Works');
  await tabTo(page, 'Rooms');
  await page.locator('.xp-panel button.xp-swatch[data-col="wallColor"][data-val="#d8c3a5"]').click();
  await expect.poll(() => last(saves)?.wallColor).toBe('#d8c3a5');
  expect(last(saves)!.walls.filter((w) => w.color === '#a33b2b')).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Give every wall this colour' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan.png` });
  // 3D: walk in the first room, look at its top wall, hang The Starry Night there
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Walk', exact: true }).click();
  await page.getByRole('button', { name: '+ From the database' }).click();
  await expect(page.locator('.xp-find-q')).toBeFocused();
  await page.locator('.xp-find-q').fill('The Starry Night Gogh');
  await expect(page.locator('.xp-hit').first()).toContainText('Starry Night', { timeout: 15000 });
  await page.locator('.xp-hit').first().click();
  await expect(page.locator('.xp-hint')).toContainText('Click a wall to hang', { timeout: 15000 });
  const c = (await page.locator('.xp-3d-host canvas').boundingBox())!;
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/walk.png` });
  await page.mouse.click(c.x + c.width * 0.2, c.y + c.height / 2);
  await expect(page.locator('.xp-panel h3')).toHaveText('Work');
  await expect.poll(() => last(saves)?.items.find((i) => i.kind === 'work')?.entry?.ref).toBe('artwork/the-starry-night');
  const work = last(saves)!.items.find((i) => i.kind === 'work')!;
  expect(work.w).toBeCloseTo(0.921, 2);   // 73.7 × 92.1 cm
  expect(work.h).toBeCloseTo(0.737, 2);
  // a painting: a plain frame, its details kept for the label and the checklist; rooms are 5 m high
  expect(work.frame).toEqual({ style: 'black', w: 0.05 });
  expect(work.sens).toBe('medium');
  expect(work.entry?.meta?.lender).toBe('Museum of Modern Art');
  expect(last(saves)!.wallHeight).toBe(5);
  // its label beside it, filled in from the record
  await page.getByRole('button', { name: 'Add its label beside it' }).click();
  await expect(page.locator('.xp-panel h3')).toHaveText('Label');
  await expect(page.locator('.xp-panel textarea[data-txt="text"]')).toHaveValue(/Oil on canvas/);
  // the light: evening
  await page.locator('.xp-3d-host canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Look around' }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3d.png` });
  await tabTo(page, 'Rooms');
  await expect(page.locator('.xp-panel')).toContainText('Light');
  await page.locator('.xp-panel input[data-light="hour"]').fill('18');
  await expect.poll(() => last(saves)?.light?.hour).toBe(18);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3d-evening.png` });
});

test('shared by link: walked through without changing it', async ({ page }) => {
  const { xs } = await account(page);
  await page.goto('/exhibitions');
  await page.getByLabel('Name of a new exhibition').fill('Shared');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'One room 10 × 7 m' }).click();
  await page.getByRole('button', { name: /^Share/ }).click();
  await page.getByLabel(/Anyone with the link/).check();
  await expect(page.locator('.board-link input')).toHaveValue(/\/exhibitions\/s\/ExHiB0123456$/);
  await expect.poll(() => (xs[0].plan.walls as unknown[]).length).toBe(4);
  await page.goto(`/exhibitions/s/${CODE}`);
  await expect(page.locator('.board-title-shown')).toHaveText('Shared');
  await expect(page.locator('.xp-tools')).toHaveCount(0);
  await expect(page.locator('.xp-plan-svg .xp-wall')).toHaveCount(4);
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('button', { name: 'Save a copy' })).toBeVisible();
});

// one room 10 × 7 m drawn clockwise (side 1 inside): a window in the south wall, two works too close together on the
// north wall (the second very sensitive and lit at 300 lux), a vitrine by the window with more than fits in it
const ENTRY = (n: number) => ({ ref: `artwork/w${n}`, title: `Work ${n}`, url: `/artworks/10000${n}/w${n}`, image: null, meta: { artist: 'Ferdinand Hodler', date: '1910', medium: 'Oil on canvas', lender: 'Kunstmuseum Bern', inv: `G ${n}` } });
const SEED = {
  v: 1, wallHeight: 5,
  walls: [
    { id: 'n', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, t: 0.2 }, { id: 'e', a: { x: 10, y: 0 }, b: { x: 10, y: 7 }, t: 0.2 },
    { id: 's', a: { x: 10, y: 7 }, b: { x: 0, y: 7 }, t: 0.2 }, { id: 'w', a: { x: 0, y: 7 }, b: { x: 0, y: 0 }, t: 0.2 },
  ],
  openings: [{ id: 'win', wall: 's', kind: 'window', at: 5, w: 1.6, h: 1.8, sill: 0.9 }],
  rooms: [{ id: 'r1', name: 'Hodler', x: 5, y: 3.5 }],
  items: [
    { id: 'a', kind: 'work', wall: 'n', side: 1, at: 3, y: 1.55, w: 1, h: 0.8, entry: ENTRY(1), spot: true, frame: { style: 'black', w: 0.05 }, sens: 'medium' },
    { id: 'b', kind: 'work', wall: 'n', side: 1, at: 4.3, y: 1.55, w: 1, h: 0.8, entry: ENTRY(2), spot: true, lux: 300, frame: { style: 'black', w: 0.05 }, sens: 'high' },
    { id: 'v', kind: 'vitrine', x: 5, y: 6.3, w: 1.2, d: 0.6, h: 0.9, entries: [{ ...ENTRY(3), size: { w: 0.9, h: 0.6, d: 0.01 } }, { ...ENTRY(4), size: { w: 0.9, h: 0.6, d: 0.01 } }], sens: 'high' },
  ],
  light: { ambient: 1, kelvin: 3500, daylight: 1, hour: 12, spots: 1 },
};

test('the curator\'s checks: spacing, too much light, the sun through a window, a vitrine too small; frames, visitors, the route, the print-out', async ({ page }) => {
  test.setTimeout(120000);
  const { saves } = await account(page, structuredClone(SEED));
  await page.goto('/exhibitions/1');
  await expect(page.locator('.xp-plan-svg .xp-wall')).toHaveCount(4);
  await tabTo(page, 'Checks');
  const checks = page.locator('.xp-panel .xp-issues');
  await expect(checks).toContainText('“Work 2”: only 20 cm from “Work 1” (the plan asks for 60 cm)');
  await expect(checks).toContainText(/“Work 2”: ≈ \d+ lux on it — it should get at most 50 lux/);
  await expect(checks).toContainText('“Vitrine”: its contents don\'t fit');
  await expect(checks).toContainText(/“Vitrine”: direct sunlight \d\d:\d\d–\d\d:\d\d/);
  await expect(page.locator('.xp-plan-svg .xp-warn')).toHaveCount(2);   // the second work, the vitrine
  // the vitrine made to fit: wider and deeper until both prints lie in it at their size
  await checks.getByRole('button', { name: /its contents don't fit/ }).click();
  await expect(page.locator('.xp-panel h3')).toHaveText('Vitrine');
  await page.getByRole('button', { name: 'Make it fit' }).click();
  await expect(page.locator('.xp-panel')).not.toContainText('they don\'t fit');
  // a gold frame with a mount for the second work; its spotlight back to what it may have
  await page.locator('.xp-plan-svg [data-item="b"]').click({ force: true, timeout: 10000 });
  await expect(page.locator('.xp-panel h3').first()).toHaveText('Work');
  await page.locator('.xp-panel select[data-sel="frame.style"]').selectOption('gold');
  await page.locator('.xp-panel input[data-cm="frame.mat"]').fill('8');
  await page.locator('.xp-panel input[data-cm="frame.mat"]').press('Enter');
  await page.locator('.xp-panel input[data-num="lux"]').fill('');
  await page.locator('.xp-panel input[data-num="lux"]').press('Enter');
  await expect.poll(() => last(saves)?.items.find((i) => i.id === 'b')?.frame).toEqual({ style: 'gold', w: 0.05, mat: 0.08 });
  await expect(page.locator('.xp-panel')).toContainText('at most 50 lux for it');
  await expect(page.locator('.xp-panel')).not.toContainText('Too much');
  // visitors in front of the works
  await page.keyboard.press('Escape');
  await page.locator('.xp-plan-svg').click({ position: { x: 5, y: 5 } });
  await tabTo(page, 'Visitors & route');
  await page.getByRole('button', { name: 'Add visitors…' }).first().click();
  await page.locator('dialog.site-dialog[open] input').fill('4');
  await page.locator('dialog.site-dialog[open] .site-dialog-ok').click();
  await expect.poll(() => last(saves)?.items.filter((i) => i.kind === 'visitor').length).toBeGreaterThanOrEqual(3);
  await expect(page.locator('.xp-plan-svg .xp-floor-visitor').first()).toBeVisible();
  // the route shown, the rooms numbered
  await page.getByLabel('Show the route').check();
  await expect(page.locator('.xp-plan-svg .xp-room')).toHaveText('1 · Hodler');
  // the print-out: floor plan, the north wall's elevation, the checklist with lenders
  await tabTo(page, 'Works');
  await page.getByRole('button', { name: 'Print or save as PDF' }).click();
  const doc = page.locator('iframe[aria-hidden="true"]');
  await expect(doc).toHaveCount(1);
  const html = await doc.getAttribute('srcdoc');
  expect(html).toContain('Floor plan');
  expect(html).toContain('Wall 1 · Hodler');
  expect(html).toContain('Kunstmuseum Bern');
  expect(html).toContain('Gold 5 cm, mount 8 cm');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/checks.png` });
  // 3D: frames, the vitrine, visitors, the park outside; then the route walked
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(800);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3d-checks.png` });
  await page.getByRole('button', { name: 'Walk the route' }).first().click();
  await expect(page.locator('.xp-hint')).toContainText('Walking the route');
  await page.waitForTimeout(1500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3d-tour.png` });
  await page.keyboard.press('Space');
  await expect(page.locator('.xp-hint')).not.toContainText('Walking the route');
});

test('editing together: the live link brings others\' changes in and sends one\'s own as small steps', async ({ page }) => {
  const sent: { t: string; ops?: { c: string; id: string; v: unknown }[] }[] = [];
  await account(page, structuredClone(SEED));
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => undefined);
  await account(page, structuredClone(SEED));
  await page.routeWebSocket(/^ws:\/\/admin\.test\/site\/exhibitions\/live/, (ws) => {
    const you = { id: 'u7', name: 'Tester', color: '#2a6' }; const hanna = { id: 'u3', name: 'Hanna', color: '#a26' };
    ws.onMessage((m) => sent.push(JSON.parse(String(m))));
    ws.send(JSON.stringify({ t: 'init', plan: SEED, canEdit: true, you, peers: [you, hanna] }));
    setTimeout(() => ws.send(JSON.stringify({ t: 'ops', from: 'u3', seq: 1, ops: [{ c: 'walls', id: 'f1', v: { id: 'f1', a: { x: 3, y: 3 }, b: { x: 7, y: 3 }, t: 0.1, free: true } }] })), 400);
  });
  await page.goto('/exhibitions/1');
  await expect(page.locator('.board-status')).toHaveText('Live · saved as you go');
  await expect(page.locator('.xp-peers')).toContainText('Hanna is here');
  await expect(page.locator('.xp-plan-svg .xp-wall')).toHaveCount(5);   // Hanna's free-standing wall
  await tabTo(page, 'Rooms');
  await page.locator('.xp-panel button.xp-swatch[data-col="floorColor"][data-val="#3d3d3f"]').click();
  await expect.poll(() => sent.flatMap((m) => m.ops ?? []).find((o) => o.id === 'floorColor')).toEqual({ c: 'set', id: 'floorColor', v: '#3d3d3f' });
  // only what changed went out
  expect(sent.flatMap((m) => m.ops ?? []).every((o) => o.c === 'set')).toBe(true);
});

test('too little space for visitors: a corridor and a row of vitrines warned and shaded, a short passage not; the width chosen per plan', async ({ page }) => {
  const W = (id: string, ax: number, ay: number, bx: number, by: number, free = false) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2, ...(free ? { free } : {}) });
  const V = (id: string, x: number) => ({ id, kind: 'vitrine', x, y: 6.8, w: 1.2, d: 0.6, h: 0.9, entries: [] });
  const seed = {
    v: 1, wallHeight: 5, openings: [], rooms: [],
    walls: [W('n', 0, 0, 12, 0), W('e', 12, 0, 12, 8), W('s', 12, 8, 0, 8), W('w', 0, 8, 0, 0),
      W('f', 3, 1.4, 9, 1.4, true),      // 1.20 m from the north wall over 6 m: a corridor
      W('g', 3, 6.8, 4.5, 6.8, true)],   // 1.00 m from the south wall, but only 1.5 m long: a passage
    items: [V('v1', 8), V('v2', 9.3), V('v3', 10.6)],   // a row 80 cm from the south wall, 10 cm apart: one stretch
  };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1');
  await tabTo(page, 'Checks');
  const checks = page.locator('.xp-panel .xp-issues');
  await expect(checks.locator('li')).toHaveCount(2);
  await expect(checks).toContainText('Walls 1 and 5: only 1.20 m apart over 6.00 m — the plan asks for 1.80 m for visitors');
  await expect(checks).toContainText(/(Wall 3 and “Vitrine”|“Vitrine” and wall 3): only 80 cm apart over 3\.\d0 m/);
  await expect(page.locator('.xp-plan-svg .xp-narrow')).toHaveCount(2);
  await expect(page.locator('.xp-plan-svg .xp-wall.xp-warn')).toHaveCount(3);
  // the finding opens the wall, which lists it too
  await checks.getByRole('button', { name: /Walls 1 and 5/ }).click();
  await expect(page.locator('.xp-panel h3').first()).toHaveText(/^(Wall 1|Free-standing wall 5)$/);
  await expect(page.locator('.xp-panel .xp-issues')).toContainText('only 1.20 m apart');
  // a busy exhibition: 3 m — then a width of one's own, 70 cm: nothing left to point out
  await page.keyboard.press('Escape');
  await page.locator('.xp-plan-svg').click({ position: { x: 5, y: 5 } });
  await tabTo(page, 'Visitors & route');
  await page.locator('.xp-panel select[data-passage]').selectOption('busy');
  await tabTo(page, 'Checks');
  await expect(checks).toContainText('the plan asks for 3.00 m for visitors');
  await tabTo(page, 'Visitors & route');
  await page.locator('.xp-panel select[data-passage]').selectOption('own');
  const own = page.locator('.xp-panel input[data-num="passage"]');
  await own.fill('0.7'); await own.press('Enter');
  await expect(page.locator('.xp-plan-svg .xp-narrow')).toHaveCount(0);
  await tabTo(page, 'Checks');
  await expect(page.locator('.xp-panel')).toContainText('Nothing to point out');
  await expect.poll(() => (saves.at(-1) as { passage?: number } | undefined)?.passage).toBe(0.7);
});

test('walls join, never lie on each other; a wall into a door closes it; the eraser; walking keys stay in the 3D view', async ({ page }) => {
  test.setTimeout(90000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = {
    v: 1, wallHeight: 5, rooms: [], items: [],
    walls: [W('n', 0, 0, 12, 0), W('e', 12, 0, 12, 8), W('s', 12, 8, 0, 8), W('w', 0, 8, 0, 0)],
    openings: [{ id: 'd', wall: 'n', kind: 'door', at: 4, w: 1.2, h: 2.4 }],
  };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1');
  const walls = page.locator('.xp-plan-svg .xp-wall');
  await expect(walls).toHaveCount(4);
  // plan metres → screen, from the north and west walls (mitred: 10 cm past each corner)
  const nb = (await walls.nth(0).boundingBox())!; const wb = (await walls.nth(3).boundingBox())!;
  const X = (x: number) => nb.x + ((x + 0.1) / 12.2) * nb.width; const Y = (y: number) => wb.y + ((y + 0.1) / 8.2) * wb.height;
  const saved = () => saves.at(-1) as unknown as { walls: { a: { x: number; y: number }; b: { x: number; y: number } }[]; openings: unknown[]; rooms: unknown[] } | undefined;
  // a wall from the door into the room: the door goes, the north wall is split where they meet
  await page.getByRole('button', { name: 'Wall', exact: true }).click();
  await page.mouse.click(X(4), Y(0)); await page.mouse.click(X(4), Y(3)); await page.keyboard.press('Escape');
  await expect.poll(() => saved()?.walls.length).toBe(6);
  expect(saved()!.openings).toHaveLength(0);
  // a wall drawn on top of the north wall: not added
  await page.getByRole('button', { name: 'Wall', exact: true }).click();
  await page.mouse.click(X(6), Y(0)); await page.mouse.click(X(9), Y(0));
  await expect(page.locator('.xp-hint')).toHaveText('There is a wall there already.');
  await page.keyboard.press('Escape');
  await expect(walls).toHaveCount(6);
  // a room drawn inside against the east wall: the shared stretch once, the east wall split at the new corners
  await page.getByRole('button', { name: 'Room', exact: true }).click();
  await page.mouse.move(X(12), Y(2)); await page.mouse.down(); await page.mouse.move(X(10), Y(4), { steps: 4 }); await page.mouse.move(X(8), Y(6), { steps: 4 }); await page.mouse.up();
  await expect.poll(() => saved()?.walls.length).toBe(11);
  expect(saved()!.rooms).toHaveLength(1);
  // the eraser: the wall into the room goes and the north wall is one again; then the room's name; Ctrl+Z brings it back
  await page.getByRole('button', { name: 'Erase', exact: true }).click();
  await page.mouse.click(X(4), Y(1.5));
  await expect.poll(() => saved()?.walls.length).toBe(9);
  expect(saved()!.walls.some((w) => w.a.x === 0 && w.a.y === 0 && w.b.x === 12 && w.b.y === 0)).toBe(true);
  const name = (await page.locator('.xp-plan-svg .xp-room').first().boundingBox())!;
  await page.mouse.click(name.x + name.width / 2, name.y + name.height / 2);
  await expect.poll(() => saved()?.rooms.length).toBe(0);
  await page.locator('.xp-plan-svg').focus();
  await page.keyboard.press('Control+z');
  await expect.poll(() => saved()?.rooms.length).toBe(1);
  // 3D, walking: W A S D and the right button are the view's, not the browser's
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Walk', exact: true }).click();
  const prevented = await page.locator('.xp-3d-host canvas').evaluate((c) => {
    const k = new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true }); c.dispatchEvent(k);
    c.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true, cancelable: true }));
    const m = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); c.dispatchEvent(m);
    return [k.defaultPrevented, m.defaultPrevented, document.activeElement === c];
  });
  expect(prevented).toEqual([true, true, true]);
  // Space jumps: the view rises and comes down where it was
  const canvas = page.locator('.xp-3d-host canvas');
  await page.waitForTimeout(300);
  const before = await canvas.screenshot();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  expect((await canvas.screenshot()).equals(before)).toBe(false);
  await page.waitForTimeout(1200);
  expect((await canvas.screenshot()).equals(before)).toBe(true);
});

test('works from a study set: opened from the set, hung along the walls at their real size in one go', async ({ page }) => {
  test.setTimeout(90000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = { v: 1, wallHeight: 5, openings: [], items: [], rooms: [{ id: 'r', name: 'Hodler', x: 4, y: 3 }],
    walls: [W('n', 0, 0, 8, 0), W('e', 8, 0, 8, 6), W('s', 8, 6, 0, 6), W('w', 0, 6, 0, 0)] };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1?set=7');
  await expect(page).toHaveURL(/\/exhibitions\/1$/);   // the set's address taken off again
  const panel = page.locator('.xp-panel');
  await expect(panel.locator('h3', { hasText: 'From “Hodler and friends”' })).toBeVisible();
  await expect(panel).toContainText('2 works, 1 other entry (as panels) — 3 still to hang');
  await panel.getByRole('button', { name: 'Hang the 3 entries along the walls' }).click();
  await expect(panel.locator('.xp-set-msg')).toHaveText('Hung 3 entries.', { timeout: 20000 });
  // the set's entries in a lightbox, not a list scrolling inside the panel: all three marked hung, filtered by typing
  await panel.getByRole('button', { name: 'Choose from the set…' }).click();
  const pick = page.locator('.xp-pick');
  await expect(pick).toBeVisible();
  await expect(pick.locator('.xp-set-work.xp-hung')).toHaveCount(3);
  await pick.locator('.xp-pick-q').fill('starry');
  await expect(pick.locator('.xp-set-work')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(pick).toBeHidden();
  const all = await expect.poll(() => ((saves.at(-1) as { items?: unknown[] } | undefined)?.items ?? []).length).toBe(3).then(() =>
    (saves.at(-1) as unknown as { items: { kind: string; entry: { ref: string }; w: number; y: number; frame?: unknown; wall: string; title?: string; text?: string }[] }).items);
  // the artist: a panel about them (owner 2026-12-12: people, institutions, events in an exhibition)
  const hodler = all.find((i) => i.kind === 'text')!;
  expect(hodler.entry.ref).toBe('artist/ferdinand-hodler');
  expect(hodler.title).toBe('Ferdinand Hodler');
  const items = all.filter((i) => i.kind === 'work');
  expect(items.map((i) => i.entry.ref).sort()).toEqual(['artwork/bildnis-augustine-dupin', 'artwork/the-starry-night']);
  const dupin = items.find((i) => i.entry.ref === 'artwork/bildnis-augustine-dupin')!;
  expect(dupin.w).toBeCloseTo(0.315, 2);   // 40.5 × 31.5 cm
  expect(dupin.y).toBe(1.55);
  expect(dupin.frame).toBeTruthy();
  await expect(panel).toContainText('Panels about entries (1)');
  // hung apart as the plan asks: no finding about spacing
  await tabTo(page, 'Checks');
  await expect(panel).toContainText('Nothing to point out');
});


test('the panel\'s tabs; an artist from the search hung as a panel with picture and text, a work placed by a click; the set chooser fits the panel', async ({ page }) => {
  test.setTimeout(90000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = { v: 1, wallHeight: 5, openings: [], items: [], rooms: [{ id: 'r', name: 'Gogh', x: 4, y: 3 }],
    walls: [W('n', 0, 0, 8, 0), W('e', 8, 0, 8, 6), W('s', 8, 6, 0, 6), W('w', 0, 6, 0, 0)] };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1');
  const panel = page.locator('.xp-panel');
  // a long name shown whole while there is room for it
  const title = page.locator('.board-title');
  await title.fill('Blaquier-Arrieta Collection sold at Sotheby\'s, London, 1985');
  expect(await title.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  // Works first: the search on top, the set chooser within the panel's width
  await expect(page.locator('.xp-ptab[aria-selected="true"]')).toHaveText('Works');
  await expect(page.locator('.xp-find-q')).toBeVisible();
  const pb = (await panel.boundingBox())!; const sb = (await page.locator('select[data-fromset]').boundingBox())!;
  expect(sb.x + sb.width).toBeLessThanOrEqual(pb.x + pb.width);
  // the other tabs: the search only under Works
  await tabTo(page, 'Rooms');
  await expect(page.locator('.xp-find')).toBeHidden();
  await expect(panel.locator('input[data-light="hour"]')).toBeVisible();
  await tabTo(page, 'Visitors & route');
  await expect(panel.getByRole('button', { name: 'Add visitors…' })).toBeVisible();
  await tabTo(page, 'Works');
  // an artist: only artists, "Hang" — a panel at the next free place, in the plan view
  await page.locator('.xp-chip', { hasText: 'Artists' }).click();
  await page.locator('.xp-find-q').fill('Vincent van Gogh');
  const hit = page.locator('.xp-find-hit', { hasText: 'Vincent van Gogh' }).first();
  await expect(hit).toContainText('Artist', { timeout: 15000 });
  await hit.locator('.xp-hang1').click();
  await expect(page.locator('.xp-find-msg')).toContainText('Hung “Vincent van Gogh” on wall', { timeout: 15000 });
  const pan = await expect.poll(() => (last(saves)?.items ?? []).find((i) => i.kind === 'text')?.entry?.ref).toBe('artist/vincent-van-gogh')
    .then(() => last(saves)!.items.find((i) => i.kind === 'text')! as unknown as { title: string; text: string; w: number; h: number });
  expect(pan.title).toBe('Vincent van Gogh');
  expect(pan.text.length).toBeGreaterThan(10);
  await expect(panel).toContainText('Panels about entries (1)');
  await expect(hit).toContainText('in the exhibition');
  // its panel: "Panel", the entry linked
  await panel.locator('.xp-works button', { hasText: 'Vincent van Gogh' }).click();
  await expect(panel.locator('h3').first()).toHaveText('Panel');
  await expect(panel.locator('.xp-entry a')).toHaveText('Vincent van Gogh');
  await expect(page.locator('.xp-ptab[aria-selected="true"]')).toHaveText('Works');
  // a work: a click on the hit — 3D, then a click on a wall
  await tabTo(page, 'Works');
  await page.locator('.xp-chip', { hasText: 'Artworks' }).click();
  await page.locator('.xp-find-q').fill('The Starry Night Gogh');
  await page.locator('.xp-find-hit .xp-hit', { hasText: 'Starry Night' }).first().click({ timeout: 15000 });
  await expect(page.locator('.xp-hint')).toContainText('Click a wall to hang', { timeout: 15000 });
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible();
});

test('a work with only the viewer\'s reference image: drawn with it for them in 3D and the panel, never saved into the plan', async ({ page }) => {
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = { v: 1, wallHeight: 5, openings: [], rooms: [], walls: [W('n', 0, 0, 8, 0), W('e', 8, 0, 8, 6), W('s', 8, 6, 0, 6), W('w', 0, 6, 0, 0)],
    items: [{ id: 'm', kind: 'work', wall: 'n', side: -1, at: 4, y: 1.55, w: 0.5, h: 0.4, entry: { ref: 'artwork/from-my-book', title: 'From my book' } }] };
  const { saves } = await account(page, seed);
  const cors = () => ({ 'access-control-allow-origin': new URL(page.url() || 'http://localhost:5180').origin, 'access-control-allow-credentials': 'true' });
  const asked: string[] = [];
  // the account's reference images (backend 184): this work has only one of them — served with the site's CORS
  await page.route(/^http:\/\/admin\.test\/(site\/thumbs|site\/private-images\/5|private-images\/5)/, (route) => {
    const url = route.request().url(); asked.push(url);
    if (url.includes('/thumbs')) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors(), body: JSON.stringify({ images: { 'from-my-book': 'http://admin.test/private-images/5' } }) });
    return route.fulfill({ status: 200, contentType: 'image/png', headers: cors(), body: PNG });
  });
  await page.addInitScript(() => localStorage.setItem('arthistory.account', '1'));   // logged in: the site asks for the account's images
  await page.goto('/exhibitions/1');
  await page.locator('.xp-plan-svg [data-item="m"]').click({ force: true });
  await expect(page.locator('.xp-panel .xp-entry img.own-image')).toBeVisible();
  await expect(page.locator('.xp-own-note')).toContainText('only you see it');
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await expect.poll(() => asked.some((u) => u.startsWith('http://admin.test/site/private-images/5')), { timeout: 15000 }).toBe(true);
  // a change saved: the plan keeps the work without any picture of the account's
  await page.getByRole('tab', { name: 'Floor plan' }).click();
  await tabTo(page, 'Rooms');
  await page.locator('.xp-panel button.xp-swatch[data-col="floorColor"]').first().click();
  await expect.poll(() => saves.length).toBeGreaterThan(0);
  expect(JSON.stringify(saves.at(-1))).not.toContain('private-images');
  expect((last(saves)!.items[0] as { entry: { image?: string } }).entry.image).toBeUndefined();
});

test('a browser that refuses the live socket (Firefox throws in the constructor): the planner still opens and saves over HTTP', async ({ page }) => {
  const { saves } = await account(page);
  await page.addInitScript(() => {
    window.WebSocket = class { constructor() { throw new DOMException('The operation is insecure.', 'SecurityError'); } } as unknown as typeof WebSocket;
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/exhibitions');
  await page.getByLabel('Name of a new exhibition').fill('No sockets here');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.locator('.xp-empty')).toContainText('An empty floor');
  await page.getByRole('button', { name: 'Two rooms with a passage' }).click();
  await expect.poll(() => last(saves)?.walls.length).toBe(7);
  expect(errors).toEqual([]);
});

test('boards, sets and exhibitions lead into each other: a board\'s works planned as an exhibition, hung, then put on a board room by room and made a study set', async ({ page }) => {
  test.setTimeout(120000);
  const { made, saves } = await account(page);
  // a board → "Use it…" → an exhibition with the board's works waiting
  await page.goto('/boards/3');
  await page.locator('.board-use summary').click();
  await page.getByRole('button', { name: 'Plan an exhibition with its works' }).click();
  await expect(page).toHaveURL(/\/exhibitions\/1$/);
  await expect(page.locator('.xp-panel')).toContainText('From “Hodler board”');
  await expect(page.locator('.xp-panel')).toContainText('2 works, 1 other entry (as panels) — 3 still to hang');
  await page.getByRole('button', { name: 'Two rooms with a passage' }).click();
  await page.getByRole('button', { name: 'Hang the 3 entries along the walls' }).click();
  await expect(page.locator('.xp-set-msg')).toContainText('Hung 3 entries.', { timeout: 30000 });
  await expect.poll(() => last(saves)?.items.filter((i) => i.kind === 'work').length).toBe(2);
  // the exhibition → a board: a frame per room with its works
  await page.locator('.board-use summary').click();
  await page.getByRole('button', { name: 'Put its works and entries on a board' }).click();
  await expect(page).toHaveURL(/\/boards\/8$/);
  const doc = made.find((m) => m.kind === 'board')!.doc as { nodes: { type: string; data: { title?: string; entry?: { ref: string } } }[] };
  expect(doc.nodes.filter((n) => n.type === 'entry').map((n) => n.data.entry!.ref).sort()).toEqual(['artist/ferdinand-hodler', 'artwork/bildnis-augustine-dupin', 'artwork/the-starry-night']);
  expect(doc.nodes.filter((n) => n.type === 'frame').length).toBeGreaterThan(0);
  expect(doc.nodes.filter((n) => n.type === 'frame').every((n) => /^Room \d$/.test(n.data.title ?? ''))).toBe(true);
  // … and a study set of its works
  await page.goto('/exhibitions/1');
  await page.locator('.board-use summary').click();
  await page.getByRole('button', { name: 'Make a study set of its works and entries' }).click();
  await expect(page).toHaveURL(/\/sets\/9$/);
  const set = made.find((m) => m.kind === 'set')!;
  expect(set.entries!.split(',').sort()).toEqual(['artist:ferdinand-hodler', 'artwork:bildnis-augustine-dupin', 'artwork:the-starry-night']);
  // the planner's own choice offers boards beside sets
  await page.goto('/exhibitions/1');
  await expect(page.locator('select[data-fromset] optgroup[label="Boards"] option')).toHaveText('Hodler board');
});

test('a bench turned at any angle by its handle; arrow keys nudge it; the tools\' letters work after a click on the plan', async ({ page }) => {
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = {
    v: 1, wallHeight: 5, rooms: [], openings: [],
    walls: [W('n', 0, 0, 12, 0), W('e', 12, 0, 12, 8), W('s', 12, 8, 0, 8), W('w', 0, 8, 0, 0)],
    items: [{ id: 'b1', kind: 'bench', x: 6, y: 0.8, w: 1.8, d: 0.5, h: 0.45 }],
  };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1');
  const bench = page.locator('.xp-plan-svg [data-item="b1"]');
  await bench.click();
  await expect(page.locator('.xp-panel h3').first()).toHaveText('Bench');
  const handle = page.locator('.xp-plan-svg .xp-turn');
  const bb = (await bench.boundingBox())!; const hb = (await handle.boundingBox())!;
  const c = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }; const h = { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };
  const k = Math.hypot(h.x - c.x, h.y - c.y);
  await page.mouse.move(h.x, h.y); await page.mouse.down();
  await page.mouse.move(c.x + k * Math.sin(Math.PI / 6), c.y - k * Math.cos(Math.PI / 6), { steps: 8 });   // 30°
  await page.mouse.up();
  await expect.poll(() => (last(saves)?.items.find((i) => i.id === 'b1') as { rot?: number } | undefined)?.rot).toBeCloseTo(30, -0.5);
  await expect(page.locator('.xp-panel input[data-num="rot"]')).toHaveValue(/^(29|30|31)$/);
  // angles stay between 0° and 359°: 400° is 40°
  await page.locator('.xp-panel input[data-num="rot"]').fill('400');
  await page.locator('.xp-panel input[data-num="rot"]').press('Enter');
  await expect(page.locator('.xp-panel input[data-num="rot"]')).toHaveValue('40');
  await expect.poll(() => (last(saves)?.items.find((i) => i.id === 'b1') as { rot?: number } | undefined)?.rot).toBe(40);
  await page.locator('.xp-plan-svg').focus();
  // nudged: 5 cm, with Shift 50 cm
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => { const b = last(saves)?.items.find((i) => i.id === 'b1') as { x: number; y: number } | undefined; return b && [b.x, b.y]; }).toEqual([6.05, 1.3]);
  // the letters: W the wall tool, V back to select — with the focus on the page, not on a field
  await page.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('w');
  await expect(page.locator('.xp-tool[data-tool="wall"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('v');
  await expect(page.locator('.xp-tool[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.xp-tool[data-tool="wall"] .xp-key')).toHaveText('W');
  // 3D, walking from the middle of the room (6, 4) towards the bench: a double click sits down on it, a step stands up
  await page.getByRole('tab', { name: '3D' }).click();
  const canvas = page.locator('.xp-3d-host canvas');
  await expect(canvas).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Walk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Walk', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const cb = (await canvas.boundingBox())!;
  // the seat's top (0.45 m) 2.8 m ahead — a little behind its middle line —, 1.15 m below the eyes, in a 55° view
  await canvas.dblclick({ position: { x: cb.width / 2, y: cb.height / 2 + (cb.height / 2) * (1.15 / 2.8) / Math.tan((27.5 * Math.PI) / 180) } });
  await expect(page.locator('.xp-hint')).toContainText('Sitting on the bench');
  await page.keyboard.press('w');
  await expect(page.locator('.xp-hint')).not.toContainText('Sitting');
});

test('out of a window with a jump: walking into it stops at the wall, jumping goes through', async ({ page }) => {
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = {
    v: 1, wallHeight: 5, rooms: [], items: [],
    walls: [W('n', 0, 0, 12, 0), W('e', 12, 0, 12, 8), W('s', 12, 8, 0, 8), W('w', 0, 8, 0, 0)],
    openings: [{ id: 'win', wall: 'n', kind: 'window', at: 6, w: 1.6, h: 1.5, sill: 0.9 }],
  };
  await account(page, seed);
  await page.goto('/exhibitions/1');
  await page.getByRole('tab', { name: '3D' }).click();
  const host = page.locator('.xp-3d-host');
  await expect(host.locator('canvas')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Walk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Walk', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const y = async () => Number((await host.getAttribute('data-at'))?.split(',')[1] ?? 99);
  // from the middle (6, 4) north into the window: the wall stops one
  await page.keyboard.down('w');
  await expect.poll(y, { timeout: 20000 }).toBeLessThan(0.5);
  await page.waitForTimeout(1500);
  expect(await y()).toBeGreaterThan(0.2);
  // a jump while walking on: out through the window
  await page.keyboard.press('Space');
  await expect.poll(y, { timeout: 10000 }).toBeLessThan(-0.2);
  await page.keyboard.up('w');
});

test('no jumping out of a window above the ground floor: the wall holds one back', async ({ page }) => {
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2, floor: 'f1' });
  const seed = {
    v: 1, wallHeight: 5, rooms: [], items: [], floors: [{ id: 'f1', name: '1st floor' }],
    walls: [W('n', 0, 0, 12, 0), W('e', 12, 0, 12, 8), W('s', 12, 8, 0, 8), W('w', 0, 8, 0, 0)],
    openings: [{ id: 'win', wall: 'n', kind: 'window', at: 6, w: 1.6, h: 1.5, sill: 0.9 }],
  };
  await account(page, seed);
  // standing on the 1st floor, facing the window
  await page.goto('/exhibitions/1?view=w,6,1.2,0,0,f1');
  const host = page.locator('.xp-3d-host');
  await expect(host.locator('canvas')).toBeVisible({ timeout: 20000 });
  await expect(host).toHaveAttribute('data-level', 'f1', { timeout: 10000 });
  await page.waitForTimeout(800);
  await host.locator('canvas').focus();
  const y = async () => Number((await host.getAttribute('data-at'))?.split(',')[1] ?? 99);
  await page.keyboard.down('w');
  await expect.poll(y, { timeout: 20000 }).toBeLessThan(0.5);
  await page.keyboard.press('Space');
  await page.waitForTimeout(3000);
  expect(await y()).toBeGreaterThan(0.2);
  await page.keyboard.up('w');
});

test('children and wheelchair users: their figures, the heights checked for them, walking as one; visitors stroll to the works', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = {
    v: 1, wallHeight: 5, openings: [], rooms: [{ id: 'r1', name: 'Room 1', x: 6, y: 4 }],
    walls: [W('n', 0, 0, 12, 0), W('e', 12, 0, 12, 8), W('s', 12, 8, 0, 8), W('w', 0, 8, 0, 0)],
    items: [
      { id: 'a', kind: 'work', wall: 'n', side: 1, at: 3, y: 1.55, w: 0.8, h: 1, entry: { ref: 'artwork/x', title: 'X' } },
      { id: 'b', kind: 'work', wall: 's', side: 1, at: 6, y: 1.55, w: 0.8, h: 1, entry: { ref: 'artwork/y', title: 'Y' } },
      { id: 't', kind: 'label', wall: 'n', side: 1, at: 4, y: 1.8, w: 0.2, h: 0.2, title: 'High label' },
      { id: 'v', kind: 'vitrine', x: 8, y: 4, w: 1.6, d: 0.8, h: 1.1, entries: [] },
      { id: 'p1', kind: 'visitor', x: 4, y: 3, w: 0.7, d: 1.2, h: 1.3, who: 'wheelchair' },
      { id: 'p2', kind: 'visitor', x: 5, y: 5, w: 0.36, d: 0.24, h: 1.2, who: 'child' },
      { id: 'p3', kind: 'visitor', x: 7, y: 5, w: 0.48, d: 0.3, h: 1.75 },
    ],
  };
  await account(page, seed);
  await page.goto('/exhibitions/1');
  await tabTo(page, 'Checks');
  const checks = page.locator('.xp-panel .xp-issues');
  await expect(checks).toContainText('“Vitrine”: its top is 1.10 m high — a wheelchair user or a child sees into a case only up to about 90 cm');
  await expect(checks).toContainText('“High label”: reaches up to 1.90 m — read from a wheelchair, a text should stay between 1.00 m and 1.70 m');
  await expect(page.locator('.xp-plan-svg .xp-who-wheelchair .xp-chair')).toHaveCount(1);
  // a visitor's panel: who it is
  await page.locator('.xp-plan-svg [data-item="p3"]').click({ force: true });
  await page.locator('.xp-panel select[data-who]').selectOption('child');
  await expect(page.locator('.xp-panel input[data-num="h"]')).toHaveValue('1.2');
  // 3D: walk as a wheelchair user; the visitors stroll meanwhile
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Walk', exact: true }).click();
  await page.getByLabel('Walk as').selectOption('wheelchair');
  await expect(page.locator('.xp-hint')).toContainText('Walking as a wheelchair user');
  await page.waitForTimeout(4000);
  expect(errors).toEqual([]);
});

test('the museum cat can be petted: it purrs; too much and it walks off', async ({ page }) => {
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = {
    v: 1, wallHeight: 2.2, rooms: [{ id: 'r1', name: 'Room 1', x: 4, y: 3, h: 2.2 }], items: [],   // low walls: the orbit view sees in
    walls: [W('n', 0, 0, 8, 0), W('e', 8, 0, 8, 6), W('s', 8, 6, 0, 6), W('w', 0, 6, 0, 0)], openings: [],
  };
  await account(page, seed);
  await page.goto('/exhibitions/1');
  await page.getByRole('tab', { name: '3D' }).click();
  const host = page.locator('.xp-3d-host');
  await expect(host.locator('canvas')).toBeVisible({ timeout: 20000 });
  // the cat lies as a loaf at first: click it in the orbit view (the hand reaches everywhere)
  const pet = async () => {
    await expect.poll(async () => (await host.getAttribute('data-cat')) ?? '', { timeout: 10000 }).toMatch(/,1$/);
    const box = (await host.boundingBox())!;
    const [cx, cy] = (await host.getAttribute('data-cat'))!.split(',').map(Number);
    await page.mouse.click(box.x + cx, box.y + cy);
  };
  await pet();
  await expect(page.locator('[data-cat="pet"]')).toHaveText(/Prr|Purr/);
  for (let i = 0; i < 6; i++) { await pet(); await page.waitForTimeout(120); }
  await expect(page.locator('[data-cat="enough"]')).toHaveText(/That was enough/);
});

// ---- round 3 (2026-12-12): measuring, the floor plan image, pinching, draft texts, the light over a year, the cutaway,
// touch, links to a view, a video of the route
const W3 = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
const ROOM3 = {
  v: 1, wallHeight: 3,
  walls: [W3('n', 0, 0, 10, 0), W3('e', 10, 0, 10, 7), W3('s', 10, 7, 0, 7), W3('w', 0, 7, 0, 0)], openings: [],
  rooms: [{ id: 'r1', name: 'Room 1', x: 5, y: 3.5 }],
  items: [
    { id: 'pr', kind: 'work', wall: 'n', side: 1, at: 3, y: 1.55, w: 0.5, h: 0.4, sens: 'high', spot: true,
      entry: { ref: 'artwork/not-in-the-database-1', title: 'A print', sens: 'high', meta: { artist: 'Katsushika Hokusai', date: 'c. 1831', medium: 'woodblock print', lender: 'Rijksmuseum' } } },
    { id: 'pa', kind: 'work', wall: 'n', side: 1, at: 6, y: 1.6, w: 0.8, h: 0.6, spot: true,
      entry: { ref: 'artwork/not-in-the-database-2', title: 'A painting', meta: { artist: 'Katsushika Hokusai', date: '1840', medium: 'ink on silk', lender: 'Rijksmuseum' } } },
    { id: 'tx', kind: 'text', wall: 'w', side: -1, at: 3.5, y: 1.6, w: 1.2, h: 0.9, title: 'Room text', text: 'Write the text here (in the panel on the right).' },
  ],
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAFAAAAAoCAIAAADmAupWAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAe0lEQVRoge3XUQ3AUAhDUfx7fBZm4U7EsvDxToIAaKEtc56uqlnvwMBhOCudG45oRaXZ0tk2ScEjSSvRMlk6z0O+pWffMNhSf0Aw65BjuF8hmHXIMRyGs9K54YhWVJotnQtq1jswcBjOSueGI1pRabZ0tk1S8EjS6iMEL/jr3v/0FuqyAAAAAElFTkSuQmCC', 'base64');

test('the floor plan: measuring, a floor plan image scaled by two points, two fingers zoom; a room text drafted from the records; the light in a year', async ({ page }) => {
  const { saves } = await account(page, ROOM3);
  await page.goto('/exhibitions/1');
  const svg = page.locator('.xp-plan-svg');
  await expect(svg.locator('[data-wall]').first()).toBeVisible({ timeout: 20000 });
  const box = (await svg.boundingBox())!;
  // measuring: M, then a drag — the length shown, kept until Esc
  await svg.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('m');
  await expect(page.locator('.xp-tool[data-tool="measure"]')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(box.x + 200, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 400, box.y + 200, { steps: 6 }); await page.mouse.up();
  await expect(svg.locator('.xp-ruler-len')).toHaveText(/^\d+(\.\d+)? m$/);
  await page.keyboard.press('Escape');
  await expect(svg.locator('.xp-ruler')).toHaveCount(0);
  // two fingers apart: closer in
  const before = Number(await page.locator('.xp-plan').getAttribute('data-scale') ?? 0);
  await svg.evaluate((el, b) => {
    const ev = (type: string, id: number, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: b.x + x, clientY: b.y + 300, bubbles: true, isPrimary: id === 11 }));
    ev('pointerdown', 11, 300); ev('pointerdown', 12, 400);
    for (let i = 1; i <= 5; i++) { ev('pointermove', 11, 300 - i * 20); ev('pointermove', 12, 400 + i * 20); }
    ev('pointerup', 11, 200); ev('pointerup', 12, 500);
  }, box);
  const after = Number(await page.locator('.xp-plan').getAttribute('data-scale'));
  expect(after).toBeGreaterThan(before > 0 ? before * 1.5 : 60);
  // a floor plan image: chosen, laid under the walls, then scaled by two points 10 m apart
  const chooser = page.waitForEvent('filechooser');
  await tabTo(page, 'Plan image');
  await page.locator('.xp-panel .xp-upick').click();
  await (await chooser).setFiles({ name: 'plan.png', mimeType: 'image/png', buffer: PNG });
  await expect(svg.locator('image.xp-underlay')).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator('.xp-hint')).toContainText('Set the scale');
  // two points on it, as far apart as half the image is wide (the plan is zoomed in: within the view)
  const ib = (await svg.locator('image.xp-underlay').boundingBox())!;
  const x0 = Math.max(ib.x, box.x) + 20; const y0 = Math.max(ib.y, box.y) + 20;
  await page.mouse.click(x0, y0); await page.mouse.click(x0 + Math.min(300, ib.width / 2), y0);
  await page.locator('.site-dialog input').fill('20');
  await page.locator('.site-dialog').getByRole('button', { name: 'Set the scale' }).click();
  await expect(page.locator('.xp-hint')).toContainText('Scale set');
  // the distance clicked becomes 20 m: the image grows by 20 m over what was clicked
  await expect.poll(async () => (last(saves) as unknown as { underlay?: { w: number } })?.underlay?.w ?? 0).toBeGreaterThan(20);
  // the room text: drafted from what the works' records say, marked, then checked
  await page.keyboard.press('v');
  await svg.locator('[data-item="tx"]').click({ force: true });
  await page.getByRole('button', { name: 'Draft it from the works in this room' }).click();
  await expect(page.locator('.xp-panel textarea[data-txt="text"]')).toHaveValue(/two works by Katsushika Hokusai/, { timeout: 20000 });
  await expect(page.locator('.xp-panel textarea[data-txt="text"]')).toHaveValue(/Rijksmuseum/);
  await expect(page.locator('.xp-draft')).toBeVisible();
  await expect(page.locator('.xp-panel')).toContainText('a draft written from the records');
  await page.getByRole('button', { name: 'Checked — not a draft any more' }).click();
  await expect(page.locator('.xp-draft')).toHaveCount(0);
  // the light in a year: the print's lux hours; fewer days open, fewer lux hours
  await svg.locator('[data-item="pr"]').click({ force: true });
  const yearLine = page.locator('.xp-panel p', { hasText: 'In a year' });
  await expect(yearLine).toContainText('at most 150,000 lx·h');
  const lxOf = async () => Number((await yearLine.textContent())!.match(/≈ ([\d,]+) lx·h/)![1].replace(/,/g, ''));
  const full = await lxOf();
  await svg.click({ position: { x: 5, y: 5 } });
  await tabTo(page, 'Rooms');
  await page.locator('.xp-days').fill('100'); await page.locator('.xp-days').press('Enter');
  await svg.locator('[data-item="pr"]').click({ force: true });
  expect(await lxOf()).toBeLessThan(full / 2);
});

test('3D: walls in front lowered, measuring, a link to a view, walking on a touch screen, playing the day, a video of the route', async ({ page }) => {
  await account(page, ROOM3);
  await page.goto('/exhibitions/1');
  await page.getByRole('tab', { name: '3D' }).click();
  const host = page.locator('.xp-3d-host');
  await expect(host.locator('canvas')).toBeVisible({ timeout: 20000 });
  // the cutaway: from the orbit view some walls come down; walking, none
  await expect.poll(async () => Number(await host.getAttribute('data-cut') ?? 0), { timeout: 10000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Walk', exact: true }).click();
  await expect.poll(async () => Number(await host.getAttribute('data-cut') ?? 9)).toBe(0);
  // measuring: two clicks on the wall ahead
  await page.getByRole('button', { name: 'Measure' }).click();
  const c = (await host.boundingBox())!;
  await page.mouse.click(c.x + c.width * 0.4, c.y + c.height * 0.5);
  await expect(page.locator('.xp-hint')).toContainText('second point');
  await page.mouse.click(c.x + c.width * 0.6, c.y + c.height * 0.5);
  await expect.poll(async () => Number(await page.locator('.xp-hint').getAttribute('data-measured') ?? 0)).toBeGreaterThan(0.2);
  await page.getByRole('button', { name: 'Measure' }).click();
  // with a mouse (a PC, owner 2026-12-12) no stick; a touch: the stick appears; pushing it up walks forward
  await expect(host.locator('.xp-joy')).toBeHidden();
  await host.locator('canvas').dispatchEvent('pointerdown', { pointerId: 5, pointerType: 'touch', clientX: c.x + 20, clientY: c.y + 20, button: 0, buttons: 1 });
  await host.locator('canvas').dispatchEvent('pointerup', { pointerId: 5, pointerType: 'touch', clientX: c.x + 20, clientY: c.y + 20, button: 0 });
  const stick = host.locator('.xp-joy');
  await expect(stick).toBeVisible();
  const sb = (await stick.boundingBox())!;
  const at = async () => Number((await host.getAttribute('data-at'))?.split(',')[1] ?? 99);
  await stick.dispatchEvent('pointerdown', { pointerId: 6, pointerType: 'touch', clientX: sb.x + sb.width / 2, clientY: sb.y + sb.height / 2 });
  await stick.dispatchEvent('pointermove', { pointerId: 6, pointerType: 'touch', clientX: sb.x + sb.width / 2, clientY: sb.y - 10 });
  await expect.poll(at, { timeout: 10000 }).toBeLessThan(3.2);
  await stick.dispatchEvent('pointerup', { pointerId: 6, pointerType: 'touch' });
  // a link to this view: opened, one stands where it was taken
  await page.locator('.xp-more summary').click();
  await page.getByRole('button', { name: 'Copy a link to this view' }).click();
  const link = await page.locator('.xp-hint').getAttribute('data-link');
  expect(link).toMatch(/\/exhibitions\/1\?view=w,/);
  const where = await host.getAttribute('data-at');
  await page.goto(new URL(link!).pathname + new URL(link!).search);
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.xp-3d-host')).toHaveAttribute('data-at', where!);
  await expect(page.getByRole('button', { name: 'Walk', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // playing the day: the hour runs on, the works in the sun named
  await tabTo(page, 'Rooms');
  await page.getByRole('button', { name: '▶ Play the day' }).click();
  await expect(page.locator('.xp-day-now')).toContainText(/1\d:\d\d — /);
  await page.getByRole('button', { name: '■ Stop' }).click();
  // a video of the route: recorded while walking it, saved when it ends (a key ends it early)
  const download = page.waitForEvent('download', { timeout: 30000 });
  await page.locator('.xp-more summary').click();
  await page.getByRole('button', { name: 'Record a video of the route' }).click();
  await expect(page.locator('.xp-hint')).toContainText('Recording the route');
  await page.waitForTimeout(1500);
  await page.locator('.xp-3d-host canvas').press('x');
  expect((await download).suggestedFilename()).toMatch(/^Seeded-route\.(webm|mp4)$/);
});

test('quicker: a search hit dragged onto a wall of the plan, snapped to the wall\'s middle with a guide; the "?" overlay; a small plan in 3D; the list\'s floor plans', async ({ page }) => {
  test.setTimeout(90000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = { v: 1, wallHeight: 5, openings: [], items: [], rooms: [{ id: 'r', name: 'Gogh', x: 4, y: 3 }],
    walls: [W('n', 0, 0, 8, 0), W('e', 8, 0, 8, 6), W('s', 8, 6, 0, 6), W('w', 0, 6, 0, 0)] };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1');
  // every tool and key in one place: "?" opens it, Esc closes it; the button too
  await expect(page.locator('.xp-plan-svg')).toBeVisible();
  await page.keyboard.press('?');
  const help = page.locator('.xp-help');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Tools and keys');
  await expect(help.locator('tr', { hasText: 'Free wall' }).locator('kbd')).toHaveText('F');
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await page.locator('.xp-help-btn').click();
  await expect(help).toBeVisible();
  await help.locator('.xp-help-close').click();
  await expect(help).toBeHidden();
  // a work from the search dragged onto the bottom wall, a quarter of the way along
  await page.locator('.xp-chip', { hasText: 'Artworks' }).click();
  await page.locator('.xp-find-q').fill('The Starry Night Gogh');
  const hit = page.locator('.xp-find-hit', { hasText: 'Starry Night' }).first();
  await expect(hit).toBeVisible({ timeout: 15000 });
  const host = (await page.locator('.xp-plan-host').boundingBox())!;
  const wb = (await page.locator('.xp-plan-svg [data-wall="s"]').first().boundingBox())!;
  await hit.dragTo(page.locator('.xp-plan-host'), { targetPosition: { x: wb.x - host.x + wb.width * 0.25, y: wb.y - host.y + wb.height / 2 } });
  await expect.poll(() => (last(saves)?.items ?? []).find((i) => i.kind === 'work')?.wall, { timeout: 15000 }).toBe('s');
  const work = last(saves)!.items.find((i) => i.kind === 'work')! as unknown as { id: string; at: number; entry: { ref: string } };
  expect(work.entry.ref).toBe('artwork/the-starry-night');
  expect(Math.abs(work.at - 4)).toBeGreaterThan(1);
  // dragged along its wall close to the middle: it snaps there, a guide across the wall while dragging
  const ib = (await page.locator(`.xp-plan-svg [data-item="${work.id}"]`).boundingBox())!;
  await page.mouse.move(ib.x + ib.width / 2, ib.y + ib.height / 2);
  await page.mouse.down();
  await page.mouse.move(wb.x + wb.width / 2 + 10, ib.y + ib.height / 2, { steps: 4 });
  await page.mouse.move(wb.x + wb.width / 2 + 1, ib.y + ib.height / 2, { steps: 2 });
  await expect(page.locator('.xp-plan-svg .xp-guide')).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('.xp-plan-svg .xp-guide')).toHaveCount(0);
  await expect.poll(() => (last(saves)!.items.find((i) => i.id === work.id) as unknown as { at: number }).at).toBe(4);
  // the same rule in 3D also lines a work up with its neighbour's height and 1.55 m (plan.ts wallSnap)
  const sn = await page.evaluate(async () => {
    const path = '/src/views/exhibitions/plan.ts';
    const m = await import(/* @vite-ignore */ path) as { wallSnap: (p: unknown, it: unknown, at: number, y: number) => { at: number; y: number; guideAt: number | null; guideY: number | null } };
    const wall = { id: 'n', a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, t: 0.2 };
    const it = (id: string, at: number, y: number) => ({ id, kind: 'work', wall: 'n', side: 1, at, y, w: 0.5, h: 0.4 });
    const p = { walls: [wall], items: [it('a', 1, 1.8), it('b', 7, 1.5), it('c', 3, 1)] };
    return [m.wallSnap(p, p.items[2], 3.98, 1.78), m.wallSnap(p, p.items[2], 3.2, 1.53), m.wallSnap(p, p.items[2], 3.2, 1.3)];
  });
  expect(sn[0]).toEqual({ at: 4, y: 1.8, guideAt: 4, guideY: 1.8 });
  expect(sn[1]).toEqual({ at: 3.2, y: 1.55, guideAt: null, guideY: 1.55 });
  expect(sn[2]).toEqual({ at: 3.2, y: 1.3, guideAt: null, guideY: null });
  // in 3D a small plan in the corner: the four walls, the work, where one stands
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-mini .mini-wall')).toHaveCount(4, { timeout: 20000 });
  await expect(page.locator('.xp-mini .mini-work')).toHaveCount(1);
  await expect(page.locator('.xp-3d-host')).toHaveAttribute('data-mini', /^\d+,\d+$/);
  // the list of exhibitions: each with its walls drawn small
  await page.goto('/exhibitions');
  await expect(page.locator('.boards-item .xp-thumb path')).toHaveAttribute('d', /^M[\d.]+ [\d.]+L/);
});

test('the panel: Esc and "← Back" leave a selection, texts only taller, wider by its edge; a text too long for its label warned; a plinth on the ground outside', async ({ page }) => {
  test.setTimeout(90000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const long = 'A text far too long for a label of this size. '.repeat(20);   // too long even shrunk to fit (2026-12-15)
  const seed = { v: 1, wallHeight: 4, openings: [], rooms: [{ id: 'r', name: 'Small', x: 2, y: 1.5 }],
    walls: [W('n', 0, 0, 4, 0), W('e', 4, 0, 4, 3), W('s', 4, 3, 0, 3), W('w', 0, 3, 0, 0)],
    items: [{ id: 'lab', kind: 'label', wall: 's', side: 1, at: 2, y: 1.4, w: 0.2, h: 0.12, title: 'Label', text: long },
      { id: 'txt', kind: 'text', wall: 'n', side: -1, at: 2, y: 1.6, w: 0.8, h: 1, title: 'Room text', text: 'Short enough.' }] };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1');
  const panel = page.locator('.xp-panel');
  // the label's text is cut: a finding; the room text fits
  await tabTo(page, 'Checks');
  await expect(panel).toContainText('“Label”: its text doesn\'t fit — the end is cut off (make the label larger');
  await expect(panel).not.toContainText('“Room text”: its text doesn\'t fit');
  // selected from the checks: "← Back" leads back to the tabs; Esc too
  await panel.locator('.xp-issues button', { hasText: 'Label' }).click();
  await expect(panel.locator('h3').first()).toHaveText('Label');
  await panel.getByRole('button', { name: '← Back' }).click();
  await expect(panel.locator('h3').first()).toHaveText(/^Checks/);
  await expect(panel.getByRole('button', { name: '← Back' })).toHaveCount(0);
  await panel.locator('.xp-issues button', { hasText: 'Label' }).click();
  await expect(panel.locator('h3').first()).toHaveText('Label');
  // the text box: only taller, never wider than the panel; Esc in it leaves the selection too
  const ta = panel.locator('textarea[data-txt="text"]');
  expect(await ta.evaluate((el) => getComputedStyle(el).resize)).toBe('vertical');
  await ta.focus();
  await page.keyboard.press('Escape');
  await expect(panel.locator('h3').first()).toHaveText(/^Checks/);
  // made larger: no longer cut
  await panel.locator('.xp-issues button', { hasText: 'Label' }).click();
  await panel.locator('input[data-cm="h"]').fill('60');
  await panel.locator('input[data-cm="h"]').press('Enter');
  await panel.locator('input[data-cm="w"]').fill('40');
  await panel.locator('input[data-cm="w"]').press('Enter');
  await page.keyboard.press('Escape');
  await expect(panel).not.toContainText('its text doesn\'t fit');
  // the panel wider by dragging its left edge; kept for the next visit
  const w0 = (await panel.boundingBox())!.width;
  const g = (await page.locator('.xp-grip').boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + 200);
  await page.mouse.down();
  await page.mouse.move(g.x - 150, g.y + 200, { steps: 5 });
  await page.mouse.up();
  const w1 = (await panel.boundingBox())!.width;
  expect(w1).toBeGreaterThan(w0 + 120);
  await page.reload();
  await expect.poll(async () => Math.round((await page.locator('.xp-panel').boundingBox())!.width)).toBe(Math.round(w1));
  // in 3D a plinth set on the ground outside the building (a statue in the garden)
  await page.getByRole('tab', { name: '3D' }).click();
  const canvas = page.locator('.xp-3d-host canvas');
  await expect(canvas).toBeVisible();
  await page.locator('.xp-add[data-add="plinth"]').click();
  const cb = (await canvas.boundingBox())!;
  await page.mouse.click(cb.x + 40, cb.y + cb.height - 40);
  await expect.poll(() => (last(saves)?.items ?? []).filter((i) => i.kind === 'plinth').length, { timeout: 15000 }).toBe(1);
  const pl = last(saves)!.items.find((i) => i.kind === 'plinth') as unknown as { x: number; y: number };
  expect(pl.x < 0 || pl.x > 4 || pl.y < 0 || pl.y > 3).toBe(true);
});

test('ceiling lights; a work dragged onto another wall in 3D; walking slides along a wall and round a door\'s jamb; visitors rest on a bench', async ({ page }) => {
  test.setTimeout(120000);
  // the visitors' choices made certain: always the first option, a rest as soon as one work was seen
  await page.addInitScript(() => { Math.random = () => 0.01; });
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = { v: 1, wallColor: '#b3a48c', wallHeight: 3.5, rooms: [{ id: 'r', name: 'Room', x: 2.5, y: 2 }],
    openings: [{ id: 'door', wall: 'n', kind: 'door', at: 4.1, w: 1, h: 2.1 }],
    walls: [W('n', 0, 0, 5, 0), W('e', 5, 0, 5, 4), W('s', 5, 4, 0, 4), W('w', 0, 4, 0, 0)],
    items: [{ id: 'wk', kind: 'work', wall: 'n', side: 1, at: 2, y: 1.55, w: 0.6, h: 0.8, spot: true, frame: { style: 'black', w: 0.04 }, entry: { ref: 'artwork/x', title: 'X', image: null } },
      { id: 'b1', kind: 'bench', x: 2.5, y: 2.8, w: 1.8, d: 0.5, h: 0.45 },
      { id: 'v1', kind: 'visitor', x: 1, y: 1.3, w: 0.48, d: 0.3, h: 1.7 },
      { id: 'L1', kind: 'light', x: 1.5, y: 1.5, w: 0.4, d: 0.4, h: 0.8, power: 0.5 }] };
  const { saves } = await account(page, seed);
  await page.goto('/exhibitions/1');
  const panel = page.locator('.xp-panel');
  // a ceiling light: its own panel under Rooms; the room's lamp of its own replaced by it
  await page.locator('.xp-plan-svg [data-item="L1"]').click({ force: true });
  await expect(panel.locator('h3').first()).toHaveText('Ceiling light');
  await expect(page.locator('.xp-ptab[aria-selected="true"]')).toHaveText('Rooms');
  await expect(panel).toContainText('lux straight below it');
  await page.keyboard.press('Escape');
  const lm = await page.evaluate(async (pl) => {
    const path = '/src/views/exhibitions/plan.ts';
    const m = await import(/* @vite-ignore */ path) as { lamps: (p: unknown) => { id?: string }[]; checks: (p: unknown) => { text: string }[] };
    const many = { ...pl, items: Array.from({ length: 17 }, (_, k) => ({ id: `l${String(k)}`, kind: 'light', x: 0.5 + (k % 4), y: 0.5 + Math.floor(k / 4) * 0.7, w: 0.4, d: 0.4, h: 0.05 })) };
    return { one: m.lamps(pl).map((l) => l.id ?? 'room'), many: m.lamps(many).length, dark: m.checks(many).filter((x) => x.text.includes('not lit')).length };
  }, seed);
  expect(lm).toEqual({ one: ['L1'], many: 16, dark: 1 });
  // one more with the tool's key: L, a click on the plan
  await page.locator('.xp-plan-svg').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('l');
  await page.locator('.xp-plan-svg [data-room]').first().click({ force: true });
  await expect.poll(() => (last(saves)?.items ?? []).filter((i) => i.kind === 'light').length).toBe(2);
  // 3D, looking around: the work dragged from its wall onto the right-hand one
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: '3D' }).click();
  const host = page.locator('.xp-3d-host'); const canvas = host.locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(1500);
  const cb = (await canvas.boundingBox())!;
  // the visitor: looks at the work, then sits down on the bench
  await expect(host).toHaveAttribute('data-sitting', '1', { timeout: 60000 });   // slow in a headless browser
  // (the default view of this room: the work on the back wall in the middle, the right-hand wall's face beside the door)
  // (points measured on a canvas 713 px high — the header of one line since 2026-12-28; the view scales with the height)
  await page.mouse.click(cb.x + 404, cb.y + 217);
  await expect(panel.locator('h3').first()).toHaveText('Work');
  await page.mouse.move(cb.x + 404, cb.y + 217);
  await page.mouse.down();
  await page.mouse.move(cb.x + 542, cb.y + 228, { steps: 6 });
  await page.mouse.move(cb.x + 667, cb.y + 237, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => (last(saves)!.items.find((i) => i.id === 'wk') as unknown as { wall: string }).wall).toBe('e');
  // walking: into the back wall, then along it to the right — sliding, not stuck — and out through the door although
  // one meets it off its middle (its jamb leads one in)
  await page.getByRole('button', { name: 'Walk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Walk', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const at = async () => ((await host.getAttribute('data-at')) ?? '0,0').split(',').map(Number);
  await page.keyboard.down('w');
  await expect.poll(async () => (await at())[1], { timeout: 20000 }).toBeLessThan(0.5);
  const x0 = (await at())[0];
  expect(x0).toBeLessThan(3.4);
  await page.keyboard.down('d');
  await expect.poll(async () => (await at())[1], { timeout: 20000 }).toBeLessThan(-0.4);
  await page.keyboard.up('d'); await page.keyboard.up('w');
  expect((await at())[0]).toBeGreaterThan(3.5);
});

test('the roof over walls at an angle: one part along each slanted wall, its edge on the wall\'s outer face — no steps', async ({ page }) => {
  await page.goto('/exhibitions');
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const plan = { v: 1, wallHeight: 4, openings: [], items: [], rooms: [{ id: 'r', name: 'Room', x: 4, y: 3 }],
    walls: [W('a', 0, 0, 6, 0), W('b', 6, 0, 9, 4), W('c', 9, 4, 9, 7), W('d', 9, 7, 0, 8), W('e', 0, 8, 0, 0)] };
  const parts = await page.evaluate(async (pl) => {
    const m = await import(/* @vite-ignore */ '/src/views/exhibitions/plan.ts') as { roofParts: (p: unknown) => { y0: number; y1: number; r?: [number, number] }[] };
    return m.roofParts(pl);
  }, plan);
  expect(parts.length).toBeLessThan(10);   // 25 cm strips each, before
  // the slanted wall from (6, 0) to (9, 4): its outer face is the centre line moved 10 cm outward
  const slant = parts.find((c) => c.y1 - c.y0 > 2 && c.r && c.r[1] - c.r[0] > 2)!;
  expect(slant).toBeTruthy();
  const face = (y: number) => 6 + (y * 3) / 4 + 0.1 * (5 / 4);
  expect(slant.r![0]).toBeCloseTo(face(slant.y0), 2);
  expect(slant.r![1]).toBeCloseTo(face(slant.y1), 2);
});

test('floors and stairs: a floor added above with the outer walls, a wide stair placed and its kind chosen; walked up onto the floor above and back down', async ({ page }) => {
  test.setTimeout(240000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = { v: 1, wallHeight: 3.5, openings: [{ id: 'win', wall: 'e', kind: 'window', at: 7, w: 1.5, h: 1.5, sill: 0.9 }], items: [],
    rooms: [{ id: 'r', name: 'Hall', x: 3, y: 6.5 }], walls: [W('n', 0, 0, 6, 0), W('e', 6, 0, 6, 14), W('s', 6, 14, 0, 14), W('w', 0, 14, 0, 0)] };
  const { saves } = await account(page, seed);
  type Lvl = { id: string; name: string };
  type St = { id: string; kind: string; stair?: string; flight?: number; x: number; y: number; w: number; d: number; h: number; floor?: string };
  const saved = () => last(saves) as unknown as { floors?: Lvl[]; walls: { id: string; floor?: string }[]; openings: { wall: string; kind: string }[]; items: St[] } | undefined;
  await page.goto('/exhibitions/1');
  const panel = page.locator('.xp-panel');
  // one floor: no floor buttons yet, only "+ Floor"
  await expect(page.locator('.xp-floor-btn')).toHaveCount(0);
  await page.locator('.xp-floor-add summary').click();
  await page.locator('[data-addfloor="walls"]').click();
  await expect(page.locator('.xp-floor-btn')).toHaveText(['1st floor', 'Ground floor']);
  await expect(page.locator('.xp-floor-btn[aria-pressed="true"]')).toHaveText('1st floor');
  await expect.poll(() => saved()?.floors?.length).toBe(1);
  const up = saved()!.floors![0].id;
  // its walls: the four outer walls copied, with the window
  expect(saved()!.walls.filter((w) => w.floor === up)).toHaveLength(4);
  expect(saved()!.openings.filter((o) => o.kind === 'window')).toHaveLength(2);
  // back to the ground floor: a stair with the tool's key (T), placed at the room's name
  await page.locator('.xp-floor-btn', { hasText: 'Ground floor' }).click();
  await page.locator('.xp-plan-svg').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('t');
  await page.locator('.xp-plan-svg [data-room]').first().click({ force: true });
  await expect.poll(() => saved()?.items.filter((i) => i.kind === 'stair').length).toBe(1);
  // (its middle lies under the room's name: clicked near its foot)
  await page.keyboard.press('Escape');
  const stairAt = page.locator('.xp-plan-svg .xp-floor-stair');
  const pick = async () => { const b = (await stairAt.boundingBox())!; await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.8); };
  await pick();
  await expect(panel.locator('h3').first()).toHaveText('Stair');
  // six kinds to choose from; wide (2.4 m) to begin with; up to the 1st floor: 3.5 m + the slab
  await expect(panel.locator('.xp-stair-style')).toHaveCount(6);
  await expect(panel).toContainText('Up to the 1st floor');
  let st = saved()!.items.find((i) => i.kind === 'stair')!;
  expect(st.flight).toBe(2.4);
  expect(st.h).toBeCloseTo(3.9, 3);
  // a half turn (U): shorter, wider
  await panel.locator('[data-stair="half"]').click();
  await expect.poll(() => saved()!.items.find((i) => i.kind === 'stair')!.stair).toBe('half');
  st = saved()!.items.find((i) => i.kind === 'stair')!;
  expect(st.d).toBeLessThan(7); expect(st.w).toBeGreaterThan(4.8);
  await expect(page.locator('.xp-plan-svg .xp-floor-stair .xp-tread')).not.toHaveCount(0);
  // on the floor above: its hole outlined
  await page.locator('.xp-floor-btn', { hasText: '1st floor' }).click();
  await expect(page.locator('.xp-plan-svg .xp-void')).not.toHaveCount(0);
  // back to a straight one, for the walk
  await page.locator('.xp-floor-btn', { hasText: 'Ground floor' }).click();
  await pick();
  await panel.locator('[data-stair="straight"]').click();
  await expect.poll(() => saved()!.items.find((i) => i.kind === 'stair')!.stair).toBe('straight');
  st = saved()!.items.find((i) => i.kind === 'stair')!;
  // a stair without a floor above is a finding
  const found = await page.evaluate(async (s) => {
    const m = await import(/* @vite-ignore */ '/src/views/exhibitions/plan.ts') as { checksAll: (p: unknown) => { text: string }[] };
    return m.checksAll({ v: 1, wallHeight: 3.5, walls: [], openings: [], rooms: [], items: [s] }).map((x) => x.text);
  }, st);
  expect(found.some((t) => t.includes('leads to no floor'))).toBe(true);
  // walking: from in front of its foot straight up — the height climbs, at the top one is on the 1st floor; back down
  const foot = st.y + st.d / 2;
  await page.goto(`/exhibitions/1?view=w,${String(st.x)},${String(Math.min(13.5, foot + 0.4))},0,0`);
  const host = page.locator('.xp-3d-host');
  await expect(host.locator('canvas')).toBeVisible({ timeout: 20000 });
  await expect(host).toHaveAttribute('data-mode', 'walk');
  await page.waitForTimeout(800);
  await host.locator('canvas').focus();
  const z = async () => Number((await host.getAttribute('data-z')) ?? '0');
  // every floor is built already: changing floors builds nothing again (it used to rebuild the scene — a felt pause)
  const builds = await host.getAttribute('data-builds');
  // (Shift: faster — a headless browser draws few frames a second)
  await page.keyboard.down('Shift'); await page.keyboard.down('w');
  await expect.poll(z, { timeout: 60000 }).toBeGreaterThan(1.5);
  await expect(host).toHaveAttribute('data-level', up, { timeout: 60000 });
  await expect.poll(z, { timeout: 5000 }).toBeCloseTo(3.9, 1);
  await page.keyboard.up('w');
  // the panel went along to the floor one walked onto
  await expect(page.locator('.xp-floor-btn[aria-pressed="true"]')).toHaveText('1st floor');
  await page.waitForTimeout(500);
  expect(await host.getAttribute('data-builds')).toBe(builds);
  await page.keyboard.down('s');
  await expect(host).toHaveAttribute('data-level', '', { timeout: 30000 });
  await expect.poll(z, { timeout: 60000 }).toBeLessThan(0.05);
  await page.keyboard.up('s'); await page.keyboard.up('Shift');
  await expect(page.locator('.xp-floor-btn[aria-pressed="true"]')).toHaveText('Ground floor');
});

test('a stair whose top meets a wall below the doorway it leads into: walked up all the same (owner 2026-12-15 — down worked, up did not)', async ({ page }) => {
  test.setTimeout(180000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number, floor?: string) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2, ...(floor ? { floor } : {}) });
  const box = (f?: string) => [W(`n${f ?? ''}`, 0, 0, 6, 0, f), W(`e${f ?? ''}`, 6, 0, 6, 14, f), W(`s${f ?? ''}`, 6, 14, 0, 14, f), W(`w${f ?? ''}`, 0, 14, 0, 0, f)];
  // the stair climbs north (−y) from y 12 to y 4; just beyond its top a wall across — solid on the ground floor, with
  // a doorway on the 1st floor
  const seed = { v: 1, wallHeight: 3.5, floors: [{ id: 'f1', name: '1st floor' }], rooms: [{ id: 'r', name: 'Hall', x: 3, y: 9 }],
    walls: [...box(), W('x', 0, 3.75, 6, 3.75), ...box('f1'), W('xf1', 0, 3.75, 6, 3.75, 'f1')],
    openings: [{ id: 'o', wall: 'xf1', kind: 'opening', at: 3, w: 2.4, h: 3.2 }],
    items: [{ id: 'st', kind: 'stair', stair: 'straight', flight: 2.4, x: 3, y: 8, w: 2.4, d: 8.01, h: 3.9 }] };
  await account(page, seed);
  await page.goto('/exhibitions/1?view=w,3,12.4,0,0');
  const host = page.locator('.xp-3d-host');
  await expect(host.locator('canvas')).toBeVisible({ timeout: 20000 });
  await expect(host).toHaveAttribute('data-mode', 'walk');
  await page.waitForTimeout(800);
  await host.locator('canvas').focus();
  const z = async () => Number((await host.getAttribute('data-z')) ?? '0');
  await page.keyboard.down('Shift'); await page.keyboard.down('w');
  await expect(host).toHaveAttribute('data-level', 'f1', { timeout: 90000 });
  await expect.poll(z, { timeout: 5000 }).toBeCloseTo(3.9, 1);
  await page.keyboard.up('w');
  // and back down
  await page.keyboard.down('s');
  await expect(host).toHaveAttribute('data-level', '', { timeout: 60000 });
  await page.keyboard.up('s'); await page.keyboard.up('Shift');
});

test('a label\'s lettering (owner 2026-12-15): a two-line heading, shrunk to fit or made taller, size, alignment, text colour — automatic on a dark panel', async ({ page }) => {
  test.setTimeout(90000);
  const W = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, t: 0.2 });
  const seed = { v: 1, wallHeight: 4, openings: [], rooms: [{ id: 'r', name: 'Small', x: 2, y: 1.5 }],
    walls: [W('n', 0, 0, 4, 0), W('e', 4, 0, 4, 3), W('s', 4, 3, 0, 3), W('w', 0, 3, 0, 0)],
    items: [{ id: 'lab', kind: 'label', wall: 's', side: 1, at: 2, y: 1.4, w: 0.2, h: 0.12, title: 'Caspar Wolf\nDer Untere Grindelwaldgletscher mit Lütschine und dem Mettenberg',
      text: '1774\noil paint, canvas\n53.5 × 81 cm\nKunst Museum Winterthur | Reinhart am Stadtgarten, Inv. OR 478\n'.repeat(3) }] };
  const { saves } = await account(page, seed);
  type L = { h: number; size?: number; align?: string; ink?: string; color?: string };
  const lab = () => (last(saves) as unknown as { items: (L & { id: string })[] } | undefined)?.items.find((i) => i.id === 'lab');
  await page.goto('/exhibitions/1');
  const panel = page.locator('.xp-panel');
  await tabTo(page, 'Checks');
  await panel.locator('.xp-issues button', { hasText: 'Caspar Wolf' }).click();
  await expect(panel.locator('h3').first()).toHaveText('Label');
  // the heading keeps its two lines
  await expect(panel.locator('textarea[data-txt="title"]')).toHaveValue(/^Caspar Wolf\nDer Untere/);
  // size, alignment, text colour; "Automatic" again: white on a dark panel
  await panel.locator('.xp-seg [data-tsize="1.25"]').click();
  await expect.poll(() => lab()?.size).toBe(1.25);
  await expect(panel.locator('.xp-seg [data-tsize="1.25"]')).toHaveAttribute('aria-pressed', 'true');
  await panel.locator('[data-align="center"]').click();
  await expect.poll(() => lab()?.align).toBe('center');
  await panel.locator('button[data-col="ink"][data-val="#7a2e2a"]').click();
  await expect.poll(() => lab()?.ink).toBe('#7a2e2a');
  await panel.locator('[data-ink-auto]').click();
  await expect.poll(() => lab()?.ink).toBeUndefined();
  await panel.locator('button[data-col="color"][data-val="#23395b"]').click();
  await expect.poll(() => lab()?.color).toBe('#23395b');
  await expect(panel.locator('input[data-col="ink"]')).toHaveValue('#ffffff');
  // too long even at the smallest size: said, and a height that fits offered
  await panel.locator('.xp-seg [data-tsize=""]').click();
  await expect.poll(() => lab() && 'size' in lab()!).toBe(false);
  const fit = panel.locator('.xp-fit');
  await expect(fit).toContainText('even at the smallest size');
  await fit.getByRole('button', { name: /Make it fit/ }).click();
  await expect.poll(() => lab()?.h ?? 0).toBeGreaterThan(0.2);
  await expect(fit).toBeHidden();
  await page.keyboard.press('Escape');
  await tabTo(page, 'Checks');
  await expect(panel).not.toContainText('its text doesn\'t fit');
});
