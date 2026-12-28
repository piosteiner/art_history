// The side menu (html.js sideMenu, 2026-12-28): Your work + Inbox, then collection, context, reference, the data's
// tools; the public site's texts and the admin pages folded; the current page marked; folded to a rail and back;
// on a phone behind ☰.
const { test, expect } = require('./helpers');

test('side menu: the groups in order, the site\'s pages and settings folded, the current page marked', async ({ userA }) => {
  await userA.goto('/artworks');
  const groups = await userA.locator('.side nav .nav-group').evaluateAll((gs) => gs.map((g) => [...g.querySelectorAll('a')].map((a) => a.firstChild.textContent.trim())));
  expect(groups).toEqual([
    ['Your work', 'Inbox'],
    ['Artworks', 'Artists', 'People', 'Institutions'],
    ['Events', 'Movements', 'Places', 'Polities'],
    ['Literature', 'Glossary', 'Bibliography'],
    ['Quality', 'Open cases', 'History'],
    ['Pages', 'Changelog', 'Roadmap', 'Start views', 'Search words', 'Feedback'],
    ['Accounts', 'Emotes'],
  ]);
  await expect(userA.locator('.side a[aria-current="page"]')).toHaveText('Artworks');
  await expect(userA.locator('.side details.nav-group[open]')).toHaveCount(0);       // folded while elsewhere

  await userA.goto('/artworks/sunflowers-national-gallery');                          // an entry: its kind stays marked
  await expect(userA.locator('.side a[aria-current="page"]')).toHaveText('Artworks');
  await userA.goto('/roadmap');                                                       // a folded group opens around its page
  await expect(userA.locator('.side details.nav-group[open] a[aria-current="page"]')).toHaveText('Roadmap');
});

test('side menu: folded to a rail and back, remembered; on a phone it opens behind ☰', async ({ userA }) => {
  await userA.goto('/');
  await userA.click('.side [data-side-fold]');
  await expect(userA.locator('html')).toHaveAttribute('data-side', 'folded');
  await expect(userA.locator('.side')).toBeHidden();
  await userA.reload();
  await expect(userA.locator('html')).toHaveAttribute('data-side', 'folded');         // set before the page is drawn
  await userA.click('.side-rail [data-side-fold]');
  await expect(userA.locator('.side')).toBeVisible();

  await userA.setViewportSize({ width: 390, height: 800 });
  await expect(userA.locator('.side')).not.toBeInViewport();
  await userA.click('.phone-top [data-side-open]');
  await expect(userA.locator('.side')).toBeInViewport();
  await userA.keyboard.press('Escape');
  await expect(userA.locator('.side')).not.toBeInViewport();
});
