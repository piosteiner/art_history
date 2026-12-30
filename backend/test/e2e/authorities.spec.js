// Reference records (authority files) and the comparison with the GND (migration 053; src/admin/identifiers.js, gnd.js).
const { test, expect, sql, submitForm, API } = require('./helpers');

const api = async (request, path) => (await request.get(`${API}${path}`, { headers: { Host: 'api.localhost' } })).json();
const apply = (page) => Promise.all([page.waitForNavigation(), page.click('.wd-form .sticky-actions button')]);

test.afterAll(() => {
  // (deleting the artist deletes its relationships too — the generic delete trigger)
  sql(`DELETE FROM artists WHERE slug = 'claude-monet-gnd'; DELETE FROM entry_identifiers;
       DELETE FROM citations WHERE source_id = entity_id('source', 'gnd'); DELETE FROM live_docs WHERE entity_type = 'artist';
       DELETE FROM bibliography WHERE slug = 'gnd'`);  // the comparison created it in this (emptied) test database
});

test('reference records: a number or the record\'s link; one number names one entry; links in the API', async ({ userA, request }) => {
  sql("DELETE FROM entry_identifiers");
  await userA.goto('/artists/paul-gauguin/edit');   // added and removed on the edit page, under the Wikidata id
  const section = userA.locator('#reference-records');
  await section.locator('summary:has-text("+ Add a reference record")').click();
  await section.locator('select[name=authority]').selectOption('gnd');
  await section.locator('input[name=value]').fill('https://portal.dnb.de/opac.htm?method=simpleSearch&cqlMode=true&query=nid%3D118538489');
  await Promise.all([userA.waitForNavigation(), section.locator('button:has-text("Add")').click()]);
  await expect(userA).toHaveURL(/\/artists\/paul-gauguin\/edit\?done=id-added/);
  await expect(section.locator('a[href="https://d-nb.info/gnd/118538489"]')).toHaveText('118538489 ↗');   // the number from the link
  expect(await userA.evaluate(() => [...document.querySelector('form[data-collab]').elements].some((el) => el.name === 'authority'))).toBe(false);
  // the entry's page lists it, with the comparison, and links to the edit page
  await userA.goto('/artists/paul-gauguin');
  await expect(section.locator('a[href="https://d-nb.info/gnd/118538489"]')).toBeVisible();
  await expect(section.locator('a:has-text("Compare with the GND…")')).toBeVisible();
  await expect(section.locator('button:has-text("remove")')).toHaveCount(1);       // and removes or adds there too (2026-12-28)

  // the same number on another entry: refused, naming the entry it belongs to
  await userA.goto('/artists/vincent-van-gogh/edit');
  await userA.locator('#reference-records summary:has-text("+ Add a reference record")').click();
  await userA.locator('#reference-records select[name=authority]').selectOption('gnd');
  await userA.locator('#reference-records input[name=value]').fill('118538489');
  await Promise.all([userA.waitForNavigation(), userA.locator('#reference-records button:has-text("Add")').click()]);
  await expect(userA.locator('.flash.error')).toContainText('is already the number of “Paul Gauguin”');
  // not a ULAN number: refused
  await userA.goto('/artists/vincent-van-gogh/edit');
  await userA.locator('#reference-records summary:has-text("+ Add a reference record")').click();
  await userA.locator('#reference-records select[name=authority]').selectOption('ulan');
  await userA.locator('#reference-records input[name=value]').fill('12345');
  await Promise.all([userA.waitForNavigation(), userA.locator('#reference-records button:has-text("Add")').click()]);
  await expect(userA.locator('.flash.error')).toContainText('12345 is not a Getty ULAN number');

  const g = await api(request, '/artists/paul-gauguin');
  expect(g.identifiers).toEqual([{ authority: 'gnd', name: 'GND (Deutsche Nationalbibliothek)', value: '118538489', match: 'exact', url: 'https://d-nb.info/gnd/118538489' }]);
  // removed on the edit page
  await userA.goto('/artists/paul-gauguin/edit');
  await Promise.all([userA.waitForNavigation(), userA.locator('#reference-records button:has-text("remove")').click()]);
  await expect(userA).toHaveURL(/\/edit\?done=id-deleted/);
  expect(sql("SELECT count(*) FROM entry_identifiers")).toBe('0');
  sql("DELETE FROM entry_identifiers");
});

test('Wikidata brings the numbers; the GND comparison: agreeing values cited, others taken and cited, relationships found by name', async ({ userA }) => {
  sql(`DELETE FROM entry_identifiers; DELETE FROM artists WHERE slug IN ('claude-monet-gnd', 'claude-monet');
       INSERT INTO artists (slug, name, wikidata_id, birth, birth_label) VALUES ('claude-monet-gnd', 'Claude Monet', 'Q100', '[1840-11-14,1840-11-15)', '14 November 1840')`);
  await userA.goto('/artists/claude-monet-gnd/wikidata');
  const ids = userA.locator('.wd-ids');
  await expect(ids).toContainText('GND (Deutsche Nationalbibliothek)');
  await expect(ids.locator('input[name="idf.gnd"]')).toBeChecked();          // we have none: pre-ticked
  await expect(ids.locator('input[name="idf.ulan"]')).toBeChecked();
  await userA.uncheck('input[name="take.death"][value=take]').catch(() => {});
  await userA.locator('.wd-table tbody tr', { hasText: 'Death' }).first().locator('input[value=keep], input[value=later]').first().check();
  await apply(userA);
  expect(sql(`SELECT string_agg(authority || ' ' || value, ', ' ORDER BY authority) FROM entry_identifiers WHERE entity_type = 'artist'
              AND entity_id = entity_id('artist', 'claude-monet-gnd')`)).toBe('gnd 118583123, ulan 500018666');
  sql("DELETE FROM live_docs WHERE entity_type = 'artist'; UPDATE artists SET death = NULL, death_label = NULL WHERE slug = 'claude-monet-gnd'");

  // the GND: birth the same → cited at once; death new → taken; Paris (ours by name) and Vincent van Gogh ("Gogh, Vincent van")
  await userA.goto('/artists/claude-monet-gnd');
  await Promise.all([userA.waitForNavigation(), userA.click('a:has-text("Compare with the GND…")')]);
  const row = (text) => userA.locator('.wd-table tbody tr', { hasText: text }).first();
  await expect(row('Birth').locator('input[name="cite.birth"]')).toBeChecked();   // the same: cited unless unticked
  await expect(row('Death').locator('input[value=take]')).toBeChecked();
  await expect(row('born in')).toContainText('Paris');
  await expect(row('died in')).toContainText('not found in OpenStreetMap');        // Giverny: not one of ours, nor found
  await expect(row('born in').locator('input[value=add]')).toBeChecked();            // ticked by default
  await expect(row('collaborated with').locator('input[value=add]')).toBeChecked();
  await apply(userA);
  await expect(userA).toHaveURL(/\/artists\/claude-monet-gnd\/edit\?done=gnd/);
  await expect(userA.locator('#f-death')).toHaveValue('1926-12-05');
  await submitForm(userA);                                                          // Publish
  await expect(userA).toHaveURL(/\/artists\/claude-monet-gnd\?done=published/);

  const cited = sql(`SELECT string_agg(c.field || ' ' || b.slug || ' ' || c.url || ' ' || (c.pending IS NULL), ', ' ORDER BY c.field)
    FROM citations c JOIN bibliography b ON b.id = c.source_id WHERE c.entity_type = 'artist' AND c.entity_id = entity_id('artist', 'claude-monet-gnd')`);
  expect(cited).toBe('birth gnd https://d-nb.info/gnd/118583123 true, death gnd https://d-nb.info/gnd/118583123 true');
  // (collaborated_with is symmetric: stored in one direction, either may be the subject)
  const me = "('artist', entity_id('artist', 'claude-monet-gnd'))";
  expect(sql(`SELECT string_agg(r.relationship_type || ' ' || o.slug, ', ' ORDER BY r.relationship_type) FROM relationships r
    JOIN entity_index o ON (o.type, o.id) = CASE WHEN (r.subject_type, r.subject_id) = ${me} THEN (r.object_type, r.object_id) ELSE (r.subject_type, r.subject_id) END
    JOIN citations c ON c.relationship_id = r.id
    WHERE ((r.subject_type, r.subject_id) = ${me} OR (r.object_type, r.object_id) = ${me}) AND c.source_id = entity_id('source', 'gnd')`))
    .toBe('born_in paris, collaborated_with vincent-van-gogh');
  // Van Gogh, found by his name, now has his GND number: the next comparison finds him exactly
  expect(sql("SELECT value FROM entry_identifiers WHERE authority = 'gnd' AND entity_id = entity_id('artist', 'vincent-van-gogh') AND entity_type = 'artist'"))
    .toBe('118583174');
  // GND counts as an institution's source: these fields are no longer "only Wikidata or nothing"
  expect(sql(`SELECT coalesce(detail, '') FROM quality_issues_live WHERE check_id = 'weakly_sourced' AND entity_type = 'artist'
              AND entity_id = entity_id('artist', 'claude-monet-gnd')`)).toBe('');
});

test('DoME (099): the artist number from a pasted DoME link, linked to the record', async ({ userA }) => {
  sql("DELETE FROM entry_identifiers WHERE authority = 'dome'");
  await userA.goto('/artists/vincent-van-gogh/edit');
  const section = userA.locator('#reference-records');
  await section.locator('summary:has-text("+ Add a reference record")').click();
  await section.locator('select[name=authority]').selectOption('dome');
  await section.locator('input[name=value]').fill('https://exhibitions.univie.ac.at/person/401');
  await Promise.all([userA.waitForNavigation(), section.locator('button:has-text("Add")').click()]);
  await expect(userA).toHaveURL(/done=id-added/);
  await expect(section.locator('a[href="https://exhibitions.univie.ac.at/person/401"]')).toHaveText('401 ↗');
  // not a DoME number: refused
  await userA.goto('/artists/paul-gauguin/edit');
  await userA.locator('#reference-records summary:has-text("+ Add a reference record")').click();
  await userA.locator('#reference-records select[name=authority]').selectOption('dome');
  await userA.locator('#reference-records input[name=value]').fill('abc');
  await Promise.all([userA.waitForNavigation(), userA.locator('#reference-records button:has-text("Add")').click()]);
  await expect(userA.locator('.flash.error')).toBeVisible();
  sql("DELETE FROM entry_identifiers WHERE authority = 'dome'");
});

test('WPI (181): a work\'s number in the Wildenstein Plattner Institute\'s catalogues, from a pasted link', async ({ userA }) => {
  sql("DELETE FROM entry_identifiers WHERE authority = 'wpi'");
  await userA.goto('/artworks/sunflowers-national-gallery/edit');
  const section = userA.locator('#reference-records');
  await section.locator('summary:has-text("+ Add a reference record")').click();
  await section.locator('select[name=authority]').selectOption('wpi');
  // the catalogue entry's address, also with something after the number
  await section.locator('input[name=value]').fill('https://digitalprojects.wpi.art/artworks/71610/deux-tahitiennes-sur-la-plage');
  await Promise.all([userA.waitForNavigation(), section.locator('button:has-text("Add")').click()]);
  await expect(userA).toHaveURL(/done=id-added/);
  await expect(section.locator('a[href="https://digitalprojects.wpi.art/artworks/71610"]')).toHaveText('71610 ↗');
  // only for artworks (the catalogues themselves are sources to cite — the test database loads its own sources)
  expect(sql("SELECT entity_types::text FROM authorities WHERE code = 'wpi'")).toBe('{artwork}');
  sql("DELETE FROM entry_identifiers WHERE authority = 'wpi'");
});

test('national museums of Japan (254): ColBase, e-Museum and TNM numbers from pasted links, linked and in the API', async ({ userA, request }) => {
  const { API } = require('./helpers');
  sql("DELETE FROM entry_identifiers WHERE authority IN ('colbase', 'emuseum', 'tnm')");
  await userA.goto('/artworks/sunflowers-national-gallery/edit');
  const section = userA.locator('#reference-records');
  for (const [code, link] of [['colbase', 'https://colbase.nich.go.jp/collection_items/tnm/H-4445?locale=en'],
    ['emuseum', 'https://emuseum.nich.go.jp/detail?content_base_id=100198&content_pict_id=0&langId=en'],
    ['tnm', 'https://www.tnm.jp/modules/r_collection/index.php?controller=dtl&colid=H4445']]) {
    await section.locator('summary:has-text("+ Add a reference record")').click();
    await section.locator('select[name=authority]').selectOption(code);
    await section.locator('input[name=value]').fill(link);
    await Promise.all([userA.waitForNavigation(), section.locator('button:has-text("Add")').click()]);
    await expect(userA).toHaveURL(/done=id-added/);
  }
  await expect(section.locator('a[href="https://colbase.nich.go.jp/collection_items/tnm/H-4445?locale=en"]')).toHaveText('tnm/H-4445 ↗');
  await expect(section.locator('a[href="https://emuseum.nich.go.jp/detail?content_base_id=100198&langId=en"]')).toHaveText('100198 ↗');
  await expect(section.locator('a[href="https://www.tnm.jp/modules/r_collection/index.php?controller=dtl&colid=H4445"]')).toHaveText('H4445 ↗');
  const w = await (await request.get(`${API}/artworks/sunflowers-national-gallery`, { headers: { Host: 'api.localhost' } })).json();
  expect(w.identifiers.map((i) => i.authority).sort()).toEqual(expect.arrayContaining(['colbase', 'emuseum', 'tnm']));
  sql("DELETE FROM entry_identifiers WHERE authority IN ('colbase', 'emuseum', 'tnm')");
});

test('vocabulary numbers (280): AAT, TGN, Iconclass with how closely they match; only exact numbers are unique', async ({ userA, request }) => {
  sql("DELETE FROM entry_identifiers WHERE authority IN ('aat', 'tgn', 'iconclass')");
  const add = async (path, code, value, match) => {
    await userA.goto(path);
    const section = userA.locator('#reference-records');
    await section.locator('summary:has-text("+ Add a reference record")').click();
    await section.locator('select[name=authority]').selectOption(code);
    await section.locator('input[name=value]').fill(value);
    if (match) await section.locator('select[name=match]').selectOption(match);
    await Promise.all([userA.waitForNavigation(), section.locator('button:has-text("Add")').click()]);
  };
  // a term: the AAT number from Getty's page address, an exact match (the test database's few terms)
  await add('/glossary/painting/edit', 'aat', 'https://www.getty.edu/research/vocabularies/aat/300033618');
  await expect(userA).toHaveURL(/done=id-added/);
  // a narrower term under the same AAT concept: allowed as "their concept is broader", refused as exact
  await add('/glossary/woodblock-print/edit', 'aat', '300033618');
  await expect(userA.locator('.flash.error')).toContainText('is already the number of “painting”');
  await add('/glossary/woodblock-print/edit', 'aat', '300033618', 'broader');
  await expect(userA).toHaveURL(/done=id-added/);
  await expect(userA.locator('#reference-records')).toContainText('their concept is broader');
  // Iconclass: a notation with a name in brackets, pasted as Iconclass's encoded page address
  await add('/glossary/cycle/edit', 'iconclass', 'https://iconclass.org/en/95A%28ACHILLES%2921');
  await expect(userA).toHaveURL(/done=id-added/);
  // TGN for a place; the match select is offered only where a vocabulary is
  await add('/places/arles/edit', 'tgn', '7008320');
  await expect(userA).toHaveURL(/done=id-added/);
  await userA.goto('/artists/paul-gauguin/edit');
  await expect(userA.locator('#reference-records select[name=match]')).toHaveCount(0);

  const print = await (await request.get(`${API}/glossary/woodblock-print`, { headers: { Host: 'api.localhost' } })).json();
  expect(print.identifiers).toEqual([{ authority: 'aat', name: 'Getty AAT (Art & Architecture Thesaurus)', value: '300033618', match: 'broader', url: 'https://vocab.getty.edu/aat/300033618' }]);
  const cycle = await (await request.get(`${API}/glossary/cycle`, { headers: { Host: 'api.localhost' } })).json();
  expect(cycle.identifiers[0]).toMatchObject({ authority: 'iconclass', value: '95A(ACHILLES)21', url: 'https://iconclass.org/95A(ACHILLES)21' });
  sql("DELETE FROM entry_identifiers WHERE authority IN ('aat', 'tgn', 'iconclass')");
});
