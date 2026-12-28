// The entry page edits its fields in place (2026-12-28): each section read as published with an Edit; Edit (or a click
// on a value) opens the section's inputs right there, Done / Esc close it again; the shared working copy is opened only
// then; the Publish bar shows once something waits for Publish.
const { test, expect, sql, settled } = require('./helpers');

const slug = 'test-inplace-work';
const page = `/artworks/${slug}`;
const fresh = async () => {
  sql(`DELETE FROM live_docs WHERE entity_type = 'artwork' AND entity_id = (SELECT id FROM artworks WHERE slug = '${slug}');
       DELETE FROM artworks WHERE slug = '${slug}';
       INSERT INTO artworks (slug, title, kind, medium) VALUES ('${slug}', 'Test Inplace Work', 'painting', 'Oil on canvas')`);
  await settled();
};
const copies = () => sql(`SELECT count(*) FROM live_docs WHERE entity_type = 'artwork' AND entity_id = (SELECT id FROM artworks WHERE slug = '${slug}')`);

test('a section opens in place, Done shows what waits, Publish publishes it', async ({ userA }) => {
  await fresh();
  await userA.goto(page);
  const card = userA.locator('.ip-card[data-sec="names"]');
  await expect(card).toContainText('Test Inplace Work');
  await expect(userA.locator('#sec-names')).toBeHidden();
  await expect(userA.locator('.ip .form-submit')).toBeHidden();       // nothing to publish yet
  expect(copies()).toBe('0');                                          // looking opens no working copy
  await expect(userA.locator('.form-relevance .relevance-toggle')).toBeHidden();   // acts on open sections only

  await card.locator('.ip-edit').click();
  await expect(card).toBeHidden();
  await expect(userA.locator('.form-relevance .relevance-toggle')).toBeVisible();
  await expect(userA.locator('#sec-names')).toBeVisible();
  await expect(userA.locator('form.inplace')).toHaveAttribute('data-collab', /^artwork:/);
  await expect(userA.locator('#f-title')).toBeFocused();
  await userA.fill('#f-title', 'Test Inplace Work Renamed');
  await userA.locator('#sec-names .ip-done').click();
  await expect(userA.locator('#sec-names')).toBeHidden();
  await expect(card).toBeVisible();
  await expect(card.locator('.ip-waiting')).toContainText('Waiting for Publish: Title');
  await expect(card.locator('.ip-waiting-tag')).toBeVisible();
  await expect(userA.locator('.ip .form-submit button')).toBeInViewport();
  expect(copies()).toBe('1');

  await Promise.all([userA.waitForNavigation(), userA.locator('.ip .form-submit button').click()]);
  await expect(userA.locator('.ip-card[data-sec="names"]')).toContainText('Test Inplace Work Renamed');
  expect(sql(`SELECT title FROM artworks WHERE slug = '${slug}'`)).toBe('Test Inplace Work Renamed');
  await expect(userA.locator('.ip .form-submit')).toBeHidden();
});

test('a click on a value opens its field; Esc closes; others see "editing" only once a section is open', async ({ userA, userB }) => {
  await fresh();
  await userA.goto(page);
  await userB.goto(page);
  await expect(userB.locator('.presence-bar')).toHaveText(/tester viewing/);

  await userA.locator('.ip-card[data-sec="object"] dd', { hasText: 'Oil on canvas' }).click();
  await expect(userA.locator('#sec-object')).toBeVisible();
  await expect(userA.locator('#f-medium')).toBeFocused();
  await expect(userB.locator('.presence-bar')).toHaveText(/tester editing/);

  await userA.keyboard.press('Escape');
  await expect(userA.locator('#sec-object')).toBeHidden();
  await expect(userA.locator('.ip-card[data-sec="object"] .ip-edit')).toBeFocused();
});

test('"Edit all fields" still opens the whole form', async ({ userA }) => {
  await fresh();
  await userA.goto(page);
  await Promise.all([userA.waitForNavigation(), userA.locator('a.edit-all').click()]);
  expect(new URL(userA.url()).pathname).toBe(`${page}/edit`);
  await expect(userA.locator('#f-title')).toBeVisible();
  await expect(userA.locator('.entry-tabs a[data-tab="fields"]')).toHaveAttribute('aria-current', /.+/);
});
