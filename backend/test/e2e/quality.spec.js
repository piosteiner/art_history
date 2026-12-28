// Data quality: contradictions are found (view quality_issues_live), shown on /quality and on the entry, and can be
// marked as OK (remembered, hidden, shown again on request, undoable).
const { test, expect, adminChange, sql, settled } = require('./helpers');

test('a contradiction appears on /quality and on the entry; "Mark as OK" hides it until undone', async ({ userA }) => {
  adminChange("UPDATE artworks SET created = year_range(1895), created_label = '1895' WHERE slug = 'sunflowers-national-gallery'");
  await settled();   // the finding comes from the derived-data worker (125) — busy when the whole suite runs
  await userA.goto('/quality?severity=error');
  const group = userA.locator('.qa-group', { hasText: 'Artwork dated outside its creator' });
  await expect(group).toContainText('created 1895, but Vincent van Gogh died 29 July 1890');
  await expect(userA.locator('.card.qa-error b')).not.toHaveText('0');
  // the page brought the stored result (058) up to date before showing it: the finding is in the table
  expect(sql("SELECT quality_fresh()")).toBe('t');
  expect(sql("SELECT count(*) FROM quality_issues WHERE check_id = 'artwork_outside_creator_life' AND detail LIKE 'created 1895%'")).toBe('1');

  await userA.goto('/artworks/sunflowers-national-gallery');
  const box = userA.locator('.qa-box');
  await expect(box).toHaveClass(/has-error/);
  await expect(box).toContainText('created 1895');
  await box.locator('.qa-ok > summary').first().click();          // "OK…" opens a small box asking why
  await box.locator('input[name=note]').first().fill('test: deliberate');
  await Promise.all([userA.waitForNavigation(), box.locator('button', { hasText: 'Mark as OK' }).first().click()]);
  await expect(userA).toHaveURL(/\/artworks\/sunflowers-national-gallery$/);  // back where it was clicked
  await expect(userA.locator('.qa-box')).not.toContainText('created 1895');

  await userA.goto('/quality?severity=error&acked=1');
  const row = userA.locator('tr', { hasText: 'created 1895' });
  await expect(row).toContainText('OK’d by tester');
  await expect(row).toContainText('test: deliberate');
  await Promise.all([userA.waitForNavigation(), row.locator('button', { hasText: 'undo' }).click()]);
  await userA.goto('/quality?severity=error');
  await expect(userA.locator('tr', { hasText: 'created 1895' })).toHaveCount(1);
});

test('range checks: never alive together, presence after death', async ({ userA }) => {
  adminChange(`INSERT INTO relationships (subject_type, subject_id, relationship_type, object_type, object_id, period, period_label)
    VALUES ('artist', entity_id('artist', 'utagawa-hiroshige'), 'visited', 'place', entity_id('place', 'london'), year_range(1900), '1900'),
           ('artist', entity_id('artist', 'katsushika-hokusai'), 'student_of', 'artist', entity_id('artist', 'vincent-van-gogh'), NULL, NULL)`);  // Hokusai †1849, Van Gogh *1853
  await userA.goto('/quality?severity=error');
  await expect(userA.locator('.qa-group', { hasText: 'outside the lifespan' })).toContainText('visited London (1900)');
  await expect(userA.locator('.qa-group', { hasText: 'never lived at the same time' })).toContainText('student of Vincent van Gogh');
  await userA.goto('/quality?check=never_alive_together');
  await expect(userA.locator('.qa-group')).toHaveCount(1);
});

test('a possible duplicate (one finding on two entries) is stored for both — the refresh does not fail (062)', async ({ userA }) => {
  sql(`DELETE FROM artists WHERE slug IN ('test-twin-a', 'test-twin-b');
       INSERT INTO artists (slug, name, birth, birth_label) VALUES ('test-twin-a', 'Test Twin Painter', year_range(1800), '1800'),
                                                               ('test-twin-b', 'Test Twin Painter', year_range(1800), '1800')`);
  await userA.goto('/quality?check=possible_duplicate');
  await expect(userA.locator('.qa-group')).toContainText('Test Twin Painter');
  expect(sql('SELECT quality_fresh()')).toBe('t');
  expect(sql(`SELECT count(*) FROM quality_issues WHERE check_id = 'possible_duplicate'
    AND entity_id IN (entity_id('artist', 'test-twin-a'), entity_id('artist', 'test-twin-b')) AND entity_type = 'artist'`)).toBe('2');
  sql("DELETE FROM artists WHERE slug IN ('test-twin-a', 'test-twin-b')");
});

test('a check with many findings: the first 100 on the overview, all of them (up to 1,000) when it is chosen', async ({ userA }) => {
  sql(`DELETE FROM artists WHERE slug LIKE 'test-many-%';
       INSERT INTO artists (slug, name) SELECT 'test-many-' || i, 'Test Many ' || i FROM generate_series(1, 105) i`);
  await settled();
  const total = Number(sql("SELECT count(*) FROM quality_issues q LEFT JOIN quality_acks a USING (check_id, issue_key) WHERE q.check_id = 'artist_missing_dates' AND q.severity = 'warning' AND a.check_id IS NULL"));
  expect(total).toBeGreaterThan(100);
  await userA.goto('/quality?severity=warning');
  const group = userA.locator('.qa-group', { hasText: 'Artist without birth or death date' });
  await expect(group.locator('h2')).toContainText(`(${total})`);
  await expect(group.locator('tbody tr')).toHaveCount(100);
  await expect(group.locator('.qa-more')).toContainText(`The first 100 of ${total}`);
  await Promise.all([userA.waitForNavigation(), group.locator('.qa-more a').click()]);
  await expect(userA).toHaveURL(/check=artist_missing_dates/);
  await expect(userA.locator('.qa-group tbody tr')).toHaveCount(total);
  sql("DELETE FROM artists WHERE slug LIKE 'test-many-%'");
});

// 244 (owner 2026-11-10): born within the last 100 years without a death date = probably living
test('a living artist: no notice with a Wikidata item, "may be living" without; born long ago still a warning', async () => {
  const young = new Date().getFullYear() - 60;
  sql(`DELETE FROM artists WHERE slug LIKE 'test-living-%';
       INSERT INTO artists (slug, name, birth, birth_label, wikidata_id) VALUES
         ('test-living-wd', 'Test Living Wd', daterange('${young}-01-01', '${young + 1}-01-01'), '${young}', 'Q999999991'),
         ('test-living-nowd', 'Test Living Nowd', daterange('${young}-01-01', '${young + 1}-01-01'), '${young}', NULL),
         ('test-living-old', 'Test Living Old', daterange('1850-01-01', '1851-01-01'), '1850', 'Q999999992')`);
  try {
    const finding = (slug) => sql(`SELECT coalesce(string_agg(severity || ': ' || detail, ' / '), 'none') FROM quality_issues_live
      WHERE check_id = 'artist_missing_dates' AND entity_id = (SELECT id FROM artists WHERE slug = '${slug}')`);
    expect(finding('test-living-wd')).toBe('none');
    expect(finding('test-living-nowd')).toBe('info: no death date — born within the last 100 years: may be living, please check');
    expect(finding('test-living-old')).toBe('warning: no death date');
  } finally {
    sql("DELETE FROM artists WHERE slug LIKE 'test-living-%'");
  }
});

// Sorting (owner 2026-12-02): each check sorted its own sensible way — artworks without a web page by the museum that
// holds them, with a heading per museum —, its other orders as links, A–Z for all checks at once; the queue follows.
test('sorting: works without a web page grouped by museum by default; A–Z on request; the queue in the same order', async ({ userA }) => {
  sql(`DELETE FROM artworks WHERE slug LIKE 'test-sort-%';
       INSERT INTO artworks (slug, title, current_institution_id) VALUES
         ('test-sort-a', 'Aaa Test Sort Work', entity_id('institution', 'van-gogh-museum')),
         ('test-sort-b', 'Bbb Test Sort Work', entity_id('institution', 'museum-of-modern-art')),
         ('test-sort-c', 'Ccc Test Sort Work', entity_id('institution', 'van-gogh-museum'))`);
  try {
    await settled();
    await userA.goto('/quality?check=artwork_without_web_page');
    const group = userA.locator('.qa-group');
    await expect(group.locator('.qa-sort')).toContainText('Sorted by museum / collection (default)');
    const names = async () => (await group.locator('tbody tr:not(.qa-group-row) td:first-child a').allTextContents()).filter((t) => t.includes('Test Sort'));
    // Museum of Modern Art before Van Gogh Museum: B, then A and C
    expect(await names()).toEqual(['Bbb Test Sort Work', 'Aaa Test Sort Work', 'Ccc Test Sort Work']);
    await expect(group.locator('tr.qa-group-row', { hasText: 'Van Gogh Museum' })).toHaveCount(1);
    // the queue follows the order: "Next issue" after B opens the row below it in the list
    const slugs = (await group.locator('tbody tr:not(.qa-group-row) td:first-child a').evaluateAll((as) => as.map((a) => a.pathname.split('/')[2])));
    const after = slugs[slugs.indexOf('test-sort-b') + 1];
    const first = group.locator('tbody tr', { hasText: 'Bbb Test Sort Work' }).locator('td:first-child a');
    // an entry opens in a new tab (owner 2026-12-02); the list stays where it was
    const [tab] = await Promise.all([userA.context().waitForEvent('page'), first.click()]);
    await expect(tab).toHaveURL(/test-sort-b\?queue=/);
    await expect(userA).toHaveURL(/\/quality\?check=artwork_without_web_page$/);
    await Promise.all([tab.waitForNavigation(), tab.locator('.queue-bar a', { hasText: 'Next issue' }).click()]);
    await expect(tab).toHaveURL(new RegExp(`/artworks/${after}\\?queue=`));
    await tab.close();

    // A–Z, chosen from the check's orders
    await userA.goto('/quality?check=artwork_without_web_page');
    await Promise.all([userA.waitForNavigation(), group.locator('.qa-sort a', { hasText: 'A–Z' }).click()]);
    await expect(userA).toHaveURL(/sort=name/);
    expect(await names()).toEqual(['Aaa Test Sort Work', 'Bbb Test Sort Work', 'Ccc Test Sort Work']);
    await expect(userA.locator('tr.qa-group-row')).toHaveCount(0);
    // A–Z for all checks at once: the overview's menu
    await userA.goto('/quality?sort=name');
    await expect(userA.locator('select[name=sort]')).toHaveValue('name');
    await expect(userA.locator('.qa-group .qa-sort').first()).toContainText('Sorted A–Z');
  } finally {
    sql("DELETE FROM artworks WHERE slug LIKE 'test-sort-%'");
  }
});

// Every check of the view has a title and an explanation (quality.js CHECKS): without one the Quality page showed its
// key ("auto_created") and "Mark as OK" did nothing — ack() ignores checks it doesn't know (fixed 2026-12-28).
test('every check of quality_issues_live is named, and can be marked as OK', async () => {
  const { CHECKS } = require('../../src/admin/quality');
  const def = sql("SELECT pg_get_viewdef('quality_issues_live')");
  const ids = [...new Set([...def.matchAll(/'([a-z_0-9]+)'::text AS check_id/g)].map((m) => m[1]))];
  expect(ids.length).toBeGreaterThan(40);
  expect(ids.filter((id) => !CHECKS[id])).toEqual([]);
});
