// Lists filtered by relationships (migration 264, owner 2026-12-07): "born in Switzerland or of Swiss nationality",
// "worked in Switzerland but not in Italy" — a place stands for everything within it (its parents' tree and its
// country), conditions all / any, exclusions none; the menus come from what the entries have.
const { test, expect, sql, API } = require('./helpers');

const get = (request, path) => request.get(`${API}${path}`, { headers: { Host: 'api.localhost' } });
const api = async (request, path) => (await get(request, path)).json();

const ARTISTS = ['test-rel-anna', 'test-rel-beat', 'test-rel-carla', 'test-rel-dora'];
const cleanup = () => sql(`DELETE FROM artists WHERE slug IN (${ARTISTS.map((s) => `'${s}'`).join(', ')});
  DELETE FROM places WHERE slug IN ('test-rel-town', 'test-rel-canton', 'test-rel-land', 'test-rel-elsewhere', 'test-rel-loose');
  DELETE FROM polities WHERE slug = 'test-rel-state'; SELECT refresh_quality();`);
test.beforeEach(cleanup);
test.afterEach(cleanup);

test('artists by relationships: a place stands for what lies within it; all, any and not (264)', async ({ request }) => {
  // Test Land (a country, code ZZ) › Test Canton › Test Town; "loose" is in Test Land by its country code only
  sql(`INSERT INTO places (slug, name, kind, country_code, location) VALUES
         ('test-rel-land', 'Test Rel Land', 'country', 'ZZ', 'POINT(0 0)'),
         ('test-rel-elsewhere', 'Test Rel Elsewhere', 'country', 'ZY', 'POINT(5 5)');
       INSERT INTO places (slug, name, kind, parent_id, location) VALUES ('test-rel-canton', 'Test Rel Canton', 'region', entity_id('place', 'test-rel-land'), 'POINT(1 1)');
       INSERT INTO places (slug, name, kind, parent_id, location) VALUES ('test-rel-town', 'Test Rel Town', 'settlement', entity_id('place', 'test-rel-canton'), 'POINT(1 1)');
       INSERT INTO places (slug, name, kind, country_code, location) VALUES ('test-rel-loose', 'Test Rel Loose', 'settlement', 'ZZ', 'POINT(2 2)');
       INSERT INTO polities (slug, name) VALUES ('test-rel-state', 'Test Rel State');
       INSERT INTO artists (slug, name) VALUES ('test-rel-anna', 'Test Rel Anna'), ('test-rel-beat', 'Test Rel Beat'),
         ('test-rel-carla', 'Test Rel Carla'), ('test-rel-dora', 'Test Rel Dora');
       INSERT INTO relationships (subject_type, subject_id, relationship_type, object_type, object_id) VALUES
         ('artist', entity_id('artist', 'test-rel-anna'), 'born_in', 'place', entity_id('place', 'test-rel-town')),
         ('artist', entity_id('artist', 'test-rel-anna'), 'worked_in', 'place', entity_id('place', 'test-rel-elsewhere')),
         ('artist', entity_id('artist', 'test-rel-beat'), 'nationality', 'polity', entity_id('polity', 'test-rel-state')),
         ('artist', entity_id('artist', 'test-rel-beat'), 'worked_in', 'place', entity_id('place', 'test-rel-loose')),
         ('artist', entity_id('artist', 'test-rel-carla'), 'born_in', 'place', entity_id('place', 'test-rel-loose')),
         ('artist', entity_id('artist', 'test-rel-carla'), 'nationality', 'polity', entity_id('polity', 'test-rel-state')),
         ('artist', entity_id('artist', 'test-rel-dora'), 'student_of', 'artist', entity_id('artist', 'test-rel-carla'));
       SELECT refresh_quality();`);
  const mine = (r) => r.data.filter((s) => s.startsWith('test-rel-')).sort();

  // born in the land: through the tree (town › canton › land) and through the country code (loose)
  let r = await api(request, '/relations/artists?has=born_in:places/test-rel-land');
  expect(mine(r)).toEqual(['test-rel-anna', 'test-rel-carla']);
  expect(r.conditions[0]).toMatchObject({ rel: 'born_in', label: 'born in', not: false, target: { slug: 'test-rel-land', name: 'Test Rel Land' } });
  r = await api(request, '/relations/artists?has=born_in:places/test-rel-canton');
  expect(mine(r)).toEqual(['test-rel-anna']);

  // born there and of the state's nationality: all (Carla) or any (Anna, Beat, Carla)
  r = await api(request, '/relations/artists?has=born_in:places/test-rel-land,nationality:polities/test-rel-state');
  expect(mine(r)).toEqual(['test-rel-carla']);
  r = await api(request, '/relations/artists?has=born_in:places/test-rel-land,nationality:polities/test-rel-state&match=any');
  expect(mine(r)).toEqual(['test-rel-anna', 'test-rel-beat', 'test-rel-carla']);
  expect(r.conditions.map((c) => c.n)).toEqual([2, 2]);

  // any relationship to the land, but none to elsewhere: Anna worked elsewhere
  r = await api(request, '/relations/artists?has=*:places/test-rel-land&not=worked_in:places/test-rel-elsewhere');
  expect(mine(r)).toEqual(['test-rel-beat', 'test-rel-carla']);
  // only an exclusion: every artist but those
  r = await api(request, '/relations/artists?not=nationality:polities/test-rel-state');
  expect(mine(r)).toEqual(['test-rel-anna', 'test-rel-dora']);
  expect(r.data).toContain('vincent-van-gogh');

  // from the other end: Carla is Dora's teacher
  r = await api(request, '/relations/artists?has=~student_of:artists/test-rel-dora');
  expect(mine(r)).toEqual(['test-rel-carla']);
  expect(r.conditions[0].label).toBe('teacher of');

  // the menus: the relationships the artists have, and the entries at the other end with their counts — the land
  // counted for what lies within it
  const options = await api(request, '/relations/artists/options');
  expect(options.data).toContainEqual(expect.objectContaining({ rel: 'born_in', inverse: false, label: 'born in', targets: ['places'] }));
  expect(options.data).toContainEqual(expect.objectContaining({ rel: 'student_of', inverse: true, label: 'teacher of' }));
  const born = await api(request, '/relations/artists/options?rel=born_in');
  expect(born.data).toContainEqual(expect.objectContaining({ slug: 'test-rel-land', plural: 'places', n: 2 }));
  expect(born.data).toContainEqual(expect.objectContaining({ slug: 'test-rel-canton', n: 1 }));

  // wrong conditions are refused with a reason
  let res = await get(request, '/relations/artists?has=born_in:places/no-such-place');
  expect(res.status()).toBe(404);
  res = await get(request, '/relations/artists?has=born_on:places/test-rel-land');
  expect(res.status()).toBe(400);
  expect((await res.json()).message).toContain('no relationship "born_on"');
  res = await get(request, '/relations/artists?has=born_in');
  expect(res.status()).toBe(400);
  res = await get(request, '/relations/nothing/options');
  expect(res.status()).toBe(404);
});
