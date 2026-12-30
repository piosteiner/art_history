// "Data model and ontology" (/ontology, API /v1/ontology, migration 277): each part of the data model with the concept
// of CIDOC CRM / Linked Art … it corresponds to, how closely, and our own concepts with their reason. The API's answer
// is a small sample here (the live API may not have the route yet when the site is built).
import { expect, test } from './fixtures';

const SAMPLE = {
  schemes: [
    { code: 'crm', name: 'CIDOC CRM', version: '7.1.3', url: 'https://cidoc-crm.org/Version/version-7.1.3', note: 'The reference model.' },
    { code: 'la', name: 'Linked Art', version: '1.0', url: 'https://linked.art/model/', note: null },
  ],
  elements: [
    { kind: 'entry_type', element: 'artwork', label: null, mappings: [
      { scheme: 'la', match: 'exact', target: 'HumanMadeObject', uri: 'http://www.cidoc-crm.org/cidoc-crm/E22_Human-Made_Object', path: null, note: null },
      { scheme: 'crm', match: 'close', target: 'E22 Human-Made Object', uri: 'http://www.cidoc-crm.org/cidoc-crm/E22_Human-Made_Object', path: null, note: 'A single physical work.' }] },
    { kind: 'relationship', element: 'born_in', label: 'born in', mappings: [
      { scheme: 'crm', match: 'exact', target: 'P7 took place at', uri: 'http://www.cidoc-crm.org/cidoc-crm/P7_took_place_at', path: 'E21 —P98i was born→ E67 Birth —P7→ E53', note: null }] },
    { kind: 'relationship', element: 'branch_in', label: 'has a branch in', mappings: [
      { scheme: 'crm', match: 'close', target: 'P74 has current or former residence', uri: 'http://www.cidoc-crm.org/cidoc-crm/P74_has_current_or_former_residence', path: null, note: null }] },
    { kind: 'relationship', element: 'contemporary_of', label: 'contemporary of', mappings: [
      { scheme: 'crm', match: 'own', target: null, uri: null, path: null, note: 'An editorial pointer; CRM has no property for it.' }] },
  ],
  counts: { exact: 2, close: 1, own: 1 },
  unmapped: [],
};

test('ontology page: matches by kind, sorted by the name shown, paths and own concepts; linked from the Reference menu', async ({ page }) => {
  await page.route(/\/v1\/ontology$/, (route) => route.fulfill({ json: SAMPLE }));
  await page.goto('/glossary');
  await page.locator('#nav .nav-menu-button', { hasText: 'Reference' }).click();
  await page.locator('#nav a[href="/ontology"]').click();
  await expect(page.locator('h1')).toHaveText('Data model and ontology');
  await expect(page).toHaveTitle(/Data model and ontology/);
  await expect(page.locator('.onto-summary p').first()).toContainText('4 elements');
  // relationships by their names: "born in", "contemporary of", "has a branch in" (not by code: branch_in before contemporary_of)
  const rel = page.locator('#relationship');
  await expect(rel.locator('h2')).toContainText('Relationships (3)');
  await expect(rel.locator('td:first-child b')).toHaveText(['born in', 'contemporary of', 'has a branch in']);
  const born = rel.locator('tr', { hasText: 'born in' });
  await expect(born.locator('.onto-match')).toHaveText('✓ exact');
  await expect(born.locator('a')).toHaveAttribute('href', 'http://www.cidoc-crm.org/cidoc-crm/P7_took_place_at');
  await expect(born.locator('.onto-path')).toContainText('E67 Birth');
  const own = rel.locator('tr', { hasText: 'contemporary of' });
  await expect(own.locator('.onto-match')).toHaveText('◆ own');
  await expect(own).toContainText('CRM has no property for it');
  // an entry type with two standards: the best match first, the second row without the name again
  const art = page.locator('#entry-type tbody tr');
  await expect(art).toHaveCount(2);
  await expect(art.nth(0).locator('td').first()).toHaveText('Artwork');
  await expect(art.nth(1)).toHaveClass(/onto-more/);
  await expect(page.locator('#standards dt').first()).toContainText('CIDOC CRM 7.1.3');
  await expect(page.locator('.site-footer a[href="/ontology"]')).toHaveText('Data model');
});

test('ontology page: how far the vocabulary numbers reach (AAT, TGN, Iconclass — API 280)', async ({ page }) => {
  await page.route(/\/v1\/ontology$/, (route) => route.fulfill({ json: { ...SAMPLE, vocabularies: [
    { authority: 'aat', name: 'Getty AAT (Art & Architecture Thesaurus)', type: 'term', category: 'material', entries: 234, numbered: 117, exact: 110 },
    { authority: 'aat', name: 'Getty AAT (Art & Architecture Thesaurus)', type: 'movement', category: null, entries: 192, numbered: 0, exact: 0 },
    { authority: 'tgn', name: 'Getty TGN (Thesaurus of Geographic Names)', type: 'place', category: null, entries: 1814, numbered: 900, exact: 900 },
  ] } }));
  await page.goto('/ontology');
  const rows = page.locator('#vocabularies tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('material (glossary)');
  await expect(rows.nth(0)).toContainText('117 of 234');
  await expect(rows.nth(0)).toContainText('50 %');
  await expect(rows.nth(1)).toHaveClass(/onto-more/);       // the vocabulary named once
  await expect(rows.nth(1)).toContainText('movements');
  await expect(rows.nth(2)).toContainText('Getty TGN');
  await expect(page.locator('.onto-toc a[href="#vocabularies"]')).toBeVisible();
});
