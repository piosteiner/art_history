-- Vocabulary numbers (ontology step 2, owner 2026-12-30): the glossary's terms, the movements and the places get
-- their numbers in the standard vocabularies museums describe their collections with —
--
--  * Getty AAT (Art & Architecture Thesaurus): materials, object types, techniques, styles, periods;
--  * Getty TGN (Thesaurus of Geographic Names): places, and polities that TGN records as nations or former states;
--  * Iconclass: subjects — mythological and biblical figures, themes, attributes.
--
-- They are authority files like the GND (053), with one difference: a person in the GND is the person, but a term of
-- ours often only comes close to a vocabulary's concept (our "oak panel" is narrower than AAT's "panels (surface
-- elements)"). So a number now says how closely it matches, with the SKOS strengths of ontology_match (277): exact,
-- close, broader (the vocabulary's concept is broader than ours), narrower, related. Only an exact match says "this
-- is the same thing": the rule "one number, one entry" (and with it the duplicate check) holds for exact matches
-- only — two of our terms may both sit under the same broader AAT concept.
--
-- Postgres: the UNIQUE constraint becomes a partial unique index of the same name (WHERE match = 'exact'), so the
-- error handling that looks for "entry_identifiers_unique" keeps working; `own` makes no sense for a number and is
-- excluded by a CHECK.

INSERT INTO authorities (code, name, url_template, pattern, wikidata_property, entity_types, position) VALUES
  ('aat', 'Getty AAT (Art & Architecture Thesaurus)', 'https://vocab.getty.edu/aat/{id}', '^300[0-9]{6}$', 'P1014',
   '{term,movement}', 20),
  ('tgn', 'Getty TGN (Thesaurus of Geographic Names)', 'https://vocab.getty.edu/tgn/{id}', '^[1-9][0-9]{6}$', 'P1667',
   '{place,polity}', 21),
  -- a notation: digits and capitals, a name in brackets where Iconclass leaves one open (95A(ACHILLES)21,
  -- 83(BRANT, Ship of Fools)), structural digits as (+5)
  ('iconclass', 'Iconclass', 'https://iconclass.org/{id}', '^[0-9][0-9A-Z]*(\([^()]+\)[0-9A-Z]*)?(\(\+[0-9]+\))?$', 'P1256',
   '{term}', 22);

ALTER TABLE entry_identifiers
  ADD COLUMN match ontology_match NOT NULL DEFAULT 'exact' CHECK (match <> 'own');
COMMENT ON COLUMN entry_identifiers.match IS
  'How closely the record''s concept matches the entry (SKOS mapping strengths). exact = the same; only exact numbers are unique.';

ALTER TABLE entry_identifiers DROP CONSTRAINT entry_identifiers_unique;
CREATE UNIQUE INDEX entry_identifiers_unique ON entry_identifiers (authority, value) WHERE match = 'exact';
CREATE INDEX entry_identifiers_value ON entry_identifiers (authority, value);  -- lookups of non-exact numbers too

INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, target_uri, path, note) VALUES
  ('field', 'vocabulary numbers', 'skos', 'exact', 'exactMatch', NULL, NULL,
   'AAT, TGN and Iconclass numbers of terms, movements, places and polities, each with its strength: exact = skos:exactMatch, close = closeMatch, broader = broadMatch, narrower = narrowMatch, related = relatedMatch (entry_identifiers.match).'),
  ('field', 'vocabulary numbers', 'la', 'close', 'equivalent', 'https://linked.art/ns/terms/equivalent', NULL,
   'Linked Art''s equivalent says "the same"; it is used for exact numbers only — the others are skos mappings.');
