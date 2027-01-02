// Smoke tests against the live, curated content (via the dev proxy). They check behaviour, not exact numbers,
// so adding entries in the admin panel doesn't break them. Fixed points: Van Gogh, The Great Wave, woodblock prints.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const noErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};

test('explore: map, pickers, timeline; a typed window filters the map', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/?all');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await expect(page.locator('details.pick')).toHaveCount(7); // artists, artworks, movements, polities, people; museums and events (layers)
  await expect(page.locator('.row-label').first()).toBeVisible();
  await expect(page.locator('#map-status')).toContainText('places');

  await page.fill('input[name=from]', '1888');
  await page.fill('input[name=to]', '1889');
  await page.press('input[name=to]', 'Enter');
  await expect(page.locator('#map-status')).toContainText('in 1888–1889');
  await expect(page).toHaveURL(/from=1888&to=1889/);
  expect(errors).toEqual([]);
});

test('timeline zooms and pans without changing the window', async ({ page }) => {
  await page.goto('/?from=1880&to=1890');
  const view = page.locator('.timeline-view');
  await page.locator('.timeline-svg').focus();
  await page.keyboard.press('+');
  await expect(view).toContainText('showing');
  await page.click('[data-zoom=fit]');
  await expect(view).toHaveText('');
  await expect(page.locator('input[name=from]')).toHaveValue('1880');
});

test('pickers: search explains matches, ticking every entry means "all", by chosen artists', async ({ page }) => {
  // ticks every artwork one by one: five of them (with the whole collection it grew past any timeout, ~170 works)
  await page.route(/\/v1\/artworks\?/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const wood = body.data.filter((a: { kind: string | null }) => /wood/i.test(a.kind ?? '')).slice(0, 2);  // woodblock prints: "Type: …"
    const data = [...wood, ...body.data.filter((a: { slug: string }) => !wood.some((w: { slug: string }) => w.slug === a.slug)).slice(0, 3)];
    await route.fulfill({ response: res, json: { ...body, data, total: data.length } });
  });
  await page.goto('/?all');
  const artworks = page.locator('details[data-group=artwork]');
  await artworks.locator('summary').click();
  await artworks.locator('.pick-search').fill('wood');
  await expect(artworks.locator('.pick-item').first()).toBeVisible();
  await expect(artworks.locator('.pick-why').first()).toContainText('Type:');
  await expect(artworks.locator('.pick-why mark').first()).toHaveText(/wood/i);

  await artworks.locator('.pick-search').fill('');
  await artworks.locator('[data-act=none]').click();
  await expect(artworks.locator('.pick-count')).toHaveText('none');
  for (const cb of await artworks.locator('.pick-list input[type=checkbox]').all()) await cb.check();
  await expect(artworks.locator('.pick-count')).toHaveText('all');

  await artworks.locator('[data-act=by-artists]').click();
  await expect(artworks.locator('.pick-count')).toHaveText('by chosen artists');
  await expect(page).toHaveURL(/artworks=by-artists/);
});

test('picker names: click ticks, Ctrl+click opens the entry in a new tab', async ({ page, context }) => {
  await page.goto('/?all');
  const artists = page.locator('details[data-group=artist]');
  await artists.locator('summary').click();
  const vg = artists.locator('.pick-item', { hasText: 'Vincent van Gogh' });
  await vg.locator('.pick-link').click();
  await expect(vg.locator('input')).not.toBeChecked();
  const [tab] = await Promise.all([context.waitForEvent('page'), vg.locator('.pick-link').click({ modifiers: ['ControlOrMeta'] })]);
  await expect(tab).toHaveURL(/\/artists\/\d+\/vincent-van-gogh$/, { timeout: 15_000 }); // a new tab loads slowly in a busy run
});

test('artist detail: facts, relationships, map, links to explore and network', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/artists/vincent-van-gogh');
  await expect(page.locator('h1')).toHaveText('Vincent van Gogh');
  await expect(page.locator('.facts')).toContainText('Born');
  await expect(page.locator('.rel-presence')).toContainText('lived in');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await page.click('text=Show on the map and timeline');
  await expect(page).toHaveURL(/around=artists/);                    // the artist and what is linked to him (2026-12-01)
  expect((new URL(page.url()).searchParams.get('artists') ?? '').split(',')).toContain('vincent-van-gogh');
  await expect(page.locator('#map-status')).toContainText('chosen entries on the map');
  expect(errors).toEqual([]);
});

test('artwork detail: image with credit opens large', async ({ page }) => {
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.figure .credit')).not.toBeEmpty();
  await page.click('.figure img');
  await expect(page.locator('dialog.lightbox[open] img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.lightbox')).toHaveCount(0);
});

test('several images: the first large, the others as thumbnails that show it large; a server without CORS still shows its image', async ({ page }) => {
  const svg = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${fill}"/></svg>`;
  await page.route(/wikimedia\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: svg('#3a6') }));
  // a museum's own image server without Access-Control-Allow-Origin: refused with crossorigin, served without it
  await page.route(/museum\.example\/img/, (r) => (r.request().headers().origin ? r.abort('failed') : r.fulfill({ contentType: 'image/svg+xml', body: svg('#c33') })));
  await patch(page, GREAT_WAVE, (b) => {
    const first = (b.images as Record<string, unknown>[])[0];
    b.images = [first,
      { url: 'https://museum.example/img/second.jpg', credit: 'Second credit', license: 'CC BY 4.0', caption: null, source_url: null },
      { ...first, credit: 'Third credit' }];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const gallery = page.locator('.gallery-multi');
  await expect(gallery.locator('.gallery-item:visible')).toHaveCount(1);
  await expect(gallery.locator('.gallery-thumb')).toHaveCount(3);
  await gallery.locator('.gallery-thumb').nth(1).click();
  const shown = gallery.locator('.gallery-item:visible');
  await expect(shown).toContainText('Second credit');
  await expect.poll(() => shown.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect(shown.locator('img')).not.toHaveAttribute('crossorigin', /.*/);
  await expect(gallery.locator('.gallery-thumb').nth(1)).toHaveAttribute('aria-current', 'true');
});

test('enlarged portrait: the frame is the screen — zoomed in, the picture grows into the whole width, not a strip', async ({ page }) => {
  await page.route(/wikimedia\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="1500"><rect width="500" height="1500" fill="#3a6"/></svg>' }));
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await page.click('.figure img');
  const stage = page.locator('dialog.lightbox[open] .lightbox-stage');
  const img = stage.locator('img');
  await expect.poll(async () => (await img.boundingBox())?.height ?? 0).toBeGreaterThan(200);
  const frame = (await stage.boundingBox())!;
  const fit = (await img.boundingBox())!;
  expect(fit.width).toBeLessThan(frame.width / 2); // a narrow portrait, centred in a wide frame
  expect(Math.abs(fit.x + fit.width / 2 - (frame.x + frame.width / 2))).toBeLessThan(2);
  await stage.dblclick({ position: { x: frame.width / 2, y: frame.height / 2 } });
  // a double click: as wide as the frame, not a zoomed strip
  await expect.poll(async () => (await img.evaluate((el) => el.getBoundingClientRect().width))).toBeGreaterThan(frame.width * 0.95);
  // a click beside the fitted picture closes; the end of a drag doesn't
  await stage.dblclick({ position: { x: frame.width / 2, y: frame.height / 2 } });
  await expect.poll(async () => (await img.boundingBox())!.width).toBeLessThan(frame.width / 2);
  await page.mouse.move(frame.x + 10, frame.y + frame.height / 2);
  await page.mouse.down();
  await page.mouse.move(frame.x + 60, frame.y + frame.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('dialog.lightbox[open]')).toHaveCount(1);
  await page.mouse.click(frame.x + 10, frame.y + frame.height / 2);
  await expect(page.locator('dialog.lightbox')).toHaveCount(0);
});

test('enlarged image: centred as soon as its size is known, and again when the window changes', async ({ page }) => {
  await page.route(/wikimedia\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="1500"><rect width="500" height="1500" fill="#3a6"/></svg>' }));
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await page.click('.figure img');
  const stage = page.locator('dialog.lightbox[open] .lightbox-stage');
  const img = stage.locator('img');
  await expect.poll(async () => (await img.boundingBox())?.height ?? 0).toBeGreaterThan(200);
  const centred = async () => {
    const f = (await stage.boundingBox())!;
    const b = (await img.boundingBox())!;
    return Math.abs(b.x + b.width / 2 - (f.x + f.width / 2));
  };
  // the picture's size changes without a new load (as while a large image is still arriving): centred at once
  await img.evaluate((el) => { el.style.width = '120px'; el.style.height = 'auto'; });
  await expect.poll(centred).toBeLessThan(2);
  // the window narrows: centred in the new frame
  await page.setViewportSize({ width: 900, height: 700 });
  await expect.poll(centred).toBeLessThan(2);
});

test('enlarged image: the wheel zooms towards the pointer, dragging moves it, a click beside it closes', async ({ page }) => {
  // our own picture instead of Wikimedia's (a picture with a known size: throttled or placeholder images have none to zoom)
  await page.route(/wikimedia\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="860"><rect width="1280" height="860" fill="#3a6"/><circle cx="640" cy="430" r="300" fill="#fff"/></svg>' }));
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await page.click('.figure img');
  const stage = page.locator('dialog.lightbox[open] .lightbox-stage');
  const img = stage.locator('img');
  await expect(img).toBeVisible();
  await expect.poll(async () => (await stage.boundingBox())?.width ?? 0).toBeGreaterThan(200); // laid out, not only loaded
  const view = () => img.evaluate((el) => { const m = new DOMMatrix(getComputedStyle(el).transform); return { s: m.a, x: m.e, y: m.f }; });
  const box = (await stage.boundingBox())!;
  // zoom in at the top left quarter: scale grows smoothly, that point stays put (so the image shifts up-left)
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 4);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -200);
  await expect.poll(async () => (await view()).s).toBeGreaterThan(2);
  // settled: the smooth zoom has arrived (two reads a moment apart agree)
  await expect.poll(async () => { const a = await view(); await page.waitForTimeout(150); const b = await view(); return a.s === b.s && a.x === b.x; }).toBe(true);
  const zoomed = await view();
  expect(zoomed.x).toBeLessThan(0);
  await expect(stage).toHaveClass(/zoomed/);
  // drag to the right and down: the image follows (within its edges)
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 4 + 60, box.y + box.height / 4 + 40, { steps: 5 });
  await page.mouse.up();
  const moved = await view();
  expect(moved.x).toBeGreaterThan(zoomed.x);
  await expect(page.locator('dialog.lightbox[open]')).toHaveCount(1); // a click on the image doesn't close
  // never off its edges, never below fit
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 400);
  await expect.poll(async () => (await view()).s).toBe(1);
  // at fit, centred in the screen-sized frame
  const centred = await img.evaluate((el) => (el.parentElement!.clientWidth - el.offsetWidth) / 2);
  expect(Math.abs((await view()).x - centred)).toBeLessThan(1);
  // double click zooms, again fits; a click beside the image closes
  await stage.dblclick();
  await expect.poll(async () => (await view()).s).toBeGreaterThan(2);
  await page.mouse.click(5, box.y + box.height / 2);
  await expect(page.locator('dialog.lightbox')).toHaveCount(0);
});

test('list page: same field search as the pickers, a typo corrected', async ({ page }) => {
  await page.goto('/artworks');
  await expect(page.locator('.card').first()).toBeVisible();
  await page.fill('.filter', 'wood');
  await expect(page.locator('#count')).toContainText('match');
  await expect(page.locator('.card mark').first()).toHaveText(/wood/i);

  await page.goto('/artists');
  await page.fill('.filter', 'hokusia');
  // nothing as typed: the correction searched instead (API 113), not "similar names"
  await expect(page.locator('#count .query-fix')).toContainText('showing “Hokusai”');
  await expect(page.locator('#items')).toContainText('Hokusai');
});

test('list search ignores accents and special letters: "soren gross" finds Søren Groß, typed apostrophes d’Anvers', async ({ page }) => {
  await page.route(/\/v1\/artists\?/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.data?.length) Object.assign(body.data[0], { name: 'Søren Groß d’Anvers', sort_key: 'Gross' });
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artists');
  await expect(page.locator('.card').first()).toBeVisible();
  for (const q of ['soren gross', "d'anvers", 'SØREN']) {
    await page.fill('.filter', q);
    await expect(page.locator('#items .card').first(), q).toContainText('Søren Groß');
  }
  await expect(page.locator('#items .card mark').first()).toHaveText('Søren');  // highlighted in the original spelling
  // the list's background name search may still be on its way through the route above: let it go
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('header search finds fields and typos', async ({ page }) => {
  test.slow(); // the header search loads every list first (≈ 7 MB) — over 30 s on a CI runner since the 1,013 European works
  await page.goto('/?all');
  const input = page.locator('.search-form input');
  await input.fill('zundert');
  await expect(page.locator('.search-results')).toContainText('Born in', { timeout: 90_000 });
  await input.fill('hokusia');
  await expect(page.locator('.search-results')).toContainText('Hokusai');
  await input.press('ArrowDown');            // a hit chosen with the arrow keys: Enter opens it
  await input.press('Enter');
  await expect(page).toHaveURL(/\/(artists|artworks)\//);
});

test('header search: an entry found by another of its names ranks with the names, not with the texts', async ({ page }) => {
  // "Wildenstein number" is another name of the catalogue raisonné (owner 2026-11-30): it comes before the entries that
  // only mention Wildenstein somewhere in a field
  test.slow(); // the header search loads every list first (see above)
  await page.goto('/?all');
  await page.locator('.search-form input').fill('wildenstein');
  const hits = page.locator('.search-results a');
  // the glossary term (a source "Monet. Catalogue raisonné" by Wildenstein matches by its text, 2026-12-29)
  await expect(hits.filter({ hasText: 'catalogue raisonné' }).and(page.locator('[href*="/glossary/"]'))).toBeVisible({ timeout: 90_000 });
  const hrefs = await hits.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  const at = hrefs.findIndex((h) => h.includes('/glossary/') && h.includes('catalogue-raisonne'));
  expect(at).toBeGreaterThanOrEqual(0);
  expect(at).toBeLessThan(8);
});

test('back from an entry returns to the search it was opened from: search page, list, header', async ({ page }) => {
  await page.goto('/search');
  await page.fill('.search-page-form input', 'gauguin');
  await expect(page).toHaveURL(/\/search\?q=gauguin$/);
  await page.locator('#items .text-hit-name').first().click();
  await expect(page).not.toHaveURL(/\/search/);
  await page.goBack();
  await expect(page.locator('.search-page-form input')).toHaveValue('gauguin');
  await expect(page.locator('#items .text-hit').first()).toBeVisible();

  await page.goto('/artists');
  await expect(page.locator('.card').first()).toBeVisible();
  await page.fill('.filter', 'van gogh');
  await expect(page).toHaveURL(/\/artists\?q=van\+gogh$/);
  await page.locator('.card-link', { hasText: 'Vincent van Gogh' }).click();
  await expect(page.locator('h1')).toHaveText('Vincent van Gogh');
  await page.goBack();
  await expect(page.locator('.filter')).toHaveValue('van gogh');
  await expect(page.locator('#items .card').first()).toContainText(/van gogh/i);
  await expect(page.locator('#count')).toContainText('match');

  await page.goto('/?all');
  const input = page.locator('.search-form input');
  await input.fill('hokusai');
  await page.locator('.search-results [role=option] a').first().click();
  await expect(page).toHaveURL(/\/(artists|artworks|events)\//);   // since 2026-11-23 an event ("Hokusai's Great Daruma …") can come first
  await expect(input).toHaveValue('');
  await page.goBack();
  await expect(input).toHaveValue('hokusai');
  await expect(page.locator('.search-results [role=option]').first()).toBeVisible();
});

test('search page (087): Enter opens full-text search — names and texts, why it matched, the passage; by type; pages', async ({ page }) => {
  await page.goto('/?all');
  const input = page.locator('.search-form input');
  await input.fill('gauguin');
  await expect(page.locator('.search-results .hit-all')).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=gauguin$/);
  await expect(page.locator('main h1')).toHaveText('Search');
  await expect(page.locator('.search-page-form input')).toHaveValue('gauguin');
  const rows = page.locator('#items .text-hit');
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator('.text-hit-name')).toContainText('Gauguin');                 // the name ranks first
  await expect(rows.first().locator('.tag-matched')).toHaveCount(0);                             // no tag for a name or a text (2026-11-06)
  await expect(page.locator('#items .text-hit-name[href$="/paul-gauguin"]')).toHaveAttribute('href', /^\/artists\/\d+\/paul-gauguin$/);
  // a match in a text: the passage with the words marked (escaped HTML from the API)
  await expect(page.locator('#items .text-hit .text-hit-passage mark').first()).toBeVisible();
  // by type: the address follows; an older plural (?type=artworks) still works
  await page.locator('#types button', { hasText: 'Artworks' }).click();
  await expect(page).toHaveURL(/\/search\?q=gauguin&type=artwork$/);
  await expect(page.locator('#count')).toContainText('among artworks');
  // every hit an artwork — a whole says "Group of works" (131)
  expect([...new Set(await page.locator('#items .text-hit .text-hit-what').allTextContents().then((t) => t.map((x) => x.split(' · ')[0])))]
    .every((k) => k === 'Artwork' || k === 'Group of works')).toBe(true);
  await page.goto('/search?q=gauguin&type=artworks');
  await expect(page.locator('#types button.on')).toHaveText('Artworks');
  // no pages: more results load while scrolling
  await page.goto('/search?q=painting');
  await expect(page.locator('#count')).toContainText(/^\d+ results/);
  const total = Number((await page.locator('#count').textContent())!.match(/^(\d+)/)![1]);
  expect(total).toBeGreaterThan(20);
  await expect(page.locator('#pager')).toHaveCount(0);
  await page.locator('#more').scrollIntoViewIfNeeded();
  await expect.poll(() => rows.count(), { timeout: 15_000 }).toBeGreaterThan(20);
  await expect(page).toHaveURL(/\/search\?q=painting$/);
});

test('searches read exclusions and plain words; a misspelt word is corrected (API 113)', async ({ page }) => {
  // list page: -word, and "but not in …" = the collection a work is in now — the reading shown
  await page.goto('/artworks');
  const filter = page.locator('.list-tools .filter');
  const cards = page.locator('#items .card');
  await expect(cards.first()).toBeVisible();
  // the number of matches as the count line says it — written in the same redraw as the list (counting cards while
  // the list is redrawn after typing races)
  const matched = async () => Number((await page.locator('#count').textContent())!.match(/^(\d+) of/)![1]);
  await filter.fill('gauguin');
  await expect(page.locator('#count')).toContainText(/^\d+ of \d+ match/);
  await expect(page.locator('#count .query-read')).toHaveCount(0);
  const all = await matched();
  expect(all).toBeGreaterThan(0);
  await filter.fill('gauguin but not in kunsthaus zürich');
  await expect(page.locator('#count .query-read')).toContainText('not in: kunsthaus zürich');
  expect(await matched()).toBeLessThan(all);
  await filter.fill('gauguin -kunsthaus');
  await expect(page.locator('#count .query-read')).toContainText('without: kunsthaus');
  expect(await matched()).toBeLessThan(all);
  // a typo: nothing found as typed → the correction, with a way back
  await filter.fill('hokusia');
  await expect(page.locator('#count .query-fix')).toContainText('showing “Hokusai”');
  await expect(cards.first()).toBeVisible();
  await page.locator('#count button[data-literal]').click();
  // as typed: nothing, or only similar names (since 2026-11-23 the handbill "Hokusai's great Daruma …" is one)
  await expect(page.locator('#items')).toContainText(/Nothing found for “hokusia”|Similar names/);
  // the search page: the same corrections
  await page.goto('/search?q=gaugin');
  await expect(page.locator('#count')).toContainText('nothing for “gaugin”');
  await expect(page.locator('#items .text-hit').first()).toContainText('Gauguin');
  await page.goto(`/search?q=${encodeURIComponent('gauguin but not in kunsthaus zürich')}&type=artwork`);
  await expect(page.locator('#count .query-read')).toContainText('not in: kunsthaus zürich');
});

test('search page: a hit in a provenance links to the artwork\'s provenance', async ({ page }) => {
  // with the place of the seizure: "confiscation" alone has dozens of hits since the import of 2026-11-24
  await page.goto('/search?q=confiscation+chambord');
  const hit = page.locator('#items .text-hit', { hasText: 'La Petite Irène' });
  await expect(hit.locator('.tag-matched')).toHaveText('provenance');
  // the passage marks every word that matched — with the synonyms (API 102) also "seized"
  await expect(hit.locator('.text-hit-passage mark', { hasText: /confiscation/i }).first()).toBeVisible();
  await expect(hit.locator('.text-hit-name')).toHaveAttribute('href', /^\/artworks\/100476\/irene-cahen-danvers-la-petite-irene\?hl=[^#]*confiscation[^#]*#provenance-\d+$/);
  await hit.locator('.text-hit-name').click();
  // the step outlined and in view, the matched word marked in it
  const step = page.locator('.provenance-step.search-target');
  await expect(step).toBeInViewport();
  await expect(step.locator('mark.search-hit', { hasText: /confiscation/i }).first()).toBeVisible();
});

test('search page: a hit in the texts opens the entry with the matched words marked, the first in view', async ({ page }) => {
  await page.goto('/search?q=arles&type=artist');
  const hit = page.locator('#items .text-hit', { hasText: 'Paul Gauguin' });
  await expect(hit.locator('.text-hit-name')).toHaveAttribute('href', /^\/artists\/100002\/paul-gauguin\?hl=arles$/);
  await hit.locator('.text-hit-name').click();
  const marks = page.locator('.detail-main mark.search-hit');
  await expect(marks.first()).toHaveText(/^arles$/i);
  await expect(marks.first()).toBeInViewport();
  // without ?hl= nothing is marked
  await page.goto('/artists/100002/paul-gauguin');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('mark.search-hit')).toHaveCount(0);
});

const IRENE = '/artworks/100476/irene-cahen-danvers-la-petite-irene';

test('provenance map: the first and last placed stop are marked; a destroyed work ends at its last known place (API 103)', async ({ page }) => {
  await page.goto('/artworks/100501/der-wanderer-uber-dem-nebelmeer');
  // step 1 (the artist) has no place: the map starts at the first known place; the last step still runs: today
  await expect(page.locator('.prov-start')).toHaveAttribute('data-cap', 'first known place');
  await expect(page.locator('.prov-end')).toHaveAttribute('data-cap', 'today');

  // the same work as if it had burnt in 1945: said under the title, in the facts, and on the map
  await page.route(/\/v1\/artworks\/(100501|der-wanderer-uber-dem-nebelmeer)(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.fate = { status: 'destroyed', label: 'destroyed', note: 'Burnt in a test fire',
      date: { label: '1945', from: '1945-01-01', to: '1945-12-31', from_year: 1945, to_year: 1945 } };
    await route.fulfill({ response: res, json: body });
  });
  await page.reload();
  await expect(page.locator('.subtitle')).toContainText('destroyed 1945');
  await expect(page.locator('dt:has-text("Fate") + dd')).toContainText('destroyed 1945 — Burnt in a test fire');
  await expect(page.locator('.prov-end')).toHaveAttribute('data-cap', 'last known place');
});

test('building history (API 169): phases in order with their dates, kind, parts, who took part and the text', async ({ page }) => {
  await page.route(/\/v1\/artworks\/(100501|der-wanderer-uber-dem-nebelmeer)(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.phases = [
      { kind: 'construction', title: 'First castle', part: null, notes_html: '<p>Begun with a <em>foundation stone</em>.</p>',
        period: { label: '1443–1451', from: '1443-01-01', to: '1451-12-31', from_year: 1443, to_year: 1451 },
        people: [{ type: 'person', slug: 'test-elector', name: 'Test Elector', public_id: null, role: null, patron: true }] },
      { kind: 'reconstruction', title: 'Rebuilt', part: 'three facades', notes_html: null, period: null,
        people: [{ type: 'artist', slug: 'test-architect', name: 'Test Architect', public_id: null, role: 'architect', patron: false }] }];
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/100501/der-wanderer-uber-dem-nebelmeer');
  const items = page.locator('#building-history .phase');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('1443–1451');
  await expect(items.nth(0)).toContainText('Test Elector (patron)');
  await expect(items.nth(0).locator('em')).toHaveText('foundation stone');
  await expect(items.nth(1)).toContainText('Reconstruction');
  await expect(items.nth(1)).toContainText('three facades');
  await expect(items.nth(1).locator('a:has-text("Test Architect")')).toHaveAttribute('href', /\/artists\/test-architect/);
  await expect(items.nth(1)).toContainText('(architect)');
});

test('provenance map: a work back where it started — one marker says both, "start · today"', async ({ page }) => {
  await page.route(/\/v1\/map\/artworks\/[^/?]+(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const stops = body.provenance.features.filter((f: { properties: { layer: string } }) => f.properties.layer === 'provenance_stop');
    stops[stops.length - 1].geometry = stops[0].geometry;   // the last stop moved to where the first is
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/100501/der-wanderer-uber-dem-nebelmeer');
  await expect(page.locator('.prov-end')).toHaveAttribute('data-cap', 'first known place · today');
  await expect(page.locator('.prov-start')).toHaveCount(0);
});

test('provenance map: a last step with a further place (Buenos Aires → New York) — only its last place is the end', async ({ page }) => {
  await page.route(/\/v1\/map\/artworks\/[^/?]+(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const stops = body.provenance.features.filter((f: { properties: { layer: string } }) => f.properties.layer === 'provenance_stop');
    const last = stops[stops.length - 1];
    const [lon, lat] = last.geometry.coordinates;
    body.provenance.features.push({ ...last, geometry: { type: 'Point', coordinates: [lon + 20, lat - 10] },
      properties: { ...last.properties, part: 1, place: { name: 'Test Further Place', slug: 'test-further-place' } } });
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/100501/der-wanderer-uber-dem-nebelmeer');
  await expect(page.locator('.prov-end')).toHaveCount(1);
  await expect(page.locator('.prov-end')).toHaveAttribute('aria-label', /Test Further Place/);
});

test('how are they connected (088): pick any entry, the shortest chain top to bottom', async ({ page }) => {
  await page.goto(IRENE);
  const box = page.locator('#connect');
  // the full name: "van gogh" alone now also finds the letters, the museum, his family and his works first
  await box.locator('input').fill('vincent van gogh');
  await box.locator('.connect-hits button', { hasText: /^\s*Vincent van Gogh/ }).first().click();   // the artist, not a work of his
  const chain = box.locator('.net-path');
  await expect(chain.locator('.net-node').first()).toContainText('La Petite Irène');
  await expect(chain.locator('.net-node').last()).toContainText('Vincent van Gogh');
  expect(await chain.locator('.net-link').count()).toBeGreaterThan(0);
  await expect(chain.locator('.net-link .net-reads').first()).not.toBeEmpty();
  // not found: said so
  await page.route(/\/v1\/network\/path\?/, (r) => r.fulfill({ json: { from: null, to: null, found: false, length: null, steps: [] } }));
  await box.locator('input').fill('hokusai');
  await box.locator('.connect-hits button').first().click();
  await expect(box.locator('#connect-result')).toHaveText('No connection within 6 steps.');
});

test('through the same hands (088): grouped by holder, "at the same time", further ones folded; current holders on request', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => r.url().includes('/network/shared-hands') && asked.push(r.url()));
  await page.goto(IRENE);
  const sec = page.locator('#shared-hands');
  await expect(sec.locator('h2')).toHaveText('Through the same hands');
  const buhrle = sec.locator('.shared-hands > li', { has: page.locator('a', { hasText: 'Emil Georg Bührle' }) });
  await expect(buhrle).toContainText('also held by');
  await expect(buhrle.locator('.tag', { hasText: 'at the same time' })).toHaveCount(1); // once per holder, not per work
  await expect(buhrle.locator('details.hands-more summary')).toContainText(/^and \d+ more$/); // a long list folds
  await expect(sec.locator('details.shared-far summary')).toContainText(/^Further: \d+ works?/);
  await sec.locator('.shared-current input').check();
  await expect.poll(() => asked.some((u) => u.includes('current=1'))).toBe(true);
  await expect(sec.locator('.shared-current input')).toBeChecked();
});

test('through whose hands 1933–1945 (088): holders, possessors in red, handovers; the window adjustable', async ({ page }) => {
  await page.goto('/artworks');
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  await page.locator('a', { hasText: 'Through whose hands, 1933–1945' }).click();
  await expect(page).toHaveURL(/\/provenance\/1933-1945$/);
  await expect(page.locator('h1')).toHaveText('Through whose hands, 1933–1945');
  const goring = page.locator('.hands-holders > li', { hasText: 'Hermann Göring' });
  await expect(goring).toHaveClass(/hands-flagged/);
  await expect(goring.locator('.tag-ns', { hasText: 'held without title' })).toBeVisible();
  await expect(goring.locator('.hands-works a', { hasText: 'La Petite Irène' })).toBeVisible();
  expect(await page.locator('.hands-handovers > li').count()).toBeGreaterThan(0);
  // the way to the works with open questions (251): a gap is a filter, not a verdict
  const research = page.locator('.hands-research');
  await expect(research).toContainText('not in itself a sign of looting');
  await expect(research.locator('a', { hasText: 'Works whose provenance has a gap' })).toHaveAttribute('href', '/artworks?provenance_gap=1933-1945');
  await page.fill('input[name=from]', '1900');
  await page.fill('input[name=to]', '1920');
  await page.locator('.hands-window button').click();
  await expect(page).toHaveURL(/\/provenance\/1900-1920$/);
  await expect(page.locator('h1')).toHaveText('Through whose hands, 1900–1920');
  await expect(page.locator('.hands-holders > li', { hasText: 'Hermann Göring' })).toHaveCount(0);
  await expect(page.locator('.hands-research')).toHaveCount(0);   // only for 1933–1945
});

test('cite this version (089): the latest version with its exact moment; opening it shows the entry as recorded then', async ({ page }) => {
  await page.goto(IRENE);
  const box = page.locator('#cite-version');
  await expect(box.locator('h2')).toHaveText('Cite this version');
  const text = box.locator('.cite-version-text');
  await expect(text).toContainText('“Irène Cahen d\'Anvers (La Petite Irène).” Art History, no. 100476, version of ');
  // the moment exactly as the API gave it: microseconds
  await expect(text).toContainText(/https:\/\/arthistory\.piogino\.ch\/artworks\/100476\/irene-cahen-danvers-la-petite-irene\?as_of=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z/);
  // an earlier version, then open it
  const options = box.locator('select option');
  const n = await options.count();
  expect(n).toBeGreaterThan(2);
  await box.locator('select').selectOption(String(n - 2));
  const href = await box.locator('a', { hasText: 'Open this version' }).getAttribute('href');
  expect(href).toMatch(/\?as_of=\d{4}-.*\.\d{6}Z$/);
  await box.locator('a', { hasText: 'Open this version' }).click();
  const banner = page.locator('.asof-banner');
  await expect(banner).toContainText('As recorded on ');
  await expect(banner).toContainText(/\d+ changes since/);
  await expect(banner.locator('a', { hasText: 'see the current version' })).toHaveAttribute('href', '/artworks/100476/irene-cahen-danvers-la-petite-irene');
  await expect(page.locator('h1')).toHaveText("Irène Cahen d'Anvers (La Petite Irène)");
  await expect(page.locator('.facts dt', { hasText: 'Inventory number' })).toBeVisible(); // fields as stored then
  await banner.locator('a', { hasText: 'see the current version' }).click();
  await expect(page.locator('.asof-banner')).toHaveCount(0);
  await expect(page.locator('#cite-version h2')).toBeVisible();
});

test('versions: before the entry existed "not recorded yet then"; a bad date says why; a deleted entry says so', async ({ page }) => {
  await page.goto(`${IRENE}?as_of=2026-09-29`);
  await expect(page.locator('h1')).toHaveText('Not recorded yet then');
  await expect(page.locator('main')).toContainText('first recorded on 16 October 2026');
  await page.goto(`${IRENE}?as_of=2020-01-01`);
  await expect(page.locator('h1')).toHaveText('No such version');
  await expect(page.locator('main')).toContainText('the history begins on 2026-09-28');
  await page.route(/\/v1\/artworks\/100476\?as_of=/, async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    await r.fulfill({ response: res, json: { ...body, current: null, deleted: true } });
  });
  await page.goto(`${IRENE}?as_of=2026-10-16`);
  await expect(page.locator('.asof-banner')).toContainText('this entry no longer exists');
});

test('travel (091): under the provenance map, how far the work went over how many steps', async ({ page }) => {
  await page.goto(IRENE);
  await expect(page.locator('#legend #travel')).toHaveText(/^Travelled ≈ [\d,]+ km over \d+ of \d+ steps$/);
});

test('crossed paths (091): from the database on entry pages, "nearby" on request; the browser\'s own search as fallback and for places', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => r.url().includes('/map/encounters') && asked.push(r.url()));
  await page.goto('/artists/vincent-van-gogh');
  const sec = page.locator('#crossed');
  // the section loads when its anchor comes into view (hidden until then) — the page grew, so scroll to it first
  await page.locator('#crossed-anchor').scrollIntoViewIfNeeded();
  await expect(sec).toBeVisible();
  // the exact meeting (an approximate one — a span only partly known — may stand beside it)
  await expect(sec.locator('li.encounter:not(.approximate)', { hasText: 'Paul Gauguin' }).first()).toContainText('Arles');
  expect(asked.some((u) => u.includes('entity=artists%2Fvincent-van-gogh') || u.includes('entity=artists/vincent-van-gogh'))).toBe(true);
  await sec.locator('.crossed-nearby input').check();
  await expect.poll(() => asked.some((u) => u.includes('within_km=50'))).toBe(true);
  await expect(sec.locator('li', { hasText: 'km apart' }).first()).toContainText('nearby at the same time');
  // the API fails: the browser finds the same
  await page.route(/\/v1\/map\/encounters/, (r) => r.fulfill({ status: 500, json: { error: 'internal_error', message: 'down' } }));
  await page.goto('/artists/paul-gauguin');
  await page.locator('#crossed-anchor').scrollIntoViewIfNeeded();
  await expect(page.locator('#crossed li.encounter:not(.approximate)', { hasText: 'Vincent van Gogh' }).first()).toContainText('Arles');
  // a place: the browser's search (the API has no place filter)
  asked.length = 0;
  await page.unroute(/\/v1\/map\/encounters/);
  await page.goto('/places/paris');
  await page.locator('#crossed-anchor').scrollIntoViewIfNeeded();
  await expect(page.locator('#crossed h2')).toHaveText('Crossed paths here');
  expect(asked).toEqual([]);
});

test('start map zoomed out (091): numbered bubbles of nearby places; a click zooms in; not with single picks', async ({ page }) => {
  await page.goto('/?all');
  const bubbles = page.locator('.map-cluster');
  await expect(bubbles.first()).toBeVisible();
  const zoom = () => page.evaluate(() => (window as unknown as { __maps: { getZoom(): number }[] }).__maps.at(-1)!.getZoom());
  const before = await zoom();
  const biggest = await bubbles.evaluateAll((els) => els.map((e) => Number(e.textContent!.replace(/,/g, ''))).indexOf(Math.max(...els.map((e) => Number(e.textContent!.replace(/,/g, ''))))));
  await expect(bubbles.nth(biggest)).toHaveAttribute('title', /stays at \d+ places: \S/);   // which city is biggest follows the data
  await bubbles.nth(biggest).click();
  await expect.poll(zoom).toBeGreaterThan(before + 1);
  // close in: the dots, no bubbles
  await page.evaluate(() => (window as unknown as { __maps: { jumpTo(o: object): void }[] }).__maps.at(-1)!.jumpTo({ center: [8.54, 47.37], zoom: 7 }));
  await expect(bubbles).toHaveCount(0);
  // single picks: their own dots and routes, never bubbles
  await page.goto('/?artists=vincent-van-gogh&artworks=none&movements=none&polities=none&people=none');
  await expect(page.locator('#map-status')).toContainText('chosen entries on the map');
  await expect(bubbles).toHaveCount(0);
});

test('prices: AFRF reads "French francs (before 1960)"', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [step(0, { type: 'person', slug: 'a-buyer', name: 'A Buyer' }, { kind: 'step', in_chain: true, direct: true, price: { amount: 20000, currency: 'AFRF', note: null, chf_today: null } })];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.provenance-step .provenance-how')).toContainText('20,000 French francs (before 1960)');
});

test('network graph: nodes, details on click, filters in the URL', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/graph/artists/vincent-van-gogh?depth=2');
  await expect(page.locator('.node.root')).toHaveCount(1);
  expect(await page.locator('.node').count()).toBeGreaterThan(2);
  // the click sent to the root node itself: a mouse click at its place can land on another node drifting over it while
  // the layout settles (CI 2026-11-03: Henri Matisse, Les Ponts d'Asnières — more nodes since the Bührle works)
  await page.locator('.node.root').dispatchEvent('click');
  await expect(page.locator('.graph-info h2')).toHaveText('Vincent van Gogh');
  await page.locator('.graph-cats input[value=influence]').uncheck();
  await expect(page).toHaveURL(/categories=/);
  expect(errors).toEqual([]);
});

test('network step by step (2026-12-15): one step, a click on an entry opens its next step and keeps it in the address, "Close this step" folds it; a click on a line says what connects the two', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/graph/artists/vincent-van-gogh');
  await expect(page.locator('.node.root')).toHaveCount(1);
  await expect(page.locator('.seg button.on[data-depth]')).toHaveText('1');
  // every entry one step from the centre (no entry further out)
  const before = await page.locator('g.nodes .node').count();
  const movement = page.locator('g.nodes .node.node-movement:not(.bundle)').first();
  const name = (await movement.locator('text.name').textContent())!;
  await movement.dispatchEvent('click');
  await expect(page.locator('.graph-info h2')).toHaveText(name);
  // its own links join: more entries, it is marked as opened, the address remembers it, the panel offers to close it
  await expect(page).toHaveURL(/[?&]open=movement\//);
  await expect.poll(() => page.locator('g.nodes .node').count()).toBeGreaterThan(before);
  await expect(page.locator('g.nodes .node.expanded')).toHaveCount(1);
  await expect(page.locator('.graph-info h2')).toHaveText(name);
  await page.locator('.graph-info [data-close-step]').click();
  await expect.poll(() => page.locator('g.nodes .node').count()).toBe(before);
  await expect(page).not.toHaveURL(/open=/);
  // a reload with the step in the address opens it again
  await movement.dispatchEvent('click');
  await expect(page).toHaveURL(/[?&]open=movement\//);
  const opened = await page.locator('g.nodes .node').count();
  await page.reload();
  await expect.poll(() => page.locator('g.nodes .node').count()).toBe(opened);
  // a line: its two ends and the kind of connection
  await page.locator('g.edge-hits .edge-hit').first().dispatchEvent('click');
  await expect(page.locator('.graph-info h2.graph-edge-title')).toContainText(' — ');
  await expect(page.locator('.graph-info .rel-label').first()).not.toBeEmpty();
  await expect(page.locator('.edges .edge.picked')).toHaveCount(1);
  if (process.env.GRAPH_SHOTS) await page.screenshot({ path: `${process.env.GRAPH_SHOTS}/edge.png` });
  // a second click on an opened entry folds its step back (2026-12-16) — also a relative's from the family tree
  const opened2 = await page.locator('g.nodes .node').count();
  const other = page.locator('g.nodes .node:not(.root):not(.expanded):not(.bundle)').last();
  await other.dispatchEvent('click');
  await expect(page.locator('g.nodes .node.expanded')).toHaveCount(2, { timeout: 20000 });
  await page.locator('g.nodes .node.expanded').last().dispatchEvent('click');
  await expect(page.locator('g.nodes .node.expanded')).toHaveCount(1);
  await expect.poll(() => page.locator('g.nodes .node').count()).toBe(opened2);
  await page.locator('g.nodes .node.expanded').first().dispatchEvent('click');
  await expect.poll(() => page.locator('g.nodes .node').count()).toBe(before);
  await expect(page).not.toHaveURL(/open=/);
  expect(errors).toEqual([]);
});

test('network grouping (2026-11-23): bundles that list and open, provenance and depth by kind of centre, a search to start', async ({ page }) => {
  const errors = noErrors(page);
  // around an artist: provenance off, one step to begin with (2026-12-15); at two steps other artists' works reached
  // through them are bundled
  await page.goto('/graph/artists/vincent-van-gogh');
  await expect(page.locator('.node.root')).toHaveCount(1);
  await expect(page.locator('.graph-cats input[value=provenance]')).not.toBeChecked();
  await expect(page.locator('.seg button.on[data-depth]')).toHaveText('1');
  await page.goto('/graph/artists/vincent-van-gogh?depth=2');
  await expect(page.locator('.node.root')).toHaveCount(1);
  const hokusai = page.locator('.node.bundle', { hasText: 'works by Katsushika Hokusai' });
  await expect(hokusai).toHaveCount(1);
  const before = await page.locator('.node').count();
  await hokusai.dispatchEvent('click');
  await expect(page.locator('.graph-info h2')).toContainText('works by Katsushika Hokusai');
  expect(await page.locator('.graph-info .graph-links li').count()).toBeGreaterThan(2);
  await page.locator('.graph-info [data-open]').click();
  await expect(page.locator('.node.bundle', { hasText: 'works by Katsushika Hokusai' })).toHaveCount(0);
  expect(await page.locator('.node').count()).toBeGreaterThan(before);
  // around a collector: provenance on, one step, his works bundled by artist
  await page.goto('/graph/people/emil-georg-buhrle');
  await expect(page.locator('.graph-cats input[value=provenance]')).toBeChecked();
  await expect(page.locator('.seg button.on[data-depth]')).toHaveText('1');
  expect(await page.locator('.node.bundle', { hasText: /works by / }).count()).toBeGreaterThan(5);
  // ticking provenance around an artist stays in the address (the default there is off)
  await page.goto('/graph/artists/vincent-van-gogh');
  await page.locator('.graph-cats input[value=provenance]').check();
  await expect(page).toHaveURL(/categories=[^&]*provenance/);
  // the start page: search for any entry
  await page.goto('/graph');
  await page.locator('.graph-search input').fill('Hokusai');
  await expect(page.locator('.graph-search-results a[href="/graph/artists/katsushika-hokusai"]')).toBeVisible();
  // a hit says what it is (2026-11-26): a part names its whole; the link names the entry it previews on hover
  await page.locator('.graph-search input').fill('Great Wave off Kanagawa');
  const wave = page.locator('.graph-search-results li.graph-hit', { has: page.locator('a[href="/graph/artworks/the-great-wave-off-kanagawa"]') });
  await expect(wave).toContainText('Artwork');
  await expect(wave).toContainText(/in Thirty-six Views of Mount Fuji/i);
  await expect(wave.locator('a')).toHaveAttribute('data-preview', 'artwork/the-great-wave-off-kanagawa');
  await wave.locator('a').hover();
  await expect(page.locator('.glossary-popover')).toBeVisible();
  expect(errors).toEqual([]);
});

test('theme toggle switches to dark and back', async ({ page }) => {
  await page.goto('/artists');
  const toggle = page.locator('.theme-toggle');
  await toggle.click(); // light
  await toggle.click(); // dark
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await toggle.click(); // auto
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
});

test('unknown entries show "Not found"', async ({ page }) => {
  await page.goto('/artists/no-such-artist');
  await expect(page.locator('h1')).toHaveText('Not found');
});

test('old #/ addresses still work and become paths', async ({ page }) => {
  await page.goto('/#/artists/vincent-van-gogh');
  await expect(page.locator('h1')).toHaveText('Vincent van Gogh');
  await expect(page).toHaveURL(/\/artists\/\d+\/vincent-van-gogh$/); // and the canonical address (API 085)
});

test('public numbers (085): /<plural>/<number>/<slug> is the address; old slugs, renamed slugs and other types land there', async ({ page }) => {
  const irene = /\/artworks\/100476\/irene-cahen-danvers-la-petite-irene$/;
  // the number decides; the canonical address replaces the one typed
  await page.goto('/artworks/100476');
  await expect(page.locator('h1')).toContainText('Irène');
  await expect(page).toHaveURL(irene);
  // an old slug address (bookmarks, links from before 085)
  await page.goto('/artworks/irene-cahen-danvers-la-petite-irene');
  await expect(page).toHaveURL(irene);
  // an outdated slug after the number: the entry was renamed
  await page.goto('/artworks/100476/an-old-name?x=1#facts');
  await expect(page).toHaveURL(/\/artworks\/100476\/irene-cahen-danvers-la-petite-irene\?x=1#facts$/);
  // a number under the wrong type: the right type's page
  await page.goto('/people/100476');
  await expect(page).toHaveURL(irene);
  await expect(page.locator('.crumbs a')).toHaveText('Artworks');
  // links carry the numbers: relationships, provenance owners, list rows
  const louis = page.locator('.provenance a[href="/people/100481/louis-cahen-d-anvers"]').first();
  await expect(louis).toBeVisible();
  await louis.hover(); // a numbered link gets its preview like a slug one
  await expect(page.locator('.popover-entry')).toContainText("Louis Cahen d'Anvers");
  await page.goto('/artworks');
  await expect(page.locator('.card a[href="/artworks/100476/irene-cahen-danvers-la-petite-irene"]')).toBeVisible();
});

test('public numbers: an unknown number is "Not found"; back after the address was replaced returns to the list', async ({ page }) => {
  await page.goto('/artworks/999999999');
  await expect(page.locator('main')).toContainText(/not found|not_found/i);
  await page.goto('/artworks');
  await page.locator('.card a[href="/artworks/100476/irene-cahen-danvers-la-petite-irene"]').click();
  await expect(page.locator('h1')).toContainText('Irène');
  await page.goBack();
  await expect(page).toHaveURL(/\/artworks$/);
  await expect(page.locator('.card').first()).toBeVisible();
});

test('links navigate without reloading; back returns', async ({ page }) => {
  await page.goto('/artists');
  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
  await page.locator('.card-link', { hasText: 'Vincent van Gogh' }).click();
  await expect(page.locator('h1')).toHaveText('Vincent van Gogh');
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1); // same page, no reload
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Artists');
});

test('artists A–Z by the API\'s sort_key ("Family, Given"), also without a sort_name', async ({ page }) => {
  await page.goto('/artists');
  const card = page.locator('.cards > li', { hasText: 'Willem de Kooning' }); // sort_key "Kooning, Willem"
  await expect(card.locator('xpath=preceding-sibling::li[contains(@class,"cards-heading")][1]')).toHaveText('K');
});

test('artworks A–Z by the API sort_key: titles without a leading article in their language', async ({ page }) => {
  await page.goto('/artworks');
  const heading = (title: string) => page.locator('.cards > li', { hasText: title }).first()
    .locator('xpath=preceding-sibling::li[contains(@class,"cards-heading")][1]');
  await expect(heading('Le Phare de Honfleur')).toHaveText('P'); // French "Le" (only English articles were dropped before)
  await expect(heading('The Starry Night')).toHaveText('S');
});

test('lists open in their own order (owner 2026-11-04): movements newest first, places by country, literary works by author, events by date', async ({ page }) => {
  await page.goto('/movements');
  const sort = page.locator('.list-sort select');
  await expect(sort).toHaveValue('start');
  await expect(sort.locator('option[value=start]')).toHaveText('Start year, newest first');
  const headings = page.locator('.cards-heading');
  await expect(headings.first()).not.toHaveText('Date unknown');
  // "21st century" … "26th century BCE": the latest century on top
  const centuries = (await headings.allTextContents()).map((t) => Number(t.match(/\d+/)?.[0]) * (/BCE/.test(t) ? -1 : 1)).filter((n) => !Number.isNaN(n));
  expect(centuries.length).toBeGreaterThan(1);
  expect(centuries).toEqual([...centuries].sort((a, b) => b - a));
  await page.goto('/places');
  await expect(sort).toHaveValue('country');
  await page.goto('/literary-works');
  await expect(sort).toHaveValue('author');
  await expect(sort.locator('option[value=written]')).toHaveText('Date');
  await page.goto('/events');
  await expect(sort).toHaveValue('date');                     // the name key no longer overwrites the date sort
  await expect(page.locator('.cards-heading').first()).toContainText(/century|BCE/);
  await page.goto('/polities');
  await expect(sort.locator('option[value=region]')).toHaveText('World region');
});

test('glossary: era names filed under their calendar (API parent.collection) are out of the list and its counts, found by search; the calendar says how many it files', async ({ page }) => {
  await page.goto('/glossary');
  const all = page.locator('#categories button[data-category=""] .muted');
  // the rule, not a figure: the glossary grows (1,024 terms with 613 filed on 2026-11-04; 1,448 shown on 2026-11-26)
  const total = Number((await all.textContent())?.trim().replace(/[^\d]/g, ''));
  expect(total).toBeGreaterThan(0);
  await expect(page.locator('.filed-note')).toContainText('era names are filed under');
  const filed = Number(/([\d,']+) era names/.exec((await page.locator('.filed-note').textContent()) ?? '')?.[1].replace(/[^\d]/g, ''));
  expect(filed).toBeGreaterThanOrEqual(600);                         // the era names of the three calendars
  await expect(page.locator('.filed-note a', { hasText: 'Japanese calendar' })).toHaveAttribute('href', /\/glossary\/(\d+\/)?japanese-calendar$/);
  await expect(page.locator('#items > li', { hasText: 'Adalla Isageum' })).toHaveCount(0);
  await page.fill('.filter', 'Adalla');
  await expect(page.locator('#items > li', { hasText: 'Adalla Isageum' })).toHaveCount(1);   // a search still finds a filed term
  await page.goto('/glossary?category=calendar');
  await expect(page.locator('#items > li', { hasText: 'Japanese calendar' })).toContainText('Files 249 terms');
});

test('privacy page from the footer (the CMS page "privacy"); the site sets no cookies', async ({ page, context }) => {
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.figure img')).toBeVisible();
  await page.locator('.site-footer a', { hasText: 'Privacy' }).click();
  await expect(page.locator('h1')).toHaveText('Privacy');
  await expect(page.locator('article.text-page')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.text-page > h1 + p')).toContainText('Last updated');
  await expect(page.locator('.text-page table tbody tr').first()).toBeVisible();          // the services, from the page's Markdown table
  await expect(page.locator('main a[href="mailto:info@piogino.ch"]').first()).toBeVisible();
  expect(await context.cookies()).toEqual([]); // the image stand-in offers a cookie (fixtures.ts): it must be refused
});

test('"Show on the map and timeline" from an entry: the entry and what is linked to it; many works offered, not drawn (2026-12-01)', async ({ page }) => {
  await page.goto('/artworks/winged-victory-of-samothrace');
  await expect(page.locator('a.button-link', { hasText: 'Show on the map and timeline' })).toHaveAttribute('href', '/?focus=artworks/winged-victory-of-samothrace');
  await page.goto('/?focus=artworks/winged-victory-of-samothrace');
  await expect(page).toHaveURL(/around=artworks%2Fwinged-victory-of-samothrace|around=artworks\/winged-victory-of-samothrace/);
  const q = new URL(page.url()).searchParams;
  expect(q.get('artworks')).toBe('winged-victory-of-samothrace');
  expect(q.get('people')).toContain('charles-champoiseau');                 // the excavator, linked through the provenance
  expect(q.get('artists')).toBe('none');                                     // nothing unlinked
  expect(q.get('movements')).toBe('hellenistic-art');                       // its movement (Wikidata P135, since 2026-12-14)
  await expect(page.locator('#around-note')).toContainText('linked to it');
  await expect(page.locator('#around-note .more-works')).toHaveCount(0);
  // a collector with hundreds of works: they start off, one click adds them
  await page.goto('/?focus=people/emil-georg-buhrle');
  await expect(page).toHaveURL(/more_works=\d+/);
  expect(new URL(page.url()).searchParams.get('artworks')).toBe('none');
  await page.locator('#around-note .more-works').click();
  await expect(page).not.toHaveURL(/more_works=/);
  expect((new URL(page.url()).searchParams.get('artworks') ?? '').split(',').length).toBeGreaterThan(25);
});

test('start map: routes of the selection, a place lists what happened there', async ({ page }) => {
  test.slow(); // the start map with every entry: 40–60 s on a CI runner since the 1,013 European works (2026-12-29)
  // the place itself, not an event or a museum drawn on it (Paris has the 1878 World's Fair): both layers off
  await page.goto('/?events=none&institutions=none');
  await expect(page.locator('#map-status')).toContainText('Click a place to see what happened there');
  // the dev build exposes the map (window.__maps) so the test can click a known place
  await page.waitForFunction(() => {
    const m = (window as unknown as { __maps?: { getSource(id: string): unknown; querySourceFeatures(id: string): unknown[] }[] }).__maps?.at(-1);
    return !!m?.getSource('ov-routes') && m.querySourceFeatures('ov-routes').length > 0; // drawn, not just added
  });
  // polled: on a slow machine the first routes drawn may not be all of them yet (CI 2026-10-30)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __maps: { querySourceFeatures(id: string): { properties: { name: string } }[] }[] }).__maps.at(-1)!
    .querySourceFeatures('ov-routes').map((f) => f.properties.name)), { timeout: 15000 }).toContain('Vincent van Gogh');
  await page.locator('.maplibregl-canvas').first().scrollIntoViewIfNeeded();
  const atRest = () => page.waitForFunction(() => {
    const m = (window as unknown as { __maps: { loaded(): boolean; isMoving(): boolean }[] }).__maps.at(-1)!;
    return m.loaded() && !m.isMoving();
  });
  await atRest();  // the layers redrawn
  await page.evaluate(() => (window as unknown as { __maps: { jumpTo(o: object): void }[] }).__maps.at(-1)!.jumpTo({ center: [2.35, 48.86], zoom: 6 }));
  await atRest();
  await page.waitForTimeout(500);
  const pt = await page.evaluate(() => {
    const m = (window as unknown as { __maps: { project(c: [number, number]): { x: number; y: number }; getCanvas(): HTMLCanvasElement }[] }).__maps.at(-1)!;
    const p = m.project([2.3522, 48.8566]);
    const r = m.getCanvas().getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  });
  await page.mouse.click(pt.x, pt.y);
  const popup = page.locator('.maplibregl-popup:not(.hover-tip)');
  await expect(popup).toContainText('Paris');
  await expect(popup.locator('.popup-events a', { hasText: 'Vincent van Gogh' })).toBeVisible();
  await expect(popup).toContainText('lived in');
});

test('artwork map: the provenance in chain order — numbered stops, segments with steps passed over, unplaced steps', async ({ page }) => {
  await page.goto('/artworks/heiliger-sebastian');
  // Ulm (1: made where Weckmann worked), Frankfurt (2, 3), London (4), Zürich (6–9: Bührle, his estate, the
  // foundation, the loan to the Kunsthaus)
  const stops = page.locator('.prov-stop');
  await expect(stops).toHaveText(['1', '2, 3', '4', '6–9']);
  const legend = page.locator('#legend');
  await expect(legend).toContainText('numbered in the provenance\'s order');
  await expect(legend).not.toContainText('route, in date order'); // replaced, not drawn twice
  const unplaced = page.locator('#unplaced li'); // one per line, numbered with the step
  await expect(unplaced).toHaveCount(1);
  await expect(unplaced.nth(0)).toHaveAttribute('value', '5');
  await expect(unplaced.nth(0)).toContainText('Estate of Hedwig Frieda Ullmann');

  await stops.filter({ hasText: '6–9' }).click();
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText('steps 6–9 of 9');
  await expect(popup.locator('li')).toHaveCount(4);
  await expect(popup.locator('li').nth(1)).toContainText('Estate of Emil Georg Bührle');
  await expect(popup.locator('li').nth(3)).toContainText('at the institution\'s seat');
  await popup.locator('.maplibregl-popup-close-button').click();

  // the line London → Zürich passes over the estate in Frankfurt, whose place isn't recorded
  // (measured once the map has stopped moving: fitting the provenance animates, and a point taken during it is stale)
  await page.waitForFunction(() => {
    const m = (window as unknown as { __maps: { loaded(): boolean; isMoving(): boolean }[] }).__maps.at(-1)!;
    return m.loaded() && !m.isMoving();
  });
  const pt = await page.evaluate(async () => {
    type M = { project(c: [number, number]): { x: number; y: number }; getCanvas(): HTMLCanvasElement; loaded(): boolean };
    const m = (window as unknown as { __maps: M[] }).__maps.at(-1)!;
    const fc = await (await fetch('/v1/map/artworks/heiliger-sebastian')).json();
    const seg = fc.provenance.features.find((f: { properties: { from_step?: number } }) => f.properties.from_step === 4);
    const [a, b] = [seg.geometry.coordinates[0], seg.geometry.coordinates.at(-1)].map((c: [number, number]) => m.project(c));
    const r = m.getCanvas().getBoundingClientRect();
    return { x: r.left + (a.x + b.x) / 2, y: r.top + (a.y + b.y) / 2 };
  });
  await page.waitForFunction(() => !!(window as unknown as { __maps: { getLayer(id: string): unknown }[] }).__maps.at(-1)!.getLayer('prov-hit'));
  await page.mouse.click(pt.x, pt.y);
  await expect(popup).toContainText('4 → 6');
  await expect(popup).toContainText('passes over: 5 Estate of Hedwig Frieda Ullmann (place not recorded)');
});

test('artwork map (077): a step with further places — a stop at each, the move between them solid', async ({ page }) => {
  const PARIS: [number, number] = [2.3522, 48.8566];
  await patch(page, /\/v1\/map\/artworks\/heiliger-sebastian$/, (b) => {
    const prov = b.provenance as { features: { geometry: { coordinates: unknown }; properties: Record<string, unknown> }[] };
    const london = prov.features.find((f) => f.properties.layer === 'provenance_stop' && f.properties.step === 4)!;
    const seg = prov.features.find((f) => f.properties.from_step === 4)!;
    const LONDON = london.geometry.coordinates;
    seg.geometry.coordinates = [PARIS, (seg.geometry.coordinates as unknown[])[1]];
    const at = prov.features.indexOf(london) + 1;
    prov.features.splice(at, 0, { geometry: { type: 'Point', coordinates: PARIS } as never,
      properties: { ...london.properties, part: 1, part_label: '1938', place: { slug: 'paris', name: 'Paris' } } } as never);
    prov.features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [LONDON, PARIS] },
      properties: { layer: 'provenance_segment', from_step: 4, to_step: 4, move: true, direct: true, implied: false, between: [] } } as never);
  });
  await page.goto('/artworks/heiliger-sebastian');
  const stops = page.locator('.prov-stop');
  await expect(stops).toHaveText(['1', '2, 3', '4', '4', '6–9']);
  await stops.nth(3).click();   // the second "4": Paris
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText('Paris');
  await expect(popup.locator('.tag', { hasText: 'moved here' })).toBeVisible();
  await expect(popup).toContainText('1938');
  await popup.locator('.maplibregl-popup-close-button').click();

  await page.waitForFunction(() => !!(window as unknown as { __maps: { getLayer(id: string): unknown }[] }).__maps.at(-1)!.getLayer('prov-hit'));
  // measured once the map is at rest (the popup pans it; a point taken while it moves is stale) — and again until drawn
  const atRest = () => page.waitForFunction(() => {
    const m = (window as unknown as { __maps: { loaded(): boolean; isMoving(): boolean }[] }).__maps.at(-1)!;
    return m.loaded() && !m.isMoving();
  });
  const measure = async () => { await atRest(); return page.evaluate(async (paris) => {
    type M = { project(c: [number, number]): { x: number; y: number }; getCanvas(): HTMLCanvasElement;
      queryRenderedFeatures(p: [number, number], o: { layers: string[] }): unknown[] };
    const m = (window as unknown as { __maps: M[] }).__maps.at(-1)!;
    const fc = await (await fetch('/v1/map/artworks/heiliger-sebastian')).json();
    const london = fc.provenance.features.find((f: { properties: { step?: number } }) => f.properties.step === 4).geometry.coordinates;
    const [a, b] = [london, paris].map((c: [number, number]) => m.project(c));
    const mid: [number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    const r = m.getCanvas().getBoundingClientRect();
    return { x: r.left + mid[0], y: r.top + mid[1], solid: m.queryRenderedFeatures(mid, { layers: ['prov-direct'] }).length };
  }, PARIS); };
  await expect.poll(async () => (await measure()).solid).toBeGreaterThan(0);
  const hit = await measure();
  await page.mouse.click(hit.x, hit.y);
  await expect(popup).toContainText('step 4');
  await expect(popup).toContainText('London → Paris');
  await expect(popup).toContainText('moved by the same holder');
});

test('start map: a chosen artwork shows its provenance as on its own page, in its colour', async ({ page }) => {
  await page.goto('/?artworks=heiliger-sebastian');
  const stops = page.locator('.prov-stop');
  await expect(stops).toHaveText(['1', '2, 3', '4', '6–9']);
  expect(await stops.first().evaluate((el) => el.style.getPropertyValue('--pc'))).not.toBe(''); // the selection's colour
  const legend = page.locator('#legend');
  await expect(legend).toContainText('in the provenance\'s order');
  await expect(legend.locator('.unplaced li')).toHaveCount(1);
  await stops.filter({ hasText: /^4$/ }).click();
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText('Heiliger Sebastian'); // named: several entries can be on the map
  await expect(popup).toContainText('Arthur Kauffmann');
  await expect(popup).toHaveCount(1); // not also the popup of a dot underneath
  // a time window shows presence, with the provenance's steps dated in the window numbered as in the chain
  // (4 London 1938–1954, 6–8 Zürich) and the route through them in the chain's order — one line London → Zürich
  await page.fill('input[name=from]', '1950');
  await page.fill('input[name=to]', '1960');
  await page.press('input[name=to]', 'Enter');
  await expect(page.locator('#chips .chip')).toHaveText(/Time window 1950–1960/);
  await expect(stops).toHaveText(['4', '6–8']);  // 2, 3 end before the window, 9 starts after it
  type F = { properties: { slug: string; style: string; stops: string } };
  await page.waitForFunction(() => {
    const m = (window as unknown as { __maps?: { getLayer(id: string): unknown; querySourceFeatures(id: string): unknown[] }[] }).__maps?.at(-1);
    return !!m?.getLayer('ov-routes') && m.querySourceFeatures('ov-routes').length > 0;
  });
  const routes = await page.evaluate(() => (window as unknown as { __maps: { querySourceFeatures(id: string): F[] }[] }).__maps.at(-1)!
    .querySourceFeatures('ov-routes').filter((f) => f.properties.slug === 'heiliger-sebastian')
    .map((f) => ({ style: f.properties.style, steps: (JSON.parse(f.properties.stops) as { step: number }[]).map((s) => s.step) })));
  expect(routes.length).toBeGreaterThan(0);
  expect(routes.every((r) => r.style === 'direct')).toBe(true); // not 'route': no line by date
  expect(routes[0].steps).toEqual([4, 6, 7, 8]); // 2, 3 end before the window, 9 starts after it
  await expect(page.locator('#legend')).toContainText('its steps dated in 1950–1960');
});

test('start map overview: artworks follow their provenance (chain order, dashed where undocumented), not a route by date', async ({ page }) => {
  test.slow(); // the start map with every entry: 40–60 s on a CI runner since the 1,013 European works (2026-12-29)
  await page.goto('/?artists=none&movements=none&polities=none&people=none');
  // the provenances come after the first drawing (one request for all): the legend names them when they are drawn
  await expect(page.locator('#legend')).toContainText('artworks: their provenance in its order', { timeout: 30000 });
  type F = { properties: { slug: string; style: string; provenance?: boolean | string } };
  await page.waitForFunction(() => {
    const m = (window as unknown as { __maps?: { getLayer(id: string): unknown; querySourceFeatures(id: string): unknown[] }[] }).__maps?.at(-1);
    return !!m?.getLayer('ov-routes-gap') && m.querySourceFeatures('ov-routes').length > 0;
  });
  const features = await page.evaluate(() => (window as unknown as { __maps: { querySourceFeatures(id: string): F[] }[] }).__maps.at(-1)!
    .querySourceFeatures('ov-routes').map((f) => ({ slug: f.properties.slug, style: f.properties.style })));
  const sebastian = features.filter((f) => f.slug === 'heiliger-sebastian');
  expect(sebastian.length).toBeGreaterThan(0);
  expect(sebastian.every((f) => f.style !== 'route')).toBe(true); // segments of the provenance
  expect(features.some((f) => f.style === 'gap')).toBe(true); // somewhere a handover isn't documented
  await expect(page.locator('#legend')).toContainText('artworks: their provenance in its order');
  const more = page.locator('#legend [data-legend-all]'); // the first 12 routes are named, the rest behind "+ N more"
  if (await more.count()) await more.click();
  await expect(page.locator('#legend .route-key', { hasText: 'Heiliger Sebastian' })).toHaveCount(1); // one entry, not one per segment
});

test('stop popups count a stop with an open start ("until 1912") in route order', async ({ page }) => {
  // without the provenance the artwork's kept_in stops and route are shown, numbered (live data has open starts only there)
  await page.route(/\/v1\/map\/artworks\/heiliger-sebastian$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    delete body.provenance;
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/?artworks=heiliger-sebastian');
  await page.waitForFunction(() => {
    const m = (window as unknown as { __maps?: { getSource(id: string): unknown; querySourceFeatures(id: string): unknown[] }[] }).__maps?.at(-1);
    return !!m?.getSource('sel-stops') && m.querySourceFeatures('sel-stops').length > 0;
  });
  const numbers = await page.evaluate(() => (window as unknown as { __maps: { querySourceFeatures(id: string): { properties: { stop?: number; period?: string | { label: string } } }[] }[] }).__maps.at(-1)!
    .querySourceFeatures('sel-stops').map((f) => {
      const period = f.properties.period;
      return [f.properties.stop, (typeof period === 'string' ? JSON.parse(period) : period)?.label]; // flattened to JSON or not
    }));
  expect(numbers).toContainEqual([1, 'until 1912']);
});

test('crossed paths: listed under the map, on detail pages, and "only these two"', async ({ page }) => {
  test.slow(); // the start map with every entry: 40–60 s on a CI runner since the 1,013 European works (2026-12-29)
  // fixed point in the curated content: Gauguin and Van Gogh both lived in Arles in late 1888
  await page.goto('/?all');
  const list = page.locator('#encounters');
  // the first six are shown, then a hundred more at a time; more data puts others first — opened until it shows
  const arles = list.locator('.encounter', { hasText: 'Arles' }).filter({ hasText: 'Paul Gauguin' }).filter({ hasText: 'Vincent van Gogh' });
  await expect(list.locator('[data-crossed-more]')).toBeVisible();
  for (let i = 0; i < 30 && !(await arles.count()); i++) await list.locator('[data-crossed-more]').click();
  await expect(arles).toContainText('1888');
  await expect(list).toContainText(/\d+ of [\d,]+/);
  await arles.getByRole('link', { name: 'only these two →' }).click();
  await expect(page).toHaveURL(/artists=paul-gauguin,vincent-van-gogh&from=1888&to=1888/);
  await expect(page.locator('#map-status')).toContainText('in 1888');

  await page.goto('/artists/paul-gauguin');
  // below the artist's works (2026-11-02), loaded when it comes near: scrolled there as a reader would
  await page.locator('#crossed-anchor').scrollIntoViewIfNeeded();
  await expect(page.locator('#crossed')).toContainText('Vincent van Gogh');
  await expect(page.locator('#crossed')).toContainText('Arles');
});

test('names in several languages: lang, original with furigana, search by other names and readings', async ({ page }) => {
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('h1')).toHaveAttribute('lang', 'en');
  const original = page.locator('.original-name [lang="ja"]');
  await expect(original).toContainText('神奈川');
  await expect(original.locator('ruby rt').first()).toHaveText('かながわ'); // furigana
  await page.goto('/artworks');
  await page.fill('.filter', 'かながわ'); // a reading, not part of any displayed title
  await expect(page.locator('.card', { hasText: 'The Great Wave off Kanagawa' })).toBeVisible();
});

test('people (formerly patrons): page, roles, old /patrons/ addresses redirect', async ({ page }) => {
  await page.goto('/patrons/theo-van-gogh');
  await expect(page).toHaveURL(/\/people\/(\d+\/)?theo-van-gogh$/);   // the numbered address where the number is known (085)
  await expect(page.locator('h1')).toHaveText('Theo van Gogh');
  await expect(page.locator('.facts')).toContainText('patron'); // role derived from "patron of"
  await page.goto('/people');
  await expect(page.locator('h1')).toHaveText('People');
});

// ---- the home page: curated views (/v1/featured, mocked: the live content may not have any yet) ----
const FEATURED = [
  { slug: 'van-gogh', title: 'Van Gogh’s journey', intro_html: '<p>From Zundert to Auvers.</p>',
    query: 'artists=vincent-van-gogh&artworks=none&movements=none&polities=none&people=none' },
  { slug: 'sebastian', title: 'A provenance', intro_html: null,
    query: 'artworks=heiliger-sebastian&movements=none&polities=none&people=none' },
];
const mockFeatured = (page: import('@playwright/test').Page, data: unknown[] | null) =>
  page.route(/\/v1\/featured$/, (route) => (data ? route.fulfill({ json: { data } }) : route.fulfill({ status: 404, json: { error: 'not_found' } })));

test('home page: the first curated view, a switcher; changing the window makes the view your own', async ({ page }) => {
  await mockFeatured(page, FEATURED);
  await page.goto('/');
  const nav = page.locator('#featured');
  await expect(nav.locator('[aria-current=page]')).toHaveText('Van Gogh’s journey');
  await expect(page.locator('#featured-intro')).toContainText('From Zundert to Auvers.');
  await expect(page.locator('#legend')).toContainText('Vincent van Gogh'); // the view's picks, not everything
  expect(new URL(page.url()).search).toBe(''); // the home page keeps its address

  await nav.getByRole('link', { name: 'A provenance' }).click();
  await expect(page).toHaveURL(/\?featured=sebastian$/);
  await expect(page.locator('.prov-stop')).toHaveText(['1', '2, 3', '4', '6–9']);
  await expect(page.locator('#featured-intro h2')).toHaveText('A provenance');

  await page.fill('input[name=from]', '1950');
  await page.fill('input[name=to]', '1960');
  await page.press('input[name=to]', 'Enter');
  await expect(page).toHaveURL(/artworks=heiliger-sebastian.*from=1950&to=1960/);
  await expect(page.locator('#featured-intro')).toBeHidden();
  await expect(nav.locator('[aria-current=page]')).toHaveCount(0);
  await expect(nav.locator('a.chip')).toHaveCount(2); // the switcher stays

  await nav.getByRole('link', { name: 'Explore everything →' }).click();
  await expect(page).toHaveURL(/\/\?all$/);
  await expect(page.locator('#map-status')).toContainText('Click a place to see what happened there');
});

test('home page: the last own view is offered, not restored by itself', async ({ page }) => {
  await mockFeatured(page, FEATURED);
  await page.goto('/privacy');
  await page.evaluate(() => localStorage.setItem('arthistory:explore', 'from=1856&to=1907'));
  await page.goto('/');
  await expect(page.locator('#featured [aria-current=page]')).toHaveText('Van Gogh’s journey');
  const cont = page.locator('#restored');
  await expect(cont).toContainText('Continue where you left off (time window 1856–1907)');
  await cont.getByRole('link').click();
  await expect(page).toHaveURL(/from=1856&to=1907/);
  await expect(page.locator('#chips .chip')).toHaveText(/Time window 1856–1907/);
});

test('home page without curated views (or without the API): everything, as before', async ({ page }) => {
  test.slow();   // a full reload of the start map: three times the timeout when the whole suite runs beside a deploy (2026-11-07)
  await mockFeatured(page, null);
  await page.goto('/');
  await expect(page.locator('#map-status')).toContainText('Click a place to see what happened there');
  await expect(page.locator('#featured')).toBeHidden();
  await page.evaluate(() => localStorage.setItem('arthistory:explore', 'from=1856&to=1907'));
  await page.reload();
  await expect(page.locator('#restored')).toContainText('Continue where you left off'); // offered here too
});

test('each displayed route has its own colour, named in the legend', async ({ page }) => {
  await page.goto('/?all');
  // the legend names the first twelve routes A–Z ("+ 331 more"): which ones depends on the live data
  await expect(page.locator('#legend .route-key').first()).toBeVisible();
  await page.waitForFunction(() => {
    const m = (window as unknown as { __maps?: { querySourceFeatures(id: string): unknown[] }[] }).__maps?.at(-1);
    return !!m && m.querySourceFeatures('ov-routes').length > 1;
  });
  const colours = await page.evaluate(() => {
    const m = (window as unknown as { __maps: { querySourceFeatures(id: string): { properties: { key: string; color: string } }[] }[] }).__maps.at(-1)!;
    return Object.fromEntries(m.querySourceFeatures('ov-routes').map((f) => [f.properties.key, f.properties.color]));
  });
  const values = Object.values(colours);
  expect(new Set(values).size).toBe(Math.min(values.length, 12)); // no two routes share a colour until the 12 colours are used up
});

test('years typed while the map is still loading are kept (slow API)', async ({ page }) => {
  // the start map's presence data arrives late, as on a slow connection; meanwhile the user types a window
  await page.route(/\/v1\/map\/presence\?/, async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  await page.goto('/?all');
  await page.fill('input[name=from]', '1830');
  await page.fill('input[name=to]', '1850');
  // the routes arrive and recolour the timeline: the typed years must survive
  await expect(page.locator('#map-status')).toContainText('Click a place', { timeout: 20_000 });
  await expect(page.locator('input[name=from]')).toHaveValue('1830');
  await page.locator('.timeline-form button[type=submit]').click();
  await expect(page.locator('#map-status')).toContainText('1830–1850', { timeout: 20_000 });
});

test('artwork dimensions: the work itself (with note), then one line per further measured part', async ({ page }) => {
  // no artwork has further measurements yet: add some to the Great Wave's response
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.dimensions = { ...body.dimensions, note: 'image' };
    body.other_dimensions = [
      { part: 'mount', height_cm: 180, width_cm: 95.5, depth_cm: null, label: '180 × 95.5 cm' },
      { part: 'frame', height_cm: 190, width_cm: 105.5, depth_cm: 6, label: '190 × 105.5 × 6 cm' },
    ];
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const dims = page.locator('.facts dd').filter({ hasText: 'cm' }).first();
  await expect(dims).toContainText('25.7 × 37.9 cm (image)');
  await expect(dims).toContainText('Mount: 180 × 95.5 cm');
  await expect(dims).toContainText('Frame: 190 × 105.5 × 6 cm');
});

// ---- glossary (the live glossary may still be empty: the tests bring two sample terms) ----
const TERMS = {
  'woodblock-print': { name: 'Woodblock print', category: 'technique', definition: 'A print made from a carved block of wood.' },
  torii: { name: 'Torii', category: 'architecture', definition: 'A traditional gate at the entrance of a Shinto shrine.' },
};
async function sampleGlossary(page: Page) {
  const item = (slug: keyof typeof TERMS) => ({ slug, ...TERMS[slug], image_url: null, names: [], sort_key: TERMS[slug].name, search_text: '' });
  await page.route(/\/v1\/glossary\?/, (r) => r.fulfill({ json: { data: [item('torii'), item('woodblock-print')], total: 2, limit: 500, offset: 0 } }));
  await page.route(/\/v1\/glossary\/woodblock-print$/, (r) => r.fulfill({ json: {
    type: 'term', slug: 'woodblock-print', ...TERMS['woodblock-print'], alt_names: [], names: [], description_html: '<p>Used for ukiyo-e.</p>',
    images: [], image_url: null, wikidata_id: null, metadata: {}, updated_at: '', glossary: {},
    used_in: [{ type: 'artwork', slug: 'the-great-wave-off-kanagawa', name: 'The Great Wave off Kanagawa' }],
    relationships: [{ type: 'related_term', direction: 'mutual', label: 'related to', category: 'glossary', is_physical_presence: false,
      entity: { type: 'term', slug: 'torii', name: 'Torii' }, period: null, note: null, certainty: 'attested', notes_html: null }],
  } }));
  // the Great Wave's description links one real and one missing term
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.description_html = '<p>A <a href="/glossary/woodblock-print" class="glossary-link" data-term="woodblock-print">woodblock print</a> '
      + 'with a <a href="/glossary/bokashi" class="glossary-link missing" data-term="bokashi">bokashi</a> sky.</p>';
    body.glossary = { 'woodblock-print': TERMS['woodblock-print'] };
    await route.fulfill({ response: res, json: body });
  });
}

test('glossary: A–Z with category buttons, term page with definition, related terms and "used in"', async ({ page }) => {
  await sampleGlossary(page);
  await page.goto('/glossary');
  await expect(page.locator('#items .row')).toHaveCount(2);
  await expect(page.locator('.cards-heading').first()).toHaveText('T'); // letter headings
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  await page.locator('#categories button', { hasText: 'technique' }).click();
  await expect(page).toHaveURL(/\/glossary\?category=technique$/);
  await expect(page.locator('#items .row')).toHaveCount(1);
  await expect(page.locator('#items .row')).toContainText('A print made from a carved block of wood.');
  await page.locator('.row-link').click();
  await expect(page.locator('h1')).toHaveText('Woodblock print');
  await expect(page.locator('.lead')).toHaveText('A print made from a carved block of wood.');
  await expect(page.locator('main')).toContainText('Related terms');
  await expect(page.locator('main a', { hasText: 'The Great Wave off Kanagawa' })).toBeVisible(); // used in
});

test('glossary: broader terms as a chain, narrower terms listed (API 145)', async ({ page }) => {
  const term = (slug: string, name: string, extra: Record<string, unknown>) => ({
    type: 'term', slug, name, category: 'performing arts', definition: null, alt_names: [], names: [], description_html: null,
    images: [], image_url: null, wikidata_id: null, metadata: {}, updated_at: '', glossary: {}, used_in: [], relationships: [],
    broader: [], narrower: [], ...extra });
  await page.route(/\/v1\/glossary\/yoroboshi$/, (r) => r.fulfill({ json: term('yoroboshi', 'Yoroboshi', {
    definition: 'Noh play', broader: [{ slug: 'noh', name: 'Noh' }, { slug: 'performing-arts', name: 'Performing arts' }] }) }));
  await page.route(/\/v1\/glossary\/noh$/, (r) => r.fulfill({ json: term('noh', 'Noh', {
    narrower: [{ slug: 'yoroboshi', name: 'Yoroboshi', category: 'performing arts', definition: 'Noh play' }] }) }));
  await page.goto('/glossary/yoroboshi');
  await expect(page.locator('h1')).toHaveText('Yoroboshi');
  await expect(page.locator('main')).toContainText('Performing arts › Noh'); // widest first
  await page.locator('main a', { hasText: /^Noh$/ }).click();
  await expect(page.locator('h1')).toHaveText('Noh');
  await expect(page.locator('.narrower-terms')).toContainText('Yoroboshi — Noh play');
});

// Literary works (API 193): written when and by whom, the works of art illustrating it with the chapter named, its
// chapters as its contents (original name, summary, the works of art showing each), editions; a chapter says where it
// stands in the whole, with the chapters before and after it
test('a literary work: author, era date, contents with the works of art per chapter, editions; a chapter with its neighbours', async ({ page }) => {
  const errors = noErrors(page);
  const work = (slug: string, name: string, extra: Record<string, unknown>) => ({
    type: 'literature', slug, public_id: 100900, name, alt_names: [], names: [], kind: 'tale', written: { label: 'c. 1010', from_year: 1005, to_year: 1015 },
    part_number: null, authors: [{ type: 'person', slug: 'murasaki-shikibu', name: 'Murasaki Shikibu', label: null }], part_of: null, parts: [], editions: [],
    illustrations: [], description_html: '<p>The life of the Shining Prince.</p>', wikidata_id: null, metadata: {}, updated_at: '', relationships: [], ...extra });
  await page.route(/\/v1\/literary-works\/the-tale-of-genji$/, (r) => r.fulfill({ json: work('the-tale-of-genji', 'The Tale of Genji', {
    eras: { written: { calendar: 'jp', parts: [{ label: 'Kankō 7', native: '寛弘7年' }], sexagenary: null } },
    parts: [{ slug: 'wakamurasaki', name: 'Wakamurasaki', kind: 'chapter', part_number: '5', original: { text: '若紫', lang: 'ja', ruby_html: null },
      summary: 'Genji finds the young Murasaki in the northern hills.' }],
    illustrations: [{ slug: 'genji-scroll', title: 'Genji monogatari emaki', creator: null, created: { label: '12th century' }, label: null, image_url: null,
      part: { slug: 'wakamurasaki', name: 'Wakamurasaki', part_number: '5' } }],
    editions: [{ slug: 'tyler-2001', name: 'The Tale of Genji', year: '2001', authors: ['Tyler, Royall'], editors: null }] }) }));
  await page.route(/\/v1\/literary-works\/wakamurasaki$/, (r) => r.fulfill({ json: work('wakamurasaki', 'Wakamurasaki', {
    kind: 'chapter', written: null, part_number: '5', part_of: { slug: 'the-tale-of-genji', name: 'The Tale of Genji', parts_count: 54,
      previous: { slug: 'yugao', name: 'Yūgao', part_number: '4' }, next: { slug: 'suetsumuhana', name: 'Suetsumuhana', part_number: '6' } } }) }));
  await page.goto('/literary-works/the-tale-of-genji');
  await expect(page.locator('h1')).toHaveText('The Tale of Genji');
  await expect(page.locator('main')).toContainText('Murasaki Shikibu');
  await expect(page.locator('main')).toContainText('Kankō 7');
  const chapter = page.locator('.lit-contents > li#part-wakamurasaki');
  await expect(chapter.locator('.lit-part-head')).toContainText('5 Wakamurasaki 若紫 · 1 work of art');
  await expect(chapter.locator('.lit-part-summary')).toHaveText('Genji finds the young Murasaki in the northern hills.');
  await expect(chapter.locator('.part-card')).toContainText(['Genji monogatari emaki 12th century']);
  await expect(page.locator('.lit-illustrations')).toHaveCount(0);                         // no work of the whole alone
  await expect(page.locator('.lit-editions')).toContainText('Tyler, Royall, 2001');
  await page.locator('.lit-chapters a', { hasText: 'Wakamurasaki' }).click();
  await expect(page.locator('h1')).toHaveText('Wakamurasaki');
  await expect(page.locator('main')).toContainText('Chapter 5 of 54 in The Tale of Genji');
  await expect(page.locator('.lit-steps a')).toHaveText(['← 4. Yūgao', 'Contents', '6. Suetsumuhana →']);
  await expect(page.locator('.lit-steps a', { hasText: 'Contents' })).toHaveAttribute('href', /#part-wakamurasaki$/);
  expect(errors).toEqual([]);
});

// ---- co-creators, [[links]] to entries, provenance (migrations 028–031; the live content may not have examples yet,
// so the tests change the live responses) ----
async function patch(page: Page, url: RegExp, change: (body: Record<string, unknown>) => void) {
  await page.route(url, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    change(body);
    await route.fulfill({ response: res, json: body });
  });
}

// cards or a compact list (2026-11-03): sections without pictures start as a list, the others as cards; the choice is
// kept per section; on a phone the list doesn't scroll sideways
test('lists: compact rows for places, cards for artworks, a switch that is remembered', async ({ page }) => {
  await page.goto('/places');
  await expect(page.locator('#items.rows .row').first()).toBeVisible();
  await expect(page.locator('.view-switch button.on')).toHaveText('☰ List');
  const first = page.locator('#items .row').first();
  await expect(first.locator('.row-name')).not.toBeEmpty();
  await page.locator('.view-switch button', { hasText: 'Cards' }).click();
  await expect(page.locator('#items.cards .card').first()).toBeVisible();
  await page.reload();
  await expect(page.locator('#items.cards .card').first()).toBeVisible();   // remembered
  await page.goto('/artworks');
  await expect(page.locator('#items.cards .card').first()).toBeVisible();   // its own default
  await page.locator('.view-switch button', { hasText: 'List' }).click();
  await expect(page.locator('#items.rows .row-thumbs').first()).toBeVisible();   // artworks have pictures: shown small
  await page.goto('/bibliography');
  await expect(page.locator('#items.rows .row').first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/glossary');
  await expect(page.locator('#items.rows .row').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

// a deploy's moment away or a busy database (503 "try again"): the page asks again instead of showing an error
test('a 502/503 from the API is tried again, the page loads', async ({ page }) => {
  let calls = 0;
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    calls += 1;
    if (calls === 1) return route.fulfill({ status: 502, body: 'Bad Gateway' });
    if (calls === 2) return route.fulfill({ status: 503, json: { error: 'timeout' } });
    return route.fulfill({ response: await route.fetch() });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('h1')).toHaveText('The Great Wave off Kanagawa', { timeout: 15000 });
  expect(calls).toBe(3);
});

test('an artist known only by when he was active: "active …" as subtitle and fact (API 147)', async ({ page }) => {
  await patch(page, /\/v1\/artists\/vincent-van-gogh$/, (b) => {
    b.birth = null; b.death = null;
    b.active = { label: 'first half of the 1st century BCE', from: '-0100-01-01', to: '-0051-12-31' };
  });
  await page.goto('/artists/vincent-van-gogh');
  await expect(page.locator('h1')).toContainText('Vincent van Gogh');
  await expect(page.locator('main')).toContainText('active first half of the 1st century BCE');
  await expect(page.locator('main')).toContainText('Active');
});
const GREAT_WAVE = /\/v1\/artworks\/the-great-wave-off-kanagawa$/;

test('several creators: attribution instead of the name, co-creators with their part; not repeated below', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    const main = b.creator as { slug: string; name: string };
    b.attribution_label = 'Workshop of Hokusai';
    b.creators = [{ ...main, main: true, role: null, certainty: 'attested' },
      { slug: 'katsushika-oi', name: 'Katsushika Ōi', main: false, role: 'colouring', certainty: 'possible' }];
    (b.relationships as unknown[]).push({ type: 'co_creator', direction: 'outgoing', label: 'co-creator', category: 'collaboration',
      is_physical_presence: false, entity: { type: 'artist', slug: 'katsushika-oi', name: 'Katsushika Ōi' }, period: null, note: 'colouring',
      certainty: 'possible', notes_html: null, derived: false, end_basis: null });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const facts = page.locator('.facts');
  await expect(facts.locator('dt', { hasText: /^Artists$/ })).toBeVisible();
  await expect(facts.locator('a', { hasText: 'Workshop of Hokusai' })).toHaveAttribute('href', /^\/artists\//);
  await expect(facts).toContainText('Katsushika Ōi (colouring)');
  await expect(facts.locator('.tag', { hasText: 'possible' })).toBeVisible();
  await expect(page.locator('.subtitle')).toContainText('Workshop of Hokusai, Katsushika Ōi');
  await expect(page.locator('.rel-list', { hasText: 'Katsushika Ōi' })).toHaveCount(0);
});

test('a bare qualifier as attribution ("Workshop of") goes before the linked name; its sources on the Artist row', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.attribution_label = 'Workshop of';
    b.on_loan = true;
    b.sources = { ...(b.sources as object), attribution_label: [cited({ text: 'Wikidata, Q1, P1' })], on_loan: [cited({ text: 'Wikidata, Q1, P2' })] };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const facts = page.locator('.facts');
  const artist = facts.locator('dt', { hasText: /^Artist$/ }).locator('+ dd');
  await expect(artist).toContainText('Workshop of Katsushika Hokusai');
  await expect(artist.locator('a')).toHaveText('Katsushika Hokusai');
  await expect(artist.locator('.cite-ref')).toHaveCount(1); // creator and attribution_label: one marker
  await expect(page.locator('.subtitle')).toContainText('Workshop of Katsushika Hokusai');
  await expect(facts.locator('dt', { hasText: /Attribution label|On loan/ })).toHaveCount(0);
});

test('attributions (API 278): a label naming another artist after the name; other, former, rejected attributions with their sources', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    const main = b.creator as { slug: string; name: string };
    b.attribution_label = 'copy after Utagawa Hiroshige';
    const att = (o: object) => ({ qualifier: 'by', qualifier_label: 'by', artist: null, maker: null, certainty: 'attested', attributed_by: null, period: null, note_md: null, sources: [], ...o });
    b.attributions = [
      att({ status: 'current', artist: main, label: 'copy after Utagawa Hiroshige', certainty: 'probable', attributed_by: 'A. Scholar' }),
      att({ status: 'alternative', qualifier: 'workshop_of', qualifier_label: 'workshop of', artist: main, label: `Workshop of ${main.name}` }),
      att({ status: 'former', qualifier: 'attributed_to', qualifier_label: 'attributed to', artist: { slug: 'utagawa-hiroshige', name: 'Utagawa Hiroshige' },
        label: 'Attributed to Utagawa Hiroshige', attributed_by: 'Museum catalogue', period: { label: '1900–1968', from: '1900-01-01', to: '1968-12-31' },
        sources: [cited({ text: 'Catalogue 1912, p. 4' })] }),
      att({ status: 'rejected', maker: 'Anonymous, Edo', label: 'Anonymous, Edo' }),
    ];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const facts = page.locator('.facts');
  const artist = facts.locator('dt', { hasText: /^Artist$/ }).locator('+ dd');
  await expect(artist).toContainText('Katsushika Hokusai (copy after Utagawa Hiroshige)');
  await expect(artist.locator('.tag', { hasText: 'probable' })).toBeVisible();
  await expect(artist).toContainText('A. Scholar');
  await expect(page.locator('.subtitle')).toContainText('Katsushika Hokusai (copy after Utagawa Hiroshige)');
  const others = facts.locator('dt', { hasText: /^Other attributions$/ }).locator('+ dd');
  await expect(others.locator('.tag-alternative')).toHaveText('also');
  await expect(others.locator('a', { hasText: 'Workshop of Katsushika Hokusai' })).toHaveAttribute('href', /^\/artists\//);
  await expect(others).toContainText('formerly');
  await expect(others.locator('a', { hasText: 'Attributed to Utagawa Hiroshige' })).toBeVisible();
  await expect(others).toContainText('Museum catalogue, 1900–1968');
  await expect(others.locator('.cite-ref')).toHaveCount(1);
  await expect(others.locator('s')).toHaveText('Anonymous, Edo');
});

test('an artist page marks co-created works', async ({ page }) => {
  await patch(page, /\/v1\/artists\/vincent-van-gogh$/, (b) => {
    (b.artworks as unknown[]).push({ slug: 'a-shared-work', title: 'A shared work', created: null, kind: null, co_creator: true, role: 'landscape' });
  });
  await page.goto('/artists/vincent-van-gogh');
  await expect(page.locator('li', { hasText: 'A shared work' }).locator('.tag')).toHaveText('co-creator · landscape');
});

test('[[links]] to entries navigate, a missing one is plain text; "mentioned in" lists backlinks', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.description_html = '<p>Admired by <a href="/artists/vincent-van-gogh" class="entry-link" data-entry="artist/vincent-van-gogh">Van Gogh</a> '
      + 'and <a href="/people/nobody-yet" class="entry-link missing" data-entry="person/nobody-yet">someone</a>.</p>';
    b.mentioned_in = [{ type: 'movement', slug: 'japonisme', name: 'Japonisme' }];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.prose .entry-missing')).toHaveText('someone');
  await expect(page.locator('.prose a[data-entry="person/nobody-yet"]')).toHaveCount(0);
  await expect(page.locator('.backlinks')).toContainText('Mentioned in');
  await expect(page.locator('.backlinks a', { hasText: 'Japonisme' })).toHaveAttribute('href', '/movements/japonisme');
  await page.locator('.prose a.entry-link').click();
  await expect(page.locator('h1')).toHaveText('Vincent van Gogh');
});

test('[[links]] to entries: a preview on hover (name, subtitle, excerpt); an image that fails leaves the text', async ({ page }) => {
  await page.route('https://images.example.org/**', (r) => r.fulfill({ status: 404 }));
  await patch(page, GREAT_WAVE, (b) => {
    b.description_html = '<p>Admired by <a href="/artists/vincent-van-gogh" class="entry-link" data-entry="artist/vincent-van-gogh">Van Gogh</a> '
      + 'in <a href="/places/arles" class="entry-link" data-entry="place/arles">Arles</a>.</p>';
    b.entries = {
      'artist/vincent-van-gogh': { type: 'artist', slug: 'vincent-van-gogh', name: 'Vincent van Gogh', subtitle: '1853–1890',
        image_url: 'https://images.example.org/van-gogh.jpg', excerpt: 'Dutch Post-Impressionist painter.' },
      'place/arles': { type: 'place', slug: 'arles', name: 'Arles', subtitle: 'settlement · Provence', image_url: null, excerpt: null },
    };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await page.locator('.prose a[data-entry="artist/vincent-van-gogh"]').hover();
  const pop = page.locator('.popover-entry');
  await expect(pop).toContainText('Vincent van Gogh');
  await expect(pop.locator('.popover-subtitle')).toHaveText('1853–1890');
  await expect(pop).toContainText('Dutch Post-Impressionist painter.');
  await expect(pop.locator('.popover-image')).toHaveCount(0); // the image 404s: text only
  await expect(pop).not.toHaveClass(/has-image/);
  await page.locator('.prose a[data-entry="place/arles"]').hover();
  await expect(pop.locator('.popover-subtitle')).toHaveText('settlement · Provence');
  await pop.getByRole('link', { name: 'Open →' }).click();
  await expect(page).toHaveURL(/\/places\/arles$/);
});

test('a work on loan: credit line with the lender from the provenance; further numbers under the inventory number', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.sources = {};   // the live work's sources (the Met's, 2026-10-22) would add their markers to the lines tested here
    b.institution = { slug: 'kunsthaus-zurich', name: 'Kunsthaus Zürich' };
    b.inventory_number = 'BU 0018';
    b.on_loan = true;
    b.on_loan_since = { label: '2021', from: '2021-01-01', to: '2021-12-31', from_year: 2021, to_year: 2021 };
    b.provenance = [{ position: 0, owner: { type: 'institution', slug: 'foundation-e-g-buhrle-collection', name: 'Foundation E.G. Bührle Collection' },
      owner_label: null, owner_name: 'Foundation E.G. Bührle Collection', acquired: null, ended: null, method: 'gift', direct: true, label: null,
      certainty: 'attested', place: null, period: null, end_basis: 'unknown', notes_html: null, sources: null },
    // the computed last line (063): the lender is still the step before it
    { kind: 'loan', implied: true, position: 1000000, owner: { type: 'institution', slug: 'kunsthaus-zurich', name: 'Kunsthaus Zürich' }, co_owners: [],
      role: 'custodian', owner_label: null, owner_name: 'Kunsthaus Zürich', acquired: null, ended: null, method: 'unknown', direct: false, label: 'on loan',
      certainty: 'attested', price: null, place: null, period: null, end_basis: 'ongoing', notes_html: null, sources: [] }];
    b.numbers = [
      { number: '18', label: null, institution: { slug: 'foundation-e-g-buhrle-collection', name: 'Foundation E.G. Bührle Collection' }, source: null },
      { number: '658', label: 'Rewald (catalogue raisonné)', institution: null, source: null },
      { number: 'W 12', label: null, institution: null, source: { slug: 'rewald-1996', name: 'Rewald 1996' },
        sources: [cited({ kind: 'text', reliability: null, text: 'Lugt, Marques de collections' })] },  // a number's own sources (API 081)
    ];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const facts = page.locator('.facts');
  await expect(facts.locator('dt', { hasText: 'Collection' }).locator('+ dd'))
    .toHaveText('Foundation E.G. Bührle Collection, on loan to the Kunsthaus Zürich since 2021');
  await expect(facts.locator('dd a[href="/institutions/foundation-e-g-buhrle-collection"]').first()).toBeVisible();
  await expect(facts).toContainText('BU 0018 (Kunsthaus Zürich)');
  await expect(facts).toContainText('18 (Foundation E.G. Bührle Collection)');
  await expect(facts.locator('dt', { hasText: 'Rewald (catalogue raisonné)' }).locator('+ dd')).toHaveText('658');
  await expect(facts.locator('dt', { hasText: 'Catalogue no.' }).locator('+ dd a[href="/bibliography/rewald-1996"]')).toBeVisible();
  await expect(facts.locator('dt', { hasText: 'Catalogue no.' }).locator('+ dd .cite-ref')).toHaveText('T');
  await expect(facts.locator('dt', { hasText: 'Rewald (catalogue raisonné)' }).locator('+ dd .cite-ref')).toHaveCount(0);
});

const tr = (text: string, lang: string, status: string | null) => ({ text, lang, role: 'translation', status, ruby_html: null, reading: null });

test('translations: an official title preferred to a common one, with its source; the common one under "Also known as"', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.title_status = 'common';
    b.names = [...(b.names as unknown[]), tr('Under the Wave off Kanagawa', 'en', 'official')];
    b.sources = { names: [cited({ kind: 'source', reliability: 'institution', text: 'The Met, collection online', url: 'https://www.metmuseum.org/art/collection/search/45434' })] };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('h1')).toHaveText('Under the Wave off Kanagawa');
  await expect(page.locator('.title-status')).toContainText('Official English title');
  await expect(page.locator('.title-status .cite-ref')).toHaveText('M');
  const aka = page.locator('.facts dt', { hasText: 'Also known as' }).locator('+ dd');
  await expect(aka).toContainText('The Great Wave off Kanagawa');
  await expect(aka).not.toContainText('Under the Wave');
  await expect(page).toHaveTitle(/^Under the Wave off Kanagawa/);
});

test('translations: an own title and own names in [brackets], official ones marked', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.title_status = 'own';
    b.names = [...(b.names as unknown[]), tr('Die große Welle vor Kanagawa', 'de', 'official'), tr('La Grande Vague', 'fr', 'own')];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('h1')).toHaveText('[The Great Wave off Kanagawa]');
  await expect(page.locator('.title-status')).toHaveText('Own English translation of the title');
  const aka = page.locator('.facts dt', { hasText: 'Also known as' }).locator('+ dd');
  await expect(aka).toContainText('Die große Welle vor Kanagawa official');
  await expect(aka).toContainText('[La Grande Vague]');
});

const step = (position: number, owner: { type: string; slug: string; name: string } | null, extra: Record<string, unknown>) => ({
  position, owner, owner_label: null, owner_name: owner?.name ?? null, acquired: null, ended: null, method: 'purchase', direct: false,
  label: null, certainty: 'attested', place: null, period: null, end_basis: 'unknown', notes_html: null, sources: null, ...extra,
});
/** A citation (API migration 049) with defaults for what a test doesn't care about. */
const cited = (c: Record<string, unknown>) => ({ kind: 'wikidata', reliability: 'database', text: 'Wikidata', source: null, wikidata: null, locator: null,
  url: null, accessed: null, note: null, outdated: false, ...c });

test('sources for facts: markers by kind, best first; the citations in a popover with the full reference; outdated ones muted', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    const wd = (p: string, extra = {}) => cited({ text: `Wikidata, Q252485, ${p}`, wikidata: { item: 'Q252485', property: p, url: 'https://www.wikidata.org/wiki/Q252485' }, accessed: '2026-10-08', ...extra });
    b.sources = {
      created: [wd('P571'), cited({ kind: 'source', reliability: 'scholarly', text: 'Busch 1993, S. 45', source: { slug: 'busch-1993', siglum: 'Busch 1993' } })],
      medium: [wd('P186', { outdated: true })], // changed since: no marker
      kind: [cited({ kind: 'text', reliability: null, text: 'Label in the exhibition, 2019', note: 'seen on site' })],
    };
    b.bibliography = { ...(b.bibliography as object), 'busch-1993': { siglum: 'Busch 1993', citation: 'Busch, Werner: <i>Das sentimentalische Bild</i>, München 1993.' } };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const facts = page.locator('.facts');
  const date = facts.locator('dt', { hasText: 'Date' }).locator('+ dd');
  await expect(date.locator('.cite-ref')).toHaveText('LW'); // literature before Wikidata
  await expect(facts.locator('dt', { hasText: 'Medium' }).locator('+ dd .cite-ref')).toHaveCount(0);
  await expect(facts.locator('dt', { hasText: 'Type' }).locator('+ dd .cite-ref')).toHaveText('T');
  const pop = page.locator('.popover-cite');
  // a late layout shift (an image loading above) can move the marker away under a resting pointer, which closes the
  // popover (pointerleave): hover again and check the whole popover in one go
  await expect(async () => {
    await page.mouse.move(5, 5);
    await date.locator('.cite-ref').hover();
    const first = pop.locator('.cite-item').first();
    await expect(first).toContainText('Busch 1993, S. 45', { timeout: 2000 });
    await expect(first).toContainText('Das sentimentalische Bild', { timeout: 500 });
    await expect(pop.locator('.cite-item').nth(1).locator('a')).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q252485', { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await page.mouse.move(5, 5);
  await expect(pop).toHaveCount(0);
  // keyboard: Tab onto the marker opens it; the popover of a marker is reachable by click too
  await facts.locator('dt', { hasText: 'Type' }).locator('+ dd .cite-ref').click();
  await expect(pop).toContainText('seen on site');
});

test('an own assumption (API 255): the word "assumed", not a letter; whose it is and why — "Not from a source"', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.sources = { created: [cited({ kind: 'assumption', reliability: null, text: 'Assumption by Pio Steiner', assumed_by: 'Pio Steiner',
      note: 'the block style matches his prints of 1830–1832' })] };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const date = page.locator('.facts dt', { hasText: 'Date' }).locator('+ dd');
  await expect(date.locator('.cite-ref')).toHaveText('assumed');
  await date.locator('.cite-ref').click();
  const pop = page.locator('.popover-cite');
  await expect(pop.locator('.glossary-popover-head')).toHaveText('Not from a source');
  await expect(pop.locator('.cite-item')).toContainText('Assumption by Pio Steiner — no source says so; an educated guess.');
  await expect(pop.locator('.cite-item')).toContainText('Why: the block style matches his prints of 1830–1832');
});

const year = (y: number, to: number | null = y) => ({ label: to === null ? `since ${y}` : to === y ? `${y}` : `${y}–${to}`, from: `${y}-01-01`, to: to === null ? null : `${to}-12-31`, from_year: y, to_year: to });

test('provenance: owners in order, implied ends and undocumented handovers marked, not repeated below', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [
      step(0, { type: 'person', slug: 'first-owner', name: 'First Owner' }, { method: 'inheritance', label: 'estate', period: year(1926, 1952), end_basis: 'recorded',
        place: { slug: 'paris', name: 'Paris' }, sources: [cited({ kind: 'source', reliability: 'institution', text: 'Some Museum, collection online', url: 'https://collection.example.org/item/1', source: { slug: 'some-museum-online', siglum: 'Some Museum, collection online' } })] }),
      step(1, null, { owner_label: 'Private collection, Zürich', period: year(1952), end_basis: 'implied' }),
      step(2, { type: 'institution', slug: 'some-museum', name: 'Some Museum' }, { method: 'gift', direct: true, period: year(1952, null), end_basis: 'ongoing' }),
    ];
    (b.relationships as unknown[]).push({ type: 'owned_by', direction: 'outgoing', label: 'owned by', category: 'provenance', is_physical_presence: false,
      entity: { type: 'person', slug: 'first-owner', name: 'First Owner' }, period: year(1926, 1952), note: null, certainty: 'attested', notes_html: null,
      derived: true, end_basis: 'recorded' });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const steps = page.locator('.provenance-step');
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText('First Owner');
  await expect(steps.nth(0).locator('.provenance-how')).toContainText('inheritance · estate · in Paris');
  await expect(steps.nth(0).locator('.cite-ref')).toHaveText('M'); // a museum's database
  await steps.nth(0).locator('.cite-ref').hover();
  await expect(page.locator('.popover-cite .cite-body > a').first()).toHaveAttribute('href', 'https://collection.example.org/item/1');
  await expect(steps.nth(0)).not.toHaveClass(/undocumented/); // the first owner has no handover before it
  await expect(steps.nth(1)).toHaveClass(/undocumented/);
  await expect(steps.nth(1)).toContainText('Private collection, Zürich');
  await expect(steps.nth(1).locator('.tag-implied')).toBeVisible();
  await expect(steps.nth(2)).not.toHaveClass(/undocumented/);
  await expect(steps.nth(2)).toContainText('since 1952');
  await expect(page.locator('.rel-list', { hasText: 'First Owner' })).toHaveCount(0); // under Provenance only
});

test('provenance steps carry their number from the map in the map\'s bubble; an event (no number) keeps its dot', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [
      step(0, { type: 'person', slug: 'first-owner', name: 'First Owner' }, { step: 2, period: year(1926, 1952), end_basis: 'recorded' }),
      step(1, null, { step: null, role: 'event', owner_label: 'Theft', method: 'theft', period: year(1950) }),
      step(2, { type: 'institution', slug: 'some-museum', name: 'Some Museum' }, { step: 3, method: 'gift', direct: true, period: year(1952, null), end_basis: 'ongoing' }),
    ];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const steps = page.locator('.provenance-list > li');
  await expect(page.locator('.provenance-list .prov-num')).toHaveText(['2', '3']);
  await expect(steps.filter({ hasText: 'First Owner' }).locator('.prov-num')).toHaveAttribute('title', 'Step 2 on the map');
  await expect(steps.filter({ hasText: 'Some Museum' })).toHaveClass(/numbered/);
  await expect(page.locator('.provenance-list li:not(.numbered) .prov-num')).toHaveCount(0);
});

test('a holder’s page: works held one line each (own and estate periods), then whom it acquired from and passed on to', async ({ page }) => {
  await page.goto('/people/emil-georg-buhrle');
  const held = page.locator('.rel-holdings');
  await expect(held.locator('h2')).toHaveText('Works held');
  const sebastian = held.locator('> ul > li', { hasText: 'Heiliger Sebastian' });
  await expect(sebastian).toHaveCount(1); // his ownership and his estate's: one line, both periods
  await expect(sebastian).toContainText('16 February 1954 – 28 November 1956');
  await expect(sebastian).toContainText('28 November 1956 – 1960');
  await expect(held.locator('h3')).toHaveText(['Acquired from', 'Passed on to']);
  const nathan = held.locator('ul', { has: page.locator('a', { hasText: 'Fritz Nathan' }) }).locator('li', { hasText: 'Fritz Nathan' });
  await expect(nathan).toHaveCount(1); // one line per counterpart
  await expect(nathan.locator('.tag')).toContainText(/\d+ works/);
  // not repeated as single provenance links below
  await expect(page.locator('.rel-provenance .rel-label', { hasText: 'owner of' })).toHaveCount(0);
});

test('provenance (063): computed artist and loan lines in italics, roles, joint owners, estates, prices', async ({ page }) => {
  const person = (slug: string, name: string) => ({ type: 'person', slug, name });
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [
      step(-1, { type: 'artist', slug: 'katsushika-hokusai', name: 'Katsushika Hokusai' }, { kind: 'creation', implied: true, method: 'creation', direct: true,
        period: { ...year(1831, 1904), label: '1831 – by 1904' }, end_basis: 'implied', sources: [] }),
      step(0, person('a-dealer', 'A Dealer'), { kind: 'step', role: 'dealer', direct: true, label: 'bought from the artist', price: { amount: 200, currency: 'FRF', note: null },
        period: { ...year(1831, 1904), from: null, from_year: null, label: 'until 28 October 1904' }, end_basis: 'recorded' }),
      step(1, person('leo-stein', 'Leo Stein'), { kind: 'step', co_owners: [person('gertrude-stein', 'Gertrude Stein')], direct: true,
        price: { amount: 18000, currency: 'USD', note: 'ca.' }, period: year(1904, 1936), end_basis: 'recorded' }),
      step(2, person('leo-stein', 'Leo Stein'), { kind: 'step', role: 'estate', method: 'inheritance', direct: true, period: year(1936, null), end_basis: 'ongoing' }),
      step(1000000, { type: 'institution', slug: 'some-museum', name: 'Some Museum' }, { kind: 'loan', implied: true, role: 'custodian', method: 'unknown',
        direct: false, label: 'on loan', period: year(2021, null), end_basis: 'ongoing', sources: [] }),
    ];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const steps = page.locator('.provenance-step');
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(0)).toHaveClass(/implied/);
  await expect(steps.nth(0).locator('.provenance-how')).toHaveText('the artist');
  await expect(steps.nth(0).locator('.provenance-owner')).toHaveCSS('font-style', 'italic');
  await expect(steps.nth(1)).not.toHaveClass(/implied/);
  await expect(steps.nth(1).locator('.tag', { hasText: 'dealer' })).toBeVisible();
  await expect(steps.nth(1)).toContainText('until 28 October 1904');
  await expect(steps.nth(1).locator('.provenance-how')).toContainText('purchase · bought from the artist · 200 FRF');
  await expect(steps.nth(2).locator('.provenance-owner')).toContainText('Leo Stein and Gertrude Stein');
  await expect(steps.nth(2).locator('a[href="/people/gertrude-stein"]')).toBeVisible();
  await expect(steps.nth(2).locator('.provenance-how')).toContainText('ca. 18,000 USD');
  await expect(steps.nth(3).locator('.provenance-owner')).toContainText('Estate of Leo Stein');
  await expect(steps.nth(4)).toHaveClass(/implied/);
  await expect(steps.nth(4)).not.toHaveClass(/undocumented/); // a loan is no handover of ownership
  await expect(steps.nth(4).locator('.tag', { hasText: 'custodian' })).toBeVisible();
  await expect(steps.nth(4).locator('.cite-ref')).toHaveCount(0);
});

test('a creation span says what it means (API 135): worked on over the years, or made at some point in them', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.sources = {};
    b.eras = null;   // the live work's era dates (API 185) belong to its own date
    b.created = year(1916, 1918);
    b.conceived = null;
    b.created_span = 'duration';
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const date = page.locator('.facts dt', { hasText: 'Date' }).locator('+ dd');
  await expect(date).toHaveText('1916–1918 (worked on over these years)');
  await patch(page, GREAT_WAVE, (b) => {
    b.sources = {};
    b.eras = null;   // the live work's era dates (API 185) belong to its own date
    b.created = year(1916, 1918);
    b.conceived = null;
    b.created_span = 'uncertain';
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(date).toHaveText('1916–1918 (made at some point in these years)');
});

test('provenance (074): agents and custodians held alongside the owner, not sold, via, settlement; status A–D; design date', async ({ page }) => {
  const inst = (slug: string, name: string) => ({ type: 'institution', slug, name });
  await patch(page, GREAT_WAVE, (b) => {
    b.sources = {};
    b.eras = null;   // the live work's era dates (API 185) belong to its own date   // as above: no markers of the live work's sources on the lines tested here
    b.created = year(1921);
    b.conceived = year(1893, 1894);
    b.kind = 'woodcut';
    b.provenance_status = { category: 'D', code: 'd_seized', label: 'looted art / seized as a result of Nazi persecution', note: 'NS-verfolgungsbedingt entzogenes Kulturgut' };
    b.sources = { ...(b.sources as object), provenance_status: [cited({ kind: 'text', reliability: null, text: 'Museum record' })] };
    b.provenance = [
      step(0, { type: 'person', slug: 'first-owner', name: 'First Owner' }, { kind: 'step', in_chain: true, period: year(1920, 1937), end_basis: 'recorded' }),
      step(1, inst('an-auction-house', 'An Auction House'), { kind: 'step', role: 'agent', method: 'auction', in_chain: false, not_sold: true, direct: true, period: year(1933) }),
      step(2, inst('galerie-moos', 'Galerie Moos'), { kind: 'step', role: 'agent', method: 'auction', in_chain: false, direct: true, period: year(1937) }),
      step(3, { type: 'person', slug: 'second-owner', name: 'Second Owner' }, { kind: 'step', method: 'forced_sale', in_chain: true, via: 'Galerie Moos', direct: true,
        period: year(1937, 2025), end_basis: 'implied' }),
      step(4, { type: 'person', slug: 'second-owner', name: 'Second Owner' }, { kind: 'step', method: 'settlement', in_chain: true, direct: true, period: year(2025, null), end_basis: 'ongoing' }),
    ];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.facts dt', { hasText: 'Date' }).locator('+ dd')).toHaveText('designed 1893–1894, printed 1921');
  const status = page.locator('.provenance .provenance-status');
  await expect(status.locator('.prov-badge')).toHaveText('D');
  await expect(status).toContainText('looted art / seized as a result of Nazi persecution');
  await expect(status).toContainText('NS-verfolgungsbedingt entzogenes Kulturgut');
  await expect(status.locator('.cite-ref')).toHaveCount(1); // its sources here, not as a fact row
  await expect(page.locator('.facts dt', { hasText: /Provenance status/i })).toHaveCount(0);

  const steps = page.locator('.provenance-step');
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(1)).toHaveClass(/custody/);
  await expect(steps.nth(1).locator('.provenance-owner')).toContainText('held by An Auction House');
  await expect(steps.nth(1).locator('.tag', { hasText: 'not sold' })).toBeVisible();
  await expect(steps.nth(2)).toHaveClass(/custody/);
  await expect(steps.nth(2).locator('.tag', { hasText: 'not sold' })).toHaveCount(0);
  const indent = async (i: number) => steps.nth(i).locator('.provenance-owner').evaluate((el) => el.getBoundingClientRect().left);
  expect(await indent(1)).toBeGreaterThan(await indent(0)); // indented, not a new owner
  await expect(steps.nth(3)).not.toHaveClass(/custody/);
  await expect(steps.nth(3).locator('.provenance-how')).toContainText('forced sale · via Galerie Moos');
  await expect(steps.nth(4).locator('.provenance-how .explained')).toHaveText('settlement');
});

test('provenance (077): events as notes, theft, publisher / trustee, further places, numbers, event links, RM', async ({ page }) => {
  const person = (slug: string, name: string) => ({ type: 'person', slug, name });
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [
      step(0, { type: 'institution', slug: 'a-publisher', name: 'A Publisher' }, { kind: 'step', role: 'publisher', in_chain: true, direct: true, period: year(1831, 1900), end_basis: 'recorded' }),
      step(1, person('first-owner', 'First Owner'), { kind: 'step', in_chain: true, direct: true, period: year(1900, 1950), end_basis: 'recorded',
        place: { slug: 'cologne', name: 'Köln' },
        further_places: [{ slug: 'berlin', name: 'Berlin', period: year(1933) }, { slug: 'geneva', name: 'Geneva', period: null }],
        price: { amount: 4500, currency: 'RM', note: null },
        numbers: [{ kind: 'munich', label: 'Munich no.', number: '4317', id: 71, shared: 2 }, { kind: 'lugt', label: 'Lugt', number: '1234a', id: 72, shared: 0 }] }),
      step(2, null, { kind: 'step', role: 'custodian', method: 'theft', in_chain: false, direct: true, owner_label: 'Unknown thieves', owner_name: 'Unknown thieves',
        period: year(1940, 1945), ended: year(1945), end_basis: 'recorded' }),
      step(3, { type: 'institution', slug: 'a-bank', name: 'A Bank' }, { kind: 'step', role: 'trustee', method: 'unknown', in_chain: false, direct: true, period: year(1946) }),
      step(4, person('first-owner', 'First Owner'), { kind: 'step', role: 'event', method: 'claim', in_chain: false, direct: true,
        label: 'settlement between First Owner and the heirs', period: year(1949), event: { slug: 'a-trial', name: 'A Trial' } }),
      step(5, person('second-owner', 'Second Owner'), { kind: 'step', method: 'auction', in_chain: true, direct: true, period: year(1950, null), end_basis: 'ongoing',
        event: { slug: 'an-auction', name: 'An Auction' } }),
    ];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const steps = page.locator('.provenance-step');
  await expect(steps).toHaveCount(6);
  await expect(steps.nth(0).locator('.tag', { hasText: 'publisher' })).toBeVisible();
  await expect(steps.nth(0)).not.toHaveClass(/custody/); // an edition's publisher is of the chain
  const how1 = steps.nth(1).locator('.provenance-how');
  await expect(how1).toContainText('in Köln → Berlin (1933) → Geneva');
  await expect(how1.locator('a[href="/places/geneva"]')).toBeVisible();
  await expect(how1).toContainText('4,500 RM');
  await expect(how1).toContainText('Munich no. 4317');
  await expect(how1).toContainText('Lugt 1234a');
  // linked only when other works share it (API 113), to that number's series
  await expect(how1.locator('a', { hasText: '4317' })).toHaveAttribute('href', '/provenance-numbers?number=4317&kind=munich&of=n71');
  await expect(how1.locator('a', { hasText: '4317' })).toHaveAttribute('title', 'Also recorded for 2 other works');
  await expect(how1.locator('a', { hasText: '1234a' })).toHaveCount(0);
  await expect(steps.nth(2)).toHaveClass(/custody/);
  await expect(steps.nth(2).locator('.provenance-how')).toContainText('stolen — recovered 1945');
  await expect(steps.nth(2).locator('.provenance-owner')).toContainText('taken by Unknown thieves');
  await expect(steps.nth(2).locator('.tag')).toHaveCount(0);
  await expect(steps.nth(3)).toHaveClass(/custody/);
  await expect(steps.nth(3).locator('.tag', { hasText: 'trustee' })).toBeVisible();
  // the event: a note on the rail, not a holder
  await expect(steps.nth(4)).toHaveClass(/provenance-event/);
  await expect(steps.nth(4).locator('.provenance-owner')).toHaveCount(0);
  await expect(steps.nth(4).locator('.provenance-event-line')).toContainText('• settlement between First Owner and the heirs');
  await expect(steps.nth(4).locator('a[href="/events/a-trial"]')).toBeVisible();
  await expect(steps.nth(5)).not.toHaveClass(/undocumented/);
  await expect(steps.nth(5).locator('.provenance-how')).toContainText('auction · at An Auction');
  await expect(steps.nth(5).locator('a[href="/events/an-auction"]')).toBeVisible();
});

test('provenance numbers: a number links to every work recording it; the header search offers the lookup', async ({ page }) => {
  const asked: string[] = [];
  await page.route(/\/v1\/provenance-numbers\?/, (r) => {
    asked.push(new URL(r.request().url()).search);
    return r.fulfill({ json: { data: [
      { kind: 'munich', kind_label: 'Munich no.', number: '4317', artwork: { slug: 'the-great-wave-off-kanagawa', title: 'The Great Wave off Kanagawa' },
        position: 1, owner_name: 'First Owner', period: year(1900, 1950) },
    ] } });
  });
  await page.goto('/provenance-numbers?number=4317&kind=munich');
  await expect(page.locator('h1')).toHaveText('Provenance numbers');
  await expect(page.locator('#number-count')).toContainText('1 step records Munich no. “4317”');
  await expect(page.locator('.number-hits li')).toContainText('Munich no. 4317');
  await expect(page.locator('.number-hits a[href="/artworks/the-great-wave-off-kanagawa"]')).toBeVisible();
  expect(asked[0]).toContain('kind=munich');

  await page.goto('/artists');
  await page.fill('.search-form input', '4317');
  const lookup = page.locator('.search-results .hit-number a');
  await expect(lookup).toContainText('“4317” as a provenance number');
  await lookup.click();
  await expect(page).toHaveURL(/\/provenance-numbers\?number=4317$/);
  await expect(page.locator('.number-hits li')).toHaveCount(1);
});

test('provenance (083/084): possessors held without title, exchanged for, another reading under its step', async ({ page }) => {
  const person = (slug: string, name: string) => ({ type: 'person', slug, name });
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [
      step(0, person('the-owner', 'The Owner'), { kind: 'step', in_chain: true, direct: true, period: year(1900, 1946), end_basis: 'recorded',
        alternatives: [{ owner: person('her-daughter', 'Her Daughter'), owner_label: null, role: 'owner', method: 'gift', acquired: year(1926), ended: null,
          label: 'a gift, says the family', certainty: 'disputed', notes_html: null, sources: [cited({ kind: 'text', reliability: null, text: 'A letter' })] }] }),
      step(1, { type: 'institution', slug: 'the-err', name: 'The ERR' }, { kind: 'step', role: 'possessor', method: 'confiscation', in_chain: false, direct: true, period: year(1941) }),
      step(2, person('a-dealer', 'A Dealer'), { kind: 'step', role: 'possessor', method: 'exchange', in_chain: false, direct: true, period: year(1942, 1945),
        exchanged_for: { artwork: { slug: 'heiliger-sebastian', title: 'Heiliger Sebastian' }, text: null } }),
      step(3, person('the-owner', 'The Owner'), { kind: 'step', method: 'restitution', in_chain: true, direct: true, period: year(1946, null), end_basis: 'ongoing' }),
    ];
    (b.relationships as unknown[]).push({ type: 'exchanged_for', direction: 'outgoing', label: 'exchanged for', category: 'provenance', is_physical_presence: false,
      entity: { type: 'artwork', slug: 'heiliger-sebastian', name: 'Heiliger Sebastian' }, period: year(1942), note: null, certainty: 'attested', notes_html: null, derived: true, end_basis: null });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const steps = page.locator('.provenance-step');
  await expect(steps).toHaveCount(4);
  // the possessors: indented, marked, never an owner
  await expect(steps.nth(1)).toHaveClass(/custody/);
  await expect(steps.nth(1)).toHaveClass(/possession/);
  await expect(steps.nth(1).locator('.provenance-owner')).toContainText('taken by The ERR');
  await expect(steps.nth(1).locator('.tag', { hasText: 'without title' })).toBeVisible();
  await expect(steps.nth(2).locator('.provenance-owner')).toContainText('held by A Dealer');
  const how = steps.nth(2).locator('.provenance-how');
  await expect(how).toHaveText('exchanged for Heiliger Sebastian'); // not "Exchange · exchanged for …"
  await expect(how.locator('a[href="/artworks/heiliger-sebastian"]')).toBeVisible();
  await expect(steps.nth(3)).not.toHaveClass(/custody/);
  // the other reading: inside its step, with its own sources and certainty
  const alt = steps.nth(0).locator('.provenance-alt');
  await expect(alt).toHaveCount(1);
  await expect(alt).toContainText('Another reading (sources disagree): Her Daughter');
  await expect(alt).toContainText('1926');
  await expect(alt.locator('.tag', { hasText: 'disputed' })).toBeVisible();
  await expect(alt.locator('.provenance-how')).toContainText('gift · a gift, says the family');
  await expect(alt.locator('.cite-ref')).toHaveCount(1);
  // the exchange is in the step, not repeated below
  await expect(page.locator('.rel-list li', { hasText: 'Heiliger Sebastian' })).toHaveCount(0);
});

test('a possessor’s page: works it held without title say so', async ({ page }) => {
  await page.goto('/people/hermann-goring');
  const irene = page.locator('.rel-holdings > ul > li', { hasText: 'La Petite Irène' });
  await expect(irene.locator('.tag', { hasText: 'held without title' })).toBeVisible();
  await expect(irene.locator('.tag', { hasText: 'held, not owned' })).toHaveCount(0);
});

test('what the dates imply (086): derived lines under their step; the distance travelled labels the segment and the stop', async ({ page }) => {
  const travelled = { kind: 'travelled', text: 'Hedwig Frieda Ullmann was in Frankfurt then: the work travelled to London, ≈ 640 km', period: null, km: 640 };
  await patch(page, /\/v1\/artworks\/heiliger-sebastian$/, (b) => {
    const steps = b.provenance as Record<string, unknown>[];
    const kauffmann = steps.find((st) => st.position === 2)!;
    kauffmann.inferences = [
      { kind: 'narrowed', text: 'from Hedwig Frieda Ullmann during her lifetime — by 3 May 1935 at the latest', period: { label: null, from: '1933-01-01', to: '1935-05-03', from_year: 1933, to_year: 1935 }, km: null },
      travelled,
    ];
  });
  await page.goto('/artworks/heiliger-sebastian');
  const step = page.locator('.provenance-step', { hasText: 'Arthur Kauffmann' }).first();
  const derived = step.locator('.provenance-inference');
  await expect(derived).toHaveCount(2);
  await expect(derived.nth(0).locator('.tag-derived')).toHaveText('derived');
  await expect(derived.nth(0).locator('i')).toHaveText(/by 3 May 1935 at the latest$/);
  await expect(derived.nth(1)).toContainText('the work travelled to London, ≈ 640 km');
  // the map: "≈ 640 km" on the segment into that step (Frankfurt → London), the inference in London's popup
  const km = page.locator('.prov-km');
  await expect(km).toHaveCount(1);
  await expect(km).toHaveText('≈ 640 km');
  await expect(km).toHaveAttribute('title', /^Derived: .*travelled to London/);
  await page.locator('.prov-stop', { hasText: /^4$/ }).click();
  await expect(page.locator('.maplibregl-popup .popup-derived')).toHaveCount(2);
  await expect(page.locator('.maplibregl-popup .popup-derived', { hasText: 'travelled to London' })).toBeVisible();
});

const span = (from: string, to: string) => ({ label: null, from, to, from_year: Number(from.slice(0, 4)), to_year: Number(to.slice(0, 4)) });
const seg = (kind: string, from: string, to: string, extra: Record<string, unknown> = {}) => ({ kind, period: span(from, to), in_1933_1945: false,
  before: null, after: null, candidates: [], before_position: null, after_position: null, ...extra });

test('provenance coverage (078): a bar from the creation until today, gap lines after their step, 1933–1945 marked', async ({ page }) => {
  const person = (slug: string, name: string) => ({ type: 'person', slug, name });
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [
      step(0, person('first-owner', 'First Owner'), { kind: 'step', in_chain: true, direct: true, period: year(1900, 1928), end_basis: 'recorded' }),
      step(1, person('maybe-owner', 'Maybe Owner'), { kind: 'step', in_chain: true, direct: false }),
      step(2, person('second-owner', 'Second Owner'), { kind: 'step', in_chain: true, direct: false, period: year(1947, null), end_basis: 'ongoing' }),
    ];
    b.provenance_coverage = {
      documented_percent: 60, has_provenance: true, gap_years: 18.2, gap_1933_1945_years: 12.3,
      segments: [
        seg('presumed', '1831-01-01', '1899-12-31'),
        seg('documented', '1900-01-01', '1928-12-31'),
        seg('gap', '1929-01-01', '1946-12-31', { in_1933_1945: true, before: 'First Owner', after: 'Second Owner', candidates: ['Maybe Owner'], before_position: 0, after_position: 2 }),
        seg('documented', '1947-01-01', '2026-10-15'),
      ],
    };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const bar = page.locator('.provenance .coverage-bar');
  await expect(bar.locator('.coverage-seg')).toHaveCount(4);
  await expect(bar.locator('.coverage-seg.presumed')).toHaveCount(1);
  const gap = bar.locator('.coverage-seg.gap');
  await expect(gap).toHaveClass(/ns/);
  await expect(gap).toHaveAttribute('title', /Gap 1929–1946: no holder known \(after First Owner, before Second Owner\)\. Possibly: Maybe Owner/);
  await expect(bar.locator('.coverage-ns')).toHaveCount(1);
  await expect(page.locator('.coverage-axis .coverage-ns-label')).toHaveText('1933–45'); // halfway along: room for it
  await expect(page.locator('.coverage figcaption')).toContainText('60% documented, gaps 18 years, 12 of them in 1933–1945');
  // the documented stretch from 1900 to 1928 starts about a third of the way along (1831 → 2026)
  const box = await bar.boundingBox();
  const doc = await bar.locator('.coverage-seg.documented').first().boundingBox();
  expect((doc!.x - box!.x) / box!.width).toBeGreaterThan(0.3);
  expect((doc!.x - box!.x) / box!.width).toBeLessThan(0.4);

  const items = page.locator('.provenance-list > li');
  await expect(items).toHaveCount(4);
  await expect(items.nth(1)).toHaveClass(/provenance-gap-line/); // after the step at position 0
  await expect(items.nth(1)).toHaveClass(/ns/);
  await expect(items.nth(1)).toContainText('Gap 1929–1946 — no holder known · possibly Maybe Owner');
  await expect(items.nth(1).locator('.tag-ns')).toHaveText('1933–1945');
  await expect(items.nth(2).locator('.provenance-gap')).toHaveCount(0); // the gap line says it already
  await expect(items.nth(3).locator('.provenance-gap')).toHaveText('handover not documented');
});

test('provenance: a destroyed work\'s list ends with its destruction and the event that caused it; partly destroyed stands at its time', async ({ page }) => {
  const person = (slug: string, name: string) => ({ type: 'person', slug, name });
  const steps = [
    step(0, person('first-owner', 'First Owner'), { kind: 'step', in_chain: true, direct: true, period: year(1900, 1930), end_basis: 'recorded' }),
    step(1, person('second-owner', 'Second Owner'), { kind: 'step', in_chain: true, direct: true, period: year(1930, 1945), end_basis: 'recorded' }),
  ];
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = steps;
    b.fate = { status: 'destroyed', label: 'destroyed', date: { ...span('1945-05-01', '1945-05-31'), label: 'May 1945' }, note: 'burnt in a fire',
      event: { slug: 'test-fire', name: 'Test Fire' } };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const last = page.locator('.provenance-list > li').last();
  await expect(last).toHaveClass(/provenance-fate fate-destroyed/);
  await expect(last).toContainText('Destroyed May 1945');
  await expect(last).toContainText('burnt in a fire');
  await expect(last.locator('a[href*="test-fire"]')).toHaveText('Test Fire');
  await expect(last).toContainText('The end of its provenance.');

  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = steps;
    b.provenance_coverage = null;
    b.fate = { status: 'partly_destroyed', label: 'partly destroyed', date: { ...span('1923-09-01', '1923-09-01'), label: '1 September 1923' }, note: null };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const items = page.locator('.provenance-list > li.provenance-step');
  await expect(items.nth(1)).toHaveClass(/fate-partly-destroyed/); // after the owner it happened under, before the next
  await expect(items.last()).toContainText('Second Owner');
});

test('a forgery and a stolen work say so under the title and in the facts (175)', async ({ page }) => {
  await patch(page, GREAT_WAVE, (b) => {
    b.authenticity = { status: 'forgery', label: 'forgery', date: { ...span('2010-01-01', '2010-12-31'), label: '2010' }, note: 'exposed by pigment analysis' };
    b.stolen = { date: { ...span('2025-10-19', '2025-10-19'), label: '19 October 2025' }, note: 'taken from the gallery', provenance_id: 1 };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const facts = page.locator('.facts');
  await expect(facts.locator('.tag-forgery')).toHaveText('forgery');
  await expect(facts).toContainText('exposed by pigment analysis');
  await expect(facts.locator('.tag-stolen')).toHaveText('stolen');
  await expect(facts).toContainText('19 October 2025');
  await expect(page.locator('p.subtitle')).toContainText('forgery');
});

test('completion (172): an unfinished work says so in the facts, under the title and at the artist\'s step; undated fragments stay off the rail', async ({ page }) => {
  const artist = { type: 'artist', slug: 'katsushika-hokusai', name: 'Katsushika Hokusai' };
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [step(0, artist, { kind: 'creation', in_chain: true, direct: true, period: year(1916, 1918), end_basis: 'recorded' })];
    b.provenance_coverage = null;
    b.completion = { status: 'unfinished', label: 'unfinished', date: { ...span('1918-01-01', '1918-12-31'), label: '1918' }, note: "at the artist's death" };
    b.fate = { status: 'partly_destroyed', label: 'fragmentary', date: null, note: 'head and arms lost' };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.facts', { hasText: 'Completion' })).toContainText("unfinished 1918 — at the artist's death");
  await expect(page.locator('.facts')).toContainText('fragmentary');
  await expect(page.locator('.provenance-list')).toContainText('left unfinished 1918');
  await expect(page.locator('.provenance-fate')).toHaveCount(0);
});

test('provenance coverage (170): a destroyed work\'s bar ends with its destruction, not today', async ({ page }) => {
  const person = (slug: string, name: string) => ({ type: 'person', slug, name });
  await patch(page, GREAT_WAVE, (b) => {
    b.fate = { status: 'destroyed', label: 'destroyed', date: { ...span('1945-05-01', '1945-05-31'), label: 'May 1945' }, note: null };
    b.provenance = [step(0, person('first-owner', 'First Owner'), { kind: 'step', in_chain: true, direct: true, period: year(1900, 1945), end_basis: 'recorded' })];
    b.provenance_coverage = {
      documented_percent: 80, has_provenance: true, gap_years: 0, gap_1933_1945_years: 0,
      segments: [seg('presumed', '1831-01-01', '1899-12-31'), seg('documented', '1900-01-01', '1945-05-31')],
    };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const axis = page.locator('.provenance .coverage-axis');
  await expect(axis).toContainText('destroyed May 1945');
  await expect(axis).not.toContainText('today');
  await expect(page.locator('.provenance .coverage-bar')).toHaveAttribute('aria-label', /until it was destroyed May 1945/);
  // 1933–1945 at the very end of the bar: shaded and in the key, but no label crowding the end label
  await expect(page.locator('.provenance .coverage-ns')).toHaveCount(1);
  await expect(axis.locator('.coverage-ns-label')).toHaveCount(0);
  await expect(page.locator('.coverage .ns-key')).toHaveCount(1);

  // lost (173): the bar ends at the loss too
  await patch(page, GREAT_WAVE, (b) => {
    b.fate = { status: 'lost', label: 'lost', date: { ...span('1945-05-01', '1945-05-31'), label: 'May 1945' }, note: null };
    b.provenance = [step(0, { type: 'person', slug: 'first-owner', name: 'First Owner' }, { kind: 'step', in_chain: true, direct: true, period: year(1900, 1945), end_basis: 'recorded' })];
    b.provenance_coverage = { documented_percent: 80, has_provenance: true, gap_years: 0, gap_1933_1945_years: 0,
      segments: [seg('presumed', '1831-01-01', '1899-12-31'), seg('documented', '1900-01-01', '1945-05-31')] };
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.provenance .coverage-axis')).toContainText('lost May 1945');
});

test('artwork map (078): a "?" with the years mid-segment, red in 1933–1945; the gaps listed under the map', async ({ page }) => {
  const g = { period: span('1934-01-02', '1946-12-30'), in_1933_1945: true, before: 'Alfred Gold', after: 'Arthur Byron', candidates: ['Arthur Jeffress'] };
  await patch(page, /\/v1\/map\/artworks\/heiliger-sebastian$/, (b) => {
    const prov = b.provenance as { features: { properties: Record<string, unknown> }[]; gaps?: unknown[] };
    prov.features.find((f) => f.properties.from_step === 4)!.properties.gaps = [g];
    prov.gaps = [g, { ...g, period: span('1899-01-01', '1912-12-31'), in_1933_1945: false, candidates: [] }];
  });
  await page.goto('/artworks/heiliger-sebastian');
  const marker = page.locator('.prov-gap:not(.prov-gap-key)', { hasText: '1934–1946' });   // (the live data has gaps of its own)
  await expect(marker).toHaveCount(1);
  await expect(marker).toHaveText('? 1934–1946');
  await expect(marker).toHaveClass(/ns/);
  await marker.click();
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText('Gap 1934–1946 — no holder known · possibly Arthur Jeffress');
  await expect(popup).toContainText('after Alfred Gold, before Arthur Byron');
  const list = page.locator('#gaps li');
  await expect(list).toHaveCount(2);
  await expect(list.nth(0)).toHaveClass(/ns/);
  await expect(list.nth(1)).toContainText('Gap 1899–1912 — no holder known');
});

test('artworks list: "Works with open questions 1933–1945", also with a category', async ({ page }) => {
  await patch(page, /\/v1\/artworks\?/, (b) => {
    for (const a of b.data as Record<string, unknown>[]) {
      const wave = a.slug === 'the-great-wave-off-kanagawa';
      a.provenance_category = wave || a.slug === 'heiliger-sebastian' ? 'C' : null;
      a.provenance_coverage = { documented_percent: wave ? 40 : 100, has_provenance: true, gap_1933_1945: wave };
    }
  });
  await page.goto('/artworks');
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  const toggle = page.locator('#gap-filter button');
  await expect(toggle).toContainText('Works with open questions 1933–1945 1');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/\/artworks\?provenance_gap=1933-1945$/);
  await expect(page.locator('.card')).toHaveCount(1);
  await page.locator('#categories button', { hasText: 'C · indications' }).click();
  await expect(page).toHaveURL(/\?provenance=C&provenance_gap=1933-1945$/);
  await expect(page.locator('.card')).toHaveCount(1);
  await toggle.click();
  await expect(page.locator('.card')).toHaveCount(2);
  await page.goto('/artworks?provenance_gap=1933-1945');
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.locator('.card')).toContainText('The Great Wave');
});

test('artworks list: a filter by the 1933–1945 provenance category', async ({ page }) => {
  await patch(page, /\/v1\/artworks\?/, (b) => {
    for (const a of b.data as Record<string, unknown>[]) a.provenance_category = a.slug === 'the-great-wave-off-kanagawa' ? 'D' : null;
  });
  await page.goto('/artworks');
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  const filter = page.locator('#categories');
  await expect(filter).toContainText('Provenance 1933–1945');
  await filter.locator('button', { hasText: 'D · looted / seized' }).click();
  await expect(page).toHaveURL(/\?provenance=D$/);
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.locator('.card')).toContainText('The Great Wave');
  await filter.locator('button', { hasText: 'All' }).click();
  await expect(page.locator('.card').nth(1)).toBeVisible();
});

test('an owner\'s page and the network mark periods whose end is only implied', async ({ page }) => {
  await patch(page, /\/v1\/people\/theo-van-gogh$/, (b) => {
    (b.relationships as unknown[]).push({ type: 'owned_by', direction: 'incoming', label: 'owner of', category: 'provenance', is_physical_presence: false,
      entity: { type: 'artwork', slug: 'the-great-wave-off-kanagawa', name: 'The Great Wave off Kanagawa' }, period: year(1890), note: null,
      certainty: 'attested', notes_html: null, derived: true, end_basis: 'implied' });
  });
  await page.goto('/people/theo-van-gogh');
  await expect(page.locator('.rel-list li', { hasText: 'The Great Wave off Kanagawa' }).locator('.tag-implied')).toBeVisible();

  const node = (type: string, slug: string, name: string, depth: number) => ({ id: `${type}/${slug}`, type, slug, name, kind: null, depth, period: null });
  await page.route(/\/v1\/graph\/people\/theo-van-gogh\?/, (r) => r.fulfill({ json: {
    root: 'person/theo-van-gogh', depth: 2, types: [], truncated: false,
    nodes: [node('person', 'theo-van-gogh', 'Theo van Gogh', 0), node('artwork', 'the-great-wave-off-kanagawa', 'The Great Wave off Kanagawa', 1),
      node('institution', 'some-museum', 'Some Museum', 1)],
    edges: [
      { source: 'artwork/the-great-wave-off-kanagawa', target: 'person/theo-van-gogh', type: 'owned_by', label: 'owned by', category: 'provenance',
        symmetric: false, certainty: 'attested', note: null, period: year(1890), derived: true, end_basis: 'implied' },
      { source: 'artwork/the-great-wave-off-kanagawa', target: 'institution/some-museum', type: 'owned_by', label: 'owned by', category: 'provenance',
        symmetric: false, certainty: 'attested', note: null, period: year(1890, null), derived: true, end_basis: 'ongoing' },
    ],
  } }));
  await page.goto('/graph/people/theo-van-gogh?depth=2');
  await expect(page.locator('.edge')).toHaveCount(2);
  await expect(page.locator('.edge.implied')).toHaveCount(1);
});

// GET /v1/previews answered locally: every asked-for ref gets a preview named after it
async function samplePreviews(page: Page, asked: string[][] = []) {
  await page.route(/\/v1\/previews\?/, (r) => {
    const refs = new URL(r.request().url()).searchParams.get('refs')!.split(',');
    asked.push(refs);
    r.fulfill({ json: { data: Object.fromEntries(refs.map((ref) => {
      const [type, slug] = ref.split('/');
      return [ref, { type, slug, name: `Preview of ${slug}`, subtitle: 'a subtitle', image_url: null, excerpt: `Excerpt about ${slug}.` }];
    })) } });
  });
  return asked;
}

test('previews on every internal link: fields and relationships, fetched together; not the breadcrumbs', async ({ page }) => {
  const asked = await samplePreviews(page);
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  expect(asked[0].length).toBeGreaterThan(1); // the page's links in one request
  expect(asked.flat()).not.toContain('artwork/the-great-wave-off-kanagawa'); // not the page itself
  const museum = page.locator('.facts a[href^="/institutions/"][href$="/metropolitan-museum-of-art"]');
  await museum.hover();
  const pop = page.locator('.popover-entry');
  await expect(pop).toContainText('Excerpt about metropolitan-museum-of-art.');
  await page.mouse.move(5, 5);
  await expect(pop).toHaveCount(0);
  await page.locator('.crumbs a').hover();
  await page.waitForTimeout(500);
  await expect(pop).toHaveCount(0);
  // focus moved by a script after a click (a map popup focuses its first link): no preview
  await page.locator('h1').click();
  await museum.evaluate((a: HTMLElement) => a.focus());
  await page.waitForTimeout(500);
  await expect(pop).toHaveCount(0);
  // keyboard: Tab onto the link opens it
  await museum.evaluate((a: HTMLElement) => a.blur());
  await page.locator('.facts a').first().evaluate((a: HTMLElement) => a.focus());
  while (!(await museum.evaluate((a) => a === document.activeElement))) await page.keyboard.press('Tab');
  await expect(pop).toContainText('Preview of metropolitan-museum-of-art');
});

test('glossary links in texts: popover with the definition; a missing term is plain text', async ({ page }) => {
  await sampleGlossary(page);
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const linkEl = page.locator('.prose a.glossary-link');
  await linkEl.hover();
  await expect(page.locator('.glossary-popover')).toContainText('A print made from a carved block of wood.');
  await expect(page.locator('.prose a[data-term="bokashi"]')).toHaveCount(0); // no dead link
  await expect(page.locator('.prose .glossary-missing')).toHaveText('bokashi');
  await page.locator('.glossary-popover a').click();
  await expect(page).toHaveURL(/\/glossary\/woodblock-print$/);
});

// ---- exact locations (API migration 034); the live data has none yet, so the tests bring a sample ----
const ZH = { slug: 'zurich', name: 'Zürich' };
const KUNSTHAUS = { slug: 'kunsthaus-zurich', name: 'Kunsthaus Zürich' };
const KH_POINT: [number, number] = [8.5481, 47.3702];
function stay(entity: { type: string; slug: string; name: string }, from: string, to: string) {
  return {
    type: 'Feature', geometry: { type: 'Point', coordinates: KH_POINT },
    properties: {
      relationship: 'worked_in', label: 'worked at', place: ZH, institution: KUNSTHAUS, artwork: null, entity, note: null, certainty: 'attested',
      period: { label: `${from}–${to}`, from: `${from}-01-01`, to: `${to}-12-31`, from_year: Number(from), to_year: Number(to) },
    },
  };
}
async function sampleVenues(page: Page) {
  await page.route(/\/v1\/map\/presence\?/, (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [
    stay({ type: 'artist', slug: 'claude-monet', name: 'Claude Monet' }, '1910', '1912'),
    stay({ type: 'person', slug: 'theo-van-gogh', name: 'Theo van Gogh' }, '1911', '1915'),
  ] } }));
  await page.route(/\/v1\/map\/sites$/, (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: KH_POINT },
      properties: { type: 'institution', ...KUNSTHAUS, kind: 'museum', address: 'Heimplatz 1, 8001 Zürich', place: ZH } },
  ] } }));
}

test('same institution at the same time: "could have met there"; the museum is linked, so "auto" shows it', async ({ page }) => {
  await sampleVenues(page);
  await page.goto('/?all');
  const item = page.locator('#encounters .encounter').first();
  await expect(item).toContainText('Kunsthaus Zürich');
  await expect(item).toContainText('could have met there');
  await expect(page.locator('#sites-toggle')).toContainText('Museums and sites (1)');
});

test('institution page: address and its own point', async ({ page }) => {
  await page.route(/\/v1\/institutions\/kunsthaus-zurich$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.address = 'Heimplatz 1, 8001 Zürich';
    body.location = { type: 'Point', coordinates: KH_POINT };
    body.collection_url = 'https://collection.kunsthaus.ch/de/collection/';   // its online collection (backend 238)
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/institutions/kunsthaus-zurich');
  await expect(page.locator('.facts')).toContainText('Heimplatz 1, 8001 Zürich');
  await expect(page.locator('#legend')).toContainText('its building');
  // one click to the museum's own collection search (owner 2026-11-06)
  await expect(page.locator('.facts a.collection-link')).toHaveText('Search the collection ↗');
  await expect(page.locator('.facts a.collection-link')).toHaveAttribute('href', 'https://collection.kunsthaus.ch/de/collection/');
});

// ---- bibliography and footnotes (the live bibliography may still be empty: the tests bring two sample sources) ----
const BUSCH = { slug: 'busch-1993', siglum: 'Busch 1993', citation: 'Werner Busch, <i>Das sentimentalische Bild</i>, München 1993.' };
const KAT = { slug: 'kat-paris-2007', siglum: 'Kat. Paris 2007', citation: '<i>Hokusai</i> o &quot;La gran ola&quot;, hg. von X, Ausst.-Kat. Paris 2007, https://www.example.org/coleccion/obra-de-arte/wd/57dacf2e-5d10-4ded-85aa-9ff6f741f6b1-and-a-very-long-address.' };
async function sampleBibliography(page: Page) {
  const item = (s: typeof BUSCH, status: string, year: number) => ({ ...s, name: s.siglum, kind: 'monograph', subtitle: null, authors: ['Werner Busch'], year,
    reading_status: status, read_on: null, primary_source: false, names: [], sort_key: s.slug === 'kat-paris-2007' ? '0 Hokusai' : s.siglum, search_text: '' });
  await page.route(/\/v1\/bibliography\?/, (r) => r.fulfill({ json: { data: [item(BUSCH, 'read', 1993), item(KAT, 'to_read', 2007)], total: 2, limit: 500, offset: 0,
    stats: { total: 2, read: 1, reading: 0, to_read: 1 } } }));
  await page.route(/\/v1\/bibliography\/busch-1993$/, (r) => r.fulfill({ json: { type: 'source', ...item(BUSCH, 'read', 1993), description_html: '<p>Read for the chapter on Romanticism.</p>',
    wikidata_id: null, metadata: {}, updated_at: '', relationships: [], glossary: {}, bibliography: {},
    mentioned_in: [{ type: 'artwork', slug: 'the-great-wave-off-kanagawa', name: 'The Great Wave off Kanagawa' }] } }));
  // the Great Wave's description with a footnote citing Busch, as the backend renders it
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.description_html = '<p>The wave became an icon.<sup class="fn-ref" id="nabc123-r1"><a href="#nabc123-n1">1</a></sup></p>'
      + '<section class="footnotes"><ol class="footnote-list"><li id="nabc123-n1"><a href="/bibliography/busch-1993" class="source-link" data-source="busch-1993">Busch 1993</a>, S. 12. '
      + '<a href="#nabc123-r1" class="fn-back" title="back to the text">↩</a></li></ol></section>'
      + `<section class="bibliography"><h4>Literatur</h4><ul class="source-list"><li id="nabc123-s-busch-1993"><span class="siglum">Busch 1993:</span> ${BUSCH.citation}</li></ul></section>`;
    body.bibliography = { 'busch-1993': { siglum: BUSCH.siglum, citation: BUSCH.citation } };
    await route.fulfill({ response: res, json: body });
  });
}

test('bibliography: A–Z by short reference with reading statistics and status filter; source page', async ({ page }) => {
  await sampleBibliography(page);
  await page.goto('/bibliography');
  await expect(page.locator('#stats')).toHaveText('1 read · 0 reading · 1 to read');
  await expect(page.locator('#items .row')).toHaveCount(2);
  // sorted and headed by the short reference, not by the title's sort key ("0 Hokusai" would be filed under #)
  await expect(page.locator('#items .cards-heading')).toHaveText(['B', 'K']);
  // a citation's quotes read as quotes, its long address wraps instead of widening the page (2026-11-03)
  await expect(page.locator('.row', { hasText: 'Kat. Paris 2007' }).locator('.row-detail')).toContainText('Hokusai o "La gran ola"');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  await page.locator('#categories button', { hasText: 'to read' }).click();
  await expect(page).toHaveURL(/\/bibliography\?status=to_read$/);
  await expect(page.locator('#items .row')).toHaveCount(1);
  await page.locator('#categories button', { hasText: 'All' }).click();
  await page.locator('.row-link', { hasText: 'Busch 1993' }).click();
  await expect(page.locator('h1')).toHaveText('Busch 1993');
  await expect(page.locator('.lead.citation i')).toHaveText('Das sentimentalische Bild'); // italic title
  await expect(page.locator('main')).toContainText('Cited in');
  await expect(page.locator('main a', { hasText: 'The Great Wave off Kanagawa' })).toBeVisible();
});

test('footnotes in texts: popovers for the note and the source; the jump keeps the page', async ({ page }) => {
  await sampleBibliography(page);
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await page.locator('.prose sup.fn-ref a').hover();
  await expect(page.locator('.popover-note')).toContainText('Busch 1993, S. 12');
  // the notes are folded under the text (2026-12-28): "Notes (1) and literature (1)", closed
  await expect(page.locator('details#notes')).not.toHaveAttribute('open', '');
  // clicking the number opens them and jumps to the note within the page (no re-render)
  await page.evaluate(() => document.querySelector('h1')!.setAttribute('data-marker', '1')); // a re-render would replace it
  await page.locator('.prose sup.fn-ref a').click();
  await expect(page).toHaveURL(/#nabc123-n1$/);
  await page.waitForTimeout(500);
  await expect(page.locator('h1')).toHaveAttribute('data-marker', '1');
  await expect(page.locator('h1')).toHaveText('The Great Wave off Kanagawa');
  await expect(page.locator('details#notes')).toHaveAttribute('open', '');
  await expect(page.locator('#nabc123-n1')).toBeVisible();
  await page.locator('.prose .footnote-list a.source-link').hover();
  await expect(page.locator('.popover-source i')).toHaveText('Das sentimentalische Bild');
});

// ---- series and other wholes (API migration 037): a mock series of its own (the live one has other parts) ----
const SERIES = { slug: 'mock-thirty-six-views', title: 'Thirty-six Views of Mount Fuji', kind: 'print series', parts_count: 36 };
async function sampleSeries(page: Page) {
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    Object.assign(body, {
      part_of: [SERIES], part_number: '21',
      previous_part: { slug: 'south-wind-clear-sky', title: 'South Wind, Clear Sky', part_number: '20' },
      next_part: { slug: 'shower-below-the-summit', title: 'Shower Below the Summit', part_number: '22' },
      parts_count: null, parts: [],
    });
    await route.fulfill({ response: res, json: body });
  });
  await page.route(/\/v1\/artworks\/mock-thirty-six-views$/, async (route) => {
    const base = { type: 'artwork', slug: SERIES.slug, title: SERIES.title, alt_titles: [], attribution_label: null, created: null, kind: 'print series',
      medium: null, inventory_number: null, materials: [], dimensions: null, other_dimensions: [], description_html: null, images: [], image_url: null,
      creator: { slug: 'katsushika-hokusai', name: 'Katsushika Hokusai' }, institution: null, wikidata_id: null, metadata: {}, updated_at: '',
      relationships: [], country: null, polities: [], names: [], part_of: [], part_number: null, previous_part: null, next_part: null, parts_count: 36,
      parts: [
        { slug: 'south-wind-clear-sky', title: 'South Wind, Clear Sky', part_number: '20', kind: 'woodblock print', created: null, image_url: null, parts: 0,
          fate: { status: 'destroyed', label: 'destroyed', date: { label: '1945' } } },   // (a made-up fate: the card says it)
        { slug: 'the-great-wave-off-kanagawa', title: 'The Great Wave off Kanagawa', part_number: '21', kind: 'woodblock print', created: { label: 'c. 1831' }, image_url: null, parts: 0 },
      ] };
    await route.fulfill({ json: base });
  });
  // the whole's map: its parts where they are (API 2026-11-04) — No. 20 and 46 at Mount Fuji, No. 21 off Kanagawa (disputed), No. 30 unplaced
  const part = (number: string, slug: string, title: string, place: [string, string], at: [number, number], certainty = 'attested', precision = 'natural') => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: at },
    properties: { layer: 'part', number, slug, public_id: null, title, image_url: null, place: { slug: place[0], name: place[1] }, precision, certainty, note: `the view of ${title}` } });
  await page.route(/\/v1\/map\/artworks\/mock-thirty-six-views$/, (r) => r.fulfill({ json: {
    type: 'FeatureCollection', entity: { type: 'artwork', slug: SERIES.slug, name: SERIES.title }, features: [],
    provenance: null,
    parts: { type: 'FeatureCollection', features: [
      part('20', 'south-wind-clear-sky', 'South Wind, Clear Sky', ['mount-fuji', 'Mount Fuji'], [138.7274, 35.3606]),
      part('21', 'the-great-wave-off-kanagawa', 'The Great Wave off Kanagawa', ['yokohama', 'Yokohama'], [139.63, 35.44], 'disputed', 'settlement'),
      part('46', 'shojin-tozan', 'Climbing the Mountain', ['mount-fuji', 'Mount Fuji'], [138.7274, 35.3606]),
    ], unplaced: [{ number: '30', slug: 'kazusa-sea-route', public_id: null, title: 'The Kazusa Sea Route', image_url: null }],
    routes: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[139.774, 35.684], [139.742, 35.620], [139.596, 35.444], [138.487, 35.023], [135.772, 35.009]] },
      properties: { layer: 'road', slug: 'tokaido', name: 'Tōkaidō', public_id: null, points: 5, note: 'the road along which many of the views are taken' } }] } } }));
}

test('series: "No. 21 of 36 in …" with previous/next; the series page shows its parts', async ({ page }) => {
  await sampleSeries(page);
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.series-line')).toHaveText(/No\. 21\s+of 36 in\s+Thirty-six Views of Mount Fuji/);
  await expect(page.locator('.part-nav .part-prev')).toContainText('South Wind, Clear Sky');
  await expect(page.locator('.part-nav .part-next')).toContainText('Shower Below the Summit');
  await page.locator('.series-line a').click();
  await expect(page.locator('h1')).toHaveText('Thirty-six Views of Mount Fuji');
  await expect(page.locator('.parts h2')).toContainText('2 of 36');
  await expect(page.locator('.parts-grid .part-card')).toHaveCount(2);
  await expect(page.locator('.parts-grid .part-card').nth(1)).toContainText('No. 21');
  // what became of a part, on its card (owner 2026-12-16 — the San Matteo burnt in 1945)
  await expect(page.locator('.parts-grid .part-card').nth(0).locator('.tag-fate')).toHaveText('destroyed 1945');
  await expect(page.locator('.parts-grid .part-card').nth(1).locator('.tag-fate')).toHaveCount(0);
  // a part opens in a new tab (owner 2026-11-04): the series stays where it was
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.locator('.parts-grid .part-card').nth(1).click()]);
  await tab.waitForLoadState();
  expect(new URL(tab.url()).pathname).toMatch(/\/artworks\/(\d+\/)?the-great-wave-off-kanagawa$/);
  await expect(page.locator('h1')).toHaveText('Thirty-six Views of Mount Fuji');
  await tab.close();
});

test('a series\' map shows its parts where they are: one marker per place with the parts\' numbers, hollow when the viewpoint is uncertain, the unplaced listed', async ({ page }) => {
  await sampleSeries(page);
  await page.goto('/artworks/mock-thirty-six-views');
  await expect(page.locator('h1')).toHaveText('Thirty-six Views of Mount Fuji');
  const stops = page.locator('.part-stop');
  await expect(stops).toHaveText(['20, 46', '21']);
  await expect(stops.nth(1)).toHaveClass(/hollow/);            // disputed → dashed
  await expect(stops.nth(0)).not.toHaveClass(/hollow/);
  await expect(page.locator('#legend')).toContainText('its parts, numbered as in the series');
  await expect(page.locator('#legend')).toContainText('viewpoint uncertain');
  await expect(page.locator('#unplaced-parts')).toContainText('30 · The Kazusa Sea Route');
  await expect(page.locator('#legend')).toContainText('Tōkaidō, the road the views look from (through its 3 stations)');
  await expect(page.locator('#parts-sources')).toContainText('follows the sources cited on the print');
  await expect.poll(() => page.evaluate(() => ((window as unknown as { __maps?: { getLayer: (id: string) => unknown }[] }).__maps?.at(-1)?.getLayer('parts-roads') ? 'drawn' : 'no')), { timeout: 10000 }).toBe('drawn');
  await stops.nth(0).click();
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toContainText('Mount Fuji');
  await expect(popup.locator('.popup-parts li')).toHaveCount(2);
  await expect(popup.locator('.popup-parts li').first()).toContainText('South Wind, Clear Sky');
  await expect(popup.locator('.popup-parts li').first()).toContainText('the view of South Wind, Clear Sky');
});

test('versions of one composition (API 132): "Version 2 of 3 in …", the whole lists its versions', async ({ page }) => {
  const whole = { slug: 'mock-versions', title: 'The Bedroom', kind: 'versions', parts_count: 3, is_group: true };
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    Object.assign(body, { part_of: [whole], part_number: '2', previous_part: { slug: 'south-wind-clear-sky', title: 'The Bedroom', part_number: '1' }, next_part: null, parts_count: null, parts: [] });
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.series-line')).toHaveText(/Version 2\s+of 3 in\s+The Bedroom/);
  await expect(page.locator('.part-nav .part-prev')).toContainText('Version 1');
});

test('an edition (API 247): an impression reads "Impression 2 in …", the edition lists its impressions', async ({ page }) => {
  const whole = { slug: 'mock-edition', title: 'New Man (Neuer)', kind: 'edition', parts_count: null, is_group: true };
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    Object.assign(body, { part_of: [whole], part_number: '2', previous_part: { slug: 'south-wind-clear-sky', title: 'New Man (Neuer) — Brooklyn Museum', part_number: '1' }, next_part: null,
      kind: 'edition', parts_count: null, parts: [{ slug: 'south-wind-clear-sky', title: 'New Man (Neuer) — Brooklyn Museum', part_number: '1', kind: 'lithograph', created: null, image_url: null, parts: null }] });
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.series-line')).toHaveText(/Impression 2\s+in\s+New Man \(Neuer\)/);
  await expect(page.locator('.part-nav .part-prev')).toContainText('Impression 1');
  await expect(page.locator('.parts h2')).toContainText('Impressions');
  await expect(page.locator('.parts .part-number').first()).toHaveText('Impression 1');
});

// ---- an artwork's web page (API migrations 038/039; no live artwork has one yet: the tests add it) ----
async function withWebPage(page: Page, change: (body: Record<string, unknown>) => void) {
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.web_url = 'https://www.metmuseum.org/art/collection/search/45434';
    body.web_url_accessed = '2026-10-07';
    change(body);
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
}

test('artwork web page: a prominent link at the top, named after the collection, with the day it was accessed', async ({ page }) => {
  await withWebPage(page, (body) => { body.institution = { slug: 'metropolitan-museum-of-art', name: 'The Metropolitan Museum of Art' }; });
  const link = page.locator('.detail-actions a.web-link');
  await expect(link).toHaveText('View at The Metropolitan Museum of Art ↗');
  await expect(link).toHaveAttribute('href', 'https://www.metmuseum.org/art/collection/search/45434');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(page.locator('.detail-actions .web-accessed')).toHaveText('link accessed 7 October 2026');
  await expect(page.locator('.web-panel')).toHaveCount(0);  // there are images: no panel
});

test('artwork web page without a free image: shown in place of the image, named after the domain', async ({ page }) => {
  await withWebPage(page, (body) => { body.images = []; body.image_url = null; body.institution = null; });
  const panel = page.locator('.web-panel');
  await expect(panel).toContainText('no freely licensed image');
  await expect(panel.locator('a.web-link')).toHaveText('View at metmuseum.org ↗');
  await expect(panel).toContainText('link accessed 7 October 2026');
  // not twice on a wide screen; on a narrow one the map comes first, so the link is also at the top
  const top = page.locator('.detail-actions a.web-link');
  if ((page.viewportSize()?.width ?? 1200) > 860) await expect(top).toBeHidden();
  else await expect(top).toBeVisible();
});

// ---- events (API migration 047); the live data has none yet, so the tests bring samples ----
const yr = (from: string, to: string, label: string) => ({ label, from, to, from_year: Number(from.slice(0, 4)), to_year: Number(to.slice(0, 4)) });
const FIRE_PERIOD = yr('1657-03-02', '1657-03-04', '2 March–4 March 1657');
const EDO = { slug: 'edo', name: 'Edo', location: { type: 'Point', coordinates: [139.76, 35.68] } };
const FIRE = {
  type: 'event', slug: 'great-fire-of-meireki', name: 'Great Fire of Meireki', name_lang: 'en', names: [], alt_names: [],
  kind: 'fire', period: FIRE_PERIOD, place: EDO, part_of: null, country: null, polities: [],
  parts: [{ slug: 'first-day', name: 'First day', kind: 'fire', period: yr('1657-03-02', '1657-03-02', '2 March 1657') }],
  location: null, area: { type: 'MultiPolygon', coordinates: [[[[139.74, 35.67], [139.78, 35.67], [139.78, 35.70], [139.74, 35.67]]]] },
  description_html: '<p>A fire that destroyed much of Edo.</p>', images: [], image_url: null, wikidata_id: null, metadata: {}, updated_at: '2026-10-08',
  relationships: [
    { type: 'participated_in', direction: 'incoming', label: 'participants', category: 'event', is_physical_presence: false,
      entity: { type: 'person', slug: 'some-official', name: 'Some Official' }, period: null, note: 'fire commissioner', certainty: 'attested', notes_html: null },
    { type: 'concerns', direction: 'outgoing', label: 'concerns', category: 'event', is_physical_presence: false,
      entity: { type: 'place', slug: 'edo', name: 'Edo' }, period: null, note: null, certainty: 'attested', notes_html: null },
    { type: 'depicts', direction: 'incoming', label: 'depicted in', category: 'depiction', is_physical_presence: false,
      entity: { type: 'artwork', slug: 'meireki-fire-scroll', name: 'Meireki fire handscroll' }, period: null, note: null, certainty: 'attested', notes_html: null },
  ],
  glossary: {}, bibliography: {}, entries: {}, mentioned_in: [],
};
const TRIAL = { slug: 'buehrle-trial', name: 'Bührle trial', kind: 'trial', period: yr('1970-01-01', '1970-12-31', '1970'),
  place: { slug: 'lausanne', name: 'Lausanne' }, part_of: null, image_url: null, country: null, polities: [], names: [], location: null };

test('an event page: date, place, parts, participants with their role, what it concerns, works depicting it, its area', async ({ page }) => {
  await page.route(/\/v1\/events\/great-fire-of-meireki$/, (r) => r.fulfill({ json: FIRE }));
  await page.goto('/events/great-fire-of-meireki');
  await expect(page.locator('h1')).toHaveText('Great Fire of Meireki');
  await expect(page.locator('.subtitle')).toHaveText('fire · 2 March–4 March 1657 · Edo');
  await expect(page.locator('.facts')).toContainText('2 March–4 March 1657');
  await expect(page.locator('.facts a[href="/places/edo"]')).toBeVisible();
  await expect(page.locator('.event-parts a[href="/events/first-day"]')).toBeVisible();
  const participants = page.locator('.rel-group', { has: page.getByRole('heading', { name: 'Participants' }) });
  await expect(participants).toContainText('Some Official (fire commissioner)');
  await expect(participants.locator('.rel-label')).toHaveCount(0); // not "participants" on every row
  await expect(page.getByRole('heading', { name: 'What it concerns' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Works depicting it' })).toBeVisible();
  await expect(page.locator('#legend')).toContainText('the area it covered');
  await expect(page.locator('a.button-link', { hasText: 'Show on the map and timeline' })).toHaveAttribute('href', '/?from=1657&to=1657');
});

test('events list: cards with date and place, filter by kind', async ({ page }) => {
  const fireItem = { ...FIRE, location: null, relationships: undefined, parts: undefined };
  await page.route(/\/v1\/events\?/, (r) => r.fulfill({ json: { data: [fireItem, TRIAL], total: 2, limit: 500, offset: 0 } }));
  await page.goto('/events');
  await expect(page.locator('.card')).toHaveCount(2);
  await expect(page.locator('.card', { hasText: 'Bührle trial' })).toContainText('Lausanne');
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  await page.locator('#categories button', { hasText: 'trial' }).click();
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page).toHaveURL(/\/events\?kind=trial$/);
});

/** Every row name on the start map's timeline, drawn or not (above 300 rows only those near the screen are drawn). */
/** Scrolls a timeline's row (the first whose name contains `text`) into view, so that it is drawn. */
async function scrollToRow(page: Page, text: string) {
  await expect.poll(() => page.locator('.timeline-svg').first().evaluate((el, t) => (el as unknown as { __rowY?: (t: string) => number | null }).__rowY?.(t) ?? null, text)).not.toBeNull();
  await page.locator('.timeline-svg').first().evaluate((el, t) => {
    const y = (el as unknown as { __rowY: (t: string) => number }).__rowY(t);
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + y - window.innerHeight / 2);
  }, text);
}
const timelineLabels = (page: Page) => page.locator('.timeline-svg').evaluate((el) => (el as unknown as { __labels?: () => string[] }).__labels?.() ?? []);

async function sampleEvents(page: Page) {
  await page.route(/\/v1\/map\/events$/, (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: FIRE.area, properties: { type: 'event', slug: FIRE.slug, name: FIRE.name, kind: 'fire', period: FIRE_PERIOD, place: { slug: 'edo', name: 'Edo' }, precision: 'area' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [6.63, 46.52] }, properties: { type: 'event', slug: TRIAL.slug, name: TRIAL.name, kind: 'trial', period: TRIAL.period, place: TRIAL.place, precision: 'place', linked: ['artwork/bedroom-in-arles'] } },
  ] } }));
  const fireItem = { ...FIRE, location: null, relationships: undefined, parts: undefined };
  await page.route(/\/v1\/events\?/, (r) => r.fulfill({ json: { data: [fireItem, TRIAL], total: 2, limit: 500, offset: 0 } }));
}

test('explore: an events layer that follows the time window, and events on the timeline', async ({ page }) => {
  test.slow(); // the start map with every entry: 40–60 s on a CI runner since the 1,013 European works (2026-12-29)
  await sampleEvents(page);
  await page.goto('/?all');
  const key = page.locator('#events-toggle');
  await expect(key).toContainText(/Events \(2\b/);
  await expect.poll(() => timelineLabels(page)).toContain('Bührle trial');
  // the window typed in and applied — again if the page was still filling in its own years (a slow CI runner, 2026-12-12)
  await expect(async () => {
    await page.fill('input[name=from]', '1960');
    await page.fill('input[name=to]', '1980');
    await page.locator('.timeline-form button[type=submit]').click();
    await expect(key).toContainText('Events (1 in 1960–1980)', { timeout: 5000 });
  }).toPass({ timeout: 45000 });
  // the events picker: "auto" ticks what the window picked; None takes them off the map and the timeline
  const events = page.locator('details[data-group=event]');
  await events.locator('summary').click();
  await expect(events.locator('.pick-count')).toHaveText('auto · 1');
  await expect(events.locator('.pick-item', { hasText: 'Bührle trial' }).locator('input')).toBeChecked();
  await events.locator('[data-act=none]').click();
  await expect(key).toContainText('Events (0');
  await expect.poll(() => timelineLabels(page)).not.toContain('Bührle trial');
  await expect(page).toHaveURL(/events=none/);
});

test('explore: events on "auto" are those linked to what is chosen or within the chosen lives (owner 2026-11-23); works no longer stretch the span', async ({ page }) => {
  await sampleEvents(page);
  // Van Gogh alone, 1853–1890: neither the fire of 1657 nor the trial of 1970
  await page.goto('/?artists=vincent-van-gogh&movements=none&polities=none&people=none&artworks=none');
  await expect(page.locator('#events-toggle')).toContainText('Events (0)');
  await expect(page.locator('#timeline')).not.toContainText('Bührle trial');
  // his works added: they run on the timeline until today, but only the trial comes — it concerns one of them
  await page.goto('/?artists=vincent-van-gogh&movements=none&polities=none&people=none&artworks=by-artists');
  await expect(page.locator('#timeline')).toContainText('Artworks');
  await expect(page.locator('#events-toggle')).toContainText('Events (1)');
  await expect(page.locator('#timeline')).toContainText('Bührle trial');
  await expect(page.locator('#timeline')).not.toContainText('Great Fire of Meireki');
  // Picasso (1881–1973) without works: the trial of 1970 happened in his life
  await page.goto('/?artists=pablo-picasso&movements=none&polities=none&people=none&artworks=none');
  await expect(page.locator('#events-toggle')).toContainText('Events (1)');
  await expect(page.locator('#timeline')).toContainText('Bührle trial');
  // chosen by hand: the fire too, also outside every life
  await page.goto('/?artists=vincent-van-gogh&movements=none&polities=none&people=none&artworks=none&events=great-fire-of-meireki');
  await expect(page.locator('#events-toggle')).toContainText('Events (1)');
  await expect(page.locator('#timeline')).toContainText('Great Fire of Meireki');
});

test('explore: museums on "auto" are the ones linked to the map; in a time window only those that existed then', async ({ page }) => {
  await sampleVenues(page);
  await page.route(/\/v1\/map\/sites$/, (r) => r.fulfill({ json: { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: KH_POINT },
      properties: { type: 'institution', ...KUNSTHAUS, kind: 'museum', address: null, place: ZH, from_year: 1910, to_year: null } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [2.35, 48.86] },
      properties: { type: 'institution', slug: 'musee-test', name: 'Musée Test', kind: 'museum', address: null, place: null, from_year: 1800, to_year: 1850 } },
  ] } }));
  await page.goto('/?all');
  await expect(page.locator('#sites-toggle')).toContainText('Museums and sites (1)'); // the Kunsthaus: a venue of the stays
  await page.goto('/?institutions=all');
  await expect(page.locator('#sites-toggle')).toContainText('Museums and sites (2)');
  await page.goto('/?institutions=all&from=1820&to=1840');
  await expect(page.locator('#sites-toggle')).toContainText('Museums and sites (1 that existed in 1820–1840)');
});

test('explore: a start view\'s introduction previews its [[links]]; chosen works have their ends marked on the map', async ({ page }) => {
  await page.route(/\/v1\/featured$/, (r) => r.fulfill({ json: { data: [{ slug: 'gogh', title: 'Van Gogh', query: 'artists=paul-gauguin,vincent-van-gogh&artworks=tournesols-sur-un-fauteuil&movements=none&polities=none&people=none',
    intro_html: '<p>About <a href="/artists/vincent-van-gogh" class="entry-link" data-entry="artist/vincent-van-gogh">Vincent</a>.</p>' }] } }));
  // the previews late (as from far away): a link hovered before they come opens when they do
  await page.route(/\/v1\/previews/, async (r) => { await new Promise((res) => setTimeout(res, 1500)); await r.continue(); });
  await page.goto('/');
  const link = page.locator('#featured-intro a.entry-link');
  await link.hover();
  await expect(page.locator('.glossary-popover')).toContainText('Vincent van Gogh');
  // an artwork's provenance on the start map: its last placed stop says "today" (or "last known place")
  await expect(page.locator('.prov-stop.prov-end').first()).toHaveAttribute('data-cap', /today|last known place/);
});

test('artworks list: searching a museum lists what is there now first, then what was there', async ({ page }) => {
  await page.route(/\/v1\/artworks\?/, async (route) => {
    const res = await route.fetch().catch(() => null);
    // a request the page dropped meanwhile (it loads the list again when the search starts): nothing to answer
    const body = res && await res.json().catch(() => null);
    if (!res || !body) return route.abort().catch(() => {});
    // the list comes in pages of 500: the later ones empty (a last page of one work would otherwise show unmocked)
    if (/[?&]offset=[1-9]/.test(route.request().url())) return route.fulfill({ response: res, json: { ...body, data: [] } });
    if (body.data.length < 2) return route.fulfill({ response: res });
    const [a, b] = body.data.slice(0, 2);
    // the museums as the API's search fields say them (API 110: view entry_search_fields)
    a.holders = { now: [], before: [{ slug: 'museo-del-prado', name: 'Museo del Prado' }] };
    a.search_fields = [{ label: 'Formerly in', text: 'Museo del Prado', tier: { rank: 2, heading: 'Formerly in the collection' } }];
    b.holders = { now: [{ slug: 'museo-del-prado', name: 'Museo del Prado' }], before: [] };
    b.search_fields = [{ label: 'Now in', text: 'Museo del Prado', tier: { rank: 1, heading: 'Now in the collection' } }];
    await route.fulfill({ response: res, json: { ...body, data: [a, b] } });
  });
  await page.goto('/artworks');
  await page.fill('input.filter', 'prado');
  const headings = page.locator('.cards-heading');
  await expect(headings).toHaveText([/^Now in the collection \d+$/, /^Formerly in the collection \d+$/]);   // each with its size (live data: how many varies)
  await expect(page.locator('.card').first()).toContainText('Now in: Museo del Prado');
});

test('artworks list: a name in the provenance finds the work — only that holder shown, the link opens its provenance', async ({ page }) => {
  await page.route(/\/v1\/artworks\?/, async (route) => {
    const res = await route.fetch().catch(() => null);
    const body = res && await res.json().catch(() => null);
    if (!res || !body) return route.abort().catch(() => {});
    if (body.data.length < 1) return route.fulfill({ response: res });
    const [a] = body.data.slice(0, 1);
    // API 241: field "Provenance", the holders with their years, " · " between them
    a.search_fields = [{ label: 'Provenance', text: 'Ambroise Vollard (1901–1904) · Emil Georg Bührle (1952–1960) · Walter Feilchenfeldt (1952)',
      match: 'Ambroise Vollard Emil Georg Bührle Walter Feilchenfeldt', tier: { rank: 3, heading: 'With a matching name in the provenance' } }];
    await route.fulfill({ response: res, json: { ...body, data: [a] } });
  });
  await page.goto('/artworks');
  await page.fill('input.filter', 'bührle');
  await expect(page.locator('.cards-heading')).toHaveText([/^With a matching name in the provenance \d+$/]);   // one work per page of the list (live data)
  await expect(page.locator('.card .card-why').first()).toHaveText('Provenance: Emil Georg Bührle (1952–1960) + 2 more');
  await expect(page.locator('.card .card-link').first()).toHaveAttribute('href', /\?hl=b%C3%BChrle#provenance$/);
});

test('museums list: an artist’s name finds the museums with their works, most first; the link lists them there', async ({ page }) => {
  const MUSEUM = { slug: 'musee-test', name: 'Musée Test', kind: 'museum', founded: null, image_url: null, country: null, polities: [], names: [] };
  const OTHER = { ...MUSEUM, slug: 'galerie-test', name: 'Galerie Test' };
  const worksBy = [{ label: 'Works by', text: 'Paul Gauguin', tier: { rank: 1, heading: 'With works by a matching artist' } }];  // API 110
  await page.route(/\/v1\/institutions\?/, (r) => r.fulfill({ json: { data: [
    { ...OTHER, artists_held: [{ slug: 'paul-gauguin', name: 'Paul Gauguin', now: 1, before: 0 }], search_fields: worksBy },
    { ...MUSEUM, artists_held: [{ slug: 'paul-gauguin', name: 'Paul Gauguin', now: 2, before: 1 }], search_fields: worksBy },
  ], total: 2, limit: 500, offset: 0 } }));
  await page.route(/\/v1\/artworks\?/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.data.length < 3) return route.fulfill({ response: res });
    const work = (a: Record<string, unknown>, held: 'now' | 'before') => ({ ...a, creator: { slug: 'paul-gauguin', name: 'Paul Gauguin' }, creators: [{ slug: 'paul-gauguin', name: 'Paul Gauguin', main: true, role: null, certainty: 'attested' }],
      holders: { now: held === 'now' ? [{ slug: 'musee-test', name: 'Musée Test' }] : [], before: held === 'before' ? [{ slug: 'musee-test', name: 'Musée Test' }] : [] } });
    await route.fulfill({ response: res, json: { ...body, total: 3, data: [work(body.data[0], 'now'), work(body.data[1], 'before'), { ...body.data[2], holders: { now: [], before: [] } }] } });
  });
  await page.goto('/institutions');
  await page.fill('input.filter', 'gauguin');
  await expect(page.locator('.cards-heading')).toHaveText(['With works by a matching artist 2']);   // a section says its size
  const first = page.locator('.card').first();
  await expect(first).toContainText('Musée Test');               // 3 works before 1
  await expect(first.locator('.card-extra')).toContainText('3 works by Paul Gauguin (2 there now, 1 formerly)');
  await first.locator('.card-extra a').click();
  await expect(page).toHaveURL(/\/artworks\?artist=paul-gauguin&institution=musee-test/);
  await expect(page.locator('#stats')).toContainText('Works by Paul Gauguin held by Musée Test');
  await expect(page.locator('.cards-heading')).toHaveText(['In the Musée Test now 1', 'Formerly there 1']);
  await expect(page.locator('.card')).toHaveCount(2);
});

test('artists list: a museum’s name finds the artists with works there, now before formerly, each with its count (API 164)', async ({ page }) => {
  await page.route(/\/v1\/artists\?/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    // only the first page: the list is fetched in pages of 500 (listAll) and the three invented artists must not recur
    if (body.data.length < 3 || /[?&]offset=[1-9]/.test(route.request().url())) return route.fulfill({ response: res });
    const field = (rank: number) => [rank === 1 ? { label: 'Works now in', text: 'Musée Test', tier: { rank: 1, heading: 'With works now in a matching collection' } }
      : { label: 'Works formerly in', text: 'Musée Test', tier: { rank: 2, heading: 'With works formerly in a matching collection' } }];
    const [a, b, c] = body.data;
    a.search_fields = field(2); a.collections = [{ slug: 'musee-test', name: 'Musée Test', now: 0, before: 2 }];
    b.search_fields = field(1); b.collections = [{ slug: 'musee-test', name: 'Musée Test', now: 1, before: 0 }];
    c.search_fields = field(1); c.collections = [{ slug: 'musee-test', name: 'Musée Test', now: 3, before: 1 }];
    // the others must not match "musee test" through their real collections (a museum of Testaccio …)
    const rest = body.data.slice(3).map((x: { search_fields?: unknown[]; collections?: unknown[] }) => ({ ...x, search_fields: [], collections: [] }));
    await route.fulfill({ response: res, json: { ...body, data: [a, b, c, ...rest] } });
  });
  await page.goto('/artists');
  await page.fill('input.filter', 'musee test');
  await expect(page.locator('.cards-heading')).toHaveText(['With works now in a matching collection 2', 'With works formerly in a matching collection 1']);
  const first = page.locator('.card').first();   // the most works there first
  await expect(first.locator('.card-extra')).toContainText('4 works in Musée Test (3 there now, 1 formerly)');
  await expect(first.locator('.card-extra a')).toHaveAttribute('href', /\/artworks\?artist=[^&]+&institution=musee-test$/);
});

test('full screen map: legend and layer switches come along, the button leaves it again', async ({ page }) => {
  test.slow();   // waits for the map twice; failed only under load (2026-11-07)
  await page.goto('/?all');
  await expect(page.locator('#map-status')).toContainText('places');
  const wrap = page.locator('.map-wrap');
  await page.click('.maplibregl-ctrl-fullscreen');
  // headless browsers may refuse the Fullscreen API; then MapLibre fills the window itself
  await expect.poll(() => wrap.evaluate((el) => document.fullscreenElement === el || el.classList.contains('maplibregl-pseudo-fullscreen'))).toBe(true);
  const box = (await page.locator('#map').boundingBox())!;
  expect(box.height).toBeGreaterThan(page.viewportSize()!.height * 0.5);
  await expect(wrap.locator('#legend .route-key').first()).toBeVisible();
  await page.click('.maplibregl-ctrl-shrink');
  await expect.poll(() => wrap.evaluate((el) => document.fullscreenElement === el || el.classList.contains('maplibregl-pseudo-fullscreen'))).toBe(false);
});

test('a prerendered page stays on screen until the app replaces it: no "Loading…" flash', async ({ page }) => {
  await page.route('**/artists/vincent-van-gogh', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace('<main id="app"></main>',
      '<main id="app"><article class="page" data-prerendered><h1>Vincent van Gogh</h1><p class="subtitle">prerendered</p></article></main>');
    await route.fulfill({ response: res, body });
  });
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('#app .loading')) (window as unknown as { sawLoading: boolean }).sawLoading = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/artists/vincent-van-gogh');
  await expect(page.locator('.detail h1')).toHaveText('Vincent van Gogh');
  await expect(page.locator('.subtitle')).not.toHaveText('prerendered');
  expect(await page.evaluate(() => (window as unknown as { sawLoading?: boolean }).sawLoading ?? false)).toBe(false);
});

test('lists beyond 500 entries: the rest is fetched with offset, nothing is cut off', async ({ page }) => {
  test.slow();   // four pages of 500 from the live API; failed only under load (2026-11-07)
  let firstCount = 0;
  await page.route(/\/v1\/glossary\?limit=500$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    firstCount = body.data.length;
    await route.fulfill({ json: { ...body, total: firstCount + 1 } });
  });
  await page.route(/\/v1\/glossary\?limit=500&offset=\d+$/, (route) => route.fulfill({
    json: { data: [{ slug: 'zz-paged-term', name: 'Zz paged term', category: 'technique', definition: 'from the second page', image_url: null }], total: firstCount + 1, limit: 500, offset: firstCount },
  }));
  await page.goto('/glossary');
  await expect(page.locator('.card-name', { hasText: 'Zz paged term' })).toBeVisible();
  // the count: the listed terms + the era names filed under their calendars (2026-11-04) = every entry fetched
  await expect(page.locator('#count')).toContainText('entries');
  const counted = (await page.locator('#count').textContent())!.match(/\d+/g)!.map(Number).reduce((a, b) => a + b, 0);
  expect(counted).toBe(firstCount + 1);
});

test('back to a list returns to where the reader was; a new page starts at the top', async ({ page }) => {
  await page.goto('/artworks');
  await expect(page.locator('.card').nth(10)).toBeVisible();
  const target = await page.evaluate(() => Math.min(800, document.documentElement.scrollHeight - innerHeight));
  expect(target).toBeGreaterThan(200);
  await page.mouse.wheel(0, target);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(target - 5);
  // a card in the middle of the screen (clicking a locator would first scroll it into view)
  await page.evaluate(() => ([...document.querySelectorAll<HTMLElement>('.card-link')]
    .find((a) => { const r = a.getBoundingClientRect(); return r.top > 100 && r.bottom < innerHeight; }))!.click());
  await expect(page.locator('.detail h1')).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect(page.locator('.card').nth(10)).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(target - 5);
});

test('switching to dark keeps the page: only the base map changes, the overlays stay', async ({ page }) => {
  test.slow(); // the start map with every entry: 40–60 s on a CI runner since the 1,013 European works (2026-12-29)
  const errors = noErrors(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/?all');
  await expect(page.locator('#map-status')).toContainText('places');
  type W = { __maps: { getStyle(): { layers: { id: string; paint?: unknown }[] } | undefined; hasImage(id: string): boolean }[] };
  const arrows = () => page.evaluate(() => (window as unknown as W).__maps.at(-1)!.hasImage('route-arrow'));
  const overlays = () => page.evaluate(() => (window as unknown as W).__maps.at(-1)!.getStyle()?.layers.filter((l) => /^(places|ov-)/.test(l.id)).length ?? 0); // no style while one loads
  // the base map's first layer (its background): another colour in the dark style
  const baseName = () => page.evaluate(() => JSON.stringify((window as unknown as W).__maps.at(-1)!.getStyle()?.layers[0].paint ?? null));
  await expect.poll(overlays).toBeGreaterThan(0);
  const before = { name: await baseName(), overlays: await overlays(), arrows: await arrows() };
  expect(before.arrows).toBe(true); // the start map has routes
  await page.fill('input[name=from]', '1890'); // typed, not yet applied: a re-render would lose it
  const toggle = page.locator('.theme-toggle');
  await toggle.click(); // light (no change from the system)
  await toggle.click(); // dark
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(baseName).not.toBe(before.name);
  await expect.poll(overlays).toBe(before.overlays);
  await expect.poll(arrows).toBe(before.arrows); // the routes' arrows are drawn again for the new style
  await expect(page.locator('input[name=from]')).toHaveValue('1890');
  expect(errors).toEqual([]);
});

test('accessibility: after a navigation the new heading has focus; skip link; the network without animation', async ({ page }) => {
  await page.goto('/artists');
  await expect(page.locator('.card').first()).toBeVisible();
  // first load: focus stays where the browser puts it
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
  await page.locator('.card-link').first().click();
  await expect(page.locator('.detail h1')).toBeFocused();

  await page.goto('/artists');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await expect(page.locator('.skip-link')).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#app h1')).toBeFocused();
  expect(page.url()).not.toContain('#app');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/graph/artists/vincent-van-gogh');
  await expect(page.locator('g.nodes a').first()).toBeVisible();
  // laid out at once: positions don't change any more
  const pos = () => page.evaluate(() => [...document.querySelectorAll('g.nodes a')].slice(0, 5).map((n) => n.getAttribute('transform')).join('|'));
  const first = await pos();
  await page.waitForTimeout(300);
  expect(await pos()).toBe(first);
});

test('timeline with every entry: only the rows near the screen are drawn, scrolling draws the others (2026-12-30)', async ({ page }) => {
  test.slow(); // the start map with every entry
  await page.goto('/?all');
  await expect(page.locator('.row-label').first()).toBeVisible();
  const all = await timelineLabels(page);
  expect(all.length).toBeGreaterThan(300);
  expect(await page.locator('.row-label').count()).toBeLessThan(Math.min(all.length, 400));
  // scrolled to the timeline's end: its last row drawn, the first ones no longer
  await page.evaluate(() => {
    const svg = document.querySelector('.timeline-svg')!;
    window.scrollTo(0, svg.getBoundingClientRect().bottom + window.scrollY - window.innerHeight);
  });
  await expect(page.locator('.row-label', { hasText: all.at(-1)! }).first()).toBeAttached();
  await expect(page.locator('.row-label', { hasText: all[0] })).toHaveCount(0);
});

test('timeline: changing the picks replaces its rows, zoom and half-typed years stay; none selected shows a note', async ({ page }) => {
  await page.goto('/?all');
  await expect(page.locator('.row-label').first()).toBeVisible();
  // prehistory (the Korean Palaeolithic, 100,000 BCE) doesn't squeeze the rest: it opens on the last millennia
  const opened = (await page.locator('.timeline-view').textContent()) || '';
  expect(opened).toMatch(/^showing /);   // a view of its own, not the whole 100,000 years
  const first = Number((opened.match(/showing ([\d,]+) BCE/) || [])[1]?.replace(/,/g, '') || 0);
  expect(first).toBeLessThanOrEqual(5000);
  await page.locator('.timeline-svg').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('+');   // a window narrower than any selection's years
  const view = await page.locator('.timeline-view').textContent();
  expect(view).toContain('showing');
  await page.fill('input[name=from]', '1850'); // not applied
  const rows = (await timelineLabels(page)).length;

  const movements = page.locator('details[data-group=movement]');
  await movements.locator('summary').click();
  await movements.locator('[data-act=none]').click();
  await expect.poll(async () => (await timelineLabels(page)).length).toBeLessThan(rows);
  await expect(page.locator('input[name=from]')).toHaveValue('1850');
  await expect(page.locator('.timeline-view')).toContainText('showing');

  for (const g of ['artist', 'artwork', 'polity', 'person']) {
    const d = page.locator(`details[data-group=${g}]`);
    await d.locator('summary').click();
    await d.locator('[data-act=none]').click();
  }
  // (events on "auto" follow what is chosen: with nothing chosen, none)
  await expect(page.locator('.timeline-empty')).toBeVisible();
  await expect(page.locator('.timeline-svg')).toBeHidden();
  if ((await movements.getAttribute('open')) === null) await movements.locator('summary').click();
  await movements.locator('[data-act=all]').click();
  await expect(page.locator('.timeline-svg')).toBeVisible();
  await expect(page.locator('input[name=from]')).toHaveValue('1850');
});

test('explore: the time window is named above the map; ✕ clears it', async ({ page }) => {
  await page.goto('/?artists=vincent-van-gogh&from=1888&to=1889');
  const chip = page.locator('#chips .chip');
  await expect(chip).toHaveText(/Time window 1888–1889/);
  await chip.click();
  await expect(page).not.toHaveURL(/from=/);
  await expect(page).toHaveURL(/artists=vincent-van-gogh/); // the picks stay
  await expect(page.locator('input[name=from]')).toHaveValue('');
  await expect(page.locator('#chips')).toBeHidden();
  await page.fill('input[name=from]', '1890');
  await page.fill('input[name=to]', '1890');
  await page.press('input[name=to]', 'Enter');
  await expect(chip).toHaveText(/Time window 1890/);
});

test('type and materials in any language: "Holzschnitt" finds the woodblock prints, linked to the glossary', async ({ page }) => {
  await page.goto('/artworks');
  await expect(page.locator('.card').first()).toBeVisible();
  // "Holzschnitt" is the German name of woodcut; the Great Wave is a nishiki-e, under woodcut by the broader terms
  // (nishiki-e › Japanese woodblock print › woodcut, 2026-10-30) — found through the chain
  await page.fill('.filter', 'Holzschnitt');
  await expect(page.locator('#items')).toContainText('The Great Wave');
  await expect(page.locator('#items')).toContainText('Type: nishiki-e');                 // the stored name, explained
  await page.fill('.filter', 'Leinwand');                                                 // a material, through its German name
  await expect(page.locator('#count')).toContainText('match');
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(page.locator('.facts a[href$="/nishiki-e"]')).toHaveText('nishiki-e');
});

test('a long selection gets a short address; the short address opens the same selection', async ({ page }) => {
  test.slow(); // the start map with every entry: 40–60 s on a CI runner since the 1,013 European works (2026-12-29)
  // many artists picked (built from the live list, so it doesn't depend on exact entries)
  await page.goto('/artists');
  await expect(page.locator('.card').first()).toBeVisible();
  const slugs = await page.locator('.card a[href^="/artists/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!.split('/').at(-1)!))].slice(0, 30));
  expect(slugs.length).toBeGreaterThan(10);
  await page.goto(`/?artists=${slugs.join(',')}&movements=none`);
  // loaded, whatever it says: the first 30 artists may have no places yet ("0 of 30 chosen entries on the map", CI
  // 2026-11-03 after the Bührle works) — the map takes longer with more data
  await expect(page.locator('#map-status')).not.toHaveText('Loading…', { timeout: 30000 });
  await page.fill('input[name=from]', '1850');                                   // a change: the address is written
  await page.fill('input[name=to]', '1900');
  await page.press('input[name=to]', 'Enter');
  // stored once the choosing pauses (a debounce, then POST /v1/views) — more than 8 s on a busy CI runner (flaky 2026-11-04)
  await expect(page).toHaveURL(/\/\?v=[0-9a-f]{8,}$/, { timeout: 20000 });
  const short = new URL(page.url());

  await page.goto(`${short.pathname}${short.search}`);                           // opened again: the same view
  await expect(page.locator('#map-status')).toContainText('in 1850–1900', { timeout: 30000 });
  await expect(page).toHaveURL(new RegExp(`\\?v=${short.searchParams.get('v')}$`)); // and the short address stays
  await page.goto('/?v=00000000');
  await expect(page.locator('.explore')).toContainText('This short link is unknown');
});

test('a tab left open sees entries added meanwhile (the lists are fetched again after 5 minutes)', async ({ page }) => {
  await page.clock.install();
  let calls = 0;
  await page.route(/\/v1\/artworks\?.*limit=500/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    // only the first page counts as a visit (beyond 500 works the rest comes as further pages, api.ts `PAGE`)
    if (Number(new URL(route.request().url()).searchParams.get('offset') || 0) > 0) return route.fulfill({ response: res, json: body });
    if (++calls > 1) {  // added after the first visit
      body.data.push({ ...body.data[0], slug: 'zz-test-fresh-artwork', title: 'Zz Test Fresh Artwork', names: [], alt_titles: [] });
      body.total += 1;
    }
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks');
  await expect(page.locator('.card').first()).toBeVisible();
  await page.fill('.filter', 'Zz Test Fresh');
  await expect(page.locator('#items .card')).toHaveCount(0);
  await page.locator('#nav .nav-menu-button', { hasText: 'Collection' }).click();   // the header's menu (2026-12-28)
  await page.locator('header a[href="/artists"]').first().click();              // elsewhere in the site, no reload
  await expect(page.locator('.card').first()).toBeVisible();
  await page.clock.fastForward('06:00');                                       // six minutes later
  await page.locator('#nav .nav-menu-button', { hasText: 'Collection' }).click();
  await page.locator('header a[href="/artworks"]').first().click();
  await expect(page.locator('.card').first()).toBeVisible();
  await page.fill('.filter', 'Zz Test Fresh');
  await expect(page.locator('#items .card')).toHaveCount(1);
});

test('in a time window an artwork that stayed in one place keeps its colour in the legend and its numbered stop', async ({ page }) => {
  await page.goto('/?artists=salvador-dali&artworks=carriere-aux-environs-de-pontoise&movements=none&polities=none&people=none&from=1926&to=1927');
  await expect(page.locator('#map-status')).toContainText('in 1926–1927');
  await expect(page.locator('#legend')).toContainText('Carrière aux environs de Pontoise');  // with Vollard in Paris all the window
  await expect(page.locator('#legend')).toContainText('Salvador Dalí');
  await expect(page.locator('.prov-stop').first()).toBeVisible();                     // its step, numbered as in the provenance
  await page.locator('#chips .chip').click();                                            // the window removed: the whole provenance
  await expect(page.locator('#map-status')).toContainText('chosen entries on the map');
  await expect(page.locator('.prov-stop')).not.toHaveCount(0);
});

test('in a time window a numbered stop opens the place\'s popup: one popup with everyone there', async ({ page }) => {
  await page.goto('/?artists=salvador-dali&artworks=carriere-aux-environs-de-pontoise&movements=none&polities=none&people=none&from=1926&to=1927');
  const stop = page.locator('.prov-stop').first();
  await expect(stop).toBeVisible();
  await stop.click();
  const popup = page.locator('.maplibregl-popup');
  await expect(popup).toHaveCount(1);
  await expect(popup).toContainText('Salvador Dalí');                  // the place's popup, not only the artwork's steps
  await expect(popup).toContainText('Carrière aux environs de Pontoise');
  // the marker's numbers explained: the artwork's steps here, numbered as on the marker
  const label = (await stop.innerText()).trim();                       // e.g. "3, 6, 9"
  await expect(popup.locator('.popup-steps-block')).toContainText(`steps ${label} of`);
  await expect(popup.locator('.popup-steps-block ol li').first()).toHaveAttribute('value', label.split(/[,–]/)[0].trim());
  await expect(popup.locator('.popup-steps-block')).toContainText('Ambroise Vollard');
});

test('periods: lanes per region, phases, a region hidden, a window lists the works of those years', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/periods');
  await expect(page.locator('h1')).toHaveText('Periods');
  await expect(page.locator('.group-label', { hasText: 'Europe' })).toBeVisible();
  await expect(page.locator('.row-label', { hasText: 'Baroque' }).first()).toBeVisible();
  await expect(page.locator('.row-label-sub').first()).toBeVisible();   // a phase, indented under its style
  await expect(page.locator('.tl-dot').first()).toBeVisible();          // the collection's works on the period bars
  // each kind its colour: historical periods, styles, movements, schools (owner 2026-11-01)
  await expect(page.locator('.bar-kind-style').first()).toBeVisible();
  await expect(page.locator('.periods-legend .legend-kind-school')).toHaveCount(1);
  const fills = await page.evaluate(() => ['style', 'movement', 'school'].map((k) => {
    const el = document.querySelector(`.bar-kind-${k}`); return el ? getComputedStyle(el).fill : null;
  }));
  expect(fills.every(Boolean)).toBe(true);
  expect(new Set(fills).size).toBe(3);
  await expect(page.locator('.group-label', { hasText: 'In the collection' })).toHaveCount(0);
  // a region hidden; phases off — kept in the address
  await page.click('.periods-controls button[data-lane="japan"]');
  await expect(page.locator('.group-label', { hasText: 'Japan' })).toHaveCount(0);
  await expect(page).toHaveURL(/regions=/);
  await page.uncheck('.periods-phases input');
  await expect(page.locator('.row-label-sub')).toHaveCount(0);
  await expect(page).toHaveURL(/phases=0/);
  // a window: the periods and the collection's works of those years
  await page.fill('input[name=from]', '1880');
  await page.fill('input[name=to]', '1890');
  await page.press('input[name=to]', 'Enter');
  await expect(page.locator('#periods-window h2')).toHaveText('1880–1890');
  await expect(page.locator('.periods-active a').first()).toBeVisible();
  await expect(page.locator('.periods-works li').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('periods: prehistory reaching back 100,000 years does not squeeze the timeline — it opens on the last millennia (API 174)', async ({ page }) => {
  await page.goto('/periods');
  await page.locator('.tick-label').first().waitFor();
  const ticks = await page.locator('.tick-label').allTextContents();
  // not the deep-time scale at first (ticks of 10,000 years and more)
  expect(ticks.some((t) => /^\d{5,} BCE$/.test(t))).toBe(false);
  // it opens on 500 to today (owner 2026-10-31): no BCE ticks; ◀ moves to earlier periods
  expect(ticks.some((t) => /BCE/.test(t))).toBe(false);
  await expect(page.locator('.timeline-view')).toContainText(/showing 500–\d{4}/);
  await page.click('button[data-zoom="pan-left"]');
  await expect(page.locator('.timeline-view')).not.toContainText('showing 500–');
});

test('periods: a work\'s dot shows its preview; clicked again it opens the work in a new tab, the periods stay', async ({ page, context }) => {
  await page.goto('/periods');
  await page.locator('.tl-dot-link').first().waitFor();
  // a dot that is on top at its centre: works of one year sit on the same spot, and the topmost takes the click
  // (which one is first changes with the data — 2026-10-28 Giotto's Lamentation came to lie over the first one)
  const onTop = await page.$$eval('.tl-dot-link', (as) => as.findIndex((a) => {
    a.scrollIntoView({ block: 'center' });
    const r = a.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && a.contains(hit);
  }));
  expect(onTop).toBeGreaterThanOrEqual(0);
  const dot = page.locator('.tl-dot-link').nth(onTop);
  await dot.scrollIntoViewIfNeeded();
  await dot.click();
  const pop = page.locator('.glossary-popover');
  await expect(pop).toBeVisible();
  await expect(pop.locator('a', { hasText: 'Open' })).toHaveAttribute('target', '_blank');
  await expect(page).toHaveURL(/\/periods/);
  const [tab] = await Promise.all([context.waitForEvent('page'), dot.click()]);
  await expect(tab).toHaveURL(/\/artworks\//, { timeout: 15_000 });
  await expect(page).toHaveURL(/\/periods/);                               // no navigation here
  // the preview itself opens it too — on another work's dot that is on top at its centre (works of one year overlap)
  const firstHref = await dot.getAttribute('href');
  const other = await page.$$eval('.tl-dot-link', (as, firstHref) => as.findIndex((a) => {
    if (a.getAttribute('href') === firstHref) return false;
    const r = a.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && a.contains(hit);
  }), firstHref);
  expect(other).toBeGreaterThanOrEqual(0);
  await page.locator('.tl-dot-link').nth(other).click();
  await expect(pop).toBeVisible();
  const [tab2] = await Promise.all([context.waitForEvent('page'), pop.locator('.glossary-popover-head').click()]);
  await expect(tab2).toHaveURL(/\/artworks\//, { timeout: 15_000 });
  await expect(page).toHaveURL(/\/periods/);
});

test('periods: switched to artists — lifespans under their periods, their works as dots, kept in the address; a window lists the artists alive then', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/periods');
  await page.click('.periods-controls button[data-show="artists"]');
  await expect(page).toHaveURL(/show=artists/);
  await expect(page.locator('.periods-controls button[data-show="artists"]')).toHaveAttribute('aria-pressed', 'true');
  // an artist's row: a thin bar from birth to death, linked to the artist, under the period (indented)
  const monet = page.locator('.row-label', { hasText: 'Claude Monet' }).first();
  await scrollToRow(page, 'Claude Monet');   // more than 300 rows: only those near the screen are drawn
  await expect(monet).toBeVisible();
  await expect(page.locator('a:has(.row-label:has-text("Claude Monet"))').first()).toHaveAttribute('href', /\/artists\//);
  await expect(page.locator('rect.bar-thin').first()).toBeVisible();
  await expect(page.locator('.periods-legend')).toContainText("an artist's life");
  // the period bars carry no work dots now; the works sit on their artists' rows
  await expect(page.locator('.tl-dot').first()).toBeVisible();
  // a window: the artists alive in those years
  await page.fill('input[name=from]', '1870');
  await page.fill('input[name=to]', '1880');
  await page.press('input[name=to]', 'Enter');
  await expect(page.locator('#periods-window h3')).toContainText('Artists of the periods alive in these years');
  await expect(page.locator('#periods-window .periods-works')).toContainText('Claude Monet');
  // reloaded: still artists; back to works
  await page.reload();
  await scrollToRow(page, 'Claude Monet');
  await expect(page.locator('.row-label', { hasText: 'Claude Monet' }).first()).toBeVisible();
  await page.click('.periods-controls button[data-show="works"]');
  await expect(page.locator('.row-label', { hasText: 'Claude Monet' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/show=artists/);
  expect(errors).toEqual([]);
});

test('project documentation (API 114/116): from the footer, the overview with its chapters, a chapter with its contents and neighbours; unpublished → a note', async ({ page }) => {
  const base = { slug: 'projekt-dokumentation', title: 'Projekt Dokumentation', lang: 'de-CH', updated_at: '2026-10-20T12:00:00Z', words: 1200, chars: 8400,
    intro_html: '<p>Einleitung mit <mark>Markierung</mark>.</p>',
    chapters: [{ id: 'pitch', title: 'Pitch', words: 400, chars: 2800 }, { id: 'projektstart', title: 'Projektstart', words: 600, chars: 4200 }, { id: 'provenienz', title: 'Provenienz', words: 200, chars: 1400 }] };
  const chapter = { id: 'projektstart', index: 2, title: 'Projektstart', prev: { id: 'pitch', title: 'Pitch' }, next: { id: 'provenienz', title: 'Provenienz' },
    toc: [{ level: 1, id: 'projektstart', text: 'Projektstart' }, { level: 2, id: 'backend-setup', text: 'Backend Setup' }, { level: 3, id: 'node-app', text: 'Node App' }],
    html: '<h1 id="projektstart">Projektstart</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="" width="1" height="1"><ul><li class="task task-done"><span class="task-box">☑</span> erledigt</li></ul><p><a href="/dokumentation/projektstart#node-app">zur Node App</a></p><p style="height:3000px"></p><h2 id="backend-setup">Backend Setup</h2><h3 id="node-app">Node App</h3>' };
  await page.route(/\/v1\/pages\/projekt-dokumentation(\?.*)?$/, (r) => {
    const asked = new URL(r.request().url()).searchParams.get('chapter');
    if (asked && asked !== 'projektstart') return r.fulfill({ status: 404, json: { error: 'not_found', message: 'no chapter' } });
    return r.fulfill({ json: asked ? { ...base, chapter } : base });
  });
  await page.goto('/privacy');
  await page.locator('footer a', { hasText: 'Projekt Dokumentation' }).click();
  await expect(page).toHaveURL(/\/dokumentation$/);
  await expect(page.locator('article.doc-page')).toHaveAttribute('lang', 'de-CH');
  await expect(page.locator('main h1')).toHaveText('Projekt Dokumentation');
  await expect(page.locator('.doc-page > p.muted').first()).toContainText(/Stand 20\. Oktober 2026 · 1.200 Wörter · 8.400 Zeichen mit Leerzeichen · rund 6 Minuten/);
  await expect(page.locator('.doc-chapters li').nth(1)).toContainText(/600 Wörter · 4.200 Zeichen · 3 min/);
  await expect(page.locator('.doc-body mark')).toHaveText('Markierung');
  await expect(page.locator('.doc-chapters li a')).toHaveText(['Pitch', 'Projektstart', 'Provenienz']);
  // room for two-digit chapter numbers ("13."): tablets cut the tens off when the markers stick out of the list
  const room = await page.locator('.doc-chapters').evaluate((ol) => parseFloat(getComputedStyle(ol).paddingLeft) / parseFloat(getComputedStyle(ol).fontSize));
  expect(room).toBeGreaterThanOrEqual(2.2);
  // a chapter: its text, its own contents, previous / next
  await page.locator('.doc-chapters a', { hasText: 'Projektstart' }).click();
  await expect(page).toHaveURL(/\/dokumentation\/projektstart$/);
  await expect(page.locator('.doc-crumb')).toContainText('Kapitel 2 von 3');
  await expect(page.locator('.doc-toc li')).toHaveText(['Backend Setup', 'Node App']);
  await expect(page.locator('.doc-body li.task-done')).toContainText('erledigt');
  await expect(page.locator('.doc-pager a[rel=prev]')).toHaveText('← Pitch');
  await expect(page.locator('.doc-pager a[rel=next]')).toHaveText('Provenienz →');
  // [[#Node App]] (API: a link to the heading in its chapter) — here the same chapter: scrolled there, the address with it
  await page.locator('.doc-body a', { hasText: 'zur Node App' }).click();
  await expect(page).toHaveURL(/\/dokumentation\/projektstart#node-app$/);
  await expect(page.locator('#node-app')).toBeInViewport();
  // below the sticky header, not under it: the heading jumped to and the contents (owner 2026-11-06)
  const headerBottom = (await page.locator('.site-header').boundingBox())!.height;
  expect((await page.locator('#node-app').boundingBox())!.y).toBeGreaterThanOrEqual(headerBottom);
  expect((await page.locator('.doc-toc').boundingBox())!.y).toBeGreaterThanOrEqual(headerBottom);
  // the contents mark where the reader is: Node App with its parent Backend Setup; back at the top, none
  await expect(page.locator('.doc-toc a.doc-toc-current')).toHaveText('Node App');
  await expect(page.locator('.doc-toc a.doc-toc-current')).toHaveAttribute('aria-current', 'location');
  await expect(page.locator('.doc-toc a.doc-toc-within')).toHaveText('Backend Setup');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('.doc-toc a.doc-toc-current')).toHaveCount(0);
  // an old link to a heading of the whole text opens its chapter; an unknown chapter: a way back
  await page.goto('/dokumentation#projektstart');
  await expect(page).toHaveURL(/\/dokumentation\/projektstart/);
  await page.goto('/dokumentation/gibt-es-nicht');
  await expect(page.locator('main')).toContainText('Kapitel nicht gefunden');
  // before it is published: a note instead of an error
  await page.unroute(/\/v1\/pages\/projekt-dokumentation(\?.*)?$/);
  await page.route(/\/v1\/pages\/projekt-dokumentation(\?.*)?$/, (r) => r.fulfill({ status: 404, json: { error: 'not_found', message: 'no page' } }));
  await page.goto('/dokumentation');
  await expect(page.locator('main')).toContainText('noch nicht veröffentlicht');
});

test('project documentation: the search field lists hits by chapter; a hit opens its chapter at the heading, the words marked', async ({ page }) => {
  const base = { slug: 'projekt-dokumentation', title: 'Projekt Dokumentation', lang: 'de-CH', updated_at: '2026-10-27T12:00:00Z', words: 1200, chars: 8400,
    intro_html: '', chapters: [{ id: 'projektstart', title: 'Projektstart', words: 600, chars: 4200 }, { id: 'provenienz', title: 'Provenienz', words: 200, chars: 1400 }] };
  const chapter = { id: 'projektstart', index: 1, title: 'Projektstart', prev: null, next: { id: 'provenienz', title: 'Provenienz' },
    toc: [{ level: 1, id: 'projektstart', text: 'Projektstart' }, { level: 2, id: 'backend-setup', text: 'Backend Setup' }],
    html: '<h1 id="projektstart">Projektstart</h1><p>Wikidata oben.</p><p style="height:2500px"></p><h2 id="backend-setup">Backend Setup</h2><p>Der Abgleich mit Wikidata im Backend.</p>' };
  let asked = '';
  await page.route(/\/v1\/pages\/projekt-dokumentation\/search\?/, (r) => {
    asked = new URL(r.request().url()).searchParams.get('q') ?? '';
    return r.fulfill({ json: { q: asked, terms: ['wiki'], total: 2, hits: [
      { chapter: { id: 'projektstart', title: 'Projektstart', index: 1 }, heading: { id: 'backend-setup', text: 'Backend Setup' }, passage_html: 'Der Abgleich mit <mark>Wikidata</mark> im Backend.', matches: 1 },
      { chapter: { id: 'provenienz', title: 'Provenienz', index: 2 }, heading: { id: 'provenienz', text: 'Provenienz' }, passage_html: '… aus <mark>Wikipedia</mark> …', matches: 1 }] } });
  });
  await page.route(/\/v1\/pages\/projekt-dokumentation(\?.*)?$/, (r) => {
    const c = new URL(r.request().url()).searchParams.get('chapter');
    return r.fulfill({ json: c ? { ...base, chapter } : base });
  });
  await page.goto('/dokumentation');
  await page.fill('.doc-search input', 'wiki');
  await expect(page.locator('.doc-hits h2')).toHaveText(['Kapitel 1 Projektstart', 'Kapitel 2 Provenienz']);
  expect(asked).toBe('wiki');
  await expect(page).toHaveURL(/\/dokumentation\?q=wiki$/);
  await expect(page.locator('.doc-chapters')).toBeHidden();                       // the chapter list gives way to the hits
  await page.locator('.doc-hits a', { hasText: 'Backend Setup' }).click();
  await expect(page).toHaveURL(/\/dokumentation\/projektstart\?hl=wikidata#backend-setup$/);
  const marks = page.locator('.doc-body mark.search-hit');
  await expect(marks).toHaveCount(2);
  await expect(marks.nth(1)).toBeInViewport();                                    // the one after the heading, not the first
  // from a chapter: Enter opens the hits on the overview
  await page.fill('.doc-search input', 'wiki');
  await page.press('.doc-search input', 'Enter');
  await expect(page).toHaveURL(/\/dokumentation\?q=wiki$/);
  await expect(page.locator('.doc-hits')).toHaveCount(2);
});

test('statistics (API /v1/stats): from the footer, tiles with today\'s numbers, a chart per number with the day under the pointer; the vocabulary', async ({ page }) => {
  const series = (a: number, b: number) => [['2026-10-01', a], ['2026-10-15', Math.round((a + b) / 2)], ['2026-10-27', b]] as [string, number][];
  const m = (a: number, b: number) => ({ value: b, series: series(a, b) });
  await page.route(/\/v1\/stats$/, (r) => r.fulfill({ json: { updated: '2026-10-27', metrics: {
    'entries.total': m(400, 1754), 'entries.artworks': m(40, 362), 'entries.artists': m(30, 186),
    'content.provenance': m(0, 1710), 'content.citations': m(0, 7704), 'project.migrations': m(60, 138),
    'tests.backend_e2e': m(120, 233), 'tests.site': m(80, 121), 'documentation.words': m(10000, 24969),
    'sources.cited_facts': m(1000, 2000), 'sources.wiki_only': m(900, 1000) } } }));
  const opt = (code: string, label: string, n: number) => ({ code, label, description: `Bedeutung von ${label}`, n });
  await page.route(/\/v1\/stats\/vocabulary$/, (r) => r.fulfill({ json: {
    relationships: [
      { code: 'born_in', label: 'born in', inverse_label: 'birthplace of', category: 'presence', symmetric: false, presence: true, derived: false, subject_types: ['artist', 'person'], object_types: ['place'], description: null, n: 120 },
      { code: 'collaborated_with', label: 'collaborated with', inverse_label: 'collaborated with', category: 'collaboration', symmetric: true, presence: false, derived: false, subject_types: ['artist'], object_types: ['artist'], description: 'Worked together.', n: 0 },
      { code: 'owned_by', label: 'owned by', inverse_label: 'owned', category: 'provenance', symmetric: false, presence: false, derived: true, subject_types: ['artwork'], object_types: ['person'], description: null, n: 900 }],
    names: { roles: [opt('former', 'former', 40)], kinds: [opt('birth', 'birth name', 82), opt('art_name', 'art name', 0)] },
    provenance: { methods: [opt('purchase', 'purchase', 400), opt('theft', 'stolen', 3), opt('in_lieu', 'in lieu of tax', 0)], roles: [opt('owner', 'owner', 1300)],
      certainty: [opt('attested', 'attested', 1600)], records: [opt('inventory', 'inventory', 125)], status: [opt('a_clear', 'A', 1), opt('d_seized', 'D', 2)],
      numbers: [{ ...opt('err', 'ERR no.', 4), scope: 'global' }], currencies: [{ code: 'RM', name: 'Reichsmark', country: 'DE', since: '1924-08-30', until: '1948-06-21', n: 5 }] } } }));
  await page.goto('/privacy');
  await page.locator('footer a', { hasText: 'Statistik' }).click();
  await expect(page).toHaveURL(/\/statistik$/);
  await expect(page.locator('main h1')).toHaveText('Statistik');
  await expect(page.locator('.stats-hero')).toContainText(/1['’]754 Einträge/);
  await expect(page.locator('.stats-tiles li', { hasText: 'Kunstwerke' })).toContainText('362');
  await expect(page.locator('.stats-chart figcaption')).toContainText(['Einträge insgesamt', 'Kunstwerke', 'Provenienzschritte']);
  // sources (275): the share resting only on Wikidata or Wikipedia worked out per day — 900 of 1000, then 1000 of 2000
  await expect(page.locator('.stats-tiles li', { hasText: 'Anteil nur mit Wikidata' })).toContainText('50');
  await expect(page.locator('.stats-tiles li', { hasText: 'davon nur mit Wikidata' })).toContainText("1'000");
  await expect(page.locator('.stats-chart figcaption', { hasText: 'Anteil nur mit Wikidata' })).toHaveCount(1);
  // the pointer over a chart: the day and its value
  const plot = page.locator('.stats-chart', { hasText: 'Einträge insgesamt' }).locator('.stats-plot');
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
  await expect(plot.locator('.stats-tip')).toHaveText(/27\. Okt\. 2026: 1['’]754/);
  // the keyboard too; no table under the charts
  await plot.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(plot.locator('.stats-tip')).toHaveText(/15\. Okt\. 2026: 1['’]077/);
  await expect(page.locator('.stats-chart summary')).toHaveCount(0);
  // the documentation's words: "Projektdokumentation", the tile and chart just "Wörter"
  const doc = page.locator('.stats-group', { has: page.locator('h2', { hasText: 'Projektdokumentation' }) });
  await expect(doc.locator('.stats-label')).toHaveText('Wörter');
  await expect(doc.locator('figcaption')).toHaveText('Wörter');
  // the vocabulary: relationships by category with both directions and the entry types, provenance options explained, unused faded
  const rel = page.locator('#beziehungen');
  await expect(rel.locator('h3')).toHaveText(['Aufenthalt und Orte', 'Zusammenarbeit', 'Provenienz (aus den Provenienzschritten abgeleitet)']);
  await expect(rel.locator('tr', { hasText: 'born in' })).toContainText(/birthplace of[\s\S]*Künstler:in, Person → Ort[\s\S]*120/);
  await expect(rel.locator('tr', { hasText: 'collaborated with' })).toHaveClass(/vocab-unused/);
  await expect(rel.locator('tr', { hasText: 'owned by' })).toContainText('abgeleitet');
  // other names (152/153): roles and kinds, explained and counted
  const names = page.locator('#namen');
  await expect(names.locator('h3')).toHaveText(['Rolle', 'Art des Namens']);
  await expect(names.locator('tr', { hasText: 'birth name' })).toContainText('82');
  await expect(names.locator('tr', { hasText: 'art name' })).toHaveClass(/vocab-unused/);
  const prov = page.locator('#provenienz');
  await expect(prov.locator('tr', { hasText: 'stolen' })).toContainText('Bedeutung von stolen');
  await expect(prov.locator('tr', { hasText: 'in lieu of tax' })).toHaveClass(/vocab-unused/);
  await expect(prov.locator('tr', { hasText: 'ERR no.' })).toContainText('über alle Werke');
  await expect(prov.locator('tr', { hasText: 'Reichsmark' })).toContainText('1924–1948');
});

test('links in the changelog, the roadmap and the documentation open in a new tab; the documentation\'s own headings stay in it', async ({ page, context }) => {
  await page.route(/\/v1\/changelog(\?.*)?$/, (r) => r.fulfill({ json: { data: [{ id: 1, day: '2026-10-27', title: null,
    items: [{ kind: 'neu', label: 'Neu', html: 'Siehe <a href="/statistik">Statistik</a>', roadmap: null, area: null, area_color: null }] }], total: 1, topics: [] } }));
  await page.goto('/changelog');
  const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('.cl-text a', { hasText: 'Statistik' }).click()]);
  await tab.waitForLoadState();
  expect(new URL(tab.url()).pathname).toBe('/statistik');
  expect(new URL(page.url()).pathname).toBe('/changelog');                       // the changelog stays
  await tab.close();

  const base = { slug: 'projekt-dokumentation', title: 'Projekt Dokumentation', lang: 'de-CH', updated_at: '2026-10-27T12:00:00Z', words: 10, chars: 60,
    intro_html: '', chapters: [{ id: 'eins', title: 'Eins', words: 10, chars: 60 }, { id: 'zwei', title: 'Zwei', words: 1, chars: 4 }] };
  const chapter = { id: 'eins', index: 1, title: 'Eins', prev: null, next: { id: 'zwei', title: 'Zwei' }, toc: [{ level: 1, id: 'eins', text: 'Eins' }],
    html: '<h1 id="eins">Eins</h1><p><a href="/roadmap">Roadmap</a> und <a href="/dokumentation/zwei#zwei">das zweite Kapitel</a></p>' };
  await page.route(/\/v1\/pages\/projekt-dokumentation(\?.*)?$/, (r) => r.fulfill({ json: new URL(r.request().url()).searchParams.get('chapter') ? { ...base, chapter } : base }));
  await page.goto('/dokumentation/eins');
  const [tab2] = await Promise.all([context.waitForEvent('page'), page.locator('.doc-body a', { hasText: 'Roadmap' }).click()]);
  await tab2.waitForLoadState();
  expect(new URL(tab2.url()).pathname).toBe('/roadmap');
  await tab2.close();
  // a link to another chapter of the documentation: in this tab
  await page.locator('.doc-body a', { hasText: 'das zweite Kapitel' }).click();
  await expect(page).toHaveURL(/\/dokumentation\/zwei#zwei$/);
  expect(context.pages()).toHaveLength(1);
});

test('changelog and roadmap (API 118): from the footer, kinds as badges, filtered by kind, more on scrolling; the roadmap columns', async ({ page }) => {
  const entry = (id: number, day: string, kind = 'neu') => ({ id, day, title: id === 1 ? 'Patch: Suche' : null,
    items: [{ kind, label: kind === 'neu' ? 'Neu' : 'Behoben', html: `Punkt <a href="/artists/paul-gauguin">${id}</a>`, roadmap: id === 1 ? { id: 7, title: 'Suche' } : null,
      area: id % 3 === 0 ? 'Karte' : null, area_color: id % 3 === 0 ? 'teal' : null }] });
  const all = Array.from({ length: 25 }, (_, n) => entry(n + 1, `2026-10-${String(20 - (n % 20)).padStart(2, '0')}`, n % 5 === 1 ? 'behoben' : 'neu'));
  await page.route(/\/v1\/changelog(\?.*)?$/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    const list = all.filter((e) => (!q.get('kind') || e.items[0].kind === q.get('kind')) && (!q.get('topic') || e.items[0].area === q.get('topic')));
    const offset = Number(q.get('offset') || 0);
    return r.fulfill({ json: { total: list.length, data: list.slice(offset, offset + Number(q.get('limit') || 20)), topics: [{ name: 'Karte', color: 'teal', n: 8 }] } });
  });
  const longNotes = `<p>${'Ein langer Text, der weit mehr als zwei Zeilen braucht. '.repeat(12)}</p>`;
  await page.route(/\/v1\/roadmap$/, (r) => r.fulfill({ json: { done_days: 30, columns: [
    { status: 'jetzt', label: 'In Arbeit', items: [{ id: 7, title: 'Projekt Dokumentation', area: 'Dokumentation', area_color: 'brown', notes_html: '<p>Aus Obsidian</p>', added_on: '2026-10-20', done_on: null }] },
    { status: 'naechstes', label: 'Als Nächstes', items: [] },
    { status: 'spaeter', label: 'Später', items: [{ id: 8, title: 'Historische Karten', area: 'Karte', area_color: 'teal', notes_html: longNotes, added_on: '2026-10-21', done_on: null }] },
    { status: 'erledigt', label: 'Erledigt', items: [{ id: 9, title: 'Suche über Sprachen', area: null, notes_html: null, done_on: '2026-10-19' }] }] } }));
  await page.goto('/privacy');
  await page.locator('footer a', { hasText: 'Changelog' }).click();
  await expect(page).toHaveURL(/\/changelog$/);
  await expect(page.locator('.changelog-page')).toHaveAttribute('lang', 'de-CH');
  const first = page.locator('#eintrag-1');
  await expect(first.locator('h2')).toHaveText('Dienstag, 20. Oktober 2026 · Patch: Suche');
  await expect(first.locator('.cl-kind')).toHaveText('Neu');
  await expect(first.locator('.cl-text a:not(.cl-roadmap)')).toHaveAttribute('href', '/artists/paul-gauguin');
  await expect(page.locator('a.cl-feed')).toHaveAttribute('href', /\/v1\/changelog\/feed\.xml$/);
  await page.locator('.cl-more').scrollIntoViewIfNeeded();
  await expect(page.locator('.cl-entry')).toHaveCount(25);
  await page.locator('.cl-chips button', { hasText: 'Behoben' }).click();
  await expect(page).toHaveURL(/\/changelog\?kind=behoben$/);
  await expect(page.locator('.cl-entry')).toHaveCount(5);
  await expect(page.locator('.cl-entry .cl-kind').first()).toHaveText('Behoben');
  // topics (137): the bubble in the roadmap's colour beside the text, chips filter by topic (with the kind)
  await page.locator('.cl-chips button', { hasText: 'Alle' }).click();
  await expect(page.locator('#eintrag-3 .cl-topic .tag.area')).toHaveText('Karte');
  await expect(page.locator('#eintrag-3 .cl-topic .tag.area')).toHaveClass(/area-teal/);
  // the texts start at the same place, with or without a topic, on every day (one column for the topics: subgrid)
  const starts = await page.locator('.cl-items .cl-text').evaluateAll((els) => els.slice(0, 12).map((e) => Math.round(e.getBoundingClientRect().left)));
  expect(new Set(starts).size).toBe(1);
  // the topic bubbles all as wide as the column
  const widths = await page.locator('.cl-topic .tag.area').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(new Set(widths).size).toBe(1);
  await page.locator('.cl-topics button', { hasText: 'Karte' }).click();
  await expect(page).toHaveURL(/\/changelog\?topic=Karte$/);
  await expect(page.locator('.cl-entry')).toHaveCount(8);
  await page.locator('.cl-topics button', { hasText: 'Karte' }).click();      // again: all topics
  await expect(page).toHaveURL(/\/changelog$/);
  // the roadmap, from the intro
  await page.locator('.changelog-page a', { hasText: 'Roadmap' }).first().click();
  await expect(page).toHaveURL(/\/roadmap$/);
  await expect(page.locator('.roadmap-col h2')).toHaveText(['In Arbeit 1', 'Als Nächstes 0', 'Später 1', 'Erledigt 1']);
  // a card shows title, topic and dates; its notes open on a click and close on the next
  const jetzt = page.locator('.roadmap-jetzt .roadmap-notes');
  await expect(jetzt).toBeHidden();
  await page.locator('.roadmap-jetzt summary').click();
  await expect(jetzt).toHaveText('Aus Obsidian');
  await page.locator('.roadmap-jetzt summary').click();
  await expect(jetzt).toBeHidden();
  await expect(page.locator('.roadmap-erledigt summary')).toHaveCount(0);       // no notes: nothing to open
  await expect(page.locator('.roadmap-erledigt')).toContainText('erledigt 19.10.2026');
  // 136: the day added, topics in their colour, two columns side by side, "mehr" only for notes over two lines
  await expect(page.locator('.roadmap-jetzt')).toContainText('aufgenommen 20.10.2026');
  await expect(page.locator('.roadmap-spaeter .tag.area')).toHaveClass(/area-teal/);
  await expect(page.locator('.roadmap-page')).toContainText('bleibt es 30 Tage lang');
  // on a desktop screen all four columns side by side; on a tablet two by two
  const tops = () => page.locator('.roadmap-col').evaluateAll((cols) => cols.map((c) => Math.round(c.getBoundingClientRect().top)));
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(new Set(await tops()).size).toBe(1);
  await page.setViewportSize({ width: 900, height: 1000 });
  const [t1, t2, t3, t4] = await tops();
  expect(t1).toBe(t2); expect(t3).toBe(t4); expect(t3).toBeGreaterThan(t1);
  await page.setViewportSize({ width: 1280, height: 800 });
  // a link to one item opens its card
  await page.goto('/privacy');
  await page.goto('/roadmap#punkt-8');
  await expect(page.locator('#punkt-8 .roadmap-notes')).toBeVisible();
  await expect(page.locator('#punkt-7 .roadmap-notes')).toBeHidden();
});

test('provenance records (API 104): the inventories under a step, the doubts tagged, more than three folded', async ({ page }) => {
  const rec = (date: string, number: string | null, extra: Record<string, unknown> = {}) => ({ kind: 'inventory', date: { label: date, from: `${date}-01-01`, to: `${date}-12-31` },
    place: { slug: 'madrid', name: 'Madrid' }, room: null, number, number_certainty: 'attested', document: 'royal inventory', certainty: 'attested', note: null, ...extra });
  await patch(page, GREAT_WAVE, (b) => {
    b.provenance = [{ kind: 'step', implied: false, position: 0, id: 1, owner: { type: 'institution', slug: 'museo-del-prado', name: 'Spanish royal collection' }, co_owners: [],
      role: 'owner', owner_label: null, owner_name: 'Spanish royal collection', acquired: null, ended: null, method: 'unknown', direct: false, label: null,
      certainty: 'attested', place: null, period: null, end_basis: 'unknown', notes_html: null, sources: [], in_chain: true,
      records: [rec('1700', '286', { room: 'summer office', id: 9, shared: 1 }), rec('1747', '4', { id: 10, shared: 0 }), rec('1745', '411', { number_certainty: 'possible' }), rec('1666', null, { certainty: 'possible', note: 'without number' })] }];
  });
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const fold = page.locator('.provenance-records-fold');
  await expect(fold.locator('summary')).toHaveText('4 records — inventories, catalogues, sightings');
  await fold.locator('summary').click();
  const items = fold.locator('.provenance-record');
  await expect(items).toHaveCount(4);
  await expect(items.first()).toContainText('1700 · royal inventory · Madrid, summer office · no. 286');
  // a number another work shares in the same inventory is linked to it; one of its own is just the number (API 113)
  await expect(items.first().locator('a', { hasText: '286' })).toHaveAttribute('href', '/provenance-numbers?number=286&of=r9');
  await expect(items.nth(1)).toContainText('no. 4');
  await expect(items.nth(1).locator('a', { hasText: /^4$/ })).toHaveCount(0);
  await expect(items.nth(2)).toContainText('no. 411possible');                         // the number doubted
  await expect(items.nth(3)).toContainText('royal inventorypossible');                  // the whole entry doubted
  await expect(items.nth(3)).toContainText('— without number');
});

test('feedback (API 141): a slim tab at the edge and a footer link; a message with a picked element is sent with the page; #fb= outlines it', async ({ page }) => {
  let sent: Record<string, unknown> | null = null;
  await page.route(/\/v1\/feedback$/, async (r) => { sent = r.request().postDataJSON(); await r.fulfill({ status: 201, json: { id: 7 } }); });
  await page.goto('/artists');
  await expect(page.locator('.card').first()).toBeVisible();
  const fab = page.locator('.fb-fab');
  // a slim tab at the right edge (2026-12-28): "Feedback" written upwards, never over the text
  const b = (await fab.boundingBox())!;
  expect(b.x + b.width).toBeGreaterThan(page.viewportSize()!.width - 1);
  expect(b.width).toBeLessThan(40);
  expect(b.height).toBeGreaterThan(50);
  // the footer's link opens the same panel
  await page.locator('.site-footer .fb-footer').click();
  await expect(page.locator('#fb-message')).toBeFocused();
  await page.locator('.fb-close').click();
  await fab.click();
  await page.locator('.fb-kinds [data-kind=content]').click();
  await page.fill('#fb-message', 'Van Gogh should be first.');
  // pick an element: the click is held back (no navigation), the element outlined and listed
  await page.locator('.fb-pick').click();
  await expect(page.locator('.fb-pickbar')).toContainText('0 chosen');
  const card = page.locator('.card-link', { hasText: 'Vincent van Gogh' });
  await card.click();
  await expect(page).toHaveURL(/\/artists$/);
  await expect(page.locator('.fb-pickbar')).toContainText('1 chosen');
  await page.keyboard.press('Escape');
  await expect(page.locator('.fb-elements li')).toHaveCount(1);
  await expect(page.locator('.fb-elements li')).toContainText('Vincent van Gogh');
  await expect(page.locator('#fb-message')).toHaveValue('Van Gogh should be first.');   // kept while picking
  await page.locator('.fb-submit').click();
  await expect(page.locator('.fb-panel h2')).toHaveText('Thank you!');
  expect(sent).toMatchObject({ kind: 'content', message: 'Van Gogh should be first.', page_url: '/artists', website: '' });
  const el = (sent!.elements as { label: string; text: string; selector: string }[])[0];
  expect(el.text).toContain('Vincent van Gogh');
  // the CMS's "Open on the site": the element found again by its selector and outlined
  await page.goto(`/artists#fb=${encodeURIComponent(JSON.stringify([el.selector]))}`);
  await expect(page.locator('.fb-target')).toHaveCount(1);
  await expect(page.locator('.fb-target')).toContainText('Vincent van Gogh');
});

test('places of one name (API 162): each page says where it lies', async ({ page }) => {
  await page.goto('/places/cambridge-england');
  await expect(page.locator('h1')).toHaveText('Cambridge');
  await expect(page.locator('.subtitle')).toContainText('in Cambridgeshire');
  await page.goto('/places/cambridge-massachusetts');
  await expect(page.locator('.subtitle')).toContainText('in Massachusetts');
});

test('people show their portraits: on their page with the credit, and as small images in the list (API 043)', async ({ page }) => {
  await page.route(/wikimedia\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#3a6"/></svg>' }));
  await page.goto('/people/hermann-goring');
  await expect(page.locator('.gallery img')).toHaveCount(1);
  await expect(page.locator('.gallery')).toContainText('Public domain');
  await page.goto('/people?q=goring');
  await expect(page.locator('.card', { hasText: 'Hermann Göring' }).locator('img.card-img')).toHaveCount(1);
});

test('lists: hovering a card’s small image shows the whole picture, larger; leaving it hides it', async ({ page }) => {
  // pictures of 400 × 300 instead of the fixtures' 1 × 1 pixel
  await page.route(/wikimedia\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#3a6"/></svg>' }));
  await page.goto('/artworks');
  const small = page.locator('img.card-img[data-full]').first();
  await small.hover();
  const preview = page.locator('.hover-image');
  await expect(preview).toBeVisible();
  // larger than the 64 px card image, once the picture has been drawn
  await expect.poll(async () => (await preview.boundingBox())?.width ?? 0).toBeGreaterThan(100);
  await page.locator('h1').hover();
  await expect(preview).toBeHidden();
});

test('a very wide picture (Monet’s Water Lilies): readable height, sharp rendition, overview band, also enlarged', async ({ page }) => {
  const asked: string[] = [];
  await page.route(/wikimedia\.org/, (r) => {
    asked.push(r.request().url());
    return r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1700" height="200"><rect width="1700" height="200" fill="#36a"/><rect x="1600" width="100" height="200" fill="#c33"/></svg>' });
  });
  await page.goto('/artworks/102162/water-lilies-the-two-willows');
  const fig = page.locator('.gallery .figure').first();
  const strip = fig.locator('.figure-frame img');
  await expect(fig).toHaveClass(/\bwide\b/);
  expect((await strip.boundingBox())!.height).toBeGreaterThan(160);
  await expect(fig).toHaveClass(/\bscrolls\b/);   // wider than the page: "scroll sideways" under it
  // not the small thumbnail stretched (2026-10-30: 500 × 56 px shown 378 high): Wikimedia's 3840 px rendition
  await expect.poll(() => asked.some((u) => u.includes('/3840px-'))).toBe(true);
  // the whole picture above the strip; a click at its right end scrolls the strip there
  const band = fig.locator('.wide-overview');
  await expect(band).toBeVisible();
  const b = (await band.boundingBox())!;
  await page.mouse.click(b.x + b.width - 3, b.y + b.height / 2);
  await expect.poll(() => fig.locator('.figure-frame').evaluate((f) => f.scrollLeft)).toBeGreaterThan(500);
  await expect.poll(async () => (await fig.locator('.wide-window').boundingBox())!.x).toBeGreaterThan(b.x + b.width / 2);
  // enlarged (owner 2026-10-30): the whole picture first; a double click goes to the strip's height, Shift + wheel
  // moves sideways, the wheel zooms on beyond it; the original replaces the sharp rendition once loaded
  await strip.click();
  const box = page.locator('dialog.lightbox');
  await expect(box).toBeVisible();
  const large = box.locator('.lightbox-stage img');
  const whole = (await large.boundingBox())!;
  expect(whole.width).toBeGreaterThan(page.viewportSize()!.width * 0.9);   // all of it across the screen
  const scale = () => large.evaluate((i) => new DOMMatrix(getComputedStyle(i).transform).a);
  const shiftX = () => large.evaluate((i) => new DOMMatrix(getComputedStyle(i).transform).e);
  await page.mouse.dblclick(whole.x + 20, whole.y + whole.height / 2);
  await expect.poll(scale).toBeGreaterThan(2.5);   // 1700 × 200 on a 1280 screen: the strip is ~5× the fit height
  let near = 0;
  await expect.poll(async () => { const was = near; near = await scale(); return Math.abs(near - was); }).toBeLessThan(0.001);   // settled
  const x0 = await shiftX();
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 400);
  await page.keyboard.up('Shift');
  await expect.poll(shiftX).toBeLessThan(x0 - 100);   // moved sideways, not zoomed
  expect(await scale()).toBeCloseTo(near, 1);
  await page.mouse.move(whole.x + whole.width / 2, whole.y + whole.height / 2);
  await page.mouse.wheel(0, -600);
  await expect.poll(scale).toBeGreaterThan(near * 1.5);   // closer than the strip
  expect(await large.getAttribute('src')).toMatch(/\/3840px-/);   // stored as a 1280 thumbnail: the 3840 rendition stays
});

test('a very wide picture among several images keeps to its column, beside the map', async ({ page }) => {
  await page.route(/wikimedia\.org/, (r) => r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="#36a"/></svg>' }));
  await page.goto('/artworks/100080/le-bassin-aux-nympheas-le-soir');   // three images, the first 3 : 1
  const fig = page.locator('.gallery-multi .figure').first();
  await expect(fig).toHaveClass(/\bwide\b/);
  const main = (await page.locator('.detail-main').boundingBox())!;
  const f = (await fig.boundingBox())!;
  expect(f.x + f.width).toBeLessThanOrEqual(main.x + main.width + 1);   // not under the map beside it
  await expect(fig).toHaveClass(/\bscrolls\b/);
  await expect(fig.locator('.wide-overview')).toBeVisible();
  // enlarged: an original on Commons replaces the sharp rendition once it has loaded
  await fig.locator('.figure-frame img').click();
  await expect.poll(() => page.locator('dialog.lightbox .lightbox-stage img').getAttribute('src'))
    .toBe('https://upload.wikimedia.org/wikipedia/commons/8/87/Claude_Monet_-_Le_Bassin_aux_nymph%C3%A9as%2C_le_soir_-_1952-0064_-_Kunsthaus_Z%C3%BCrich.jpg');
});

test('protection status (API 166): a designation as its own section of the relationships, linked to the glossary', async ({ page }) => {
  await page.route(/\/v1\/artworks\/(100501|der-wanderer-uber-dem-nebelmeer)(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.relationships = [...(body.relationships ?? []), { type: 'designated_as', direction: 'outgoing', label: 'designated', category: 'heritage',
      is_physical_presence: false, entity: { type: 'term', slug: 'national-treasure-japan', name: 'National Treasure (Japan)' },
      period: { label: 'since 1951', from: '1951-01-01', to: null, from_year: 1951, to_year: null }, note: null, certainty: 'attested', notes_html: null, sources: null }];
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/artworks/100501/der-wanderer-uber-dem-nebelmeer');
  const group = page.locator('.rel-group', { has: page.getByRole('heading', { name: 'Protection status' }) });
  await expect(group).toBeVisible();
  await expect(group.locator('a[href="/glossary/national-treasure-japan"]')).toHaveText('National Treasure (Japan)');
  await expect(group).toContainText('1951');
});

test('search page: a whole is marked as one, with its parts and where they are; a name match shows the other name that matched (API 131)', async ({ page }) => {
  await page.route(/\/v1\/search\/text\?/, (r) => r.fulfill({ json: { total: 2, data: [
    { type: 'artwork', slug: 'test-group', public_id: 1, path: '/artworks/1/test-group', name: 'Test Group', kind: 'versions', period: null, matched_in: 'name',
      provenance_ids: [], score: 1, headline_html: 'ruran<mark>x</mark> · translations', subtitle: 'Vincent van Gogh, 1889 · versions', image_url: null,
      institution: null, group: { kind: 'versions', parts: 5, parts_count: 5, held_by: ['Museum A', 'Museum B'] } },
    { type: 'artwork', slug: 'test-road', public_id: 3, path: '/artworks/3/test-road', name: 'Yoshida on the Tōkaidō', kind: null, period: null, matched_in: 'name',
      provenance_ids: [], score: 1, headline_html: '東海道吉田 · Tōkaidō Yoshida · Yoshida on the Tōkaidō <mark>Road</mark> · Yoshida at Tokaido', subtitle: null, image_url: null, institution: null, group: null },
    { type: 'artwork', slug: 'test-title', public_id: 4, path: '/artworks/4/test-title', name: 'The Narrow Road', kind: null, period: null, matched_in: 'name',
      provenance_ids: [], score: 1, headline_html: 'Oku no hosomichi · The Narrow <mark>Road</mark>', subtitle: null, image_url: null, institution: null, group: null },
    { type: 'artwork', slug: 'test-single', public_id: 2, path: '/artworks/2/test-single', name: 'Test Single', kind: 'oil painting', period: null, matched_in: 'text',
      provenance_ids: [], score: 1, headline_html: 'a <mark>passage</mark>', subtitle: 'Vincent van Gogh, 1889 · oil painting', image_url: null, institution: 'Museum A', group: null }] } }));
  await page.goto('/search?q=test');
  const [group, single] = [page.locator('.text-hit').nth(0), page.locator('.text-hit').nth(3)];
  await expect(group.locator('.tag-group')).toHaveText('Versions · 5 parts');
  await expect(group).toContainText('Group of works');
  await expect(group).toContainText('Parts in: Museum A, Museum B');
  await expect(group.locator('.text-hit-alias')).toHaveText('also called “ruranx”');
  await expect(single).toContainText('Now in: Museum A');
  // found by another name: that name, the word marked; the title holds the word itself: nothing more
  const road = page.locator('.text-hit', { has: page.locator('a[href="/artworks/3/test-road"]') });
  await expect(road.locator('.text-hit-alias')).toHaveText('also called “Yoshida on the Tōkaidō Road”');
  await expect(road.locator('.text-hit-alias mark')).toHaveText('Road');
  await expect(page.locator('.text-hit', { has: page.locator('a[href="/artworks/4/test-title"]') }).locator('.text-hit-alias')).toHaveCount(0);
  await expect(page.locator('.tag-matched')).toHaveCount(0);
  await expect(single.locator('.text-hit-passage')).toContainText('passage');
});

// Sources last, under their own heading in "All" (owner 2026-11-06); a type chosen: no heading
test('search page: sources come last under "In the bibliography"', async ({ page }) => {
  const hit = (type: string, slug: string, name: string) => ({ type, slug, public_id: 1, path: `/x/1/${slug}`, name, kind: null, period: null, matched_in: 'name',
    provenance_ids: [], score: 1, headline_html: null, subtitle: null, image_url: null, institution: null, group: null });
  await page.route(/\/v1\/search\/text\?/, (r) => r.fulfill({ json: { total: 3, sources: 2,
    data: [hit('person', 'mason-p', 'Mason'), hit('source', 'history-of-japanese-art', 'History of Japanese Art'), hit('source', 'mason-2', 'Mason 2')] } }));
  await page.goto('/search?q=mason');
  await expect(page.locator('.text-hits-heading')).toHaveCount(1);
  await expect(page.locator('.text-hits-heading')).toHaveText('In the bibliography (2)');
  await expect(page.locator('#items > li').nth(1)).toHaveClass(/text-hits-heading/);   // after the person, before the sources
  await page.goto('/search?q=mason&type=source');
  await expect(page.locator('.text-hit')).toHaveCount(3);
  await expect(page.locator('.text-hits-heading')).toHaveCount(0);
});

// The quiz (API /v1/quiz): the rounds come with their answers and are checked on the site — mocked here, so the
// answers are known. Typed answers count in any of the work's names, with typos; a year inside its dates.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const quizWork = (slug: string, title: string, correct: boolean) => ({ slug, public_id: 1, title, title_en: null, image_url: PNG,
  credit: 'Test credit', license: 'Public domain', created: { label: '1889', from: null, to: null, from_year: 1889, to_year: 1889 }, creator: 'Someone', correct });

test('quiz: name a picture — typed answers in any of its names, with typos, a year inside its dates', async ({ page }) => {
  const errors = noErrors(page);
  await page.route(/\/v1\/quiz\/regions(\?.*)?$/, (r) => r.fulfill({ json: { data: [] } }));
  await page.route(/\/v1\/quiz\/image(\?.*)?$/, (r) => r.fulfill({ json: { movements: ['Post-Impressionism', 'Impressionism'], data: [{
    slug: 'the-starry-night', public_id: 100001, title: 'The Starry Night', titles: ['The Starry Night', 'Sternennacht'],
    created: { label: 'June 1889', from: '1889-06-01', to: '1889-06-30', from_year: 1889, to_year: 1889 },
    image_url: PNG, credit: 'Vincent van Gogh', license: 'Public domain', attribution: null,
    creators: [{ slug: 'vincent-van-gogh', public_id: 100002, name: 'Vincent van Gogh', family_name: 'van Gogh', names: ['Vincent van Gogh'], main: true }],
    movements: [{ slug: 'post-impressionism', public_id: 100003, name: 'Post-Impressionism', names: ['Post-Impressionism'] }],
  }] } }));
  await page.goto('/quiz');
  await expect(page.locator('main h1')).toHaveText('Quiz');
  await expect(page.locator('.quiz-card h2')).toHaveText(['Name the picture', 'Whose works?', 'Movements and periods', 'Glossary']);
  await expect(page.locator('#nav a.current .nav-label')).toHaveText('Quiz');
  await page.locator('.quiz-card', { hasText: 'Name the picture' }).getByRole('link', { name: 'Start' }).click();
  await expect(page).toHaveURL(/\/quiz\/picture$/);
  await expect(page.locator('.quiz-figure figcaption')).toHaveText('Credit shown after answering');   // the credit names the artist
  await page.fill('[name=title]', 'sternenacht');
  await page.fill('[name=artist]', 'Van Gog');
  await page.fill('[name=year]', 'c. 1889');
  await page.fill('[name=movement]', 'post impressionism');
  await page.getByRole('button', { name: 'Check' }).click();
  const rows = page.locator('.quiz-answers tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows.locator('.quiz-ok')).toHaveCount(4);
  await expect(rows.first()).toContainText('Sternennacht');               // the name it matched
  await expect(page.locator('.quiz-figure figcaption')).toHaveText('Vincent van Gogh · Public domain');
  await page.getByRole('button', { name: 'See the result' }).click();
  await expect(page.locator('.quiz-total')).toHaveText('4 of 4 points · 100%');
  await expect(page.locator('.quiz-review a')).toHaveAttribute('href', /\/artworks\/(100001\/)?the-starry-night$/);
  // the best result stays in this browser
  await page.goto('/quiz');
  await expect(page.locator('.quiz-card', { hasText: 'Name the picture' })).toContainText('best 100%');
  expect(errors).toEqual([]);
});

// World regions (backend 191): chosen above the games, remembered in this browser, sent with every game but the glossary
test('quiz: a world region — chosen on the quiz page, in the game\'s request and title, remembered', async ({ page }) => {
  const errors = noErrors(page);
  const region = (r: string, name: string, works: number) => ({ region: r, name, name_de: name, note: null, works });
  await page.route(/\/v1\/quiz\/regions(\?.*)?$/, (r) => r.fulfill({ json: { data: [region('europe', 'Europe', 365), region('east_asia', 'East Asia', 344), region('oceania', 'Oceania', 40), region('africa', 'Africa', 2)] } }));
  const asked: string[] = [];
  await page.route(/\/v1\/quiz\/artist(\?.*)?$/, (r) => { asked.push(r.request().url()); return r.fulfill({ json: { data: [] } }); });
  await page.goto('/quiz');
  const chips = page.locator('.quiz-regions .chip');
  await expect(chips).toHaveText(['all regions', 'Europe 365', 'East Asia 344', 'Oceania 40']);   // too few works: not offered
  await chips.filter({ hasText: 'East Asia' }).click();
  await expect(page).toHaveURL(/\/quiz\?region=east_asia$/);
  await expect(page.locator('.quiz-card', { hasText: 'Glossary' }).getByRole('link', { name: 'Mixed' })).toHaveAttribute('href', '/quiz/glossary?mode=mixed');
  await page.locator('.quiz-card', { hasText: 'Whose works?' }).getByRole('link', { name: 'Start' }).click();
  await expect(page.locator('h1')).toContainText('Whose works? · East Asia');
  await expect(page.locator('.quiz-stage')).toContainText('Not enough entries for this quiz yet in East Asia');
  expect(asked.some((u) => u.includes('region=east_asia'))).toBe(true);
  await page.goto('/quiz');
  await expect(page.locator('.quiz-regions .chip.active')).toHaveText('East Asia 344');   // remembered
  // tick boxes (owner 2026-11-04): a second region added, both in the address and the request; "all regions" unticks
  await expect(chips.filter({ hasText: 'Europe' })).toHaveAttribute('aria-pressed', 'false');
  await chips.filter({ hasText: 'Europe' }).click();
  await expect(page).toHaveURL(/\/quiz\?region=europe,east_asia$/);                   // in the regions' own order
  await expect(page.locator('.quiz-regions .chip.active')).toHaveText(['Europe 365', 'East Asia 344']);
  await page.locator('.quiz-card', { hasText: 'Whose works?' }).getByRole('link', { name: 'Start' }).click();
  await expect(page.locator('h1')).toContainText('Whose works? · Europe · East Asia');
  expect(asked.some((u) => decodeURIComponent(u).includes('region=europe,east_asia'))).toBe(true);
  await page.goto('/quiz');
  await chips.filter({ hasText: 'all regions' }).click();
  await expect(page).toHaveURL(/\/quiz$/);
  await expect(chips.filter({ hasText: 'Europe' })).toHaveAttribute('aria-pressed', 'true');   // all ticked
  await expect(page.locator('.quiz-regions .chip.active')).toHaveText('all regions');
  expect(errors).toEqual([]);
});

test('quiz: an artist’s works and a glossary term — picks marked right, missed and wrong; one choice of four', async ({ page }) => {
  const errors = noErrors(page);
  await page.route(/\/v1\/quiz\/artist(\?.*)?$/, (r) => r.fulfill({ json: { data: [{
    artist: { slug: 'claude-monet', public_id: 100010, name: 'Claude Monet', dates: '1840 – 1926' },
    options: [quizWork('a', 'Water Lilies', true), quizWork('b', 'Haystacks', true), quizWork('c', 'Le Cirque', false), quizWork('d', 'Irène', false)],
  }] } }));
  await page.goto('/quiz/artist');
  await expect(page.locator('.quiz-question')).toContainText('Which of these are by Claude Monet (1840 – 1926)?');
  const tiles = page.locator('.quiz-tile');
  await tiles.nth(0).click();
  await tiles.nth(2).click();
  await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(tiles.nth(0)).toHaveClass(/is-right/);
  await expect(tiles.nth(1)).toHaveClass(/is-missed/);
  await expect(tiles.nth(2)).toHaveClass(/is-wrong/);
  await expect(page.locator('.quiz-after')).toContainText('1 of 2 found, 1 picked wrongly.');
  await expect(page.locator('.quiz-caption').first()).toContainText('Water Lilies');

  await page.route(/\/v1\/quiz\/glossary(\?.*)?$/, (r) => r.fulfill({ json: { data: [{ kind: 'term',
    term: { slug: 'katsura-wood', public_id: 100020, name: 'katsura wood', category: 'material', definition: 'The wood of the … tree.' }, answer: 'katsura-wood',
    options: ['hemp', 'katsura wood', 'lacquer', 'satin'].map((name) => ({ slug: name.replace(' ', '-'), public_id: 1, name, category: 'material', definition: '' })) }] } }));
  await page.goto('/quiz/glossary?mode=term');
  await expect(page.locator('main h1')).toContainText('Definition → term');
  await expect(page.locator('.quiz-definition')).toHaveText('The wood of the … tree.');
  await page.getByRole('button', { name: 'lacquer' }).click();
  await expect(page.getByRole('button', { name: 'katsura wood' })).toHaveClass(/is-right/);
  await expect(page.getByRole('button', { name: 'lacquer' })).toHaveClass(/is-wrong/);
  await page.getByRole('button', { name: 'See the result' }).click();
  await expect(page.locator('.quiz-total')).toHaveText('0 of 1 points · 0%');
  expect(errors).toEqual([]);
});

test('quiz: small words don’t count against a title, a hyphen joins (Tōdai-ji); two years off is still right', async ({ page }) => {
  await page.route(/\/v1\/quiz\/image(\?.*)?$/, (r) => r.fulfill({ json: { movements: [], data: [{
    slug: 'todaiji-daibutsu', public_id: 100030, title: 'Tōdai-ji Daibutsu', titles: ['Tōdai-ji Daibutsu', 'Todaiji Daibutsu'],
    created: { label: '30 May 752', from: '0752-05-30', to: '0752-05-30', from_year: 752, to_year: 752 },
    image_url: PNG, credit: 'sailko', license: 'CC BY-SA 3.0', attribution: null, creators: [], movements: [],
  }] } }));
  await page.goto('/quiz/picture');
  await page.fill('[name=title]', 'daibutsu in the todaiji');
  await page.fill('[name=year]', '750');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.locator('.quiz-answers tbody .quiz-ok')).toHaveCount(2);
  await expect(page.locator('.quiz-after')).toContainText('2 of 2 points');
});

test('a Japanese work’s date also in the Japanese calendar (API 185): era and its characters, a European one without', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const date = page.locator('.facts', { hasText: 'Date' }).locator('.era');
  await expect(date).toContainText('Tenpō');
  await expect(date.locator('span[lang="ja"]').first()).toContainText('天保');
  await page.goto('/artworks/the-starry-night');
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('.era')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an artist’s works: each picture whole at its own proportions beside its text; a very wide one on its own line, the text below', async ({ page }) => {
  const svg = (w: number, h: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#89a"/></svg>`)}`;
  await patch(page, /\/v1\/artists\/vincent-van-gogh$/, (b) => {
    b.artworks = [
      { slug: 'the-starry-night', title: 'The Starry Night', created: { label: 'June 1889', from: '1889-06-01', to: '1889-06-30', from_year: 1889, to_year: 1889 }, kind: 'oil painting', image_url: svg(400, 400) },
      { slug: 'sunflowers', title: 'A Very Wide Frieze', created: null, kind: null, image_url: svg(1200, 200) },
      { slug: 'no-picture', title: 'Without a Picture', created: null, kind: null, image_url: null },
    ];
  });
  await page.goto('/artists/vincent-van-gogh');
  const rows = page.locator('.artist-works .work-row');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('.artist-works h2')).toContainText('3');
  await expect(rows.nth(1)).toHaveClass(/wide/);
  await expect(rows.nth(0)).not.toHaveClass(/wide/);
  await expect(rows.nth(2)).toHaveClass(/no-picture/);
  // beside: the text to the right of the square picture; below: under the wide one
  const pic0 = (await rows.nth(0).locator('img').boundingBox())!;
  const text0 = (await rows.nth(0).locator('.work-text').boundingBox())!;
  expect(text0.x).toBeGreaterThan(pic0.x + pic0.width - 1);
  const pic1 = (await rows.nth(1).locator('img').boundingBox())!;
  const text1 = (await rows.nth(1).locator('.work-text').boundingBox())!;
  expect(text1.y).toBeGreaterThanOrEqual(pic1.y + pic1.height - 1);
  expect(pic1.width / pic1.height).toBeGreaterThan(5);   // the whole picture, not cropped
});

test('timeline: a name longer than its column slides on hover until its end shows, and back when the pointer leaves', async ({ page }) => {
  await page.goto('/?all');
  const long = page.locator('.row-label-long').first();
  await expect(long).toBeVisible();
  // the timeline is drawn again as its data arrives: hold on to a label only once the page has loaded (CI 2026-11-03:
  // "element is not attached")
  await page.waitForLoadState('networkidle');
  // the timeline's top in view, then a long name on the screen (scrolling draws the rows near it anew — 2026-12-30)
  await page.locator('.timeline-svg').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80));
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('.row-label-long')].find((e) => { const r = e.getBoundingClientRect(); return r.top > 0 && r.bottom < window.innerHeight; });
    t?.setAttribute('data-test-long', '');
  });
  const onScreen = page.locator('.row-label-long[data-test-long]');
  await expect(onScreen).toHaveCount(1);
  const box = (await onScreen.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await expect.poll(() => onScreen.evaluate((t) => Number(/translateX\((-?[\d.]+)px\)/.exec((t as SVGElement).style.transform)?.[1] ?? 0))).toBeLessThan(-1);
  await page.mouse.move(5, 5);
  await expect.poll(() => onScreen.evaluate((t) => (t as SVGElement).style.transform)).toBe('translateX(0px)');
});

test('explore: "Clear" empties every picker; a link to an entry in the view\'s text opens in a new tab, the view switches stay', async ({ page, context }) => {
  await page.goto('/?all');
  await expect(page.locator('.pickers-clear')).toBeVisible();
  await page.locator('.pickers-clear').click();
  for (const g of ['artist', 'artwork', 'movement', 'polity', 'person', 'institution', 'event']) {
    await expect(page.locator(`details.pick[data-group="${g}"] .pick-count`)).toHaveText('none');
  }
  await expect(page.locator('.pickers-clear')).toBeHidden();
  await expect(page.locator('.pickers-reset')).toBeVisible();     // and back: Show everything
  // a curated view: its text's links to entries open in a new tab, the map stays
  await page.goto('/');
  const link = page.locator('.explore a.entry-link').first();
  await expect(link).toBeVisible();
  const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]);
  await tab.waitForLoadState();
  expect(new URL(tab.url()).pathname).toMatch(/^\/(artworks|artists)\//);
  expect(new URL(page.url()).pathname).toBe('/');
  await tab.close();
});

test('quiz: press and hold a picture to see it large; the click after the hold picks nothing', async ({ page }) => {
  await page.route(/\/v1\/quiz\/regions(\?.*)?$/, (r) => r.fulfill({ json: { data: [] } }));
  await page.route(/\/v1\/quiz\/image(\?.*)?$/, (r) => r.fulfill({ json: { movements: ['Post-Impressionism'], data: [{
    slug: 'the-starry-night', public_id: 100001, title: 'The Starry Night', titles: ['The Starry Night'],
    created: { label: '1889', from: '1889-01-01', to: '1889-12-31', from_year: 1889, to_year: 1889 },
    image_url: PNG, credit: null, license: null, attribution: null, creators: [], movements: [],
  }] } }));
  await page.goto('/quiz/picture');
  await expect(page.locator('.quiz-peek-hint')).toBeVisible();
  const img = page.locator('.quiz-figure img');
  const box = (await img.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('.quiz-peek img')).toBeVisible();
  await page.mouse.move(box.x + box.width / 2 + 150, box.y + box.height / 2 + 120, { steps: 8 });   // moving keeps it open
  await expect(page.locator('.quiz-peek img')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.quiz-peek')).toHaveCount(0);
  // a short click opens nothing
  await img.click();
  await expect(page.locator('.quiz-peek')).toHaveCount(0);
});

// a road with its places (owner 2026-11-05: the Tōkaidō's stations numbered, and on its map): a numbered list in
// "Includes" and a numbered marker per place on the line
test('a road: its places numbered in the list and on the map', async ({ page }) => {
  await page.route(/\/v1\/places\/paris$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    Object.assign(body, {
      route: { type: 'LineString', coordinates: [[139.77, 35.68], [138.5, 35.0], [135.77, 35.0]] },
      children: [
        { slug: 'shinagawa-juku', name: 'Shinagawa-juku', kind: 'settlement', number: 1, location: { type: 'Point', coordinates: [139.74, 35.62] } },
        { slug: 'okitsu-juku', name: 'Okitsu-juku', kind: 'settlement', number: 2, location: { type: 'Point', coordinates: [138.52, 35.05] } },
        { slug: 'otsu-juku', name: 'Ōtsu-juku', kind: 'settlement', number: 3, location: { type: 'Point', coordinates: [135.86, 35.0] } },
      ],
    });
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/places/paris');
  await expect(page.locator('.along-list li')).toHaveText(['Shinagawa-juku', 'Okitsu-juku', 'Ōtsu-juku']);
  await expect(page.locator('.along-list li').nth(1)).toHaveAttribute('value', '2');
  await expect(page.locator('.along-stop')).toHaveText(['1', '2', '3']);
  await page.locator('.along-stop', { hasText: /^2$/ }).click();
  await expect(page.locator('.maplibregl-popup')).toContainText('Okitsu-juku');
});

// an account's own start-map views (227): "Your views" when logged in — save the current selection with a name and a
// description, open it at /?mine=<id> with its text above the map, update it after a change
test('own views on the start page: saved with a description, opened with its text, updated', async ({ page }) => {
  await mockFeatured(page, FEATURED);
  await page.addInitScript(() => localStorage.setItem('arthistory.account', '1'));
  const views: { id: string; name: string; description: string | null; description_html: string | null; query: string; created_at: string; updated_at: string }[] = [];
  const posts: string[] = [];
  await page.route(/^http:\/\/admin\.test\/site\//, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/site/, '');
    const form = new URLSearchParams(req.postData() ?? '');
    const json = (b: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b),
      headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' } });
    if (req.method() === 'POST') posts.push(`${path}:${form.toString()}`);
    if (path === '/me') return json({ username: 'tester', role: 'member', cms: false, public_name: 'Test Me' });
    if (path === '/thumbs') return json({ images: {} });
    if (path === '/friends') return json({ me: { public_name: 'Test Me', friend_code: 'FriendCode12' }, people: [], unread: 0 });
    if (path === '/friends/events') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'retry: 60000\n\n',
      headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' } });
    if (path === '/sets/preview') return json({ html: `<p>${form.get('text') ?? ''}</p>` });
    if (path === '/views' && req.method() === 'GET') return json({ views });
    if (path === '/views') {
      const v = { id: '5', name: form.get('name')!, description: form.get('description'), description_html: `<p><strong>${form.get('description') ?? ''}</strong></p>`, query: form.get('query')!, created_at: '', updated_at: '' };
      views.push(v);
      return json({ view: v }, 201);
    }
    if (path === '/views/5') { Object.assign(views[0], form.get('query') ? { query: form.get('query') } : {}); return json({ view: views[0] }); }
    return json({});
  });
  await page.goto('/?featured=sebastian');
  const mine = page.locator('#my-views');
  await expect(mine).toContainText('Your views');
  await mine.locator('.my-save').click();
  await mine.locator('.my-form input[name=name]').fill('My Sebastian');
  await mine.locator('.md-editor .cm-content').fill('Where it went');
  await mine.locator('.my-form button[type=submit]').click();
  await expect(page).toHaveURL(/\/\?mine=5$/);
  expect(posts.find((p) => p.startsWith('/views:'))).toContain('query=artworks%3Dheiliger-sebastian');
  await expect(page.locator('#featured-intro h2')).toHaveText('My Sebastian');
  await expect(page.locator('#featured-intro strong')).toHaveText('Where it went');
  await expect(mine.locator('.chip.on')).toHaveText('My Sebastian');
  // changed: offered to update the saved view with the new selection
  await page.fill('input[name=from]', '1950');
  await page.fill('input[name=to]', '1960');
  await page.press('input[name=to]', 'Enter');
  await mine.locator('.my-update').click();
  await expect.poll(() => posts.find((p) => p.startsWith('/views/5:')) ?? '').toContain('from%3D1950');
});

// Names of one language together; a romanization after its script — also when the Japanese name is a translation, not
// the original (owner 2026-11-06: "ryōsai kenbo" didn't show at all, and stood apart from 良妻賢母)
test('other names: grouped by language, the romanization next to the name in its script', async ({ page }) => {
  await page.route(/\/v1\/glossary\/good-wife-wise-mother$/, (r) => r.fulfill({ json: {
    type: 'term', slug: 'good-wife-wise-mother', name: 'Good Wife, Wise Mother', category: 'other', definition: 'traditional ideal for womanhood in East Asia',
    alt_names: [], description_html: null, images: [], image_url: null, wikidata_id: 'Q5583058', metadata: {}, updated_at: '', glossary: {}, used_in: [], relationships: [],
    names: [
      { text: 'bonne épouse, sage mère', lang: 'fr', role: 'translation', status: 'common' },
      { text: '良妻賢母', lang: 'ja', role: 'translation', status: 'common', ruby_html: '<ruby>良妻賢母<rt>りょうさいけんぼ</rt></ruby>' },
      { text: '贤妻良母', lang: 'zh', role: 'translation', status: 'common' },
      { text: '현모양처', lang: 'ko', role: 'translation', status: 'common' },
      { text: 'ryōsai kenbo', lang: 'ja', role: 'romanization' },
    ],
  } }));
  await page.goto('/glossary/good-wife-wise-mother');
  const names = page.locator('dt:has-text("Also known as") + dd');
  await expect(names).toContainText('ryōsai kenbo');
  const text = (await names.innerText()).replace(/\s+/g, ' ');
  expect(text.indexOf('ryōsai kenbo')).toBeGreaterThan(text.indexOf('良妻賢母'));
  expect(text.indexOf('ryōsai kenbo')).toBeLessThan(text.indexOf('贤妻良母'));
  await expect(names.locator('.romanization')).toHaveAttribute('lang', 'ja-Latn');
});

// A term in further categories (API 235): counted and listed under each; its page names them
test('glossary: a term also in other categories is counted and listed there, its page says so', async ({ page }) => {
  const item = (slug: string, name: string, category: string, also_in: string[] = []) => ({ slug, name, category, also_in, definition: `${name}.`, image_url: null, names: [], sort_key: name, search_text: '' });
  await page.route(/\/v1\/glossary\?/, (r) => r.fulfill({ json: { data: [item('mappo', 'mappō', 'religion', ['politics']), item('zen', 'Zen', 'religion'), item('bakufu', 'bakufu', 'politics')], total: 3, limit: 500, offset: 0 } }));
  await page.route(/\/v1\/glossary\/mappo$/, (r) => r.fulfill({ json: { type: 'term', slug: 'mappo', name: 'mappō', category: 'religion', also_in: ['politics'], definition: 'The last age of the law.',
    alt_names: [], names: [], description_html: null, images: [], image_url: null, wikidata_id: null, metadata: {}, updated_at: '', glossary: {}, used_in: [], relationships: [] } }));
  await page.goto('/glossary');
  await expect(page.locator('#categories button[data-category="politics"]')).toContainText('2');
  await expect(page.locator('#categories button[data-category="religion"]')).toContainText('2');
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  await page.locator('#categories button[data-category="politics"]').click();
  await expect(page).toHaveURL(/category=politics/);
  await expect(page.locator('main')).toContainText('mappō');
  await expect(page.locator('main')).toContainText('bakufu');
  await expect(page.locator('main')).not.toContainText('Zen.');
  await page.goto('/glossary/mappo');
  await expect(page.locator('dt:has-text("Category") + dd')).toContainText('religion · also in politics');
});

// Filters as tick boxes (owner 2026-11-06): All, None, one or several; every one ticked is All again
test('list filter: tick one or several categories, clear all, select all', async ({ page }) => {
  const item = (slug: string, name: string, category: string) => ({ slug, name, category, also_in: [], definition: `${name}.`, image_url: null, names: [], sort_key: name, search_text: '' });
  await page.route(/\/v1\/glossary\?/, (r) => r.fulfill({ json: { data: [item('zen', 'Zen', 'religion'), item('bakufu', 'bakufu', 'politics'), item('kana', 'kana', 'language')], total: 3, limit: 500, offset: 0 } }));
  await page.goto('/glossary');
  const rows = page.locator('#items .row');
  await expect(rows).toHaveCount(3);
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  await page.locator('#categories button[data-category="religion"]').click();          // from All: religion alone
  await expect(page).toHaveURL(/category=religion$/);
  await expect(rows).toHaveCount(1);
  await page.locator('#categories button[data-category="politics"]').click();          // and politics
  await expect(page).toHaveURL(/category=religion%2Cpolitics$/);
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#categories button[data-category="language"]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#categories button[data-none]').click();                           // clear all
  await expect(rows).toHaveCount(0);
  await expect(page.locator('#items')).toContainText('Nothing ticked');
  await expect(page).toHaveURL(/\/glossary$/);
  for (const c of ['religion', 'politics', 'language']) await page.locator(`#categories button[data-category="${c}"]`).click();
  await expect(rows).toHaveCount(3);                                                     // all ticked = All
  await expect(page.locator('#categories button[data-category=""]')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/glossary?category=politics,language');                               // an address with two
  await expect(rows).toHaveCount(2);
});

// A literary work's text (API 237): original with furigana line by line, romanization, translation and whose
test('a literary work\'s text: the original with furigana, the romanization and an own translation, line by line', async ({ page }) => {
  await page.route(/\/v1\/literary-works\/test-frog$/, (r) => r.fulfill({ json: {
    type: 'literature', slug: 'test-frog', name: 'The Old Pond', alt_names: [], names: [], kind: 'haiku', kind_term: { slug: 'haiku', name: 'haiku' },
    written: { from: '1686-01-01', to: '1686-12-31', label: '1686', from_year: 1686, to_year: 1686 }, part_number: null, description_html: null,
    text_original: '古池や\n蛙飛びこむ\n水の音', text_original_html: '<ruby>古池<rp>(</rp><rt>ふるいけ</rt><rp>)</rp></ruby>や\n蛙飛びこむ\n水の音', text_lang: 'ja',
    text_romanization: 'furuike ya\nkawazu tobikomu\nmizu no oto', text_translation: 'An old pond —\na frog jumps in:\nthe sound of water.', text_translator: 'own',
    authors: [], parts: [], editions: [], illustrations: [], part_of: null, images: [], image_url: null, wikidata_id: null, metadata: {}, updated_at: '', relationships: [] } }));
  await page.goto('/literary-works/test-frog');
  const text = page.locator('.lit-text');
  await expect(text.locator('h2')).toHaveText('Text');
  await expect(text.locator('.lit-text-original')).toHaveAttribute('lang', 'ja');
  await expect(text.locator('.lit-text-original rt')).toHaveText('ふるいけ');
  await expect(text.locator('.lit-text-roman')).toHaveAttribute('lang', 'ja-Latn');
  expect((await text.locator('.lit-text-translation').innerText()).split('\n')).toEqual(['An old pond —', 'a frog jumps in:', 'the sound of water.']);
  await expect(text).toContainText('Own translation');
});

// Reference records (owner 2026-11-10): Wikidata and the authority files' numbers, linked, folded under one line
test('reference records: folded, Wikidata first, each number linked to its record', async ({ page }) => {
  await page.route(/\/v1\/glossary\/test-ref-term$/, (r) => r.fulfill({ json: {
    type: 'term', slug: 'test-ref-term', public_id: 100123, name: 'Test Term', category: 'other', definition: 'a test',
    alt_names: [], description_html: null, images: [], image_url: null, wikidata_id: 'Q42', metadata: {}, updated_at: '', glossary: {}, used_in: [], relationships: [], names: [],
    identifiers: [
      { authority: 'gnd', name: 'GND (Deutsche Nationalbibliothek)', value: '118540416', url: 'https://d-nb.info/gnd/118540416' },
      { authority: 'x', name: 'Without address', value: '123', url: null },
      { authority: 'aat', name: 'Getty AAT', value: '300033618', url: 'https://vocab.getty.edu/aat/300033618', match: 'broader' },
    ],
  } }));
  await page.goto('/glossary/test-ref-term');
  const box = page.locator('details.ref-records');
  await expect(box.locator('summary')).toHaveText('Reference records (4)');
  await expect(box).not.toHaveAttribute('open', '');
  await box.locator('summary').click();
  await expect(box.locator('li').first()).toContainText('Wikidata: Q42');
  await expect(box.locator('a', { hasText: '118540416' })).toHaveAttribute('href', 'https://d-nb.info/gnd/118540416');
  await expect(box.locator('li', { hasText: 'Without address' }).locator('a')).toHaveCount(0);
  // a vocabulary's concept that is not the same (280): said beside the number; exact ones say nothing
  await expect(box.locator('li', { hasText: 'Getty AAT' })).toContainText('(a broader concept)');
  await expect(box.locator('li', { hasText: 'GND' }).locator('.muted')).toHaveCount(0);
  // the entry as Linked Art (2027-01-02): linked below the numbers and in the page head, gone on the next page
  await expect(box.locator('.linked-art a').first()).toHaveAttribute('href', /\/v1\/linked-art\/concept\/100123$/);
  await expect(page.locator('head link#linked-art-link')).toHaveAttribute('type', 'application/ld+json');
  await page.route(/\/v1\/ontology$/, (r) => r.fulfill({ json: { schemes: [], elements: [], counts: {}, unmapped: [], vocabularies: [] } }));
  await page.goto('/ontology');
  await expect(page.locator('#linked-art h2')).toHaveText('Linked Art');
  await expect(page.locator('#linked-art code').first()).toContainText('/v1/linked-art/object/');
  await expect(page.locator('head link#linked-art-link')).toHaveCount(0);
});

test('open cases (API 248): "Being checked" under the title with each public note and its days; none without cases', async ({ page }) => {
  const base = {
    type: 'term', slug: 'test-review-term', name: 'Test Term', category: 'other', definition: 'a test',
    alt_names: [], description_html: null, images: [], image_url: null, wikidata_id: null, metadata: {}, updated_at: '', glossary: {}, used_in: [], relationships: [], names: [],
  };
  await page.route(/\/v1\/glossary\/test-review-term$/, (r) => r.fulfill({ json: { ...base, open_cases: [
    { note: 'Who made the intarsia is being checked.', opened: '2026-11-13', last_update: null },
    { note: null, opened: '2026-10-30', last_update: '2026-11-05' },
  ] } }));
  await page.goto('/glossary/test-review-term');
  const box = page.locator('aside.under-review');
  await expect(box.locator('.under-review-head')).toContainText('Being checked — 2 open questions about this entry');
  await expect(box.locator('li').first()).toContainText('Who made the intarsia is being checked. (since 13 November 2026)');
  await expect(box.locator('li').nth(1)).toContainText('A question about this entry is being checked. (since 30 October 2026, last progress 5 November 2026)');
  await page.route(/\/v1\/glossary\/test-review-plain$/, (r) => r.fulfill({ json: { ...base, slug: 'test-review-plain' } }));
  await page.goto('/glossary/test-review-plain');
  await expect(page.locator('h1')).toHaveText('Test Term');
  await expect(page.locator('aside.under-review')).toHaveCount(0);
});

test('the other web page (API 250): below the buttons at the top, with the note that the holder has no page; "also" beside a holder\'s page', async ({ page }) => {
  let body: Record<string, unknown> = {};
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), ...body } });
  });
  body = { web_url: null, other_web_url: 'https://www.wga.hu/test.html', other_web_name: 'Web Gallery of Art', other_web_note: null, other_web_accessed: '2026-11-13' };
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const p = page.locator('p.other-web');
  await expect(p).toContainText('No online page of the museum or collection holding it could be found. This work at Web Gallery of Art ↗ (link accessed 13 November 2026).');
  await expect(p.locator('a')).toHaveAttribute('href', 'https://www.wga.hu/test.html');
  await expect(page.locator('a.web-link', { hasText: 'Web Gallery' })).toHaveCount(0);   // never the "View at …" button
  await expect(page.locator('p.detail-actions + p.other-web')).toHaveCount(1);              // right below the buttons (2026-12-01)
  body = { web_url: 'https://www.metmuseum.org/art/collection/search/36491', other_web_url: 'https://www.mfa.org/test', other_web_name: null, other_web_note: 'Another impression', other_web_accessed: null };
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(p).toHaveText('Another impression also at mfa.org ↗.');
});

// API 263 (owner 2026-12-02): a web page that is not the holder's own says what it is before the click
test('a web page from a heritage register or a portal: its own wording and a line saying what it is (API 263)', async ({ page }) => {
  let body: Record<string, unknown> = {};
  await page.route(/\/v1\/artworks\/the-great-wave-off-kanagawa$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    await route.fulfill({ response: res, json: { ...json, ...body, images: [], image_url: null } });
  });
  body = { web_url: 'https://kunishitei.bunka.go.jp/heritage/detail/201/6', web_url_accessed: '2026-12-02',
    web_site: { name: 'Agency for Cultural Affairs', kind: 'heritage_register', note: 'Japan’s database of designated cultural properties' } };
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  const panel = page.locator('.web-panel');
  await expect(panel.locator('a.web-link')).toHaveText('View the heritage record ↗');
  await expect(panel.locator('a.web-link')).toHaveAttribute('title', 'Agency for Cultural Affairs — Japan’s database of designated cultural properties');
  await expect(panel.locator('.web-kind')).toContainText('A heritage register’s record — Japan’s database of designated cultural properties (Agency for Cultural Affairs);');
  await expect(panel.locator('.web-kind')).toContainText('has no page of its own for it.');
  body = { web_url: 'https://www.deutsche-digitale-bibliothek.de/item/TEST', web_url_accessed: null,
    web_site: { name: 'Deutsche Digitale Bibliothek', kind: 'portal', note: 'Germany’s national portal for cultural heritage' } };
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(panel.locator('a.web-link')).toHaveText('View at Deutsche Digitale Bibliothek ↗');
  await expect(panel.locator('.web-kind')).toContainText('A portal record — Germany’s national portal for cultural heritage (Deutsche Digitale Bibliothek);');
  body = { web_url: 'https://www.metmuseum.org/art/collection/search/36491', web_site: null };   // the holder's own page: no line
  await page.goto('/artworks/the-great-wave-off-kanagawa');
  await expect(panel.locator('a.web-link')).toHaveText(/^View at .+ ↗$/);
  await expect(page.locator('.web-kind')).toHaveCount(0);
});

test('a source with published reading notes: summary, contents with pages, chapters (API 253)', async ({ page }) => {
  await sampleBibliography(page);
  await page.route(/\/v1\/bibliography\/busch-1993$/, (r) => r.fulfill({ json: { type: 'source', slug: 'busch-1993', siglum: 'Busch 1993', citation: BUSCH.citation, name: 'Busch 1993',
    kind: 'book', subtitle: null, authors: ['Werner Busch'], year: 1993, reading_status: 'read', read_on: null, primary_source: false, names: [], description_html: null,
    wikidata_id: null, metadata: {}, updated_at: '', relationships: [], glossary: {}, bibliography: {}, mentioned_in: [],
    notes: { lang: 'de', released: '2026-11-20', summary_html: '<p>Eine Geschichte des Gefühls im Bild.</p>',
      toc: [{ title: 'Einleitung', page: 7, level: 1 }, { title: 'Friedrich', page: 41, level: 2 }],
      chapters: [{ title: 'Einleitung', pages: 'S. 7–40', summary_html: '<p>Worum es geht.</p>' }] } } }));
  await page.goto('/bibliography/busch-1993');
  const notes = page.locator('section.source-notes');
  await expect(notes).toHaveAttribute('lang', 'de');
  await expect(notes.locator('h2')).toHaveText('Zusammenfassung');
  await expect(notes).toContainText('Eine Geschichte des Gefühls im Bild.');
  await expect(notes.locator('.source-toc li')).toHaveText([/Einleitung\s*7/, /Friedrich\s*41/]);
  await notes.locator('summary', { hasText: 'Kapitel für Kapitel' }).click();
  await expect(notes).toContainText('Worum es geht.');
  await expect(notes).toContainText('geprüft und veröffentlicht am 2026-11-20');
});

test('network arrows show what passes on: teacher → student, though the relationship reads "student of" (2026-11-23)', async ({ page }) => {
  await page.goto('/graph/artists/ferdinand-hodler');
  const line = page.locator('svg.graph path.edge', { has: page.locator('title', { hasText: 'Ferdinand Hodler student of Barthélemy Menn' }) });
  await expect(line).toHaveCount(1);
  await expect(line).toHaveAttribute('marker-end', /arrow-/);
  await expect(line).toHaveAttribute('data-to', 'Ferdinand Hodler');
  await expect(page.locator('.graph-wrap').locator('xpath=preceding-sibling::p[1]')).toContainText('teacher → student');
});

test('network: a work\'s owners as one chain, other works\' transfers left out; a family as a family tree (2026-11-23)', async ({ page }) => {
  const edge = (text: string) => page.locator('svg.graph path.edge', { has: page.locator('title', { hasText: text }) });
  await page.goto('/graph/artworks/the-astronomer');
  // the work → its first owner after a gap, then one owner to the next
  await expect(edge('Léon Gauchez passed to Alphonse James de Rothschild')).toHaveAttribute('data-to', 'Alphonse James de Rothschild');
  await expect(edge('Guy de Rothschild passed to Louvre Museum')).toHaveAttribute('marker-end', /arrow-/);
  await expect(edge('owned by Guy de Rothschild')).toHaveCount(0);   // reached through the chain, no arrow from the work
  await expect(edge('French royal collection')).toHaveCount(0);      // the Louvre's transfers of other works
  // the agent beside the chain, without an arrow
  const agent = edge('held by Théophile Thoré-Bürger');
  await expect(agent).toHaveClass(/beside/);
  await expect(agent).not.toHaveAttribute('marker-end', /.+/);

  await page.goto('/graph/people/ferdinando-ii-de-medici');
  const parent = edge("Ferdinando II de' Medici child of Cosimo II de' Medici");
  await expect(parent).toHaveClass(/family-parent/);
  await expect(parent).not.toHaveAttribute('marker-end', /.+/);
  await expect(parent).toHaveAttribute('d', /V.*H.*V/);   // down, across, down
  await expect(edge('married to Vittoria della Rovere')).toHaveClass(/family-spouse/);
  // brothers with their father in the network hang from his bar; no line of their own
  await expect(edge("Ferdinando II de' Medici sibling of Leopoldo de' Medici")).toHaveCount(0);
  await expect(edge("Ferdinando II de' Medici sibling of Gian Carlo de' Medici")).toHaveCount(0);   // all three are Cosimo II's sons (Wikidata, 2026-11-23)
  // the parent stands above the child once the layout has settled
  const y = async (name: string) => (await page.locator('svg.graph .node', { hasText: name }).first().boundingBox())!.y;
  await expect.poll(async () => (await y("Ferdinando II de' Medici")) - (await y("Cosimo II de' Medici")), { timeout: 15000 }).toBeGreaterThan(60);
});

test('network: a family tie decides the line beside other links (2026-11-24)', async ({ page }) => {
  const edge = (text: string) => page.locator('svg.graph path.edge', { has: page.locator('title', { hasText: text }) });
  await page.goto('/graph/artists/vincent-van-gogh');
  // Theo was Vincent's brother and his patron: drawn as brothers, in the family colour, not dashed like "not certain"
  const theo = edge('Vincent van Gogh sibling of Theo van Gogh');
  await expect(theo).toHaveClass(/cat-family/);
  await expect(theo).toHaveClass(/family-sibling/);
  await expect(theo).not.toHaveClass(/uncertain/);
  await expect(edge('Vincent van Gogh relative of Vincent Willem van Gogh')).toHaveClass(/family-relative/);
});

test('network, Arrange (2026-11-24): an entry drags its branch along, a later one moves alone; hide, fold, kept in the browser', async ({ page }) => {
  await page.goto('/graph/artists/vincent-van-gogh?view=arrange');
  const node = (id: string) => page.locator(`svg.graph .node[data-id="${id}"]`);
  const at = async (id: string) => {
    const m = /translate\(([-\d.e]+),([-\d.e]+)\)/.exec((await node(id).getAttribute('transform'))!)!;
    return { x: Number(m[1]), y: Number(m[2]) };
  };
  const theo = 'person/theo-van-gogh', jo = 'person/johanna-van-gogh-bonger';
  await expect(node(theo)).toBeVisible();
  await page.locator('svg.graph').scrollIntoViewIfNeeded();
  const drag = async (id: string, dx: number, dy: number) => {
    const b = (await node(id).locator('circle').boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx / 2, b.y + b.height / 2 + dy / 2, { steps: 4 });
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 4 });
    await page.mouse.up();
  };
  // Theo, reached from Vincent, takes Johanna (reached through Theo) with him
  const [t0, j0] = [await at(theo), await at(jo)];
  await drag(theo, 60, 40);
  const [t1, j1] = [await at(theo), await at(jo)];
  expect(t1.x - t0.x).toBeGreaterThan(10);
  expect(j1.x - j0.x).toBeCloseTo(t1.x - t0.x, 3);
  expect(j1.y - j0.y).toBeCloseTo(t1.y - t0.y, 3);
  // Johanna moves alone: Theo stays
  await drag(jo, -50, 30);
  expect(await at(theo)).toEqual(t1);
  const j2 = await at(jo);
  expect(j2.x).toBeLessThan(j1.x - 10);
  // right-click: hide her; the side panel lists her to bring her back
  await node(jo).locator('circle').click({ button: 'right' });
  await page.locator('.arrange-menu button', { hasText: 'Hide this entry' }).click();
  await expect(node(jo)).toHaveClass(/gone/);
  await page.locator('.arrange-hidden button', { hasText: 'Show' }).first().click();
  await expect(node(jo)).not.toHaveClass(/gone/);
  // fold away Theo's branch: Johanna goes, Theo carries a "+N"
  await node(theo).locator('circle').click({ button: 'right' });
  await page.locator('.arrange-menu button', { hasText: 'Fold away its branch' }).click();
  await expect(node(jo)).toHaveClass(/gone/);
  await expect(node(theo).locator('text.fold-badge')).toHaveText(/^\+\d+$/);
  // kept in this browser: after a reload still folded, Theo where he was put
  await page.reload();
  await expect(node(jo)).toHaveClass(/gone/);
  expect(await at(theo)).toEqual({ x: Math.round(t1.x), y: Math.round(t1.y) });
  await page.locator('.graph-info [data-reset]').click();
  await expect(node(jo)).not.toHaveClass(/gone/);
});

test('network, Arrange: shared as a link (API 259) — opened as it was, kept off this browser\'s own arrangement until changed', async ({ page }) => {
  // the API's /v1/arrangements stood in for (it may not be deployed where the tests read from)
  let stored: { root: string; state: { pos: Record<string, [number, number]>; hidden: string[]; folded: string[] } } | null = null;
  await page.route(/\/v1\/arrangements(\/[^/?]+)?$/, async (route) => {
    if (route.request().method() === 'POST') {
      stored = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ id: 'abcd1234', root: stored!.root }) });
    }
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ id: 'abcd1234', ...stored }) });
  });
  await page.goto('/graph/artists/vincent-van-gogh?view=arrange');
  const node = (id: string) => page.locator(`svg.graph .node[data-id="${id}"]`);
  const at = async (id: string) => {
    const m = /translate\(([-\d.e]+),([-\d.e]+)\)/.exec((await node(id).getAttribute('transform'))!)!;
    return { x: Math.round(Number(m[1])), y: Math.round(Number(m[2])) };
  };
  const theo = 'person/theo-van-gogh';
  await expect(node(theo)).toBeVisible();
  await page.locator('svg.graph').scrollIntoViewIfNeeded();
  const b = (await node(theo).locator('circle').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 80, b.y + b.height / 2 + 50, { steps: 6 });
  await page.mouse.up();
  const moved = await at(theo);
  await page.locator('.graph-info [data-share]').click();
  await expect(page.locator('.arrange-share input')).toHaveValue(/[?&]arr=abcd1234$/);
  expect(stored!.root).toBe('artist/vincent-van-gogh');
  expect(stored!.state.pos[theo]).toEqual([moved.x, moved.y]);
  // this browser's own arrangement started over; the link still shows the shared one
  await page.locator('.graph-info [data-reset]').click();
  const fresh = await at(theo);
  expect(fresh).not.toEqual(moved);
  await page.goto('/graph/artists/vincent-van-gogh?view=arrange&arr=abcd1234');
  await expect(node(theo)).toBeVisible();
  expect(await at(theo)).toEqual(moved);
  await expect(page.locator('.graph-info .arrange-shared')).toContainText('shared by a link');
  // only looked at, not changed: the own arrangement is still the fresh one
  await page.locator('.graph-info a', { hasText: 'Show your own arrangement' }).click();
  await expect(page).not.toHaveURL(/arr=/);
  await expect(node(theo)).toBeVisible();
  expect(await at(theo)).toEqual(fresh);
});

test('network: every name shown in a small network (2026-11-23)', async ({ page }) => {
  await page.goto('/graph/events/tani-buncho-manpachiro-gathering-1792');
  await expect(page.locator('svg.graph .node').first()).toBeVisible();
  await expect(page.locator('svg.graph .node.quiet')).toHaveCount(0);
});

test('network: full screen, pages in a new tab, the whole family whatever the steps (2026-11-23)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });   // the layout finished at once: nodes hold still for clicks
  // Erich Lederer, one step: his father August is two family steps away (Erich → Serena → August), shown all the same
  await page.goto('/graph/people/erich-lederer?depth=1');
  await expect(page.locator('svg.graph .node', { hasText: 'August Lederer' })).toHaveCount(1);
  // a selected entry's page opens in a new tab; centring stays here
  await page.locator('svg.graph .node', { hasText: 'Serena Lederer' }).locator('circle').click();
  await expect(page.locator('.graph-info a', { hasText: 'Open page' })).toHaveAttribute('target', '_blank');
  await expect(page.locator('.graph-info a', { hasText: 'Center the network here' })).not.toHaveAttribute('target', /.+/);
  // full screen and back
  const full = page.locator('button[data-zoom="full"]');
  await full.click();
  await expect(full).toHaveAttribute('aria-pressed', 'true');
  const box = (await page.locator('svg.graph').boundingBox())!;
  expect(box.height).toBeGreaterThan(page.viewportSize()!.height * 0.6);
  await full.click();
  await expect(full).toHaveAttribute('aria-pressed', 'false');
});

test('network views (2026-11-23): rings, outline, timeline and matrix beside the free layout — each with the side panel', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/graph/artists/vincent-van-gogh');
  await expect(page.locator('.graph-views button[data-view="free"]')).toHaveAttribute('aria-pressed', 'true');
  for (const [view, label] of [['rings', 'Rings'], ['outline', 'Outline'], ['timeline', 'Timeline'], ['matrix', 'Matrix']] as const) {
    await page.locator('.graph-views button', { hasText: label }).click();
    await expect(page).toHaveURL(new RegExp(`view=${view}`));
    await expect(page.locator(`svg.graph.view-${view} .node`).first()).toBeVisible();
    await expect(page.locator(`svg.graph.view-${view} .edge`).first()).toBeAttached();
    // a name opens the side panel; its page in a new tab
    // (dispatched: the entry may lie outside the visible part of the drawing, a drag away)
    await page.locator(`svg.graph .node:not(.root)`, { hasText: 'Paul Gauguin' }).first().dispatchEvent('click');
    await expect(page.locator('.graph-info h2')).toHaveText('Paul Gauguin');
    await expect(page.locator('.graph-info a', { hasText: 'Open page' })).toHaveAttribute('target', '_blank');
  }
  // the outline: one heading per kind of link around the centre
  await page.goto('/graph/artists/vincent-van-gogh?view=outline');
  await expect(page.locator('.outline-head', { hasText: 'Influence' })).toBeVisible();
  // the timeline: lanes by kind and an axis in years
  await page.goto('/graph/artists/vincent-van-gogh?view=timeline');
  await expect(page.locator('.lane-label', { hasText: 'Artists' })).toBeVisible();
  await expect(page.locator('.timeline-axis text', { hasText: '1900' })).toBeAttached();
  // steps and kinds of link keep the view
  await page.locator('.seg button[data-depth="1"]').click();
  await expect(page).toHaveURL(/view=timeline/);
});

test('family tree: a child born outside marriage — one tag for both parents, inside the box', async ({ page }) => {
  await page.goto('/people/hector-hodler');
  const box = page.locator('#family-tree .family-root');
  await expect(box).toContainText('Hector Hodler');
  await expect(box.locator('.tag')).toHaveCount(1);
  await expect(box.locator('.tag')).toHaveText('born outside marriage');
  const b = (await box.boundingBox())!; const t = (await box.locator('.tag').boundingBox())!;
  expect(t.y + t.height).toBeLessThanOrEqual(b.y + b.height + 0.5);   // not cut off below the box
  expect(t.x + t.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
});

test('family tree: generations around Ferdinando II de\' Medici, opened further; a gap where no parents are recorded', async ({ page }) => {
  const errors = noErrors(page);
  await page.goto('/people/ferdinando-ii-de-medici');
  const tree = page.locator('#family-tree');
  await expect(tree.locator('h2')).toHaveText('Family tree');
  await expect(tree.locator('.family-root')).toContainText('Ferdinando II');
  await expect(tree.locator('.family-box a', { hasText: 'Cosimo II' }).first()).toBeVisible();   // his father, a row above
  expect(await tree.locator('.family-box').count()).toBeGreaterThan(4);
  // a generation more: the API is asked for it and the tree is drawn again
  const up = tree.locator('button[data-more="up"]');
  if (await up.isEnabled()) {
    await Promise.all([page.waitForResponse(/\/v1\/family\/people\/ferdinando-ii-de-medici\?.*up=3/), up.click()]);
    await expect(tree.locator('button[data-more="reset"]')).toBeVisible();
  }
  // Vincent van Gogh: no parents recorded on the site (yet) — the tree says so above him
  await page.goto('/artists/vincent-van-gogh');
  await expect(page.locator('#family-tree .family-gap').first()).toContainText('parents not recorded');
  expect(errors).toEqual([]);
});

test('artists filtered by relationships: born in or of Swiss nationality, not worked in Italy (API 264)', async ({ page }) => {
  const asked: string[] = [];
  await page.route(/\/v1\/relations\/artists\/options(\?.*)?$/, (r) => {
    const rel = new URL(r.request().url()).searchParams.get('rel');
    if (!rel) {
      return r.fulfill({ json: { data: [
        { rel: 'worked_in', inverse: false, label: 'worked in', category: 'presence', targets: ['places'], n: 600 },
        { rel: 'born_in', inverse: false, label: 'born in', category: 'presence', targets: ['places'], n: 400 },
        { rel: 'nationality', inverse: false, label: 'nationality', category: 'membership', targets: ['polities'], n: 700 },
        { rel: 'student_of', inverse: true, label: 'teacher of', category: 'education', targets: ['artists'], n: 90 },
      ] } });
    }
    const places = [{ type: 'place', plural: 'places', slug: 'switzerland', public_id: 1, name: 'Switzerland', kind: 'country', n: 69 },
      { type: 'place', plural: 'places', slug: 'italy', public_id: 2, name: 'Italy', kind: 'country', n: 110 }];
    const polities = [{ type: 'polity', plural: 'polities', slug: 'switzerland', public_id: 3, name: 'Switzerland', kind: null, n: 127 }];
    return r.fulfill({ json: { rel, inverse: false, label: rel, data: rel === 'nationality' ? polities : places } });
  });
  await page.route(/\/v1\/relations\/artists\?/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    asked.push(`${q.get('has') ?? ''}|${q.get('not') ?? ''}|${q.get('match') ?? 'all'}`);
    const cond = (s: string, not: boolean, n: number) => {
      const [rel, target] = s.split(':');
      const [plural, slug] = target.split('/');
      return { rel, inverse: false, not, label: rel.replace('_', ' '), n,
        target: { type: plural === 'places' ? 'place' : 'polity', plural, slug, public_id: 1, name: slug === 'switzerland' ? 'Switzerland' : 'Italy' } };
    };
    const has = (q.get('has') ?? '').split(',').filter(Boolean);
    const not = (q.get('not') ?? '').split(',').filter(Boolean);
    const data = not.length ? ['cuno-amiet', 'paul-klee'] : q.get('match') === 'any' ? ['cuno-amiet', 'ferdinand-hodler', 'paul-klee'] : has.length > 1 ? ['ferdinand-hodler'] : ['ferdinand-hodler', 'paul-klee'];
    return r.fulfill({ json: { data, total: data.length, match: q.get('match') ?? 'all',
      conditions: [...has.map((s) => cond(s, false, 69)), ...not.map((s) => cond(s, true, 110))] } });
  });
  await page.goto('/artists');
  await expect(page.locator('#count')).toContainText(/\d+ entries/);
  await page.locator('.filters-button').click();   // the filters' panel (2026-12-28)
  await page.getByRole('button', { name: '+ Filter by relationship' }).click();
  await page.locator('.rel-rel').selectOption('born_in');
  await page.locator('.rel-target').fill('switz');
  await page.locator('.rel-suggest button', { hasText: 'Switzerland' }).click();
  await expect(page.locator('.rel-chip')).toHaveCount(1);
  await expect(page.locator('.rel-chip')).toContainText('born in');
  await expect(page.locator('.rel-chip a')).toHaveText('Switzerland');
  await expect(page.locator('#count')).toHaveText(/^2 of \d+ entries · with these relationships$/);
  await expect(page).toHaveURL(/\/artists\?has=born_in%3Aplaces%2Fswitzerland$/);
  // a second condition: all of them by default, any of them on a click
  await page.getByRole('button', { name: '+ Filter by relationship' }).click();
  await page.locator('.rel-rel').selectOption('nationality');
  await page.locator('.rel-target').fill('swi');
  await page.locator('.rel-target').press('Enter');
  await expect(page.locator('.rel-chip')).toHaveCount(2);
  await expect(page.locator('#count')).toHaveText(/^1 of \d+ entries/);
  await page.locator('.rel-match button[data-match="any"]').click();
  await expect(page.locator('#count')).toHaveText(/^3 of \d+ entries/);
  await expect(page).toHaveURL(/match=any/);
  // and an exclusion: has not worked in Italy
  await page.getByRole('button', { name: '+ Filter by relationship' }).click();
  await page.locator('.rel-mode').selectOption('not');
  await page.locator('.rel-rel').selectOption('worked_in');
  await page.locator('.rel-target').fill('ital');
  await page.locator('.rel-suggest button', { hasText: 'Italy' }).click();
  await expect(page.locator('.rel-chip.rel-not')).toContainText('not');
  await expect(page.locator('#count')).toHaveText(/^2 of \d+ entries · with these relationships$/);
  await expect(page.locator('#items')).toContainText('Cuno Amiet');
  await expect(page.locator('#items')).not.toContainText('Ferdinand Hodler');
  expect(asked.at(-1)).toBe('born_in:places/switzerland,nationality:polities/switzerland|worked_in:places/italy|any');
  // the address brings it all back; a text search works within it
  await page.reload();
  await expect(page.locator('.rel-chip')).toHaveCount(3);
  await expect(page.locator('#count')).toHaveText(/^2 of \d+ entries · with these relationships$/);
  await page.locator('.filter').fill('klee');
  await expect(page.locator('#count')).toContainText('1 of 2 match');
  // removing every condition: the whole list again — in the filters' panel, its chip above the list says so too
  await expect(page.locator('.active-chip')).toContainText('3 relationships (any)');
  await page.locator('.filters-button').click();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.locator('.rel-chip')).toHaveCount(0);
  await expect(page).not.toHaveURL(/has=/);
});
