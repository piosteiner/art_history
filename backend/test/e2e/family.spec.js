// Family ties and the family tree (migration 261): the kind of a tie chosen in the relationship form (only the
// chosen type's kinds), stored, refused on the wrong type by the composite foreign key, shown on the entry and in
// /v1/family with the tree's people, generations and gaps.
const { test, expect, sql, settled, API } = require('./helpers');

const openForm = (page) => page.locator('details:has(> summary:has-text("+ Add relationship"))').evaluate((d) => { d.open = true; });

test.afterAll(() => {
  sql(`DELETE FROM relationships WHERE relationship_type IN ('child_of', 'sibling_of', 'married_to')
         AND (subject_id IN (entity_id('artist', 'katsushika-hokusai'), entity_id('person', 'theo-van-gogh'), entity_id('artist', 'vincent-van-gogh'))
           OR object_id IN (entity_id('artist', 'vincent-van-gogh')))`);
  sql("DELETE FROM people WHERE slug = 'test-adoptive-father'");
});

test('a kind of tie: the menu of the chosen type, stored and shown; the tree around the person', async ({ userA, request }) => {
  await userA.goto('/artists/katsushika-hokusai');
  await openForm(userA);
  await userA.selectOption('#r-type', 'child_of');
  // only child_of's kinds are offered while "child of" is chosen
  await expect(userA.locator('[data-kinship-for="child_of"]')).toBeVisible();
  await expect(userA.locator('[data-kinship-for="married_to"]').first()).toBeHidden();
  await userA.fill('#r-to', 'new:person:Test Adoptive Father');
  await userA.keyboard.press('Escape');
  await userA.selectOption('#r-kin-child_of', 'adopted_heir');
  await Promise.all([userA.waitForNavigation(), userA.click('form[action$="/relationships"] button:has-text("Add")')]);
  await expect(userA).toHaveURL(/done=rel-added/);
  expect(sql(`SELECT kinship FROM relationships WHERE relationship_type = 'child_of'
              AND subject_id = entity_id('artist', 'katsushika-hokusai')`)).toBe('adopted_heir');
  await expect(userA.locator('main')).toContainText('adopted heir');

  // the wrong kind for the type is refused by the database itself
  expect(() => sql(`UPDATE relationships SET kinship = 'morganatic' WHERE relationship_type = 'child_of'
                    AND subject_id = entity_id('artist', 'katsushika-hokusai')`)).toThrow(/kinship_fkey|foreign key/);

  await settled();
  const tree = await (await request.get(`${API}/family/artists/katsushika-hokusai`, { headers: { Host: 'api.localhost' } })).json();
  expect(tree.root).toBe('artist/katsushika-hokusai');
  expect(tree.people.map((p) => [p.slug, p.generation])).toEqual(expect.arrayContaining([['katsushika-hokusai', 0], ['test-adoptive-father', -1]]));
  const father = tree.people.find((p) => p.slug === 'test-adoptive-father');
  expect(father.parents).toBe(0);   // the site marks the gap above him
  const link = tree.links.find((l) => l.type === 'child_of');
  expect(link).toEqual(expect.objectContaining({ from: 'artist/katsushika-hokusai', to: 'person/test-adoptive-father',
    kinship: expect.objectContaining({ code: 'adopted_heir', tag: 'adopted heir', line: 'dashed' }) }));
  // the entry's relationships read with the kind: "adopted heir of"
  const detail = await (await request.get(`${API}/artists/katsushika-hokusai`, { headers: { Host: 'api.localhost' } })).json();
  expect(detail.relationships.find((r) => r.type === 'child_of')).toEqual(expect.objectContaining({ label: 'adopted heir of',
    kinship: expect.objectContaining({ code: 'adopted_heir' }) }));
});

test('a marriage that ended: "Ended" only for married to, stored; siblings join the tree', async ({ userA, request }) => {
  await userA.goto('/people/theo-van-gogh');
  await openForm(userA);
  await userA.selectOption('#r-type', 'sibling_of');
  await expect(userA.locator('#r-ended')).toBeHidden();
  await userA.fill('#r-to', 'artist/vincent-van-gogh');
  await userA.keyboard.press('Escape');
  await userA.selectOption('#r-kin-sibling_of', 'full');
  await Promise.all([userA.waitForNavigation(), userA.click('form[action$="/relationships"] button:has-text("Add")')]);
  await expect(userA).toHaveURL(/done=rel-added/);
  expect(sql(`SELECT kinship FROM relationships WHERE relationship_type = 'sibling_of'
              AND entity_id('person', 'theo-van-gogh') IN (subject_id, object_id)`)).toBe('full');
  // ended_by belongs to marriages only
  expect(() => sql(`UPDATE relationships SET ended_by = 'divorce' WHERE relationship_type = 'sibling_of'
                    AND entity_id('person', 'theo-van-gogh') IN (subject_id, object_id)`)).toThrow(/ended_by_marriage|check constraint/);
  await settled();
  const tree = await (await request.get(`${API}/family/people/theo-van-gogh`, { headers: { Host: 'api.localhost' } })).json();
  expect(tree.people.map((p) => p.slug)).toEqual(expect.arrayContaining(['theo-van-gogh', 'vincent-van-gogh']));
});
