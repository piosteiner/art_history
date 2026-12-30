// Vocabulary numbers to review (280/281, ontology step 2): /quality/batch/vocabulary shows what scripts/vocab-numbers.js
// could not take as certain; a candidate picked with its match becomes the entry's number, "None fits" is remembered.
const { test, expect, sql } = require('./helpers');

const cleanup = () => sql(`DELETE FROM vocabulary_candidates; DELETE FROM entry_identifiers WHERE authority IN ('aat', 'tgn', 'iconclass')`);
test.beforeEach(cleanup);
test.afterAll(cleanup);

test('vocabulary review: pick a candidate with its match, none fits, a clash with another entry\'s exact number', async ({ userA }) => {
  sql(`INSERT INTO vocabulary_candidates (entity_type, entity_id, authority, found_by, why, candidates) VALUES
    ('term', entity_id('term', 'painting'), 'aat', 'search', 'Getty''s name search: none has our name as its preferred name',
     '[{"value": "300053343", "label": "painting techniques", "parent": "image-making processes and techniques"},
       {"value": "300033618", "label": "paintings (visual works)", "parent": "visual works by medium or technique"}]'),
    ('term', entity_id('term', 'canvas'), 'aat', 'wikidata', 'Wikidata''s number — its name is not ours',
     '[{"value": "300014078", "label": "canvas (textile material)"}]'),
    ('term', entity_id('term', 'paper'), 'aat', 'search', '2 records have this name', '[{"value": "300033618", "label": "paintings (visual works)"}]'),
    ('place', entity_id('place', 'arles'), 'tgn', 'search', 'none', '[{"value": "7008320", "label": "Arles", "parent": "Bouches-du-Rhône", "kinds": ["inhabited places"], "km": 1}]')`);
  await userA.goto('/quality');
  await userA.click('a:has-text("vocabulary numbers to review")');
  await expect(userA.locator('h1')).toHaveText('Vocabulary numbers to review');
  await expect(userA.locator('.entry-tabs a[aria-current]')).toContainText('AAT (3)');
  await expect(userA.locator('.entry-tabs a', { hasText: 'TGN' })).toContainText('(1)');

  // the second candidate of "painting", as an exact match
  const painting = userA.locator('form[data-vocab="term/painting"]');
  await expect(painting).toContainText('under visual works by medium or technique');
  await expect(painting.locator('a[href="https://vocab.getty.edu/aat/300033618"]')).toBeVisible();
  await Promise.all([userA.waitForNavigation(), painting.locator('li', { hasText: 'paintings (visual works)' }).locator('button[value="1:exact"]').click()]);
  await expect(userA.locator('.flash.ok')).toHaveText('Saved.');
  expect(sql(`SELECT value || ' ' || match FROM entry_identifiers WHERE authority = 'aat' AND entity_type = 'term' AND entity_id = entity_id('term', 'painting')`)).toBe('300033618 exact');
  await expect(userA.locator('form[data-vocab="term/painting"]')).toHaveCount(0);

  // the same number for "paper" as exact: refused, naming the entry; as related it is saved
  const paper = userA.locator('form[data-vocab="term/paper"]');
  await Promise.all([userA.waitForNavigation(), paper.locator('button[value="0:exact"]').click()]);
  await expect(userA.locator('.flash.error')).toContainText('is already the number of “painting”');
  await Promise.all([userA.waitForNavigation(), userA.locator('form[data-vocab="term/paper"] button[value="0:related"]').click()]);
  expect(sql(`SELECT match FROM entry_identifiers WHERE authority = 'aat' AND entity_id = entity_id('term', 'paper') AND entity_type = 'term'`)).toBe('related');

  // none fits: no number, remembered as decided
  await Promise.all([userA.waitForNavigation(), userA.locator('form[data-vocab="term/canvas"] button[value="none"]').click()]);
  expect(sql(`SELECT decision FROM vocabulary_candidates WHERE entity_id = entity_id('term', 'canvas') AND entity_type = 'term'`)).toBe('none');
  expect(sql(`SELECT count(*) FROM entry_identifiers WHERE entity_id = entity_id('term', 'canvas') AND entity_type = 'term'`)).toBe('0');
  await expect(userA.locator('.flash.ok', { hasText: 'Nothing to review for AAT' })).toBeVisible();

  // TGN: the distance and the place's parent shown
  await userA.click('.entry-tabs a:has-text("TGN")');
  await expect(userA.locator('form[data-vocab="place/arles"]')).toContainText('1 km from ours');
  await expect(userA.locator('form[data-vocab="place/arles"]')).toContainText('under Bouches-du-Rhône');
});
