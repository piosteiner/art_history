// Attributions (migration 278, owner 2026-12-29): every attribution of a work is a row — current (= the Creator and
// Attribution fields, kept in step by triggers), another reading, former, rejected — with qualifier, certainty, who made
// it, when, and sources. Added on the artwork's page, made current there (the current one becomes former), in the API
// with their sources, a former one without a source an info finding.
const { test, expect, sql, settled, API } = require('./helpers');

const api = async (request, path) => (await request.get(`${API}${path}`, { headers: { Host: 'api.localhost' } })).json();
const clean = () => sql(`DELETE FROM artworks WHERE slug = 'test-attr-work';
  DELETE FROM artists WHERE slug IN ('test-attr-master', 'test-attr-pupil');`);
test.afterAll(clean);

test('attributions: the current one from the creator, a former one added, made current, in the API with its source', async ({ userA, request }) => {
  clean();
  sql(`INSERT INTO artists (slug, name) VALUES ('test-attr-master', 'Testo Maestro'), ('test-attr-pupil', 'Testa Allieva');
       INSERT INTO artworks (slug, title, creator_id, attribution_label) VALUES ('test-attr-work', 'Test Attributed Work', entity_id('artist', 'test-attr-master'), 'Workshop of');`);
  // the creator and the label became the current attribution: workshop of the master
  expect(sql("SELECT status || '|' || qualifier || '|' || artist_id FROM artwork_attributions WHERE artwork_id = entity_id('artwork', 'test-attr-work')"))
    .toBe(`current|workshop_of|${sql("SELECT entity_id('artist', 'test-attr-master')")}`);

  await userA.goto('/artworks/test-attr-work');
  const section = userA.locator('#attributions');
  await expect(section.locator('tr.current')).toContainText('Testo Maestro');
  await expect(section.locator('tr.current')).toContainText('workshop of');

  // another attribution, held 1900–1968 by a scholar: former
  await section.locator('summary', { hasText: '+ Add an attribution' }).click();
  await section.locator('input[name=artist]').fill('test-attr-pupil');
  await section.locator('select[name=qualifier]').selectOption('attributed_to');
  await section.locator('select[name=status]').selectOption('former');
  await section.locator('select[name=certainty]').selectOption('probable');
  await section.locator('input[name=attributed_by]').fill('Test Scholar');
  await section.locator('input[name=period]').fill('1900/1968');
  await Promise.all([userA.waitForNavigation(), section.locator('details.add-inline form button', { hasText: /^Add$/ }).click()]);
  await expect(userA.locator('#attributions tr', { hasText: 'Testa Allieva' })).toContainText('formerly');
  await expect(userA.locator('#attributions tr', { hasText: 'Testa Allieva' })).toContainText('Test Scholar · 1900–1968');
  // without a source: an info finding
  expect(sql(`SELECT count(*) FROM quality_issues_live WHERE check_id = 'attribution_without_source' AND entity_id = entity_id('artwork', 'test-attr-work')`)).toBe('1');

  // made current: the pupil is the creator now, the master's workshop attribution former
  userA.once('dialog', (d) => d.accept());
  await Promise.all([userA.waitForNavigation(), userA.locator('#attributions tr', { hasText: 'Testa Allieva' }).locator('button', { hasText: 'make current' }).click()]);
  expect(sql("SELECT a.slug || '|' || coalesce(w.attribution_label, '-') FROM artworks w JOIN artists a ON a.id = w.creator_id WHERE w.slug = 'test-attr-work'"))
    .toBe('test-attr-pupil|Attributed to');
  await expect(userA.locator('#attributions tr.current')).toContainText('Testa Allieva');
  await expect(userA.locator('#attributions tr', { hasText: 'Testo Maestro' })).toContainText('formerly');

  // a source for the master's former attribution: in the API beside it; the finding goes
  sql(`INSERT INTO citations (attribution_id, text) SELECT x.id, 'Test catalogue 1912, p. 4' FROM artwork_attributions x
        WHERE x.artwork_id = entity_id('artwork', 'test-attr-work') AND x.artist_id = entity_id('artist', 'test-attr-master')`);
  await settled();
  const body = await api(request, '/artworks/test-attr-work');
  expect(body.error ?? 'ok').toBe('ok');   // found
  expect(body.attributions.map((x) => `${x.status}:${x.artist.slug}:${x.qualifier}`))
    .toEqual(['current:test-attr-pupil:attributed_to', 'former:test-attr-master:workshop_of']);
  expect(body.attributions[0].certainty).toBe('probable');
  expect(body.attributions[0].period.label).toBe('1900–1968');
  expect(body.attributions[1].label).toBe('Workshop of Testo Maestro');
  expect(body.attributions[1].sources.map((s) => s.text)).toEqual(['Test catalogue 1912, p. 4']);
  expect(sql(`SELECT count(*) FROM quality_issues_live WHERE check_id = 'attribution_without_source' AND entity_id = entity_id('artwork', 'test-attr-work')`)).toBe('0');

  // edited on its own page; removed
  await userA.goto('/artworks/test-attr-work');
  await userA.locator('#attributions tr', { hasText: 'Testo Maestro' }).locator('a', { hasText: 'edit' }).click();
  await userA.locator('select[name=status]').selectOption('rejected');
  await Promise.all([userA.waitForNavigation(), userA.locator('form.form button', { hasText: 'Save' }).click()]);
  await expect(userA.locator('#attributions tr', { hasText: 'Testo Maestro' })).toContainText('rejected');
  await userA.locator('#attributions tr', { hasText: 'Testo Maestro' }).locator('a', { hasText: 'edit' }).click();
  userA.once('dialog', (d) => d.accept());
  await Promise.all([userA.waitForNavigation(), userA.locator('button', { hasText: 'Remove this attribution' }).click()]);
  expect(sql("SELECT count(*) FROM artwork_attributions WHERE artwork_id = entity_id('artwork', 'test-attr-work')")).toBe('1');

  // the history of the work lists the attributions' changes
  await userA.goto('/artworks/test-attr-work/history');
  await expect(userA.locator('table.diff')).toContainText('attribution of Test Attributed Work');
});
