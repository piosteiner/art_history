// Groups of artists (migration 276, owner 2026-12-28 — Fischli/Weiss): an artist entry marked as a group (duo,
// collective, workshop, family) has no dates of life and no given/family name; its members are linked by member_of
// (→ the group, with a period); the works are the group's — a member credited beside it is a Quality finding; the
// member's page shows the group's works (API `groups`), the group's its members; members' names find the works.
const { test, expect, sql, settled, liveReady, API } = require('./helpers');

const api = async (request, path) => (await request.get(`${API}${path}`, { headers: { Host: 'api.localhost' } })).json();
const clean = () => sql(`DELETE FROM artworks WHERE slug = 'test-group-work';
  DELETE FROM artists WHERE slug IN ('test-group-duo', 'test-group-member');`);
test.afterAll(clean);

test('a group of artists: the form, its members, the works credited to it, the finding when a member is credited too', async ({ userA, request }) => {
  clean();
  sql(`INSERT INTO artists (slug, name) VALUES ('test-group-duo', 'Testa Grup/Tess Duo'), ('test-group-member', 'Tess Duo');
       INSERT INTO artworks (slug, title, creator_id) VALUES ('test-group-work', 'Test Group Work', entity_id('artist', 'test-group-duo'));`);
  // the name was split as a person's — marking it a group files it as written
  expect(sql("SELECT given_name || '|' || family_name FROM artists WHERE slug = 'test-group-duo'")).toBe('Testa Grup/Tess|Duo');

  // the form: "A group of artists?" — a group is asked when it was active, not born
  await userA.goto('/artists/test-group-duo/edit');
  await liveReady(userA);
  await userA.selectOption('#f-group_kind', 'duo');
  await expect(userA.locator('.field[data-key="birth"]')).toBeHidden();
  await expect(userA.locator('.field[data-key="active"]')).toBeVisible();
  await expect(userA.locator('.field[data-key="active"]')).toHaveClass(/needed/);
  await userA.fill('#f-active', '1979/2012');
  await Promise.all([userA.waitForNavigation(), userA.click('form.form > .actions button')]);
  expect(sql("SELECT group_kind || '|' || coalesce(given_name, '-') || '|' || coalesce(family_name, '-') FROM artists WHERE slug = 'test-group-duo'"))
    .toBe('duo|-|-');

  // a member: member_of → the group, with a period; credited beside the group = a finding on the work
  sql(`INSERT INTO relationships (subject_type, subject_id, relationship_type, object_type, object_id, period, period_label)
         VALUES ('artist', entity_id('artist', 'test-group-member'), 'member_of', 'artist', entity_id('artist', 'test-group-duo'), '[1979-01-01,2013-01-01)', '1979–2012');
       INSERT INTO relationships (subject_type, subject_id, relationship_type, object_type, object_id)
         VALUES ('artwork', entity_id('artwork', 'test-group-work'), 'co_creator', 'artist', entity_id('artist', 'test-group-member'));`);
  await settled();
  expect(sql(`SELECT detail FROM quality_issues_live WHERE check_id = 'group_and_member_credited' AND entity_id = entity_id('artwork', 'test-group-work')`))
    .toContain('Tess Duo is credited beside Testa Grup/Tess Duo');
  sql(`DELETE FROM relationships WHERE relationship_type = 'co_creator' AND subject_id = entity_id('artwork', 'test-group-work')`);
  expect(sql(`SELECT count(*) FROM quality_issues_live WHERE check_id = 'group_and_member_credited' AND entity_id = entity_id('artwork', 'test-group-work')`)).toBe('0');
  // the group's period comes from the dated membership too; no "without birth date" for a group
  expect(sql(`SELECT count(*) FROM quality_issues_live WHERE check_id IN ('artist_missing_dates', 'group_without_period') AND entity_id = entity_id('artist', 'test-group-duo')`)).toBe('0');

  // the members' names find the group's works
  expect(sql(`SELECT match FROM entry_search_fields WHERE type = 'artwork' AND id = entity_id('artwork', 'test-group-work') AND label = 'Artist'`))
    .toContain('Tess Duo');

  // the API: the group's members; the member's groups with the group's works (not credited to the member)
  await settled();
  const group = await api(request, '/artists/test-group-duo');
  expect(group.group_kind).toBe('duo');
  expect(group.members.map((m) => `${m.slug} ${m.period.label}`)).toEqual(['test-group-member 1979–2012']);
  const member = await api(request, '/artists/test-group-member');
  expect(member.artworks).toEqual([]);
  expect(member.groups.map((g) => g.slug)).toEqual(['test-group-duo']);
  expect(member.groups[0].artworks.map((w) => w.slug)).toEqual(['test-group-work']);

  // "member of" an artist who isn't a group: a finding on the member
  sql("UPDATE artists SET group_kind = NULL WHERE slug = 'test-group-duo'");
  expect(sql(`SELECT count(*) FROM quality_issues_live WHERE check_id = 'member_of_not_group' AND entity_id = entity_id('artist', 'test-group-member')`)).toBe('1');
});
