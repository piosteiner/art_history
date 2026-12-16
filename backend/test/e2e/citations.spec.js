// Sources for facts (migration 049, src/admin/citations.js): Wikidata cites itself, sources are added at the value,
// a changed value shows its citations as outdated, the quality page lists what has no good source.
const { test, expect, sql, settled, submitForm, API } = require('./helpers');

const apply = (page) => Promise.all([page.waitForNavigation(), page.click('.wd-form .sticky-actions button:not([name=create])')]);
const row = (page, text) => page.locator('.wd-table tbody tr', { hasText: text }).first();
const cites = (type, slug) => sql(`SELECT string_agg(field || ':' || coalesce(wikidata_item, 'src') || ':' || (pending IS NOT NULL)::text, ' ' ORDER BY field)
  FROM citations WHERE entity_type = '${type}' AND entity_id = entity_id('${type}', '${slug}')`);

test.afterAll(() => {
  sql(`DELETE FROM artists WHERE slug IN ('claude-monet-cite', 'claude-monet');
       DELETE FROM citations WHERE source_id = entity_id('source', 'van-gogh-museum-website-test');
       DELETE FROM bibliography WHERE slug = 'van-gogh-museum-website-test';
       DELETE FROM places WHERE wikidata_id IN ('Q101') AND slug LIKE 'giverny%'`);
});

test('a new entry from Wikidata: its values are cited (W); a museum source added by hand (M); a change makes them outdated', async ({ userA }) => {
  sql("DELETE FROM artists WHERE slug = 'claude-monet'");
  await userA.goto('/artists/new/wikidata?q=Q100');
  await expect(row(userA, 'Birth').locator('input[value=take]')).toBeChecked();
  await apply(userA);
  await userA.fill('#f-death', '1926');      // changed before Create: not Wikidata's value any more → no citation
  await submitForm(userA);
  await expect(userA).toHaveURL(/\/artists\/claude-monet\?done=created/);
  expect(cites('artist', 'claude-monet')).toBe('birth:Q100:false');
  const birth = userA.locator('dt:has-text("Birth") + dd');
  await expect(birth.locator('summary .cite-badge.cite-database')).toHaveText('W');
  await expect(userA.locator('dt:has-text("Death") + dd summary .cite-badge.cite-none')).toHaveText('+');
  expect(sql(`SELECT detail FROM quality_issues_live WHERE check_id = 'weakly_sourced' AND entity_type = 'artist' AND entity_id = entity_id('artist', 'claude-monet')`))
    .toBe('no source: death');
  // a fact only on Wikidata is listed once, as resting on Wikidata alone (274)
  expect(sql(`SELECT detail FROM quality_issues_live WHERE check_id = 'wiki_sourced' AND entity_type = 'artist' AND entity_id = entity_id('artist', 'claude-monet')`)).toBe('only Wikidata: birth');

  // the museum's website as a source for the death date: an institution (M); the field is then well sourced
  sql(`INSERT INTO bibliography (slug, kind, name, url) VALUES ('van-gogh-museum-website-test', 'web', 'Van Gogh Museum: Collection', 'https://www.vangoghmuseum.nl/')`);
  await userA.locator('dt:has-text("Death") + dd details.cite > summary').click();
  const form = userA.locator('dt:has-text("Death") + dd .cite-add');
  await form.locator('input[name=source]').fill('van-gogh-museum-website-test');
  await form.locator('.cite-more summary').click();
  await form.locator('input[name=accessed]').fill('2026-10-08');
  await form.locator('.cite-submit').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/Source added/);   // in place, no reload
  await expect(userA.locator('dt:has-text("Death") + dd summary .cite-badge.cite-institution')).toHaveText('M');
  expect(sql(`SELECT detail FROM quality_issues_live WHERE check_id = 'weakly_sourced' AND entity_type = 'artist' AND entity_id = entity_id('artist', 'claude-monet')`)).toBe('');
  expect(sql(`SELECT detail FROM quality_issues_live WHERE check_id = 'wiki_sourced' AND entity_type = 'artist' AND entity_id = entity_id('artist', 'claude-monet')`)).toBe('only Wikidata: birth');

  // the birth date changes: Wikidata's citation no longer matches it
  sql("UPDATE artists SET birth = '[1840-01-01,1841-01-01)', birth_label = '1840' WHERE slug = 'claude-monet'");
  expect(sql(`SELECT detail FROM quality_issues_live WHERE check_id = 'citation_outdated' AND entity_type = 'artist' AND entity_id = entity_id('artist', 'claude-monet')`))
    .toBe('birth changed since it was cited (Wikidata Q100, P569)');
  await userA.reload();
  await expect(userA.locator('dt:has-text("Birth") + dd summary .cite-badge.cite-outdated')).toBeVisible();

  // checked: the source still supports the new value — the warning goes, in place; the date of access is today
  await userA.click('dt:has-text("Birth") + dd summary');
  await userA.locator('details.cite[open] .cite-warn button:has-text("Yes, it still does")').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/still supports it/);
  await expect(userA.locator('dt:has-text("Birth") + dd summary .cite-badge.cite-outdated')).toHaveCount(0);
  await expect(userA.locator('details.cite[open] .cite-warn')).toHaveCount(0);
  expect(sql(`SELECT count(*) FROM quality_issues_live WHERE check_id = 'citation_outdated' AND entity_type = 'artist' AND entity_id = entity_id('artist', 'claude-monet')`)).toBe('0');
  expect(sql(`SELECT accessed = current_date FROM citations WHERE entity_type = 'artist' AND entity_id = entity_id('artist', 'claude-monet') AND field = 'birth'`)).toBe('t');
});

test('an existing entry compared with Wikidata: applied = published, its values cited at once; relationships cited too', async ({ userA }) => {
  sql(`DELETE FROM artists WHERE slug = 'claude-monet';
       INSERT INTO artists (slug, name, wikidata_id) VALUES ('claude-monet-cite', 'Claude Monet', 'Q100')`);
  await userA.goto('/artists/claude-monet-cite/wikidata');
  await expect(row(userA, 'Birth').locator('input[value=take]')).toBeChecked();
  await row(userA, 'born in').locator('input[value=link]').check();             // our Paris, same name
  await apply(userA);
  // "Apply selected" publishes (owner 2026-11-04): the entry's page, not the edit page
  await expect(userA).toHaveURL(/\/artists\/claude-monet-cite\?done=wikidata-published/);
  await expect(userA.locator('.flash.ok')).toContainText('applied and published');
  expect(sql("SELECT birth_label FROM artists WHERE slug = 'claude-monet-cite'")).not.toBe('');
  expect(sql(`SELECT c.wikidata_item || ' ' || c.wikidata_property FROM citations c JOIN relationships r ON r.id = c.relationship_id
              WHERE r.subject_type = 'artist' AND r.subject_id = entity_id('artist', 'claude-monet-cite') AND r.relationship_type = 'born_in'`)).toBe('Q100 P19');
  expect(cites('artist', 'claude-monet-cite')).toContain('birth:Q100:false');   // settled at once
  await expect(userA.locator('#relationships + .table-wrap summary .cite-badge.cite-database').first()).toHaveText('W');
  sql("DELETE FROM live_docs WHERE entity_type = 'artist'");
});

test('values Wikidata agrees with are cited when comparing — nothing to take, but now with a source', async ({ userA }) => {
  sql(`DELETE FROM artists WHERE slug IN ('claude-monet', 'claude-monet-cite');
       INSERT INTO artists (slug, name, wikidata_id, birth, birth_label) VALUES ('claude-monet-cite', 'Claude Monet', 'Q100', '[1840-11-14,1840-11-15)', '14 November 1840')`);
  await userA.goto('/artists/claude-monet-cite/wikidata');
  await apply(userA);
  // birth: the same as ours → cited; death (empty here, taken) — published with the apply, so settled too
  expect(cites('artist', 'claude-monet-cite')).toBe('birth:Q100:false death:Q100:false');
  sql("DELETE FROM live_docs WHERE entity_type = 'artist'");
});

test('free-text sources are citations (T); the API gives every fact its sources, with the full reference', async ({ userA, request }) => {
  const api = async (path) => (await request.get(`${API}${path}`, { headers: { Host: 'api.localhost' } })).json();
  // the "Sources" box of a relationship: lines → free-text citations
  const relId = sql(`SELECT r.id FROM relationships r WHERE r.subject_type = 'artist' AND r.subject_id = entity_id('artist', 'vincent-van-gogh')
                     AND r.relationship_type = 'lived_in' ORDER BY r.id LIMIT 1`);
  await userA.goto(`/relationships/${relId}/edit`);
  await userA.fill('#r-src', 'Letter 577\nNaifeh/Smith 2011');
  await Promise.all([userA.waitForNavigation(), userA.click('form.form button:has-text("Save")')]);
  expect(sql(`SELECT string_agg(text, ' | ' ORDER BY id) FROM citations WHERE relationship_id = ${relId}`)).toBe('Letter 577 | Naifeh/Smith 2011');
  await userA.goto(`/relationships/${relId}/edit`);
  await expect(userA.locator('#r-src')).toHaveValue('Letter 577\nNaifeh/Smith 2011');
  await userA.fill('#r-src', 'Letter 577');                               // a line removed: its citation goes
  await Promise.all([userA.waitForNavigation(), userA.click('form.form button:has-text("Save")')]);
  expect(sql(`SELECT string_agg(text, ' | ') FROM citations WHERE relationship_id = ${relId}`)).toBe('Letter 577');

  // a bibliography source with the exact page, for a field
  sql(`INSERT INTO bibliography (slug, kind, name, siglum, url) VALUES ('van-gogh-museum-website-test', 'web', 'Collection', 'Van Gogh Museum, Collection', 'https://www.vangoghmuseum.nl/')
         ON CONFLICT (slug) DO UPDATE SET siglum = EXCLUDED.siglum;
       INSERT INTO citations (entity_type, entity_id, field, source_id, url, accessed, cited_value)
       SELECT 'artist', a.id, 'birth', entity_id('source', 'van-gogh-museum-website-test'), 'https://www.vangoghmuseum.nl/en/about/knowledge-and-research',
              '2026-10-08', field_value(to_jsonb(a), '{birth,birth_label}') FROM artists a WHERE a.slug = 'vincent-van-gogh'`);
  const v = await api('/artists/vincent-van-gogh');
  expect(v.sources.birth).toEqual([{ kind: 'source', reliability: 'institution', text: 'Van Gogh Museum, Collection',
    source: { slug: 'van-gogh-museum-website-test', siglum: 'Van Gogh Museum, Collection' }, locator: null,
    url: 'https://www.vangoghmuseum.nl/en/about/knowledge-and-research', accessed: '2026-10-08', note: null, outdated: false }]);
  expect(v.bibliography['van-gogh-museum-website-test'].citation).toContain('Collection');
  const lived = v.relationships.find((r) => r.type === 'lived_in' && r.sources.length);
  expect(lived.sources).toEqual([{ kind: 'text', reliability: null, text: 'Letter 577', locator: null, url: null, accessed: null, note: null, outdated: false }]);
  sql(`DELETE FROM citations WHERE relationship_id = ${relId} OR source_id = entity_id('source', 'van-gogh-museum-website-test')`);
});

test('paste a link: the website becomes a source (once), the page and today are recorded; the dialog is not cut off', async ({ userA }) => {
  sql("DELETE FROM bibliography WHERE slug = 'collection-test-museum'");
  await userA.goto('/artists/vincent-van-gogh');
  const birth = userA.locator('dt:has-text("Birth") + dd');
  await birth.locator('details.cite > summary').click();
  const dialog = birth.locator('.cite-panel');
  await expect(dialog).toBeInViewport({ ratio: 1 });                         // fixed in the middle, whole
  await expect(dialog).toContainText('Sources of “Birth”');
  await dialog.locator('input[name=url]').fill('https://www.test-museum.org/collection/item/1');
  await dialog.locator('.cite-more summary').click();
  await dialog.locator('input[name=site]').fill('Collection Test Museum');
  await dialog.locator('.cite-submit').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/Source added/);   // in place, no reload
  await userA.keyboard.press('Escape');
  expect(sql(`SELECT kind || ' ' || reliability || ' ' || url FROM bibliography WHERE slug = 'collection-test-museum'`))
    .toBe('web institution https://www.test-museum.org/');
  expect(sql(`SELECT url || ' ' || (accessed = current_date) FROM citations WHERE source_id = entity_id('source', 'collection-test-museum')`))
    .toBe('https://www.test-museum.org/collection/item/1 true');
  await expect(birth.locator('details.cite > summary .cite-badge.cite-institution')).toHaveText('M');

  // another page of the same site (without www): the same source, no second one
  const death = userA.locator('dt:has-text("Death") + dd');
  await death.locator('details.cite > summary').click();
  await death.locator('.cite-panel input[name=url]').fill('https://test-museum.org/collection/item/2');
  await death.locator('.cite-panel .cite-submit').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/Source added/);   // in place, no reload
  await userA.keyboard.press('Escape');
  expect(sql(`SELECT count(*) FROM bibliography WHERE url LIKE '%test-museum.org%'`)).toBe('1');
  expect(sql(`SELECT count(*) FROM citations WHERE source_id = entity_id('source', 'collection-test-museum')`)).toBe('2');

  // in the relationships table too: whole and on top
  const rel = userA.locator('#relationships + .table-wrap details.cite').first();
  await rel.locator(':scope > summary').click();
  await expect(rel.locator('.cite-panel')).toBeInViewport({ ratio: 1 });
  await userA.keyboard.press('Escape');
  await expect(rel.locator('.cite-panel')).toBeHidden();
  sql(`DELETE FROM citations WHERE source_id = entity_id('source', 'collection-test-museum'); DELETE FROM bibliography WHERE slug = 'collection-test-museum'`);

  // a Wikipedia page: the site is a database (W), as Wikidata and the Wikipedia articles of the bibliography (197)
  sql("DELETE FROM bibliography WHERE url LIKE 'https://nl.wikipedia.org/%'");
  await userA.reload();
  await birth.locator('details.cite > summary').click();
  await birth.locator('.cite-panel input[name=url]').fill('https://nl.wikipedia.org/wiki/Vincent_van_Gogh');
  await birth.locator('.cite-panel .cite-submit').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/Source added/);
  await userA.keyboard.press('Escape');
  expect(sql("SELECT reliability FROM bibliography WHERE url = 'https://nl.wikipedia.org/'")).toBe('database');
  sql("DELETE FROM citations WHERE source_id IN (SELECT id FROM bibliography WHERE url = 'https://nl.wikipedia.org/'); DELETE FROM bibliography WHERE url = 'https://nl.wikipedia.org/'");
});

test('on the edit page: sources next to the labels; for a changed value the citation waits for Publish', async ({ userA }) => {
  const { liveReady } = require('./helpers');
  sql("DELETE FROM citations WHERE entity_type = 'artist' AND entity_id = entity_id('artist', 'vincent-van-gogh'); DELETE FROM live_docs WHERE entity_type = 'artist'");
  await userA.goto('/artists/vincent-van-gogh/edit');
  await liveReady(userA);
  const birthLabel = userA.locator('.label-row:has(label[for="f-birth"])');   // the label and its sources button
  await expect(birthLabel.locator('.cite-trigger .cite-none')).toHaveText('+');
  await expect(userA.locator('label[for="f-birth"]')).toHaveText('Birth');      // the label itself unchanged
  // an unchanged value: cited at once
  await birthLabel.locator('.cite-trigger').click();
  const birthDialog = userA.locator('details.cite-edit[data-cite-field="birth"] .cite-panel');
  await expect(birthDialog).toBeInViewport({ ratio: 1 });
  await birthDialog.locator('input[name=text]').evaluate((el) => { el.closest('details.cite-more').open = true; });
  await birthDialog.locator('input[name=text]').fill('Letter 1');
  await birthDialog.locator('.cite-submit').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/Source added/);   // in place, no reload
  await userA.keyboard.press('Escape');
  expect(sql(`SELECT (pending IS NULL)::text || ' ' || (cited_value IS NOT NULL)::text FROM citations WHERE text = 'Letter 1'`)).toBe('true true');
  await expect(userA.locator('.label-row:has(label[for="f-birth"]) .cite-trigger .cite-text')).toHaveText('T');

  // a changed value: the citation is for the new one — pending until published
  await liveReady(userA);
  await userA.fill('#f-death', '1890-07-30');
  await expect.poll(() => sql(`SELECT dirty::text FROM live_docs WHERE entity_type = 'artist' AND entity_id = entity_id('artist', 'vincent-van-gogh')`)).toBe('true');
  await userA.locator('.label-row:has(label[for="f-death"]) .cite-trigger').click();
  const deathDialog = userA.locator('details.cite-edit[data-cite-field="death"] .cite-panel');
  await deathDialog.locator('input[name=text]').evaluate((el) => { el.closest('details.cite-more').open = true; });
  await deathDialog.locator('input[name=text]').fill('Letter 2');
  await deathDialog.locator('.cite-submit').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/Source added/);   // in place, no reload
  await userA.keyboard.press('Escape');
  expect(sql(`SELECT pending::text FROM citations WHERE text = 'Letter 2'`)).toContain('1890-07-30');
  await expect(userA.locator('.label-row:has(label[for="f-death"]) .cite-trigger .cite-pending')).toBeVisible();
  await expect(userA.locator('#f-death')).toHaveValue('1890-07-30');           // the working copy kept the change
  await submitForm(userA);                                                       // Publish
  await expect(userA).toHaveURL(/\/artists\/vincent-van-gogh\?done=published/);
  expect(sql(`SELECT (pending IS NULL)::text || ' ' || (cited_value IS NOT NULL)::text FROM citations WHERE text = 'Letter 2'`)).toBe('true true');
  sql(`UPDATE artists SET death = '[1890-07-29,1890-07-30)', death_label = '29 July 1890' WHERE slug = 'vincent-van-gogh';  -- as imported
       DELETE FROM citations WHERE text IN ('Letter 1', 'Letter 2'); DELETE FROM live_docs WHERE entity_type = 'artist'`);
});

test('without reloading: a source added stays in the quick select of the other fields; "also for" cites several at once', async ({ userA }) => {
  sql(`DELETE FROM citations WHERE entity_type = 'artist' AND entity_id = entity_id('artist', 'paul-gauguin');
       DELETE FROM citations WHERE source_id = entity_id('source', 'quick-test-catalogue'); DELETE FROM bibliography WHERE slug = 'quick-test-catalogue';
       INSERT INTO bibliography (slug, kind, name, authors, year) VALUES ('quick-test-catalogue', 'book', 'Gauguin catalogue', '{"Wildenstein, Georges"}', '1964')`);
  await userA.goto('/artists/paul-gauguin');
  await userA.evaluate(() => { window.notReloaded = true; });
  const dialog = (label) => userA.locator(`dt:has-text("${label}") + dd details.cite`);
  await dialog('Birth').locator('> summary').click();
  await dialog('Birth').locator('input[name=source]').fill('quick-test-catalogue');
  await dialog('Birth').locator('input[name=locator]').fill('12');
  await expect(dialog('Birth').locator('.cite-also label')).toHaveText(['Death']);    // the other fields with a marker
  await dialog('Birth').locator('.cite-also input[value=death]').check();
  await dialog('Birth').locator('.cite-submit').click();
  await expect(dialog('Birth').locator('.cite-status')).toHaveText('Source added to 2 fields.');
  expect(await userA.evaluate(() => window.notReloaded)).toBe(true);               // the page was not reloaded
  await expect(dialog('Birth')).toHaveAttribute('open', '');                         // the dialog stays open
  await expect(dialog('Birth').locator('li')).toContainText('Wildenstein 1964, S. 12');
  await expect(dialog('Death').locator('> summary .cite-scholarly')).toHaveText('L'); // the other marker updated too
  expect(sql(`SELECT string_agg(field || ' ' || locator, ', ' ORDER BY field) FROM citations WHERE source_id = entity_id('source', 'quick-test-catalogue')`))
    .toBe('birth 12, death 12');
  // the source is in the quick select of every dialog now: one click (with a page) adds it to a relationship
  await userA.keyboard.press('Escape');
  const rel = userA.locator('#relationships + .table-wrap details.cite').first();
  await rel.locator('> summary').click();
  await rel.locator('input[name=locator]').fill('88');
  await rel.locator('.cite-chip', { hasText: 'Wildenstein 1964' }).click();
  await expect(rel.locator('.cite-status')).toHaveText('Source added.');
  await expect(rel.locator('li')).toContainText('Wildenstein 1964, S. 88');
  // removing: in place too
  await rel.locator('form.cite-remove button').click();
  await expect(rel.locator('.cite-status')).toHaveText('Source removed.');
  await expect(rel.locator('> summary .cite-none')).toHaveText('+');
  expect(await userA.evaluate(() => window.notReloaded)).toBe(true);
  sql(`DELETE FROM citations WHERE source_id = entity_id('source', 'quick-test-catalogue'); DELETE FROM bibliography WHERE slug = 'quick-test-catalogue'`);
});

test('the quick select remembers the exact page: a museum object page is one chip, and cites that page again', async ({ userA }) => {
  sql(`DELETE FROM citations WHERE entity_type = 'artist' AND entity_id = entity_id('artist', 'paul-gauguin');
       DELETE FROM citations WHERE url LIKE 'https://collection.chip-museum.org/%'; DELETE FROM bibliography WHERE url LIKE 'https://collection.chip-museum.org/%'`);
  await userA.goto('/artists/paul-gauguin');
  const dialog = (label) => userA.locator(`dt:has-text("${label}") + dd details.cite`);
  await dialog('Birth').locator('> summary').click();
  await dialog('Birth').locator('input[name=url]').fill('https://collection.chip-museum.org/de/collection/item/752012/');
  await dialog('Birth').locator('.cite-submit').click();
  await expect(dialog('Birth').locator('.cite-status')).toHaveText('Source added.');
  await userA.keyboard.press('Escape');
  // in the other dialogs: a chip with the page's end, not just the website
  await dialog('Death').locator('> summary').click();
  const chip = dialog('Death').locator('.cite-chip', { hasText: 'item/752012' });
  await expect(chip).toContainText('collection.chip-museum.org');
  await chip.click();
  await expect(dialog('Death').locator('.cite-status')).toHaveText('Source added.');
  expect(sql(`SELECT string_agg(field || ' ' || url, ', ' ORDER BY field) FROM citations
              WHERE entity_type = 'artist' AND entity_id = entity_id('artist', 'paul-gauguin')`))
    .toBe('birth https://collection.chip-museum.org/de/collection/item/752012/, death https://collection.chip-museum.org/de/collection/item/752012/');
  sql(`DELETE FROM citations WHERE url LIKE 'https://collection.chip-museum.org/%'; DELETE FROM bibliography WHERE url LIKE 'https://collection.chip-museum.org/%'`);
});

// 197: "other source" — below the databases (a family tree, a forum); set by hand on the source's edit page
test('a source moved to "other": an O marker, the fact counts as weakly sourced, the API says so', async ({ userA, request }) => {
  sql(`DELETE FROM artists WHERE slug = 'other-source-test'; DELETE FROM bibliography WHERE slug = 'family-tree-test';
       INSERT INTO artists (slug, name, death, death_label) VALUES ('other-source-test', 'Otto Other', '[1900-01-01,1901-01-01)', '1900');
       INSERT INTO bibliography (slug, kind, name, url, reliability) VALUES ('family-tree-test', 'web', 'A family tree', 'https://gw.example.org/', 'institution');
       INSERT INTO citations (entity_type, entity_id, field, source_id, cited_value)
         SELECT 'artist', entity_id('artist', 'other-source-test'), 'death', entity_id('source', 'family-tree-test'), '{"death": "[1900-01-01,1901-01-01)", "death_label": "1900"}'`);
  await userA.goto('/bibliography/family-tree-test/edit');
  await expect(userA.locator('#f-reliability option[value=other]')).toHaveCount(1);
  await userA.selectOption('#f-reliability', 'other');
  await submitForm(userA);
  await expect(userA).toHaveURL(/\/bibliography\/family-tree-test\?done=/);
  expect(sql("SELECT reliability FROM bibliography WHERE slug = 'family-tree-test'")).toBe('other');
  await userA.goto('/artists/other-source-test');
  await expect(userA.locator('dt:has-text("Death") + dd summary .cite-badge.cite-other')).toHaveText('O');
  expect(sql(`SELECT detail FROM quality_issues_live WHERE check_id = 'weakly_sourced' AND entity_type = 'artist' AND entity_id = entity_id('artist', 'other-source-test')`))
    .toBe('only databases / other sources: death');
  const res = await request.get(`${API}/artists/other-source-test`, { headers: { Host: 'api.localhost' } });
  expect((await res.json()).sources.death).toEqual([expect.objectContaining({ kind: 'source', reliability: 'other' })]);
  sql("DELETE FROM artists WHERE slug = 'other-source-test'; DELETE FROM bibliography WHERE slug = 'family-tree-test'; DELETE FROM live_docs WHERE entity_type = 'source'");
});

// The entry's own web page as a source (owner 2026-11-06): offered first in every sources dialog as soon as the field
// holds an address — on the edit page also before it is published; once a source here, no longer offered.
test('the entry\'s web page is offered in the sources dialogs — on the edit page before it is published', async ({ userA }) => {
  const { liveReady, showAllFields } = require('./helpers');
  sql(`DELETE FROM artworks WHERE slug = 'test-webpage-work'; DELETE FROM bibliography WHERE url LIKE 'https://www.test-webpage-museum.org%';
       INSERT INTO artworks (slug, title, kind) VALUES ('test-webpage-work', 'Test Webpage Work', 'painting')`);
  await userA.goto('/artworks/test-webpage-work/edit');
  await liveReady(userA);
  await showAllFields(userA);
  const kindLabel = userA.locator('.label-row:has(label[for="f-kind"])');
  const dialog = userA.locator('details.cite-edit[data-cite-field="kind"] .cite-panel');
  await kindLabel.locator('.cite-trigger').click();
  await expect(dialog.locator('.cite-chip-webpage')).toHaveCount(0);           // no web page yet
  await userA.keyboard.press('Escape');

  await userA.fill('#f-web_url', 'https://www.test-webpage-museum.org/collection/item/7');   // in the working copy only
  await kindLabel.locator('.cite-trigger').click();
  await expect(dialog.locator('.cite-chip-webpage')).toContainText('test-webpage-museum.org/collection/item/7');
  await dialog.locator('.cite-chip-webpage').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/Source added/);
  await expect(userA.locator('details.cite[open] .cite-chip-webpage')).toHaveCount(0);   // a source here now
  expect(sql(`SELECT c.url FROM citations c WHERE c.entity_type = 'artwork' AND c.entity_id = entity_id('artwork', 'test-webpage-work') AND c.field = 'kind'`))
    .toBe('https://www.test-webpage-museum.org/collection/item/7');
  expect(sql("SELECT (published IS NULL)::text FROM (SELECT web_url AS published FROM artworks WHERE slug = 'test-webpage-work') x")).toBe('true');   // not published

  // the entry's page: the published address
  sql("UPDATE artworks SET web_url = 'https://www.test-webpage-museum.org/collection/item/8' WHERE slug = 'test-webpage-work'; DELETE FROM live_docs WHERE entity_type = 'artwork' AND entity_id = entity_id('artwork', 'test-webpage-work')");
  await userA.goto('/artworks/test-webpage-work');
  const medium = userA.locator('details.cite').first();
  await medium.locator('> summary').click();
  await expect(userA.locator('details.cite[open] .cite-chip-webpage')).toContainText('collection/item/8');
  sql("DELETE FROM artworks WHERE slug = 'test-webpage-work'; DELETE FROM bibliography WHERE url LIKE 'https://www.test-webpage-museum.org%'");
});

// The findings follow a change made in a dialog without reloading (owner 2026-11-06): "Yes, it still does" clears the
// "Changed since cited" warning from the Data quality box once the entry is checked again.
test('confirming an outdated source clears the warning in the quality box without a reload', async ({ userA }) => {
  const { settled } = require('./helpers');
  sql(`DELETE FROM artworks WHERE slug = 'test-qa-refresh'; DELETE FROM bibliography WHERE slug = 'test-qa-refresh-book';
       INSERT INTO bibliography (slug, kind, name, year) VALUES ('test-qa-refresh-book', 'book', 'Test Refresh Book', '2001');
       INSERT INTO artworks (slug, title, kind, medium) VALUES ('test-qa-refresh', 'Test QA Refresh', 'painting', 'Oil on canvas');
       INSERT INTO citations (entity_type, entity_id, field, source_id, cited_value)
         VALUES ('artwork', entity_id('artwork', 'test-qa-refresh'), 'medium', entity_id('source', 'test-qa-refresh-book'), '{"medium": "Tempera on panel"}')`);
  await settled();
  await userA.goto('/artworks/test-qa-refresh');
  await expect(userA.locator('.qa-slot .qa-box')).toContainText('Changed since cited');
  const medium = userA.locator('dt:has-text("Medium") + dd');
  await medium.locator('details.cite > summary').click();
  await userA.locator('details.cite[open] .cite-confirm button').click();
  await expect(userA.locator('details.cite[open] .cite-status')).toHaveText(/still supports/);
  await expect(userA.locator('.qa-slot')).not.toContainText('Changed since cited', { timeout: 10000 });   // no reload
  sql("DELETE FROM artworks WHERE slug = 'test-qa-refresh'; DELETE FROM bibliography WHERE slug = 'test-qa-refresh-book'");
});

test('an own assumption (255): added in the sources dialog, shown as "Assumption by <public name>" with the reasoning — no source', async ({ userA, request }) => {
  const api = async (path) => (await request.get(`${API}${path}`, { headers: { Host: 'api.localhost' } })).json();
  sql("DELETE FROM citations WHERE assumed_by IS NOT NULL AND entity_type = 'artist' AND entity_id = entity_id('artist', 'vincent-van-gogh')");
  await userA.goto('/artists/vincent-van-gogh');
  const dd = userA.locator('dt:has-text("Death") + dd');
  await dd.locator('details.cite > summary').first().click();
  const panel = dd.locator('details.cite .cite-panel').first();
  await panel.locator('.cite-assume > summary').click();
  // an assumption stands on its own: not together with a source
  await panel.locator('input[name=url]').fill('https://example.org/page');
  await panel.locator('textarea[name=assumption]').fill('Died where his last letters were written');
  await panel.locator('.cite-submit').click();
  await expect(dd.locator('.cite-status').first()).toContainText('An assumption stands on its own');
  await panel.locator('input[name=url]').fill('');
  await panel.locator('.cite-submit').click();
  await expect(dd.locator('.cite-status').first()).toHaveText('Assumption added.');
  await expect(dd.locator('summary .cite-badge.cite-assumption').first()).toHaveText('A');
  const row = sql(`SELECT c.note || ' | ' || coalesce(u.public_name, 'an editor of this site') FROM citations c JOIN admin_users u ON u.id = c.assumed_by
                   WHERE c.entity_type = 'artist' AND c.entity_id = entity_id('artist', 'vincent-van-gogh') AND c.field = 'death'`);
  const [why, name] = row.split(' | ');
  expect(why).toBe('Died where his last letters were written');
  await expect(dd.locator('.cite-panel li').filter({ hasText: `Assumption by ${name}` })).toContainText('Why: Died where his last letters were written');
  // the API: kind "assumption", whose (public name, never the login), why — and no reliability: it is not a source
  const v = await api('/artists/vincent-van-gogh');
  expect(v.sources.death.find((c) => c.kind === 'assumption')).toEqual({ kind: 'assumption', reliability: null, text: `Assumption by ${name}`,
    assumed_by: name, locator: null, url: null, accessed: null, note: 'Died where his last letters were written', outdated: false });
  // a second one by the same account replaces the reasoning (one per account and target)
  await userA.goto('/artists/vincent-van-gogh');
  await dd.locator('details.cite > summary').first().click();
  await panel.locator('.cite-assume > summary').click();
  await panel.locator('textarea[name=assumption]').fill('Auvers: his grave is there');
  await panel.locator('.cite-submit').click();
  await expect(dd.locator('.cite-status').first()).toHaveText('Assumption added.');
  expect(sql(`SELECT string_agg(note, ' | ') FROM citations WHERE assumed_by IS NOT NULL AND entity_type = 'artist' AND entity_id = entity_id('artist', 'vincent-van-gogh')`))
    .toBe('Auvers: his grave is there');
  sql("DELETE FROM citations WHERE assumed_by IS NOT NULL AND entity_type = 'artist' AND entity_id = entity_id('artist', 'vincent-van-gogh')");
});

test('resting only on Wikidata or Wikipedia (274): fields, relationships, names and footnotes per entry; a Wikipedia article never counts as more than a database', async () => {
  sql(`INSERT INTO artists (slug, name, birth, birth_label, biography_md) VALUES ('wiki-only-test', 'Wiki Only Test', '[1850-01-01,1851-01-01)', '1850',
         'Born in a village.[[source/wikipedia-en-wiki-only-test|the article]]');
       INSERT INTO bibliography (slug, kind, name, url, reliability) VALUES
         ('wikipedia-en-wiki-only-test', 'web', 'Wiki Only Test – Wikipedia', 'https://en.wikipedia.org/wiki/Wiki_Only_Test', 'institution'),
         ('museum-wiki-only-test', 'web', 'A museum', 'https://museum.example/', NULL);
       INSERT INTO citations (entity_type, entity_id, field, source_id, cited_value)
         SELECT 'artist', entity_id('artist', 'wiki-only-test'), 'birth', entity_id('source', 'wikipedia-en-wiki-only-test'), field_value(er.r, f.cols)
         FROM entity_rows er JOIN citable_fields f ON f.entity_type = er.type AND f.field = 'birth'
         WHERE er.type = 'artist' AND er.id = entity_id('artist', 'wiki-only-test');
       INSERT INTO relationships (subject_type, subject_id, relationship_type, object_type, object_id)
         VALUES ('artist', entity_id('artist', 'wiki-only-test'), 'influenced_by', 'artist', entity_id('artist', 'vincent-van-gogh'));
       INSERT INTO citations (relationship_id, wikidata_item, wikidata_property)
         SELECT id, 'Q1', 'P737' FROM relationships WHERE subject_id = entity_id('artist', 'wiki-only-test') AND subject_type = 'artist'`);
  const detail = () => sql(`SELECT coalesce(detail, '') FROM quality_issues_live WHERE check_id = 'wiki_sourced' AND entity_type = 'artist'
                            AND entity_id = entity_id('artist', 'wiki-only-test')`);
  // the Wikipedia article was entered as "institution": still a database (W), so the field is not well sourced
  expect(sql(`SELECT source_reliability(b) FROM bibliography b WHERE slug = 'wikipedia-en-wiki-only-test'`)).toBe('database');
  await settled();   // the text's footnotes are stored by the worker (content_links_stored)
  expect(detail()).toBe('only Wikidata: 1 relationship · only Wikipedia: birth · Wikipedia cited in the text (1 source)');
  // a museum's page beside Wikipedia: the birth date no longer rests on Wikipedia alone
  sql(`INSERT INTO citations (entity_type, entity_id, field, source_id, cited_value)
         SELECT 'artist', entity_id('artist', 'wiki-only-test'), 'birth', entity_id('source', 'museum-wiki-only-test'), cited_value
         FROM citations WHERE entity_id = entity_id('artist', 'wiki-only-test') AND entity_type = 'artist' AND field = 'birth'`);
  expect(detail()).toBe('only Wikidata: 1 relationship · Wikipedia cited in the text (1 source)');
  sql(`DELETE FROM artists WHERE slug = 'wiki-only-test';
       DELETE FROM bibliography WHERE slug IN ('wikipedia-en-wiki-only-test', 'museum-wiki-only-test')`);
});
