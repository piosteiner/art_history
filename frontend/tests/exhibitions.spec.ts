// Exhibition plans on the site (views/exhibitions/, backend routes/site-exhibitions.js, 270): the admin host is a
// stand-in (VITE_ADMIN_BASE=http://admin.test) answered here by a small in-memory account; the database's search and
// artworks come from the live API through the dev server's proxy, read only.
import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';

interface Fake { id: string; title: string; plan: Record<string, unknown>; version: number; visibility: 'private' | 'link' | 'public'; share_code: string | null }
const CODE = 'ExHiB0123456';
const SHOTS = process.env.XP_SHOTS;

async function account(page: Page) {
  const xs: Fake[] = [];
  const saves: Record<string, unknown>[] = [];
  let next = 1;
  const cors = () => ({ 'access-control-allow-origin': new URL(page.url() || 'http://localhost:5180').origin, 'access-control-allow-credentials': 'true' });
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors() });
  const meta = (x: Fake) => ({ id: x.id, title: x.title, work_count: 0, visibility: x.visibility, share_code: x.share_code, created_at: '2026-12-12T10:00:00Z', updated_at: '2026-12-12T10:00:00Z' });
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
    if (path === '/me') return json(route, { username: 'tester', role: 'member', cms: false, public_name: 'Tester' });
    if (path === '/exhibitions' && req.method() === 'GET') return json(route, { exhibitions: xs.map(meta) });
    if (path === '/exhibitions' && req.method() === 'POST') {
      const x: Fake = { id: String(next++), title: form.get('title')!, plan: { v: 1, wallHeight: 4, walls: [], openings: [], rooms: [], items: [] }, version: 1, visibility: 'private', share_code: null };
      xs.push(x);
      return json(route, { exhibition: { ...meta(x), plan: x.plan, version: 1 } }, 201);
    }
    const m = /^\/exhibitions\/(\d+)(\/share)?$/.exec(path);
    const x = m ? xs.find((y) => y.id === m[1]) : undefined;
    if (!m || !x) return json(route, { error: 'not_found' }, 404);
    if (m[2]) { x.visibility = form.get('visibility') as Fake['visibility']; x.share_code = x.visibility === 'private' ? null : CODE; return json(route, { visibility: x.visibility, share_code: x.share_code }); }
    if (req.method() === 'GET') return json(route, { exhibition: { ...meta(x), plan: x.plan, version: x.version } });
    if (form.has('plan')) {
      if (form.get('version') !== String(x.version)) return json(route, { error: 'changed_elsewhere', exhibition: { version: x.version } }, 409);
      x.plan = JSON.parse(form.get('plan')!) as Record<string, unknown>; x.version++; saves.push(x.plan);
    }
    if (form.has('title')) x.title = form.get('title')!;
    return json(route, { exhibition: { id: x.id, title: x.title, version: x.version, updated_at: '2026-12-12T11:00:00Z', work_count: 0 } });
  });
  return { xs, saves };
}
type SavedPlan = { walls: { id: string; color?: string }[]; openings: { kind: string }[]; rooms: unknown[]; items: { kind: string; entry?: { ref: string }; w: number; h: number }[]; light?: { hour?: number } };
const last = (saves: Record<string, unknown>[]) => saves.at(-1) as unknown as SavedPlan | undefined;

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
  await expect(page.locator('.xp-panel h3')).toHaveText('Wall');
  await page.locator('.xp-panel button.xp-swatch[data-col="color"][data-val="#a33b2b"]').click();
  await expect.poll(() => last(saves)?.walls.some((w) => w.color === '#a33b2b')).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan.png` });
  // 3D: walk in the first room, look at its top wall, hang The Starry Night there
  await page.getByRole('tab', { name: '3D' }).click();
  await expect(page.locator('.xp-3d-host canvas')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Walk' }).click();
  await page.getByRole('button', { name: '+ Artwork' }).click();
  await page.locator('.xp-search input').fill('The Starry Night Gogh');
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
  // its label beside it, filled in from the record
  await page.getByRole('button', { name: 'Add its label beside it' }).click();
  await expect(page.locator('.xp-panel h3')).toHaveText('Label');
  await expect(page.locator('.xp-panel textarea')).toHaveValue(/Oil on canvas/);
  // the light: evening
  await page.locator('.xp-3d-host canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Look around' }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3d.png` });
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
