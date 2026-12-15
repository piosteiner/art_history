// Boards on the site (views/boards.ts, board-adapter.ts; backend routes/site-boards.js, 268): the admin host is a
// stand-in (playwright.config.ts: VITE_ADMIN_BASE=http://admin.test) answered here by a small in-memory account; the
// database's search and entries come from the live API through the dev server's proxy, read only.
import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';

interface FakeBoard { edit_code?: string | null; editors?: { id: string; name: string; added_at: string }[]; id: string; title: string; doc: { v: 1; nodes: { type: string; data: Record<string, unknown> }[]; edges: unknown[] }; version: number; visibility: 'private' | 'link' | 'public'; share_code: string | null }
const CODE = 'BoArD0123456';
const INVITE = 'InViTe0123456789';

async function account(page: Page, { login = true, clash = false } = {}) {
  const boards: FakeBoard[] = [];
  const saves: FakeBoard['doc'][] = [];
  let conflict = clash;
  let next = 1;
  const others: FakeBoard = { id: '90', title: 'Arles 1888', version: 3, visibility: 'link', share_code: CODE,
    doc: { v: 1, nodes: [{ id: 'n', type: 'note', position: { x: 0, y: 0 }, width: 200, height: 200, data: { text: 'The yellow house' } }] as never, edges: [] } };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body),
    headers: { 'access-control-allow-origin': new URL(page.url() || 'http://localhost:5180').origin, 'access-control-allow-credentials': 'true' } });
  const meta = (b: FakeBoard) => ({ id: b.id, title: b.title, node_count: b.doc.nodes.length, visibility: b.visibility, share_code: b.share_code, created_at: '2026-12-11T10:00:00Z', updated_at: '2026-12-11T10:00:00Z' });
  await page.route(/^http:\/\/admin\.test\/site\//, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' } });
    const path = new URL(req.url()).pathname.replace(/^\/site/, '');
    const form = new URLSearchParams(req.postData() ?? '');
    if (path.startsWith('/shared/boards/join/')) {
      if (path.split('/')[4] !== INVITE) return json(route, { error: 'not_found' }, 404);
      if (!login) return json(route, { error: 'not_logged_in' }, 401);
      const theirs = boards.find((x) => x.id === '90');
      if (req.method() === 'POST') { if (!theirs) boards.push({ ...others, editors: [{ id: '7', name: 'Tester', added_at: '2026-12-12T10:00:00Z' }] }); return json(route, { id: '90' }); }
      return json(route, { board: { title: others.title, owner: 'Hanna', node_count: 1, id: theirs ? '90' : undefined }, role: theirs ? 'editor' : null });
    }
    if (path.startsWith('/shared/boards/')) {
      const code = path.split('/')[3];
      if (code !== CODE) return json(route, { error: 'not_found' }, 404);
      if (path.endsWith('/copy')) {
        if (!login) return json(route, { error: 'not_logged_in' }, 401);
        const b: FakeBoard = { ...others, id: String(next++), title: `${others.title} (copy)`, visibility: 'private', share_code: null };
        boards.push(b);
        return json(route, { board: { ...meta(b), doc: b.doc, version: 1 } }, 201);
      }
      return json(route, { board: { title: others.title, owner: 'Hanna', doc: others.doc, node_count: 1, updated_at: '2026-12-10T10:00:00Z', mine: false } });
    }
    if (!login) return json(route, { error: 'not_logged_in' }, 401);
    if (path === '/me') return json(route, { username: 'tester', role: 'member', cms: false, public_name: 'Tester' });
    if (path === '/boards' && req.method() === 'GET') return json(route, { boards: boards.filter((x) => x.id !== '90').map(meta),
      editing: boards.filter((x) => x.id === '90').map((x) => ({ id: x.id, title: x.title, node_count: x.doc.nodes.length, updated_at: '2026-12-11T10:00:00Z', owner: 'Hanna' })) });
    if (path === '/boards' && req.method() === 'POST') {
      const b: FakeBoard = { id: String(next++), title: form.get('title')!, doc: { v: 1, nodes: [], edges: [] }, version: 1, visibility: 'private', share_code: null };
      boards.push(b);
      return json(route, { board: { ...meta(b), doc: b.doc, version: 1 } }, 201);
    }
    const m = /^\/boards\/(\d+)(\/share|\/delete|\/copy|\/invite|\/editors|\/leave)?$/.exec(path);
    const b = m ? boards.find((x) => x.id === m[1]) : undefined;
    if (!m || !b) return json(route, { error: 'not_found' }, 404);
    if (m[2] === '/invite') { b.edit_code = form.get('on') === '1' ? INVITE : null; return json(route, { edit_code: b.edit_code }); }
    if (m[2] === '/editors') return json(route, { owner: b.id === '90' ? 'Hanna' : 'Tester', editors: b.editors ?? [] });
    if (m[2] === '/leave') { boards.splice(boards.indexOf(b), 1); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' } }); }
    if (m[2] === '/share') { b.visibility = form.get('visibility') as FakeBoard['visibility']; b.share_code = b.visibility === 'private' ? null : CODE; return json(route, { visibility: b.visibility, share_code: b.share_code }); }
    if (m[2] === '/delete') { boards.splice(boards.indexOf(b), 1); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' } }); }
    if (req.method() === 'GET') return json(route, { board: { ...meta(b), doc: b.doc, version: b.version, role: b.id === '90' ? 'editor' : 'owner',
      edit_code: b.id === '90' ? null : b.edit_code ?? null, owner: b.id === '90' ? 'Hanna' : 'Tester' } });
    if (form.has('title')) b.title = form.get('title')!;
    if (form.has('doc')) {
      if (conflict) { conflict = false; b.version += 5; return json(route, { error: 'changed_elsewhere', board: { version: b.version, updated_at: '2026-12-11T11:00:00Z' } }, 409); }
      if (form.get('version') !== String(b.version)) return json(route, { error: 'changed_elsewhere', board: { version: b.version } }, 409);
      b.doc = JSON.parse(form.get('doc')!) as FakeBoard['doc'];
      b.version++;
      saves.push(b.doc);
    }
    return json(route, { board: { id: b.id, title: b.title, version: b.version, updated_at: '2026-12-11T11:00:00Z', node_count: b.doc.nodes.length } });
  });
  return { boards, saves };
}

test('logged out: what boards are, and a log-in', async ({ page }) => {
  await account(page, { login: false });
  await page.goto('/boards');
  await expect(page.locator('h1')).toHaveText('Boards');
  await expect(page.locator('.boards-page')).toContainText('endless canvas');
  await expect(page.getByRole('link', { name: 'Log in' }).first()).toBeVisible();
});

test('a board: made, an entry found and added with its relationships, a note — saved as it changes', async ({ page }) => {
  const { boards, saves } = await account(page);
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Van Gogh in Arles');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/boards\/1$/);
  await expect(page.locator('.board-title')).toHaveValue('Van Gogh in Arles');
  await expect(page.locator('.pb-root')).toBeVisible();
  // an empty board says what to do; adding from the database is a labelled button, not only an icon
  await expect(page.locator('.pb-empty-board')).toContainText('An empty board');
  await expect(page.locator('.pb-add-db')).toHaveText('Add artworks, artists, places…');
  if (process.env.BOARD_SHOTS) await page.screenshot({ path: `${process.env.BOARD_SHOTS}/empty.png` });
  // the database's search on the board (live API)
  await page.getByRole('button', { name: 'Add from the database (Ctrl+K)' }).click();
  await page.locator('.pb-search input').fill('Vincent van Gogh');
  await expect(page.locator('.pb-hits li').first()).toContainText('Gogh');
  await page.locator('.pb-search input').press('Enter');
  await page.keyboard.press('Escape');
  const card = page.locator('.pb-entry').first();
  await expect(card).toContainText('Artist');
  // its relationships, grouped; two of them onto the board with labelled lines
  await card.getByRole('button', { name: /Add related/ }).click();
  const drawer = page.locator('.pb-related');
  await expect(drawer.locator('li').first()).toBeVisible();
  await drawer.locator('li input[type=checkbox]').nth(0).check();
  await drawer.locator('li input[type=checkbox]').nth(1).check();
  await drawer.getByRole('button', { name: 'Add (2)' }).click();
  await expect(page.locator('.pb-entry')).toHaveCount(3);
  await expect(page.locator('.pb-line-label')).toHaveCount(2);
  await drawer.getByRole('button', { name: 'Cancel' }).click();
  // a note of one's own
  await page.locator('.react-flow__pane').click({ position: { x: 60, y: 60 } });
  await page.keyboard.press('n');
  await page.locator('.react-flow__pane').click({ position: { x: 120, y: 120 } });
  await page.keyboard.type('Gauguin arrives in October');
  await page.keyboard.press('Escape');   // ends the writing
  // saved a moment later, with the version it was based on
  await expect.poll(() => saves.at(-1)?.nodes.length ?? 0).toBe(4);
  const last = saves.at(-1)!;
  expect(last.nodes.filter((n) => n.type === 'entry')).toHaveLength(3);
  expect(JSON.stringify(last)).toContain('Gauguin arrives in October');
  expect(last.edges).toHaveLength(2);
  await expect(page.locator('.board-status')).toHaveText('Saved');
  // the name
  await page.locator('.board-title').fill('Arles, 1888');
  await page.locator('.board-title').press('Enter');
  await expect.poll(() => boards[0].title).toBe('Arles, 1888');
});

test('sharing: by link, the link shown; a shared board read only, "Save a copy" for another account', async ({ page }) => {
  await account(page);
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('To share');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: /^Share/ }).click();
  await page.getByLabel(/Anyone with the link/).check();
  await expect(page.getByLabel('Link to the board')).toHaveValue(new RegExp(`/boards/s/${CODE}$`));
  // someone else's board by its link: to look at, no tools
  await page.goto(`/boards/s/${CODE}`);
  await expect(page.locator('.board-title-shown')).toHaveText('Arles 1888');
  await expect(page.locator('.pb-note')).toContainText('The yellow house');
  await expect(page.locator('.pb-toolbar')).toHaveCount(0);
  await expect(page.locator('.pb-badge')).toHaveText('View only');
  await page.getByRole('button', { name: 'Save a copy' }).click();
  await expect(page).toHaveURL(/\/boards\/\d+$/);
  await expect(page.locator('.board-title')).toHaveValue('Arles 1888 (copy)');
  await expect(page.locator('.pb-toolbar')).toBeVisible();
});

test('saved in another window meanwhile: asked, and "Load the other version" shows it', async ({ page }) => {
  await account(page, { clash: true });
  await page.addLocatorHandler(page.locator('dialog.site-dialog[open]'), async (d) => { await d.locator('.site-dialog-ok').click(); });
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Clash');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.locator('.pb-root')).toBeVisible();
  await page.keyboard.press('n');
  await page.locator('.react-flow__pane').click({ position: { x: 200, y: 200 } });
  await page.keyboard.type('mine');
  await page.keyboard.press('Escape');   // ends the writing
  // the stand-in refuses the first save (409); loading the other version brings the board as stored — empty
  await expect(page.locator('.board-status')).toHaveText('Saved');
  await expect(page.locator('.pb-note')).toHaveCount(0);
});

test('step 2: a provenance as a chain, the cards connected, a timeline arranged by the cards\' dates', async ({ page }) => {
  const { saves } = await account(page);
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Starry Night');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.locator('.pb-root')).toBeVisible();
  await page.getByRole('button', { name: 'Add from the database (Ctrl+K)' }).click();
  await page.locator('.pb-search input').fill('The Starry Night Gogh');
  await expect(page.locator('.pb-hits li').first()).toContainText('Starry Night');
  await page.locator('.pb-search input').press('Enter');
  await page.keyboard.press('Escape');
  // its owners in order: one card each, joined one to the next, the first to the work (dashed "provenance")
  await page.locator('.pb-entry').first().getByRole('button', { name: /Add related/ }).click();
  const drawer = page.locator('.pb-related');
  const chain = drawer.locator('section', { hasText: 'Provenance, in order' });
  await expect(chain).toContainText('Theo van Gogh');
  await chain.getByRole('button', { name: 'all' }).click();
  await drawer.getByRole('button', { name: /^Add \(\d+\)$/ }).click();
  await drawer.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => page.locator('.pb-entry').count()).toBeGreaterThan(5);
  await expect(page.locator('.pb-line-label', { hasText: 'provenance' })).toHaveCount(1);
  await expect(page.locator('.pb-line-label', { hasText: 'inheritance' }).first()).toBeVisible();
  // the database's links among the cards: drawn once, not twice
  await page.getByRole('button', { name: /Connect the cards/ }).click();
  await expect(page.locator('.pb-toast')).toContainText(/link/);
  const lines = await page.locator('.react-flow__edge').count();
  await page.getByRole('button', { name: /Connect the cards/ }).click();
  await expect(page.locator('.pb-toast')).toContainText('No further links');
  expect(await page.locator('.react-flow__edge').count()).toBe(lines);
  // a timeline that takes every dated card: years widened to them, a bar per card
  await page.mouse.move(640, 600);
  await page.mouse.wheel(0, 3000);   // to an empty part of the board
  await page.keyboard.press('l');
  await page.locator('.react-flow__pane').click({ position: { x: 200, y: 200 } });
  await expect(page.locator('.pb-timeline')).toBeVisible();
  await page.locator('.pb-timeline').click({ position: { x: 300, y: 10 } });
  await page.getByRole('button', { name: '+ all dated' }).click();
  await expect.poll(() => page.locator('.pb-tl-bar').count()).toBeGreaterThan(2);
  await expect.poll(() => {
    const tl = saves.at(-1)?.nodes.find((n) => n.type === 'timeline');
    return tl ? (tl.data.from as number) <= 1853 && (tl.data.to as number) >= 1889 : false;
  }).toBe(true);
  // the dates came along into the saved cards
  expect(saves.at(-1)!.nodes.filter((n) => n.type === 'entry' && typeof (n.data.entry as { start?: number }).start === 'number').length).toBeGreaterThan(2);
  // the axis in months, then a stretch of 1889 in days (From/To take dates)
  const labels = () => page.locator('.pb-timeline .pb-tl-label').allTextContents();
  await page.getByRole('button', { name: 'Months', exact: true }).click();
  await expect.poll(async () => (await labels()).some((l) => /^(Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(l))).toBe(true);
  await page.getByRole('textbox', { name: 'From', exact: true }).fill('1889-05-01');
  await page.getByRole('textbox', { name: 'From', exact: true }).press('Enter');
  await page.getByRole('textbox', { name: 'To', exact: true }).fill('1889-06-15');
  await page.getByRole('textbox', { name: 'To', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Days', exact: true }).click();
  await expect.poll(async () => (await labels()).includes('15')).toBe(true);
  await expect.poll(async () => (await labels()).includes('Jun')).toBe(true);
  await expect(page.getByRole('textbox', { name: 'From', exact: true })).toHaveValue('1889-05-01');
  if (process.env.BOARD_SHOTS) await page.screenshot({ path: `${process.env.BOARD_SHOTS}/days.png` });
});

test('step 2: a family as a tree — the same generation beside, children below, ties as plain lines', async ({ page }) => {
  const { saves } = await account(page);
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Theo');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Add from the database (Ctrl+K)' }).click();
  await page.locator('.pb-search input').fill('Theo van Gogh');
  await expect(page.locator('.pb-hits li').first()).toContainText('Theo van Gogh');
  await page.locator('.pb-search input').press('Enter');
  await page.keyboard.press('Escape');
  await page.locator('.pb-entry').first().getByRole('button', { name: /Add related/ }).click();
  const drawer = page.locator('.pb-related');
  const tree = drawer.locator('section', { hasText: 'Family tree' });
  await expect(tree).toContainText('Johanna van Gogh-Bonger');
  await expect(drawer.locator('section h4', { hasText: /^Family\b(?! tree)/ })).toHaveCount(0);   // not twice
  await tree.getByRole('button', { name: 'all' }).click();
  await drawer.getByRole('button', { name: /^Add \(\d+\)$/ }).click();
  await drawer.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.pb-entry')).toHaveCount(4);
  await expect(page.locator('.pb-line-label', { hasText: 'married' })).toHaveCount(1);
  // their son: one line, from the middle of his parents' line (not one to each of them)
  await expect.poll(() => {
    const doc = saves.at(-1) as { edges?: { data?: { via?: string } }[] } | undefined;
    return (doc?.edges ?? []).filter((e) => e.data?.via).length;
  }).toBe(1);
  if (process.env.BOARD_SHOT) { await page.waitForTimeout(800); await page.screenshot({ path: process.env.BOARD_SHOT }); }
  // the son below his parents, his uncle beside his father
  const y = async (name: string) => (await page.locator('.pb-entry', { hasText: name }).first().boundingBox())!.y;
  expect(await y('Vincent Willem')).toBeGreaterThan(await y('Theo van Gogh') + 50);
  // (polled: the view may still be gliding to fit the new cards between two measurements)
  await expect.poll(async () => Math.abs(await y('Johanna') - await y('Theo van Gogh'))).toBeLessThan(5);
});

test('editing together: an invitation link made, accepted by another account, the board live with the others', async ({ page }) => {
  const { boards, saves } = await account(page);
  // the board's server, played here: the board as it is, someone else here, their note arriving
  const sockets: string[] = [];
  await page.routeWebSocket(/^ws:\/\/admin\.test\/site\/boards\/live/, (ws) => {
    sockets.push(ws.url());
    const you = { id: 'u7', name: 'Tester', color: '#2a6' };
    const hanna = { id: 'u3', name: 'Hanna', color: '#a26' };
    ws.send(JSON.stringify({ t: 'init', doc: boards.find((x) => x.id === '90')?.doc ?? { nodes: [], edges: [] }, canEdit: true, you, peers: [you, hanna] }));
    setTimeout(() => ws.send(JSON.stringify({ t: 'ops', from: 'u3', seq: 1, ops: [{ k: 'n', id: 'h1', v: { id: 'h1', type: 'note', position: { x: 300, y: 0 }, width: 200, height: 200, data: { text: 'From Hanna', color: 'pink' } } }] })), 300);
  });
  // the owner's side: an invitation link in the Share panel
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Arles together');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/boards\/1$/);
  await page.getByRole('button', { name: /^Share/ }).click();
  await page.getByRole('button', { name: 'Make an invitation link' }).click();
  await expect(page.locator('.board-invite-url')).toHaveValue(/\/boards\/join\/InViTe0123456789$/);
  await expect(page.locator('.board-together')).toContainText('Nobody else edits it yet.');
  await page.getByRole('button', { name: 'End the link' }).click();
  await page.locator('dialog.site-dialog[open] .site-dialog-ok').click();
  await expect(page.getByRole('button', { name: 'Make an invitation link' })).toBeVisible();
  // the other account opens the invitation and joins
  await page.goto(`/boards/join/${INVITE}`);
  await expect(page.locator('h1')).toHaveText('Edit “Arles 1888” together?');
  await page.getByRole('button', { name: 'Join the board' }).click();
  await expect(page).toHaveURL(/\/boards\/90$/);
  await expect.poll(() => sockets.at(-1)).toContain('board=90');
  await expect(page.locator('.board-status')).toHaveText(/Live/);
  await expect(page.locator('.board-peers')).toHaveText('1 other here');
  await expect(page.locator('.pb-root')).toContainText('From Hanna');
  await expect(page.getByRole('button', { name: 'People' })).toBeVisible();
  // live: nothing saved by the page itself
  expect(saves).toHaveLength(0);
  // listed under "Shared with you", left from there
  await page.goto('/boards');
  await expect(page.locator('.boards-editing')).toContainText('Arles 1888');
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.locator('dialog.site-dialog[open] .site-dialog-ok').click();
  await expect(page.locator('.boards-editing')).toHaveCount(0);
});

test('pictures: the search\'s load (Wikimedia\'s own widths), a card shows the whole picture and keeps its proportions when resized', async ({ page }) => {
  await account(page);
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Hodler');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('.pb-add-db').click();
  await page.locator('.pb-search input').fill('Ferdinand Hodler');
  const hit = page.locator('.pb-hits li', { hasText: 'Ferdinand Hodler' }).first();
  const loaded = (img: ReturnType<typeof page.locator>) => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0);
  await expect.poll(() => loaded(hit.locator('img')), { timeout: 15000 }).toBe(true);
  await hit.click();
  await page.keyboard.press('Escape');
  const card = page.locator('.pb-entry').first();
  const pic = card.locator('.pb-entry-pic img');
  await expect.poll(() => loaded(pic), { timeout: 15000 }).toBe(true);
  expect(await pic.getAttribute('src')).toMatch(/\/500px-/);
  expect(await pic.evaluate((i) => getComputedStyle(i).objectFit)).toBe('contain');
  const ratio = await pic.evaluate((i: HTMLImageElement) => i.naturalHeight / i.naturalWidth);
  const shape = async () => { const b = (await pic.boundingBox())!; return b.height / b.width; };
  expect(Math.abs(await shape() - ratio)).toBeLessThan(0.05);   // uncropped: as tall as its proportions need
  // resized from its corner: bigger, the picture still whole
  const before = (await card.boundingBox())!;
  await card.click({ position: { x: 20, y: 20 } });
  const handle = page.locator('.react-flow__resize-control.bottom.right.handle');
  const h = (await handle.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 60, h.y + 80, { steps: 4 });
  await page.mouse.move(h.x + 160, h.y + 200, { steps: 8 });
  await page.mouse.up();
  const after = (await card.boundingBox())!;
  expect(after.width).toBeGreaterThan(before.width + 60);
  await expect.poll(async () => Math.abs(await shape() - ratio)).toBeLessThan(0.05);   // the height follows the picture
  if (process.env.BOARD_SHOTS) await page.screenshot({ path: `${process.env.BOARD_SHOTS}/card.png` });
});

test('a work with only the viewer\'s reference image: its card shows it to them, marked private — not saved, not exported', async ({ page }) => {
  const { boards, saves } = await account(page);
  const cors = () => ({ 'access-control-allow-origin': new URL(page.url() || 'http://localhost:5180').origin, 'access-control-allow-credentials': 'true' });
  const asked: string[] = [];
  // the account's reference images (backend 184): this work has only one of them — served with the site's CORS
  await page.route(/^http:\/\/admin\.test\/(site\/thumbs|site\/private-images\/5|private-images\/5)/, (route) => {
    const url = route.request().url(); asked.push(url);
    if (url.includes('/thumbs')) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors(), body: JSON.stringify({ images: { 'from-my-book': 'http://admin.test/private-images/5' } }) });
    return route.fulfill({ status: 200, contentType: 'image/png', headers: cors(), body: PNG });
  });
  await page.addInitScript(() => localStorage.setItem('arthistory.account', '1'));   // logged in: the site asks for the account's images
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('From my books');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/boards\/\d+$/);
  boards[0].doc = { v: 1, edges: [], nodes: [{ id: 'c', type: 'entry', position: { x: 0, y: 0 }, width: 240,
    data: { entry: { ref: 'artwork/from-my-book', type: 'artwork', title: 'From my book', url: '/artworks/from-my-book' } } }] as never };
  await page.reload();
  const pic = page.locator('.pb-entry-pic.pb-own img');
  await expect(pic).toBeVisible({ timeout: 15000 });
  await expect(pic).toHaveAttribute('src', 'http://admin.test/site/private-images/5?w=500');
  await expect.poll(() => pic.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  // moved: the board saved without the picture
  const card = page.locator('.pb-entry').first(); const b = (await card.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 20); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height + 40, { steps: 6 }); await page.mouse.up();
  await expect.poll(() => saves.length, { timeout: 15000 }).toBeGreaterThan(0);
  expect(JSON.stringify(saves.at(-1))).not.toContain('private-images');
  // the PNG export leaves it out: no request for it while the picture is made
  const before = asked.filter((u) => u.includes('private-images')).length;
  await page.getByRole('button', { name: 'More' }).click();
  const file = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Download as picture (PNG)' }).click();
  await file;
  expect(asked.filter((u) => u.includes('private-images')).length).toBe(before);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAFAAAAAoCAIAAADmAupWAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAe0lEQVRoge3XUQ3AUAhDUfx7fBZm4U7EsvDxToIAaKEtc56uqlnvwMBhOCudG45oRaXZ0tk2ScEjSSvRMlk6z0O+pWffMNhSf0Aw65BjuF8hmHXIMRyGs9K54YhWVJotnQtq1jswcBjOSueGI1pRabZ0tk1S8EjS6iMEL/jr3v/0FuqyAAAAAElFTkSuQmCC', 'base64');

test('find on the board (Ctrl+F): every element\'s words without case or accents, hits outlined in reading order, line labels, read only too', async ({ page }) => {
  const { boards } = await account(page);
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Arles');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/boards\/\d+$/);
  boards[0].doc = { v: 1, nodes: [
    { id: 'a', type: 'note', position: { x: 0, y: 0 }, width: 200, height: 200, data: { text: 'The Yellow House' } },
    { id: 'b', type: 'entry', position: { x: 600, y: 0 }, width: 240, data: { entry: { ref: 'artwork/cafe', type: 'artwork', title: 'Café Terrace at Night' } } },
    { id: 'c', type: 'text', position: { x: 0, y: 700 }, data: { text: 'a yellow chair' } },
  ] as never, edges: [{ id: 'e', type: 'line', source: 'a', target: 'b', data: { label: 'painted nearby' } }] };
  await page.reload();
  await expect(page.locator('.pb-note')).toContainText('The Yellow House');
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+f');
  const find = page.getByRole('search', { name: /Find on the board/ });
  await expect(find).toBeVisible();
  await page.keyboard.type('yellow');
  await expect(find.locator('.pb-find-count')).toHaveText('1 of 2');
  await expect(page.locator('.pb-find-mark')).toHaveCount(2);
  await expect(page.locator('.pb-find-current')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(find.locator('.pb-find-count')).toHaveText('2 of 2');
  await page.keyboard.press('Shift+Enter');
  await expect(find.locator('.pb-find-count')).toHaveText('1 of 2');
  // accents and case don't matter; every word must be in it
  await find.getByRole('searchbox').fill('CAFE night');
  await expect(find.locator('.pb-find-count')).toHaveText('1 of 1');
  await find.getByRole('searchbox').fill('painted');
  await expect(find.locator('.pb-find-count')).toHaveText('1 of 1');
  await find.getByRole('searchbox').fill('sunflowers');
  await expect(find.locator('.pb-find-count')).toHaveText('Not on the board');
  await expect(page.locator('.pb-find-mark')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(find).toHaveCount(0);
  // a shared board, read only: the same search from the top bar
  await page.goto(`/boards/s/${CODE}`);
  await expect(page.locator('.pb-badge')).toHaveText('View only');
  await page.getByRole('button', { name: /Find on the board/ }).click();
  await page.keyboard.type('house');
  await expect(page.getByRole('search', { name: /Find on the board/ }).locator('.pb-find-count')).toHaveText('1 of 1');
});

test('undo: every change is a step of its own — each move, a line drawn, a colour; Ctrl+Z takes back only the last, Ctrl+Shift+Z redoes it', async ({ page }) => {
  const { boards } = await account(page);
  await page.goto('/boards');
  await page.getByLabel('Name of a new board').fill('Steps');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/boards\/\d+$/);
  boards[0].doc = { v: 1, edges: [], nodes: [
    { id: 'a', type: 'note', position: { x: 0, y: 0 }, width: 160, height: 160, data: { text: 'First' } },
    { id: 'b', type: 'note', position: { x: 400, y: 0 }, width: 160, height: 160, data: { text: 'Second' } },
  ] as never };
  await page.reload();
  const note = (t: string) => page.locator('.react-flow__node', { hasText: t });
  await expect(note('Second')).toBeVisible();
  // the board's own coordinates (the node's transform): dragging near the edge scrolls the view, the screen position lies
  const pos = (t: string) => note(t).evaluate((el) => { const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec((el as HTMLElement).style.transform)!; return { x: Math.round(+m[1]), y: Math.round(+m[2]) }; });
  const drag = async (t: string, dx: number, dy: number) => {
    const b = (await note(t).boundingBox())!;
    await page.mouse.move(b.x + 20, b.y + b.height - 15); await page.mouse.down();
    await page.mouse.move(b.x + 20 + dx, b.y + b.height - 15 + dy, { steps: 8 }); await page.mouse.up();
  };
  const p0 = await pos('First');
  await drag('First', 0, 120);
  const p1 = await pos('First');
  await drag('Second', 0, 200);
  const q1 = await pos('Second');
  await drag('First', 150, 0);      // right away: still a step of its own
  const p2 = await pos('First');
  expect(p2.x).toBeGreaterThan(p1.x + 40);   // the view is zoomed: fewer board units than screen pixels
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect.poll(() => pos('First')).toEqual(p1);          // only the last move undone
  expect(await pos('Second')).toEqual(q1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => pos('Second')).not.toEqual(q1);     // then the one before
  expect(await pos('First')).toEqual(p1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => pos('First')).toEqual(p0);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => pos('First')).toEqual(p1);          // redone, one step
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => pos('First')).toEqual(p2);
  expect(await pos('Second')).toEqual(q1);
  // a colour from the inspector, then undone alone
  await note('Second').click({ position: { x: 12, y: 12 } });   // its corner: the minimap may cover the rest
  const before = await note('Second').locator('.pb-note').getAttribute('class');
  await page.locator('.pb-inspector [data-color="blue"], .pb-inspector button[title="blue" i], .pb-inspector button[aria-label*="blue" i]').first().click();
  await expect.poll(() => note('Second').locator('.pb-note').getAttribute('class')).not.toBe(before);
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect.poll(() => note('Second').locator('.pb-note').getAttribute('class')).toBe(before);
  expect(await pos('First')).toEqual(p2);                     // the moves stay
  // a line drawn from one note to the other: a step of its own too
  await note('First').hover();
  const from = (await note('First').locator('.react-flow__handle').first().boundingBox())!;
  const to = (await note('Second').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down();
  // onto its upper left: the minimap in the corner may cover its middle
  await page.mouse.move(to.x + 40, to.y + 40, { steps: 10 }); await page.mouse.up();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect(page.locator('.react-flow__edge')).toHaveCount(0);
  expect(await pos('First')).toEqual(p2);
});

test('"+ all dated" on a timeline: a life centred between birth and death, the years widened both ways, the frame taller, what was in the way moved below; the dates follow down', async ({ page }) => {
  const { boards, saves } = await account(page);
  const card = (id: string, x: number, entry: Record<string, unknown>) => ({ id, type: 'entry', position: { x, y: -400 }, width: 220, height: 90, data: { entry, compact: true } });
  boards.push({ id: '5', title: 'Lives', version: 1, visibility: 'private', share_code: null, doc: { v: 1, edges: [], nodes: [
    { id: 't', type: 'timeline', position: { x: 0, y: 0 }, width: 900, height: 260, data: { title: 'Paris', from: 1870, to: 1900 } },
    card('manet', 0, { ref: 'artists/manet', type: 'artist', title: 'Édouard Manet', start: 1832.06, end: 1883.33 }),
    card('olympia', 260, { ref: 'artworks/olympia', type: 'artwork', title: 'Olympia', start: 1863, end: 1863.99 }),
    card('late', 520, { ref: 'artworks/late', type: 'artwork', title: 'A late work', start: 1920, end: 1920.99 }),
    card('undated', 780, { ref: 'artworks/undated', type: 'artwork', title: 'Undated' }),
    { id: 'note', type: 'note', position: { x: 300, y: 420 }, width: 200, height: 200, data: { text: 'in the way' } },
  ] as never } });
  await page.goto('/boards/5');
  await expect(page.locator('.pb-timeline')).toBeVisible();
  await page.locator('.pb-timeline').click({ position: { x: 300, y: 10 } });
  await page.getByRole('button', { name: '+ all dated' }).click();
  await expect.poll(() => saves.at(-1)?.nodes.find((n) => n.type === 'timeline')?.data.from as number | undefined).toBeLessThanOrEqual(1863);
  const doc = saves.at(-1)! as unknown as { nodes: { id: string; type: string; position: { x: number; y: number }; width: number; height: number; data: Record<string, number> }[] };
  const at = (id: string) => doc.nodes.find((n) => n.id === id)!;
  const tl = at('t');
  expect(tl.data.to).toBeGreaterThanOrEqual(1920);
  expect(Number.isInteger(tl.data.from) && Number.isInteger(tl.data.to)).toBe(true);   // whole years, not "1929-03"
  expect(tl.width).toBeGreaterThan(900);
  // where a year sits on the frame (no lanes): the axis runs from TL.pad (24) to the width less TL.pad
  const xOf = (v: number) => tl.position.x + 24 + (v - tl.data.from) / (tl.data.to - tl.data.from) * (tl.width - 48);
  const m = at('manet');
  expect(Math.abs(m.position.x + m.width / 2 - xOf((1832.06 + 1883.33) / 2))).toBeLessThan(4);   // a life: its middle
  expect(Math.abs(at('olympia').position.x - xOf(1863))).toBeLessThan(4);                       // a work: its start
  for (const id of ['manet', 'olympia', 'late']) {   // all inside the frame
    const n = at(id);
    expect(n.position.x).toBeGreaterThanOrEqual(tl.position.x);
    expect(n.position.x + n.width).toBeLessThanOrEqual(tl.position.x + tl.width);
    expect(n.position.y + n.height).toBeLessThanOrEqual(tl.position.y + tl.height);
  }
  expect(at('undated').position.y).toBe(-400);                                                  // undated: left where it was
  expect(at('note').position.y).toBeGreaterThanOrEqual(tl.position.y + tl.height);              // in the way: moved below
  // scrolled down until the axis is off the screen: its years float along the top of the frame
  await expect(page.locator('.pb-tl-float')).toHaveCount(0);
  await page.keyboard.press('Escape');   // the timeline's toolbar out of the way
  const box = (await page.locator('.pb-timeline').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 20 && !(await page.locator('.pb-tl-float').count()); i++) await page.mouse.wheel(0, 60);
  await expect(page.locator('.pb-tl-float')).toBeVisible();
  await expect(page.locator('.pb-tl-float text').first()).toHaveText(/^1[89]\d0$/);
  if (process.env.BOARD_SHOTS) await page.screenshot({ path: `${process.env.BOARD_SHOTS}/float.png` });
});
