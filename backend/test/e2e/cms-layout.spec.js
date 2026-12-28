// The CMS layout of 2026-12-28: "Your work" as the start page, one Inbox, the entry header with tabs and a More menu,
// the form's section list and Publish bar, numbers added on the entry page, the Quality page's check list and
// "OK…" box, the Ctrl+K jump box, keys on lists (editor/rownav.js, palette.js, formnav.js; entry-head.js, routes/inbox.js).
const { test, expect, sql, settled, adminChange } = require('./helpers');

const WORK = 'test-layout-wrong-date';
// a contradiction of our own: Van Gogh died in 1890
const addWrong = () => adminChange(`INSERT INTO artworks (slug, title, creator_id, created, created_label)
  VALUES ('${WORK}', 'Test Layout Wrong Date', entity_id('artist', 'vincent-van-gogh'), year_range(1700), '1700')`);
test.afterEach(() => sql(`DELETE FROM artworks WHERE slug = '${WORK}'; DELETE FROM quality_acks WHERE note = 'test: layout'`));

test('Your work: what is in progress, the next thing in the inbox, recent changes', async ({ userA }) => {
  addWrong();
  await settled();
  await userA.goto('/');
  await expect(userA.locator('h1')).toHaveText('Your work');
  await expect(userA.locator('.work-continue h2')).toContainText('Continue where you left off');
  await expect(userA.locator('.work-next')).toContainText('Next in your inbox');
  await expect(userA.locator('.side a[href="/inbox"] .nav-count')).not.toHaveText('0');
  await expect(userA.locator('.recent-line').first()).toBeVisible();
  await userA.click('.chips a:has-text("Mine")');
  await expect(userA).toHaveURL(/\?changes=mine/);
});

test('Inbox: errors listed, J/K move, the detail beside, S skips for today and the skipped come back', async ({ userA }) => {
  addWrong();
  await settled();
  await userA.goto('/inbox?kind=errors');
  await expect(userA.locator('.inbox-kinds a[aria-current]')).toContainText('Quality errors');
  const row = userA.locator('.inbox-row', { hasText: 'Test Layout Wrong Date' });
  await expect(row).toBeVisible();
  await row.locator('.inbox-what').click();                       // a click on a row shows it beside
  await expect(row).toHaveClass(/nav-active/);
  await expect(userA.locator('.inbox-pane')).not.toBeEmpty();
  await userA.keyboard.press('s');
  await expect(row).toBeHidden();
  await expect(userA.locator('.inbox-skipped')).toContainText('1 skipped for today');
  await userA.reload();
  await expect(row).toBeHidden();                                 // remembered for the day
  await userA.click('.inbox-skipped button');
  await expect(row).toBeVisible();
  await userA.locator('.inbox-row').first().click({ position: { x: 4, y: 4 } });
  await userA.keyboard.press('j');
  await expect(userA.locator('.inbox-row.nav-active')).toHaveCount(1);
});

test('Quality: the check list beside, "OK…" asks why in a small box; O opens it from the keyboard', async ({ userA }) => {
  addWrong();
  await settled();
  await userA.goto('/quality?severity=error');
  const check = userA.locator('.qa-checks a', { hasText: 'Artwork dated outside its creator' });
  await Promise.all([userA.waitForURL(/check=artwork_outside_creator_life/), check.click()]);
  await expect(userA.locator('.qa-checks a[aria-current]')).toContainText('Artwork dated outside its creator');
  const row = userA.locator('tr[data-nav-row]', { hasText: 'Test Layout Wrong Date' });
  await expect(row.locator('.qa-ok-box')).toBeHidden();
  // the keys: J to the row, O opens the box with the cursor in "Why it is right"
  await userA.locator('h1').click();
  for (let i = 0; i < 30; i += 1) {
    if (await row.evaluate((r) => r.classList.contains('nav-active'))) break;
    await userA.keyboard.press('j');
  }
  await userA.keyboard.press('o');
  await expect(row.locator('input[name=note]')).toBeFocused();
  await userA.keyboard.type('test: layout');
  await Promise.all([userA.waitForNavigation(), row.locator('button', { hasText: 'Mark as OK' }).click()]);
  expect(sql("SELECT count(*) FROM quality_acks WHERE note = 'test: layout'")).toBe('1');
  await expect(userA.locator('tr', { hasText: 'Test Layout Wrong Date' })).toHaveCount(0);
});

test('entry header: tabs, More menu; the form\'s section list, the slug under Advanced, the Publish bar on screen', async ({ userA }) => {
  await userA.goto('/artworks/sunflowers-national-gallery');
  await expect(userA.locator('.entry-tabs a[data-tab="overview"]')).toHaveAttribute('aria-current', /.+/);
  await expect(userA.locator('.entry-tabs a[data-tab="fields"]')).toHaveCount(0);   // fields are edited on the page (2026-12-28)
  await expect(userA.locator('.entry-title a.edit-all')).toHaveAttribute('href', /\/artworks\/sunflowers-national-gallery\/edit/);
  await expect(userA.locator('.more-box')).toBeHidden();
  await userA.click('.more-menu > summary');
  await expect(userA.locator('.more-box a')).toContainText(['History', 'Merge…', 'Delete…']);

  await userA.click('.entry-title a.button:has-text("Edit")');
  await expect(userA.locator('.entry-tabs a[data-tab="fields"]')).toHaveAttribute('aria-current', /.+/);
  await expect(userA.locator('details.form-advanced #f-slug')).toBeHidden();        // the address: rarely changed
  expect(await userA.locator('.form-nav a[data-state]').count()).toBeGreaterThan(3);
  await expect(userA.locator('.form-submit button')).toBeInViewport();             // sticky at the bottom
  await expect(userA.locator('.form-submit .form-keys')).toHaveText(/Ctrl S publishes/);
  await expect(userA.locator('.saved-at-once .saved-badge').first()).toContainText('saved at once');
});

test('further numbers: added and removed on the entry page itself', async ({ userA }) => {
  await userA.goto('/artworks/sunflowers-national-gallery');
  await userA.click('#numbers .add-inline > summary');
  await userA.fill('#nv-number', 'T-4711');
  await userA.fill('#nv-label', 'test number');
  await Promise.all([userA.waitForURL(/done=num-added/), userA.click('#numbers .add-inline button:has-text("Add")')]);
  const row = userA.locator('#numbers tr', { hasText: 'T-4711' });
  await expect(row).toContainText('test number');
  await Promise.all([userA.waitForURL(/done=num-deleted/), row.locator('button:has-text("remove")').click()]);
  await expect(userA.locator('#numbers tr', { hasText: 'T-4711' })).toHaveCount(0);
});

test('Ctrl+K: jump to an entry; on an entry its actions first', async ({ userA }) => {
  await userA.goto('/');
  await userA.keyboard.press('Control+k');
  const box = userA.locator('dialog.palette');
  await expect(box).toBeVisible();
  await box.locator('input').fill('sunflo');
  await expect(box.locator('[role=option]', { hasText: 'Sunflowers' }).first()).toBeVisible();
  await Promise.all([userA.waitForURL(/\/artworks\/sunflowers/), userA.keyboard.press('Enter')]);
  await userA.keyboard.press('Control+k');
  await expect(box).toContainText('This entry');
  await box.locator('input').fill('history');
  await Promise.all([userA.waitForURL(/\/history/), userA.keyboard.press('Enter')]);
  await userA.goto('/');
  await userA.keyboard.press('Control+k');
  await box.locator('input').fill('roadmap');
  await Promise.all([userA.waitForURL(/\/roadmap$/), userA.keyboard.press('Enter')]);
});
