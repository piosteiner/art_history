// Duplicates (migration 044, src/admin/duplicates.js): hard rules, evidence instead of names alone, "not the same"
// remembered, and merging.
const { test, expect, sql, submitForm, settled, API } = require('./helpers');

test.afterAll(() => {
  sql(`DELETE FROM quality_acks WHERE check_id = 'possible_duplicate';
       DELETE FROM artworks WHERE slug IN ('untitled-test-a', 'untitled-test-b', 'starry-night-copy', 'merge-test-work');
       DELETE FROM artists WHERE slug IN ('paul-gauguin-2', 'vincent-van-gogh-dup');
       DELETE FROM slug_history WHERE old_slug IN ('vincent-van-gogh-dup', 'met-museum-dup')`);
});

test('a likely duplicate: shown while typing, Create asks; "it\'s a different one" creates it and is remembered', async ({ userA }) => {
  await userA.goto('/artists/new');
  await userA.fill('#f-name', 'Paul Gauguin');
  const box = userA.locator('.dup-live');
  await expect(box).toContainText('Already here?');
  await expect(box).toContainText('Paul Gauguin');
  await expect(box).toContainText('same name');
  await expect(box).toContainText('probably the same');

  await userA.fill('#f-slug', 'paul-gauguin-2');
  await submitForm(userA);
  await expect(userA.locator('.dup-confirm')).toContainText('This may already exist');
  expect(sql("SELECT count(*) FROM artists WHERE slug = 'paul-gauguin-2'")).toBe('0');  // rolled back
  await userA.check('input[name="dup.ok"]');
  await submitForm(userA);
  await expect(userA).toHaveURL(/\/artists\/paul-gauguin-2\?done=created/);
  // the pair is "not the same" from now on: no question, no quality warning
  expect(sql(`SELECT count(*) FROM duplicate_candidates('artist', entity_id('artist', 'paul-gauguin-2'))`)).toBe('0');
  expect(sql(`SELECT note FROM quality_acks WHERE check_id = 'possible_duplicate'`)).toBe('confirmed as different when it was created');

  // born 1950: not the painter (born 1848) — only the new one without dates may still be the same
  await userA.goto('/artists/new');
  await userA.fill('#f-name', 'Paul Gauguin');
  await userA.fill('#f-birth', '1950');
  await userA.fill('#f-slug', 'paul-gauguin-3');
  await submitForm(userA);
  await expect(userA.locator('.dup-confirm li')).toHaveCount(1);
  await expect(userA.locator('.dup-confirm')).toContainText('(paul-gauguin-2)');
  await userA.check('input[name="dup.ok"]');
  await submitForm(userA);
  await expect(userA).toHaveURL(/\/artists\/paul-gauguin-3\?done=created/);
  sql("DELETE FROM artists WHERE slug = 'paul-gauguin-3'");
});

test('"Untitled" is no evidence: other creator → created; same creator and dimensions → asked', async ({ userA }) => {
  sql(`INSERT INTO artworks (slug, title, creator_id, height_cm, width_cm) VALUES ('untitled-test-a', 'Untitled', entity_id('artist', 'katsushika-hokusai'), 25, 37)`);
  await settled();   // its fingerprint for the duplicate check comes from the derived-data worker (125)
  const newUntitled = async (slug, creator) => {
    await userA.goto('/artworks/new');
    await userA.fill('#f-title', 'Untitled');
    await userA.fill('#f-slug', slug);
    await userA.fill('#f-creator', creator);
    await userA.keyboard.press('Escape');
    await userA.fill('input[name="f.dimensions_h"]', '25');
    await userA.fill('input[name="f.dimensions_w"]', '37');
    await submitForm(userA);
  };
  await newUntitled('untitled-test-b', 'vincent-van-gogh');
  await expect(userA).toHaveURL(/\/artworks\/untitled-test-b\?done=created/);
  sql("DELETE FROM artworks WHERE slug = 'untitled-test-b'");
  await settled();   // the worker re-reads the first "Untitled" after the other one came and went (failed once when not waited for)
  await newUntitled('untitled-test-b', 'katsushika-hokusai');
  await expect(userA.locator('.dup-confirm')).toContainText('same creator, same dimensions');
});

test('hard rule: an inventory number exists once per collection — shown as "already exists", no way around it', async ({ userA }) => {
  sql("UPDATE artworks SET inventory_number = '472.1941' WHERE slug = 'the-starry-night'");
  await userA.goto('/artworks/new');
  await userA.fill('#f-title', 'Starry Night copy');
  await userA.fill('#f-slug', 'starry-night-copy');
  await userA.fill('#f-institution', 'museum-of-modern-art');
  await userA.keyboard.press('Escape');
  await userA.fill('#f-inventory_number', '472.1941');
  await expect(userA.locator('.dup-live')).toContainText('same inventory number in the same collection');
  await submitForm(userA);
  await expect(userA.locator('.dup-confirm')).toContainText('The Starry Night');
  await expect(userA.locator('.dup-confirm input[name="dup.ok"]')).toHaveCount(0);
  sql("UPDATE artworks SET inventory_number = NULL WHERE slug = 'the-starry-night'");
});

test('merge: preview, then everything moves to the kept entry; the old address and [[links]] lead there', async ({ userA, request }) => {
  const text = sql("SELECT translate(encode(convert_to(description_md, 'UTF8'), 'base64'), E'\\n', '') FROM movements WHERE slug = 'japonisme'");
  sql(`INSERT INTO artists (slug, name, death, death_label) VALUES ('vincent-van-gogh-dup', 'Vincent Willem van Gogh', '[1890-07-29,1890-07-30)', '1890-07-29');
       INSERT INTO artworks (slug, title, creator_id) VALUES ('untitled-test-a', 'Untitled', entity_id('artist', 'vincent-van-gogh-dup'))
         ON CONFLICT (slug) DO UPDATE SET creator_id = EXCLUDED.creator_id;
       UPDATE movements SET description_md = 'Painted by [[artist/vincent-van-gogh-dup|him]].' WHERE slug = 'japonisme'`);
  // the quality page offers it, from either side
  await userA.goto('/quality?check=possible_duplicate');
  const row = userA.locator('tr', { hasText: 'Vincent Willem van Gogh' }).first();
  await expect(row.locator('a', { hasText: 'Merge…' })).toBeVisible();
  await expect(row.locator('button', { hasText: 'Not the same' })).toBeVisible();

  await userA.goto('/artists/vincent-van-gogh-dup/merge?into=vincent-van-gogh');
  const summary = userA.locator('.merge-summary');
  await expect(summary).toContainText('1 artworks (as their creator)');
  await expect(summary).toContainText('Vincent Willem van Gogh');           // its name becomes another name
  await expect(summary).toContainText('1 text with [[links]] to it rewritten');
  expect(sql("SELECT count(*) FROM artists WHERE slug = 'vincent-van-gogh-dup'")).toBe('1');  // the preview changed nothing
  await Promise.all([userA.waitForNavigation(), userA.click('button.danger')]);
  await expect(userA).toHaveURL(/\/artists\/vincent-van-gogh\?done=merged/);

  expect(sql("SELECT a.slug FROM artworks w JOIN artists a ON a.id = w.creator_id WHERE w.slug = 'untitled-test-a'")).toBe('vincent-van-gogh');
  expect(sql("SELECT description_md FROM movements WHERE slug = 'japonisme'")).toBe('Painted by [[artist/vincent-van-gogh|him]].');
  expect(sql("SELECT names::text FROM artists WHERE slug = 'vincent-van-gogh'")).toContain('Vincent Willem van Gogh');
  expect(sql("SELECT source FROM audit_log WHERE table_name = 'artists' AND action = 'delete' ORDER BY id DESC LIMIT 1")).toBe('merge');
  const old = await request.get(`${API}/artists/vincent-van-gogh-dup`, { headers: { Host: 'api.localhost' }, maxRedirects: 0 });
  expect(old.status()).toBe(301);
  sql(`UPDATE movements SET description_md = convert_from(decode('${text}', 'base64'), 'UTF8') WHERE slug = 'japonisme';
       UPDATE artists SET names = '[]' WHERE slug = 'vincent-van-gogh'`);
});

test('different inventory numbers in one collection: two objects, however alike (water lily panels)', async () => {
  sql(`INSERT INTO artworks (slug, title, creator_id, current_institution_id, inventory_number, height_cm, width_cm) VALUES
       ('wl-test-a', 'Le Bassin aux nymphéas, le soir', entity_id('artist', 'vincent-van-gogh'), entity_id('institution', 'museum-of-modern-art'), '1952/0064', 200, 600),
       ('wl-test-b', 'Le Bassin aux nymphéas avec iris', entity_id('artist', 'vincent-van-gogh'), entity_id('institution', 'museum-of-modern-art'), '1952/0010', 200, 600)`);
  expect(sql(`SELECT count(*) FROM duplicate_candidates('artwork', entity_id('artwork', 'wl-test-a'))`)).toBe('0');
  expect(sql(`SELECT count(*) FROM quality_issues_live WHERE check_id = 'possible_duplicate' AND detail LIKE '%nymphéas%'`)).toBe('0');
  sql("DELETE FROM artworks WHERE slug IN ('wl-test-a', 'wl-test-b')");
});

// 266: two artworks with the same material — the duplicate's row would collide with the kept one's
test('merge two artworks that share a material: the material stays once, the merge goes through', async () => {
  sql(`INSERT INTO artworks (slug, title) VALUES ('mat-merge-a', 'Material merge A'), ('mat-merge-b', 'Material merge B');
       INSERT INTO glossary (slug, name, category) VALUES ('mat-merge-term', 'Merge test material', 'material');
       INSERT INTO artwork_materials (artwork_id, term_id, position) VALUES
         (entity_id('artwork', 'mat-merge-a'), entity_id('term', 'mat-merge-term'), 0),
         (entity_id('artwork', 'mat-merge-b'), entity_id('term', 'mat-merge-term'), 0)`);
  sql(`SELECT merge_entries('artwork', entity_id('artwork', 'mat-merge-a'), entity_id('artwork', 'mat-merge-b'))`);
  expect(sql(`SELECT count(*) FROM artwork_materials WHERE term_id = entity_id('term', 'mat-merge-term')`)).toBe('1');
  expect(sql(`SELECT count(*) FROM artworks WHERE slug = 'mat-merge-b'`)).toBe('0');
  sql(`DELETE FROM artwork_materials WHERE term_id = entity_id('term', 'mat-merge-term');
       DELETE FROM artworks WHERE slug = 'mat-merge-a'; DELETE FROM glossary WHERE slug = 'mat-merge-term'`);
});

// 151: institutions too — editor_scopes (094) points at them and the admin role may not change it
test('merge an institution: its provenance steps and name move to the kept one', async ({ userA }) => {
  sql(`INSERT INTO institutions (slug, name) VALUES ('met-museum-dup', 'Met Museum');
       INSERT INTO artworks (slug, title) VALUES ('merge-test-work', 'Merge test work') ON CONFLICT (slug) DO NOTHING;
       INSERT INTO provenance (artwork_id, position, owner_institution_id)
         VALUES (entity_id('artwork', 'merge-test-work'), 0, entity_id('institution', 'met-museum-dup'))`);
  await userA.goto('/institutions/met-museum-dup/merge?into=metropolitan-museum-of-art');
  await Promise.all([userA.waitForNavigation(), userA.click('button.danger')]);
  await expect(userA).toHaveURL(/\/institutions\/metropolitan-museum-of-art\?done=merged/);
  expect(sql(`SELECT i.slug FROM provenance p JOIN institutions i ON i.id = p.owner_institution_id
              WHERE p.artwork_id = entity_id('artwork', 'merge-test-work')`)).toBe('metropolitan-museum-of-art');
  expect(sql("SELECT names::text FROM institutions WHERE slug = 'metropolitan-museum-of-art'")).toContain('Met Museum');
  sql(`DELETE FROM provenance WHERE artwork_id = entity_id('artwork', 'merge-test-work');
       UPDATE institutions SET names = (SELECT coalesce(jsonb_agg(n), '[]') FROM jsonb_array_elements(names) n WHERE n->>'text' <> 'Met Museum')
        WHERE slug = 'metropolitan-museum-of-art'`);
});
