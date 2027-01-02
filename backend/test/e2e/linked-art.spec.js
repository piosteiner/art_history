// Linked Art (linked.art, 2027-01-02): /v1/linked-art/<endpoint>/<number> gives every entry as a JSON-LD document
// (src/linked-art.js). Each document is checked against Linked Art's own JSON schemas (test/fixtures/linked-art-schema,
// copied from linked.art/api/1.0/schema) and every key against its JSON-LD context — a key outside the context would be
// silently dropped by any JSON-LD reader.
const fs = require('fs');
const path = require('path');
const Ajv2020 = require('ajv/dist/2020').default;
const { test, expect, sql, settled, API } = require('./helpers');

const DIR = path.join(__dirname, '..', 'fixtures', 'linked-art-schema');
// the published schemas still write tuples as `items: [...]` (draft 4); draft 2020-12 calls that prefixItems
const modern = (x) => {
  if (x && typeof x === 'object') {
    if (Array.isArray(x.items)) { x.prefixItems = x.items; delete x.items; }
    Object.values(x).forEach(modern);
  }
  return x;
};
const ajv = new Ajv2020({ strict: false, allErrors: true, validateSchema: false, logger: false });
ajv.addFormat('uri', /^[a-z][a-z0-9+.-]*:\S+$/i);
ajv.addFormat('date-time', /^-?\d{4,}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.json') && n !== 'context.json')) {
  ajv.addSchema(modern(JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))), f);
}
const SCHEMA = { HumanMadeObject: 'object.json', Set: 'set.json', VisualItem: 'visual.json', Person: 'person.json', Group: 'group.json',
  Place: 'place.json', Type: 'concept.json', Material: 'concept.json', Activity: 'event.json', LinguisticObject: 'text.json' };

// the context's terms, class-scoped ones (part, part_of, member_of …) included
const ctx = JSON.parse(fs.readFileSync(path.join(DIR, 'context.json'), 'utf8'))['@context'];
const TERMS = new Set(Object.keys(ctx));
for (const v of Object.values(ctx)) if (v && typeof v['@context'] === 'object') Object.keys(v['@context']).forEach((k) => TERMS.add(k));
const unknownKeys = (x, out = new Set()) => {
  if (Array.isArray(x)) x.forEach((i) => unknownKeys(i, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (!k.startsWith('@') && !TERMS.has(k)) out.add(k); unknownKeys(v, out); }
  return [...out];
};

const H = { headers: { Host: 'api.localhost' } };
const num = (type, slug) => sql(`SELECT public_id FROM entity_index WHERE type = '${type}' AND slug = '${slug}'`);
async function fetchDoc(request, endpoint, n) {
  const res = await request.get(`${API}/linked-art/${endpoint}/${n}`, H);
  expect(res.status(), await res.text()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/ld+json');
  const doc = await res.json();
  const validate = ajv.getSchema(SCHEMA[doc.type]);
  expect(validate, `no schema for ${doc.type}`).toBeTruthy();
  expect(validate(doc) ? [] : validate.errors, `${endpoint}/${n} against ${SCHEMA[doc.type]}`).toEqual([]);
  expect(unknownKeys(doc), `${endpoint}/${n}: keys outside the Linked Art context`).toEqual([]);
  return doc;
}

const cleanup = () => sql(`DELETE FROM artworks WHERE slug LIKE 'test-la-%'; DELETE FROM artists WHERE slug = 'test-la-duo';
  DELETE FROM events WHERE slug = 'test-la-event'; DELETE FROM literary_works WHERE slug = 'test-la-text';
  DELETE FROM polities WHERE slug = 'test-la-state'; DELETE FROM bibliography WHERE slug = 'test-la-source'`);
test.beforeEach(cleanup);
test.afterEach(cleanup);

test('linked art: every kind of entry as a valid document; provenance, what a work shows, sets, redirects', async ({ request }) => {
  sql(`INSERT INTO artworks (slug, title, creator_id, current_institution_id, inventory_number, created, created_label)
         VALUES ('test-la-work', 'Test LA Work', entity_id('artist', 'vincent-van-gogh'), entity_id('institution', 'museum-of-modern-art'),
                 'TLA.1', year_range(1889), '1889');
       INSERT INTO artwork_materials (artwork_id, term_id, position) VALUES (entity_id('artwork', 'test-la-work'), entity_id('term', 'canvas'), 0);
       INSERT INTO provenance (artwork_id, position, owner_person_id, method, direct, acquired, acquired_label)
         VALUES (entity_id('artwork', 'test-la-work'), 0, entity_id('person', 'theo-van-gogh'), 'gift', true, year_range(1890), '1890');
       INSERT INTO provenance (artwork_id, position, owner_institution_id, method, direct, acquired, acquired_label)
         VALUES (entity_id('artwork', 'test-la-work'), 1, entity_id('institution', 'museum-of-modern-art'), 'purchase', true, year_range(1941), '1941');
       INSERT INTO relationships (subject_type, subject_id, relationship_type, object_type, object_id)
         VALUES ('artwork', entity_id('artwork', 'test-la-work'), 'depicts', 'place', entity_id('place', 'the-hague'));
       INSERT INTO artworks (slug, title, kind, creator_id) VALUES ('test-la-series', 'Test LA Series', 'series', entity_id('artist', 'utagawa-hiroshige'));
       UPDATE artworks SET parent_id = entity_id('artwork', 'test-la-series'), part_number = 1 WHERE slug = 'test-la-work';
       INSERT INTO artists (slug, name, group_kind) VALUES ('test-la-duo', 'Test LA Duo', 'duo');
       INSERT INTO events (slug, name, period, period_label) VALUES ('test-la-event', 'Test LA Event', daterange('0005-01-01 BC', '0004-01-01 BC'), '5 BCE');
       INSERT INTO literary_works (slug, name) VALUES ('test-la-text', 'Test LA Text');
       INSERT INTO polities (slug, name) VALUES ('test-la-state', 'Test LA State');
       INSERT INTO bibliography (slug, name) VALUES ('test-la-source', 'Test LA Source')`);
  await settled();

  // the work: its maker, number at the holder, material, size of nothing (none recorded), holder, set, provenance
  const work = await fetchDoc(request, 'object', num('artwork', 'test-la-work'));
  expect(work).toMatchObject({ '@context': 'https://linked.art/ns/v1/linked-art.json', type: 'HumanMadeObject', _label: 'Test LA Work' });
  expect(work.id).toMatch(/\/v1\/linked-art\/object\/\d+$/);
  expect(work.produced_by.carried_out_by[0]).toMatchObject({ type: 'Person', _label: 'Vincent van Gogh' });
  expect(work.produced_by.carried_out_by[0].id).toContain(`/person/${num('artist', 'vincent-van-gogh')}`);
  expect(work.identified_by.find((i) => i.type === 'Identifier')).toMatchObject({ content: 'TLA.1' });
  expect(work.made_of[0]).toMatchObject({ type: 'Material', _label: 'canvas' });
  expect(work.current_owner[0]).toMatchObject({ type: 'Group', _label: 'Museum of Modern Art' });
  expect(work.member_of[0]).toMatchObject({ type: 'Set', _label: 'Test LA Series' });
  const [gift, sale] = work.changed_ownership_through;
  expect(gift.classified_as[0].id).toBe('http://vocab.getty.edu/aat/300417637');
  expect(gift.transferred_title_to[0]._label).toBe('Theo van Gogh');
  expect(sale.transferred_title_from[0]._label).toBe('Theo van Gogh');
  expect(sale.timespan.begin_of_the_begin).toBe('1941-01-01T00:00:00Z');
  expect(work.subject_of[0].digitally_carried_by[0].access_point[0].id).toMatch(/^https:\/\/arthistory\.piogino\.ch\/artworks\/\d+\//);

  // what it shows: a VisualItem of its own
  expect(work.shows).toEqual([expect.objectContaining({ type: 'VisualItem' })]);
  const visual = await fetchDoc(request, 'visual', num('artwork', 'test-la-work'));
  expect(visual.represents[0]).toMatchObject({ type: 'Place', _label: 'The Hague' });
  expect((await request.get(`${API}/linked-art/visual/${num('artwork', 'test-la-series')}`, H)).status()).toBe(404);

  // the series is a Set, created (not produced), with its maker
  const set = await fetchDoc(request, 'set', num('artwork', 'test-la-series'));
  expect(set.created_by.carried_out_by[0]._label).toBe('Utagawa Hiroshige');

  // an artists' duo is a Group; a person; an institution; a place; a material and a movement; an event before year 1; texts
  expect((await fetchDoc(request, 'group', num('artist', 'test-la-duo'))).classified_as[0].id).toBe('http://vocab.getty.edu/aat/300435209');
  await fetchDoc(request, 'person', num('artist', 'vincent-van-gogh'));
  await fetchDoc(request, 'person', num('person', 'theo-van-gogh'));
  await fetchDoc(request, 'group', num('institution', 'museum-of-modern-art'));
  await fetchDoc(request, 'group', num('polity', 'test-la-state'));
  await fetchDoc(request, 'place', num('place', 'the-hague'));
  expect((await fetchDoc(request, 'concept', num('term', 'canvas'))).type).toBe('Material');
  expect((await fetchDoc(request, 'concept', num('movement', 'edo-period'))).type).toBe('Type');
  expect((await fetchDoc(request, 'event', num('event', 'test-la-event'))).timespan.begin_of_the_begin).toMatch(/^-000\d-/);
  await fetchDoc(request, 'text', num('literature', 'test-la-text'));
  await fetchDoc(request, 'text', num('source', 'test-la-source'));

  // the wrong endpoint moves to the right one; unknown numbers and endpoints are 404s
  const wrong = await request.get(`${API}/linked-art/object/${num('person', 'theo-van-gogh')}`, { ...H, maxRedirects: 0 });
  expect(wrong.status()).toBe(301);
  expect(wrong.headers().location).toBe(`/v1/linked-art/person/${num('person', 'theo-van-gogh')}`);
  expect((await request.get(`${API}/linked-art/object/999999999`, H)).status()).toBe(404);
  expect((await request.get(`${API}/linked-art/thing/${num('person', 'theo-van-gogh')}`, H)).status()).toBe(404);
});
