// Ontology mappings (migration 277): every relationship type, entry type, acquisition method, holder role, movement kind
// and 1933–45 status says which concept of CIDOC CRM / LRMoo / SKOS / Linked Art / the BAK categories it corresponds to,
// and how closely — or that it is our own. A new relationship type or enum value without a mapping fails here: add its
// row to ontology_mappings in the migration that adds it.
const { test, expect, sql, API } = require('./helpers');

test('ontology: nothing in the live lists is unmapped; /v1/ontology gives schemes, mappings with URIs, counts', async ({ request }) => {
  expect(sql("SELECT coalesce(string_agg(element_kind || ':' || element, ', '), '') FROM ontology_unmapped")).toBe('');

  const res = await request.get(`${API}/ontology`, { headers: { Host: 'api.localhost' } });
  expect(res.status(), await res.text()).toBe(200);
  const o = await res.json();
  expect(o.unmapped).toEqual([]);
  expect(o.schemes.map((s) => s.code)).toEqual(expect.arrayContaining(['crm', 'lrmoo', 'skos', 'la', 'bak']));
  expect(o.schemes.find((s) => s.code === 'crm').version).toBe('7.1.3');

  // a shortcut with its CRM path; the URI built from the scheme's base
  const born = o.elements.find((e) => e.kind === 'relationship' && e.element === 'born_in');
  expect(born.label).toBe('born in');
  expect(born.mappings[0]).toMatchObject({ scheme: 'crm', match: 'exact', target: 'P7 took place at',
    uri: 'http://www.cidoc-crm.org/cidoc-crm/P7_took_place_at' });
  expect(born.mappings[0].path).toContain('E67 Birth');
  // our own concepts: no target, a reason
  const contemp = o.elements.find((e) => e.kind === 'relationship' && e.element === 'contemporary_of');
  expect(contemp.mappings[0]).toMatchObject({ match: 'own', target: null, uri: null });
  expect(contemp.mappings[0].note.length).toBeGreaterThan(20);
  // an element's best match first (term: SKOS exact before CRM close); counted once by it
  const term = o.elements.find((e) => e.kind === 'entry_type' && e.element === 'term');
  expect(term.mappings[0].match).toBe('exact');
  expect(Object.values(o.counts).reduce((a, b) => a + b, 0)).toBe(o.elements.length);
  // how far the vocabulary numbers reach (280): materials (glossary) under AAT with one exact and one broader number
  sql(`DELETE FROM entry_identifiers WHERE authority = 'aat';
       INSERT INTO entry_identifiers (entity_type, entity_id, authority, value, match) VALUES
         ('term', entity_id('term', 'canvas'), 'aat', '300014078', 'exact'), ('term', entity_id('term', 'paper'), 'aat', '300014109', 'broader')`);
  const v = (await (await request.get(`${API}/ontology`, { headers: { Host: 'api.localhost' } })).json()).vocabularies;
  const materials = v.find((r) => r.authority === 'aat' && r.category === 'material');
  expect(materials).toMatchObject({ numbered: 2, exact: 1 });
  expect(materials.entries).toBeGreaterThanOrEqual(2);
  expect(v.find((r) => r.authority === 'tgn' && r.type === 'place').entries).toBeGreaterThan(0);
  sql("DELETE FROM entry_identifiers WHERE authority = 'aat'");

  // the table's rules: own ⇔ no target, own needs a note
  expect(() => sql("INSERT INTO ontology_mappings (element_kind, element, scheme, match) VALUES ('field', 'test', 'crm', 'own')")).toThrow();
  expect(() => sql("INSERT INTO ontology_mappings (element_kind, element, scheme, match, note) VALUES ('field', 'test', 'crm', 'exact', 'x')")).toThrow();
});
