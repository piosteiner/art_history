// The site after the CMS redesign (2026-12-28): five header menus and the jump box (Ctrl+K), the entry page's tabs,
// "At a glance" beside the picture, the map beside the provenance, notes folded, the sources summary, "Your space".
import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';

test('header: five menus, each a panel of links with a line; Escape closes; the current section is marked', async ({ page }) => {
  await page.goto('/artists');
  const groups = page.locator('#nav .nav-menu-button');
  await expect(groups).toHaveText(['Explore', 'Collection', 'Context', 'Reference', 'Your space']);
  const collection = page.locator('#nav .nav-group', { has: page.locator('.nav-menu-button', { hasText: 'Collection' }) });
  await expect(collection).toHaveClass(/\bcurrent\b/);          // /artists is in it
  await expect(collection.locator('.nav-panel')).toBeHidden();
  await collection.locator('.nav-menu-button').click();
  await expect(collection.locator('.nav-panel')).toBeVisible();
  await expect(collection.locator('a', { hasText: 'Artists' })).toContainText('and groups of artists');
  await page.keyboard.press('Escape');
  await expect(collection.locator('.nav-panel')).toBeHidden();
  await collection.locator('.nav-menu-button').click();
  await collection.locator('a', { hasText: 'Institutions' }).click();
  await expect(page).toHaveURL(/\/institutions$/);
  await expect(collection.locator('.nav-panel')).toBeHidden();   // closed after the link
});

test('jump box: Ctrl+K and "/" focus the search; site pages are found by name', async ({ page }) => {
  await page.goto('/artists');
  await expect(page.locator('.card').first()).toBeVisible();
  const input = page.locator('#search input');
  await page.keyboard.press('Control+k');
  await expect(input).toBeFocused();
  await input.blur();
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await input.fill('exhib');
  await expect(page.locator('.search-results .hit-page a', { hasText: 'Exhibitions' })).toHaveAttribute('href', '/exhibitions');
});

test('entry page: "At a glance" beside the picture, tabs that stay and jump, the map beside the provenance, notes folded', async ({ page }) => {
  await page.goto('/artworks/the-starry-night');
  const pic = (await page.locator('.detail-picture .figure').first().boundingBox())!;
  const facts = (await page.locator('.detail-facts').boundingBox())!;
  expect(facts.x).toBeGreaterThan(pic.x + pic.width - 1);        // beside it, not below
  expect(Math.abs(facts.y - pic.y)).toBeLessThan(60);
  await expect(page.locator('.detail-facts .facts-head')).toHaveText('At a glance');
  // the sources summary counts the facts by what they rest on
  await expect(page.locator('.source-summary p').first()).toHaveText(/^\d+ facts? · /);
  // tabs: Overview first, Provenance with its number of steps; a click scrolls there and marks it
  const tabs = page.locator('.entry-tabs');
  await expect(tabs.locator('a').first()).toHaveText('Overview');
  await expect(tabs.locator('a.current')).toHaveText('Overview');
  const prov = tabs.locator('a', { hasText: 'Provenance' });
  await expect(prov.locator('.tab-count')).toHaveText(/^\d+$/);
  await prov.click();
  await expect(tabs.locator('a.current')).toContainText('Provenance');
  await expect(tabs).toBeInViewport();                            // sticky
  // the map sits in the Provenance section, beside the chain
  await expect(page.locator('#provenance #map')).toBeVisible();
  const list = (await page.locator('#provenance .provenance-list').boundingBox())!;
  const map = (await page.locator('#provenance #map').boundingBox())!;
  expect(map.x).toBeGreaterThan(list.x + 100);
  await expect(page.locator('#map-section')).toHaveCount(0);
  // notes and literature folded under the text; a footnote number opens them
  const notes = page.locator('details#notes');
  await expect(notes.locator('summary')).toHaveText(/^Notes \(\d+\)( and literature \(\d+\))?$/);
  await expect(notes).not.toHaveAttribute('open', '');
});

test('entry page without provenance: the map is a section of its own after the text', async ({ page }) => {
  await page.goto('/artists/vincent-van-gogh');
  await expect(page.locator('#map-section #map')).toBeVisible();
  await expect(page.locator('.entry-tabs a', { hasText: 'Map' })).toBeVisible();
});

test('cards without a picture: text only with a coloured edge, no empty box', async ({ page }) => {
  await page.goto('/artists');
  await expect(page.locator('.card').first()).toBeVisible();
  await expect(page.locator('.card-textonly').first()).toBeVisible();          // many artists have no picture
  await expect(page.locator('.card-textonly .card-img')).toHaveCount(0);
  await expect(page.locator('.card-img-empty')).toHaveCount(0);               // the striped box is gone
  await expect(page.locator('.card:not(.card-textonly)').first().locator('.card-img')).toHaveCount(1);
});

/** A logged-in account on the stand-in admin host (playwright.config.ts: VITE_ADMIN_BASE=http://admin.test). */
async function account(page: Page) {
  await page.addInitScript(() => localStorage.setItem('arthistory.account', '1'));
  const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body),
    headers: { 'access-control-allow-origin': 'http://localhost:5180', 'access-control-allow-credentials': 'true' } });
  const set = (id: string, name: string, count: number, extra = {}) => ({ id, name, topic: null, description: null, visibility: 'private', code: null, count,
    created_at: '2026-12-01T10:00:00Z', updated_at: `2026-12-2${id}T10:00:00Z`, role: 'owner', ...extra });
  await page.route(/^http:\/\/admin\.test\/site\//, (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/site/, '');
    if (path === '/me') return json(route, { username: 'kim', role: 'member', cms: false, public_name: 'Kim' });
    if (path === '/sets') return json(route, { sets: [set('1', 'Japanese art', 64, { chat_unread: 2 }), set('2', 'Vienna 1900', 31)], public_name: 'Kim', topics: [],
      invitations: [{ set_id: '5', name: 'Baroque', topic: null, creator: 'Alex', rights: 'view', chat: true, invited_at: '2026-12-27T10:00:00Z', vote_mode: 'advisory', count: 12 }] });
    if (path === '/sets/1/stats') return json(route, { modes: {}, boxes: { forward: [], reverse: [] }, hardest: [],
      plan: { exam_on: '2027-01-09', days_left: 12, directions: { forward: { due: 15, new: 40, new_left_today: 5, new_today: 5 } } } });
    if (path === '/sets/2/stats') return json(route, { modes: {}, boxes: { forward: [], reverse: [] }, hardest: [], plan: { exam_on: null, days_left: null, directions: {} } });
    if (path === '/boards') return json(route, { boards: [{ id: '3', title: 'Japonisme in Paris', node_count: 14, visibility: 'private', share_code: null, created_at: '', updated_at: '' }] });
    if (path === '/exhibitions') return json(route, { exhibitions: [] });
    if (path === '/views') return json(route, { views: [{ id: '8', name: 'Caravaggio, Rome–Malta', description: null, description_html: null, query: 'artists=caravaggio', created_at: '', updated_at: '' }] });
    if (path === '/friends') return json(route, { me: { public_name: 'Kim', friend_code: 'x' }, people: [], unread: 1 });
    return route.fulfill({ status: 401, body: '', headers: { 'access-control-allow-origin': 'http://localhost:5180', 'access-control-allow-credentials': 'true' } });
  });
}

test('Your space: cards due today, sets, what is new, boards, exhibitions and saved views on one page', async ({ page }) => {
  await account(page);
  await page.goto('/space');
  await expect(page.locator('h1')).toHaveText('Your space');
  const today = page.locator('.space-today');
  await expect(today).toContainText('20 cards due');               // 15 due + 5 new today, only in "Japanese art"
  await expect(today).toContainText('exam “Japanese art” in 12 days');
  await expect(today.locator('a', { hasText: 'Japanese art' })).toHaveAttribute('href', '/sets/1/study?cards=today');
  await expect(page.locator('.space-card', { hasText: 'Study sets' })).toContainText('Vienna 1900');
  const news = page.locator('.space-news');
  await expect(news).toContainText('Alex invited you to Baroque');
  await expect(news).toContainText('2 unread messages in Japanese art');
  await expect(news).toContainText('1 unread message from friends');
  await expect(page.locator('.space-card', { hasText: 'Boards' }).locator('a', { hasText: 'Japonisme in Paris' })).toHaveAttribute('href', '/boards/3');
  await expect(page.locator('.space-card', { hasText: 'Exhibitions' })).toContainText('None yet');
  await expect(page.locator('.space-card', { hasText: 'Saved map views' }).locator('a', { hasText: 'Caravaggio' })).toHaveAttribute('href', '/?mine=8');
  // the header's menu and the account menu lead here
  await expect(page.locator('#nav a.nav-space')).toHaveClass(/\bcurrent\b/);
});

test('Your space logged out: asks to log in', async ({ page }) => {
  await page.goto('/space');
  await expect(page.locator('.space')).toContainText('Log in to see your study sets');
});
