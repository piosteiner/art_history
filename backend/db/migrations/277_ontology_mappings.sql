-- Ontology mappings (owner 2026-12-28, after a conversation with the Kunsthaus Zürich: "a clear and reliable ontology").
-- The data model is our own: tables, relationship types and value lists that grew with the project. This migration
-- does not change the model. It says, for each part of it, which concept of an established standard it corresponds
-- to, and how closely, and it makes visible where no such concept exists. It has three parts:
--
--  * ontology_schemes: the standards with the version the mapping was made against. CIDOC CRM 7.1.3 (ISO 21127),
--    LRMoo 1.0 (works and editions), CRMsci (finds), SKOS (thesauri), Linked Art 1.0 (the CRM profile museums
--    publish with), and the BAK's 1933–1945 categories.
--  * ontology_mappings: one row per element and standard. The match strength follows SKOS mapping properties:
--    exact = skos:exactMatch, close = skos:closeMatch, broader = the standard's concept is broader than ours
--    (skos:broadMatch), narrower = it is narrower, related = skos:relatedMatch. `own` means that no standard has the
--    concept: it is ours, and the note says why. `path` gives the CRM chain where one of our links is a shortcut
--    (born_in = E21 —P98i→ E67 Birth —P7→ E53).
--  * ontology_unmapped: every element of the live value lists that has no row yet. A new relationship type or
--    acquisition method without a mapping shows up here, and the e2e test (test/e2e/ontology.spec.js) fails on it.
--
-- Postgres: the match is an ENUM (a closed list, ordered — ORDER BY match sorts exact first); CHECK constraints tie
-- `own` to an empty target and a required note; the view reads the enum types' values with enum_range() and the
-- relationship types from their table, so it can never fall behind them.

CREATE TYPE ontology_match AS ENUM ('exact', 'close', 'broader', 'narrower', 'related', 'own');

CREATE TABLE ontology_schemes (
  id        serial PRIMARY KEY,   -- audit_row() keys its rows by id
  code      text NOT NULL UNIQUE CHECK (code ~ '^[a-z]+$'),
  name      text NOT NULL,
  version   text,
  base_uri  text,               -- a target's code + name with underscores appended gives its URI (E22_Human-Made_Object)
  url       text NOT NULL,      -- where the standard is documented
  note      text,
  position  int  NOT NULL DEFAULT 0
);

CREATE TABLE ontology_mappings (
  id            serial PRIMARY KEY,
  element_kind  text NOT NULL CHECK (element_kind IN ('entry_type', 'relationship', 'acquisition_method', 'holder_role',
                                                      'movement_kind', 'provenance_status', 'field')),
  element       text NOT NULL,          -- the enum value / relationship code / field name ("artwork.dimensions")
  scheme        text NOT NULL REFERENCES ontology_schemes (code) ON UPDATE CASCADE,
  match         ontology_match NOT NULL,
  target        text,                   -- "E22 Human-Made Object", "P51 has former or current owner", "Concept"
  target_uri    text,                   -- only where it isn't the scheme's base_uri + target (an AAT concept)
  path          text,                   -- the chain our shortcut stands for
  note          text,
  UNIQUE (element_kind, element, scheme),
  CHECK ((match = 'own') = (target IS NULL)),
  CHECK (match <> 'own' OR note IS NOT NULL),
  CHECK (target_uri IS NULL OR target IS NOT NULL)
);
CREATE INDEX ontology_mappings_element ON ontology_mappings (element_kind, element);

CREATE TRIGGER ontology_schemes_audit AFTER INSERT OR UPDATE OR DELETE ON ontology_schemes
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER ontology_mappings_audit AFTER INSERT OR UPDATE OR DELETE ON ontology_mappings
  FOR EACH ROW EXECUTE FUNCTION audit_row();
-- both tables are public (the API reads them for /v1/ontology): the default privileges' SELECT stays.

INSERT INTO ontology_schemes (code, name, version, base_uri, url, note, position) VALUES
  ('crm', 'CIDOC CRM', '7.1.3', 'http://www.cidoc-crm.org/cidoc-crm/', 'https://cidoc-crm.org/Version/version-7.1.3',
   'The conceptual reference model for cultural heritage (ISO 21127). Every other mapping here is read against it.', 1),
  ('lrmoo', 'LRMoo', '1.0', 'http://iflastandards.info/ns/lrm/lrmoo/', 'https://repository.ifla.org/handle/20.500.14598/3677',
   'The CRM extension for works, expressions and editions (formerly FRBRoo): literary works and their editions.', 2),
  ('crmsci', 'CRMsci', '2.0', 'http://www.cidoc-crm.org/extensions/crmsci/', 'https://cidoc-crm.org/crmsci',
   'The CRM extension for observation: a find (S19 Encounter Event).', 3),
  ('skos', 'SKOS', NULL, 'http://www.w3.org/2004/02/skos/core#', 'https://www.w3.org/TR/skos-reference/',
   'The W3C model for thesauri: the glossary''s terms and their broader/related terms.', 4),
  ('la', 'Linked Art', '1.0', 'https://linked.art/ns/terms/', 'https://linked.art/model/',
   'The profile of CIDOC CRM that museums publish their collections with (Getty, Yale, the Rijksmuseum …).', 5),
  ('bak', 'BAK categories 1933–1945', NULL, NULL, 'https://www.bak.admin.ch/bak/de/home/kulturerbe/raubkunst.html',
   'The Swiss Federal Office of Culture''s categories A–D for the provenance of works between 1933 and 1945.', 6);

-- ---- entry types ------------------------------------------------------------------------------------------------
INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, target_uri, path, note) VALUES
  ('entry_type', 'artwork', 'crm', 'close', 'E22 Human-Made Object', NULL, NULL,
   'A single physical work. A group of works (series, edition, cycle, versions) is not an object: see the field artwork.group of works.'),
  ('entry_type', 'artwork', 'la', 'exact', 'HumanMadeObject', 'http://www.cidoc-crm.org/cidoc-crm/E22_Human-Made_Object', NULL, NULL),
  ('entry_type', 'artist', 'crm', 'close', 'E21 Person', NULL, NULL,
   'An artist is a person; an artists'' group (duo, collective, workshop, family — artists.group_kind) is an E74 Group.'),
  ('entry_type', 'artist', 'la', 'close', 'Person', 'http://www.cidoc-crm.org/cidoc-crm/E21_Person', NULL, 'A group: Group (E74).'),
  ('entry_type', 'person', 'crm', 'exact', 'E21 Person', NULL, NULL, NULL),
  ('entry_type', 'person', 'la', 'exact', 'Person', 'http://www.cidoc-crm.org/cidoc-crm/E21_Person', NULL, NULL),
  ('entry_type', 'institution', 'crm', 'close', 'E74 Group', NULL, NULL,
   'The institution as a body (museum, dealership, temple community). Its buildings are artworks (houses) and its site a place (E53).'),
  ('entry_type', 'institution', 'la', 'close', 'Group', 'http://www.cidoc-crm.org/cidoc-crm/E74_Group', NULL, NULL),
  ('entry_type', 'place', 'crm', 'exact', 'E53 Place', NULL, NULL, 'Point, outline (boundaries) or road line (places.route) are its E94 Space Primitive.'),
  ('entry_type', 'place', 'la', 'exact', 'Place', 'http://www.cidoc-crm.org/cidoc-crm/E53_Place', NULL, NULL),
  ('entry_type', 'polity', 'crm', 'close', 'E74 Group', NULL, NULL,
   'A state or realm as a body with members (nationality) and a territory (its places, in_polity = P89 falls within). CRM has no class for a state.'),
  ('entry_type', 'movement', 'crm', 'related', 'E4 Period', NULL, NULL,
   'Depends on the kind (movements.kind): a period is an E4 Period, a school an E74 Group, a style an E55 Type; an art movement lies between E4 and E74 — CRM has no class for it.'),
  ('entry_type', 'term', 'crm', 'close', 'E55 Type', NULL, NULL, NULL),
  ('entry_type', 'term', 'skos', 'exact', 'Concept', NULL, NULL, 'Broader term = skos:broader, related terms = skos:related, names in several languages = skos:prefLabel/altLabel.'),
  ('entry_type', 'term', 'la', 'exact', 'Type', 'http://www.cidoc-crm.org/cidoc-crm/E55_Type', NULL, NULL),
  ('entry_type', 'source', 'crm', 'close', 'E31 Document', NULL, NULL,
   'A source as cited (book, article, web page, archival record). A book''s edition is an LRMoo F3 Manifestation.'),
  ('entry_type', 'source', 'lrmoo', 'close', 'F3 Manifestation', NULL, NULL, 'bibliography.edition_of links an edition to its literary work (F1).'),
  ('entry_type', 'source', 'la', 'close', 'LinguisticObject', 'http://www.cidoc-crm.org/cidoc-crm/E33_Linguistic_Object', NULL, NULL),
  ('entry_type', 'event', 'crm', 'exact', 'E5 Event', NULL, NULL, 'Most are intentional (an exhibition, an auction: E7 Activity, a subclass).'),
  ('entry_type', 'event', 'la', 'close', 'Activity', 'http://www.cidoc-crm.org/cidoc-crm/E7_Activity', NULL, 'Events that are not intentional (a fire, a war as a whole): Event (E5).'),
  ('entry_type', 'literature', 'lrmoo', 'exact', 'F1 Work', NULL, NULL, 'The work, not a book: its editions are sources (F3), its chapters are parts (R10 has member).'),
  ('entry_type', 'literature', 'crm', 'close', 'E33 Linguistic Object', NULL, NULL, NULL),
  ('entry_type', 'literature', 'la', 'close', 'LinguisticObject', 'http://www.cidoc-crm.org/cidoc-crm/E33_Linguistic_Object', NULL, NULL);

-- ---- relationship types (CRM; paths where our link is a shortcut) -------------------------------------------------
INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, path, note) VALUES
  ('relationship', 'houses', 'crm', 'close', 'P74 has current or former residence', 'E74 institution —P74→ E53 ←P53— E22 building', 'The building''s place is the institution''s residence.'),
  ('relationship', 'active_in', 'crm', 'close', 'P7 took place at', 'E4 period —P7→ E53', 'For an institution: P74 has current or former residence.'),
  ('relationship', 'depicts', 'crm', 'exact', 'P62 depicts', NULL, NULL),
  ('relationship', 'depicts_person', 'crm', 'exact', 'P62 depicts', NULL, NULL),
  ('relationship', 'influenced_by_culture_of', 'crm', 'related', 'P15 was influenced by', 'E12 production —P15→ E53 (standing for its culture)', 'CRM has no culture; the place stands in for it.'),
  ('relationship', 'passed_off_as', 'crm', 'related', 'E13 Attribute Assignment', 'E13 (typed: false attribution) —P140→ E22, —P141→ E21', 'A false attribution is an assignment made by someone, not a fact about the work.'),
  ('relationship', 'succeeded_by', 'crm', 'related', 'E81 Transformation', 'E81 —P124 transformed→ E74/E53, —P123 resulted in→ E74/E53', 'Our link records only the order, not the transformation as an event.'),
  ('relationship', 'creator', 'crm', 'exact', 'P14 carried out by', 'E22 —P108i was produced by→ E12 Production —P14→ E21', 'Derived from artworks.creator_id.'),
  ('relationship', 'co_creator', 'crm', 'close', 'P14 carried out by', 'E22 —P108i→ E12 —P9 consists of→ E12 part —P14→ E21', 'Linked Art: one part of the production per hand.'),
  ('relationship', 'collaborated_with', 'crm', 'related', 'P14 carried out by', 'E21 ←P14— E7 shared activity —P14→ E21', 'We record that they worked together, not the activity itself.'),
  ('relationship', 'contemporary_of', 'crm', 'own', NULL, NULL, 'An editorial pointer: two artists whose lives and work overlapped and who are compared. CRM would derive it from their time-spans (P4 of E67/E69) and has no property for it.'),
  ('relationship', 'student_of', 'crm', 'own', NULL, NULL, 'Teaching has no CRM property; it would be an E7 Activity (typed: teaching) with both as P11 participants in different roles. The Getty ULAN records the same relationship ("student of").'),
  ('relationship', 'studied_at', 'crm', 'own', NULL, NULL, 'Study has no CRM property; it would be an E7 Activity (typed: study) —P14→ the student, —P11 had participant→ the institution.'),
  ('relationship', 'concerns', 'crm', 'related', 'P12 occurred in the presence of', NULL, 'Ours is wider: what an event is about (a trial and the collection at issue) as well as what it physically involved.'),
  ('relationship', 'participated_in', 'crm', 'exact', 'P11i participated in', NULL, 'The role (participant role) is P11.1 in the role of.'),
  ('relationship', 'child_of', 'crm', 'close', 'P97 from father', 'E21 child —P98i was born→ E67 Birth —P97 from father / P96 by mother→ E21 parent', 'We do not record which parent (P97 father, P96 mother); adoption, step- and foster parents (relationships.kinship) are social ties, not births: own concepts.'),
  ('relationship', 'married_to', 'crm', 'related', 'E7 Activity', 'E7 (typed: marriage) —P11 had participant→ both', 'CRM has no marriage; Linked Art none either.'),
  ('relationship', 'sibling_of', 'crm', 'own', NULL, NULL, 'Derivable in CRM only from two E67 Births with the same parents — which we often do not know.'),
  ('relationship', 'relative_of', 'crm', 'own', NULL, NULL, 'A family tie of a kind named in its label (cousin, uncle); no standard property.'),
  ('relationship', 'related_term', 'skos', 'exact', 'related', NULL, NULL),
  ('relationship', 'designated_as', 'crm', 'close', 'P2 has type', NULL, 'The designation as an act with its date and authority would be an E13 Attribute Assignment.'),
  ('relationship', 'copy_after', 'crm', 'close', 'P130 shows features of', NULL, 'P130.1 kind of similarity: copy.'),
  ('relationship', 'design_for', 'crm', 'close', 'P16 used specific object', 'E22 later work —P108i→ E12 —P16→ E22 design', NULL),
  ('relationship', 'printed_from', 'crm', 'exact', 'P16 used specific object', 'E22 impression —P108i→ E12 —P16→ E22 block/plate', NULL),
  ('relationship', 'influenced_by', 'crm', 'close', 'P15 was influenced by', 'E12/E7 —P15→ E1', 'CRM puts influence on activities; ours links the people or works directly.'),
  ('relationship', 'based_on', 'lrmoo', 'exact', 'R2 is derivative of', NULL, NULL),
  ('relationship', 'character_in', 'crm', 'close', 'P67 refers to', 'E33 literary work —P67→ E55/E28 character', NULL),
  ('relationship', 'illustrates', 'crm', 'close', 'P138 represents', 'E22 —P65 shows visual item→ E36 —P138→ E33 text', NULL),
  ('relationship', 'inspired_by', 'crm', 'close', 'P15 was influenced by', 'E12 —P15→ E33', NULL),
  ('relationship', 'written_by', 'lrmoo', 'exact', 'R16 created', 'F1 —R16i was created by→ F27 Work Creation —P14→ E21', NULL),
  ('relationship', 'associated_with', 'crm', 'own', NULL, NULL, 'A loose tie to a movement where neither membership (P107) nor a style (P2) is meant: the vaguest link we have, used where sources say no more.'),
  ('relationship', 'founded', 'crm', 'exact', 'P14 carried out by', 'E74 —P95i was formed by→ E66 Formation —P14→ E21/E74', NULL),
  ('relationship', 'member_of', 'crm', 'exact', 'P107i is current or former member of', NULL, 'The period is P107.1 kind of member / a dated E85 Joining.'),
  ('relationship', 'part_of', 'crm', 'close', 'P107i is current or former member of', NULL, 'A department of an institution.'),
  ('relationship', 'commissioned', 'crm', 'close', 'P14 carried out by', 'E22 —P108i→ E12 —P17 was motivated by→ E7 (typed: commission) —P14→ E39 patron', 'Derived from the provenance and building phases. Linked Art models the commission the same way.'),
  ('relationship', 'patron_of', 'crm', 'own', NULL, NULL, 'Patronage of a person over time has no CRM property; single commissions are E7 activities (see commissioned).'),
  ('relationship', 'created_in_polity', 'crm', 'close', 'P7 took place at', 'E22 —P108i→ E12 —P7→ E53 (the polity''s territory)', NULL),
  ('relationship', 'in_polity', 'crm', 'close', 'P89 falls within', 'E53 place —P89→ E53 the polity''s territory', 'Dated: the territory at that time.'),
  ('relationship', 'located_in_polity', 'crm', 'close', 'P74 has current or former residence', 'E74 —P74→ E53 within the polity''s territory', NULL),
  ('relationship', 'nationality', 'crm', 'close', 'P107i is current or former member of', 'E21 —P107i→ E74 polity', NULL),
  ('relationship', 'born_in', 'crm', 'exact', 'P7 took place at', 'E21 —P98i was born→ E67 Birth —P7→ E53', NULL),
  ('relationship', 'died_in', 'crm', 'exact', 'P7 took place at', 'E21 —P100i died in→ E69 Death —P7→ E53', NULL),
  ('relationship', 'branch_in', 'crm', 'close', 'P74 has current or former residence', NULL, NULL),
  ('relationship', 'created_in', 'crm', 'exact', 'P7 took place at', 'E22 —P108i→ E12 Production —P7→ E53', NULL),
  ('relationship', 'kept_in', 'crm', 'exact', 'P53 has former or current location', NULL, 'Derived from the provenance (the owner''s place).'),
  ('relationship', 'lived_in', 'crm', 'exact', 'P74 has current or former residence', NULL, NULL),
  ('relationship', 'located_in', 'crm', 'exact', 'P74 has current or former residence', NULL, NULL),
  ('relationship', 'visited', 'crm', 'close', 'P26 moved to', 'E21 ←P25 moved— E9 Move —P26→ E53', NULL),
  ('relationship', 'worked_in', 'crm', 'close', 'P7 took place at', 'E21 ←P14— E7 work —P7→ E53', NULL),
  ('relationship', 'exchanged_for', 'crm', 'close', 'P24 transferred title of', 'E8 Acquisition —P24→ both works', 'Derived from the provenance.'),
  ('relationship', 'held_by', 'crm', 'exact', 'P49 has former or current keeper', NULL, 'Derived from the provenance (custody without ownership).'),
  ('relationship', 'housed_at', 'crm', 'close', 'P50 has current keeper', NULL, 'Mirrors artworks.current_institution_id.'),
  ('relationship', 'owned_by', 'crm', 'exact', 'P51 has former or current owner', NULL, 'Derived from the provenance.'),
  ('relationship', 'transferred_to', 'crm', 'exact', 'P22 transferred title to', 'E39 ←P23 transferred title from— E8 Acquisition —P22→ E39', 'Derived from the provenance.'),
  ('relationship', 'published', 'crm', 'close', 'P14 carried out by', 'E22 —P108i→ E12 (part: publishing) —P14→ E39 publisher', 'For a book''s edition: LRMoo F30 Manifestation Creation.');

-- ---- provenance: acquisition methods (provenance.method) ----------------------------------------------------------
INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, path, note) VALUES
  ('acquisition_method', 'creation', 'crm', 'close', 'E12 Production', NULL, 'Not a transfer: the work begins with its maker as first owner.'),
  ('acquisition_method', 'commission', 'crm', 'close', 'E8 Acquisition', 'E8 —P17 was motivated by→ E7 (typed: commission)', NULL),
  ('acquisition_method', 'inheritance', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: inheritance.'),
  ('acquisition_method', 'purchase', 'crm', 'exact', 'E96 Purchase', NULL, 'The price is P179 had sales price (E97 Monetary Amount).'),
  ('acquisition_method', 'auction', 'crm', 'close', 'E96 Purchase', NULL, 'A purchase at an auction (the sale itself can be an event).'),
  ('acquisition_method', 'gift', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: gift.'),
  ('acquisition_method', 'bequest', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: bequest.'),
  ('acquisition_method', 'exchange', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: exchange; the other work is P24 transferred title of in the same acquisition.'),
  ('acquisition_method', 'transfer', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: transfer (between bodies of one owner, by law).'),
  ('acquisition_method', 'confiscation', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: confiscation; where no title passed (a seizure) the step is held without title — E10 Transfer of Custody.'),
  ('acquisition_method', 'theft', 'crm', 'exact', 'E10 Transfer of Custody', NULL, 'Custody without title: the owner''s title runs on.'),
  ('acquisition_method', 'forced_sale', 'crm', 'close', 'E96 Purchase', NULL, 'Typed: forced sale (under persecution).'),
  ('acquisition_method', 'forced_gift', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: forced gift.'),
  ('acquisition_method', 'restitution', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: restitution.'),
  ('acquisition_method', 'settlement', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: settlement (a "fair and just solution").'),
  ('acquisition_method', 'claim', 'crm', 'related', 'E7 Activity', NULL, 'A claim is not a transfer: an activity about the work (P16/P12), its outcome a later step.'),
  ('acquisition_method', 'dissolution', 'crm', 'related', 'E68 Dissolution', NULL, 'The group dissolves; the transfer of its holdings follows as an acquisition.'),
  ('acquisition_method', 'find', 'crmsci', 'exact', 'S19 Encounter Event', NULL, 'An excavation find or a rediscovery; ownership after it is an E8.'),
  ('acquisition_method', 'partage', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: partage (the division of finds between excavators and the host country).'),
  ('acquisition_method', 'spoils_of_war', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: spoils of war; where no title passed — E10 Transfer of Custody.'),
  ('acquisition_method', 'in_lieu', 'crm', 'close', 'E8 Acquisition', NULL, 'Typed: acceptance in lieu (of tax).'),
  ('acquisition_method', 'unknown', 'crm', 'exact', 'E8 Acquisition', NULL, 'Ownership passed, how is not recorded: an untyped acquisition.');

-- ---- provenance: holder roles (provenance.holder_role) ------------------------------------------------------------
INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, path, note) VALUES
  ('holder_role', 'owner', 'crm', 'exact', 'P51 has former or current owner', 'E8 —P22 transferred title to→ E39', NULL),
  ('holder_role', 'dealer', 'crm', 'close', 'P51 has former or current owner', NULL, 'A dealer who bought the work; on consignment the role is agent.'),
  ('holder_role', 'agent', 'crm', 'close', 'P14 carried out by', 'E8 —P9 consists of→ E7 (typed: agency) —P14→ E39', 'Linked Art: a part of the acquisition carried out by the agent.'),
  ('holder_role', 'estate', 'crm', 'own', NULL, NULL, 'The property of someone who has died, until it is divided: neither a person nor a group in CRM. We keep it as a step of its own because sources name it ("the artist''s estate").'),
  ('holder_role', 'custodian', 'crm', 'exact', 'P49 has former or current keeper', 'E10 Transfer of Custody —P29 custody received by→ E39', NULL),
  ('holder_role', 'publisher', 'crm', 'close', 'P14 carried out by', 'E12 (part: publishing) —P14→ E39', NULL),
  ('holder_role', 'foundry', 'crm', 'close', 'P14 carried out by', 'E12 (part: casting) —P14→ E74', NULL),
  ('holder_role', 'trustee', 'crm', 'close', 'P51 has former or current owner', NULL, 'Legal title held for others.'),
  ('holder_role', 'possessor', 'crm', 'exact', 'P49 has former or current keeper', 'E10 Transfer of Custody —P29→ E39', 'Held without title (seized, looted, stolen); the owner''s P51 runs on.'),
  ('holder_role', 'event', 'crm', 'own', NULL, NULL, 'Not a holder: a step that marks an event in the work''s history (an exhibition, a fire) on the provenance rail. In CRM the event (E5) simply involves the work (P12).');

-- ---- value lists ---------------------------------------------------------------------------------------------------
INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, path, note) VALUES
  ('movement_kind', 'period', 'crm', 'exact', 'E4 Period', NULL, NULL),
  ('movement_kind', 'movement', 'crm', 'related', 'E4 Period', NULL, 'An art movement: a period of shared practice, often also a group of artists (E74). CRM has no class for it.'),
  ('movement_kind', 'school', 'crm', 'close', 'E74 Group', NULL, 'A school of artists (Kanō, Utagawa): members by teaching lineage.'),
  ('movement_kind', 'style', 'crm', 'close', 'E55 Type', NULL, 'A style is a type works have (P2), not a time or a group.'),
  ('provenance_status', 'a_clear', 'bak', 'exact', 'A', NULL, 'Provenance 1933–1945 clear and unproblematic.'),
  ('provenance_status', 'b_no_indications', 'bak', 'exact', 'B', NULL, 'Provenance 1933–1945 not complete, no indications of a problem.'),
  ('provenance_status', 'c_indications', 'bak', 'exact', 'C', NULL, 'Provenance 1933–1945 not complete, indications of a problem.'),
  ('provenance_status', 'd_seized', 'bak', 'exact', 'D', NULL, 'Looted or confiscated: a problem established.');

-- ---- fields ----------------------------------------------------------------------------------------------------------
INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, target_uri, path, note) VALUES
  ('field', 'dates', 'crm', 'exact', 'E52 Time-Span', NULL, 'E5 —P4 has time-span→ E52', 'A date range (Postgres daterange) is P82a begin of the begin … P82b end of the end; "c." widens it (±5 years) and keeps the label as written (P170 defines time).'),
  ('field', 'dates.uncertain', 'crm', 'close', 'E52 Time-Span', NULL, NULL, 'One-sided fuzzy dates ("before 1890", "by 1720"): an open begin or end. CRM 7 expresses them only through the outer bounds.'),
  ('field', 'era dates', 'crm', 'related', 'E52 Time-Span', NULL, 'E52 —P170i time is defined by→ E61 (era label)', 'Japanese, Korean and Chinese era years are labels computed from the Gregorian range; CRM has no calendar model.'),
  ('field', 'dimensions', 'crm', 'exact', 'P43 has dimension', NULL, 'E22 —P43→ E54 Dimension —P90 has value, P91 has unit', NULL),
  ('field', 'materials', 'crm', 'exact', 'P45 consists of', NULL, 'E22 —P45→ E57 Material (a glossary term)', NULL),
  ('field', 'technique', 'crm', 'exact', 'P32 used general technique', NULL, 'E22 —P108i→ E12 —P32→ E55', NULL),
  ('field', 'object type', 'crm', 'exact', 'P2 has type', NULL, NULL, 'The kind of work (artworks.kind_term_id, a glossary term).'),
  ('field', 'artwork.group of works', 'la', 'close', 'Set', NULL, NULL, 'A series, edition, cycle or set of versions (a whole with parts, artworks.parent_id). Linked Art: the parts are members of the set (la:member_of); a physical whole (a triptych) is E22 with P46 is composed of.'),
  ('field', 'inventory number', 'crm', 'exact', 'P1 is identified by', NULL, 'E22 —P1→ E42 Identifier (typed: accession number) —P37i was assigned by→ E15 (the institution)', NULL),
  ('field', 'authority numbers', 'crm', 'exact', 'P1 is identified by', NULL, 'E39 —P1→ E42 Identifier', 'GND, VIAF, ULAN, SIKART …: also owl:sameAs / Linked Art equivalent to the authority''s URI.'),
  ('field', 'names', 'crm', 'exact', 'P1 is identified by', NULL, 'E1 —P1→ E41 Appellation', 'Language, role and kind of name are P72 has language and P2 has type; a name used in a period (entry_names.period) is an E13 assignment with a time-span.'),
  ('field', 'citations', 'crm', 'close', 'P70i is documented in', NULL, 'E13 Attribute Assignment —P141 assigned→ the fact, —P70i→ E31 source', 'Every cited fact is an attribute assignment documented in a source; we attach it to the field instead of reifying each statement.'),
  ('field', 'assumptions', 'crm', 'exact', 'E13 Attribute Assignment', NULL, 'E13 —P14 carried out by→ E21 the editor, —P3 has note→ the reasoning', 'An assumption without a source is exactly an assignment by a named person.'),
  ('field', 'certainty', 'crm', 'related', 'E13 Attribute Assignment', NULL, NULL, 'possible / probable / disputed: CRMinf (I2 Belief, I6 Belief Value) models degrees of belief; we keep a short value list.'),
  ('field', 'price', 'crm', 'exact', 'P179 had sales price', NULL, 'E96 Purchase —P179→ E97 Monetary Amount —P180 has currency→ E98', NULL),
  ('field', 'fate', 'crm', 'close', 'E6 Destruction', NULL, 'E22 —P13i was destroyed by→ E6', 'Destroyed = E6; lost = E10 Transfer of Custody ending custody (CRM''s own reading of a loss); partly destroyed = E11 Modification.'),
  ('field', 'authenticity', 'crm', 'related', 'E13 Attribute Assignment', NULL, NULL, 'Disputed attribution / forgery: an assessment by someone, dated and cited.'),
  ('field', 'building phases', 'crm', 'close', 'E11 Modification', NULL, 'E22 —P31i was modified by→ E11 —P14→ E39', 'The first phase is the E12 Production; later ones modifications (artwork_phases).'),
  ('field', 'nationality', 'la', 'exact', 'classified_as', 'http://vocab.getty.edu/aat/300379842', NULL, 'Linked Art classifies a person by a nationality type (AAT 300379842 "nationality").'),
  ('field', 'web page', 'crm', 'close', 'P70i is documented in', NULL, NULL, 'The holder''s own record of the work (web_url) is a document about it.'),
  ('field', 'images', 'crm', 'close', 'P138i has representation', NULL, 'E22 —P138i→ E36 Visual Item (the image) —P65i is shown by→ digital file', NULL),
  ('field', 'text', 'crm', 'close', 'P129i is subject of', NULL, 'E1 —P129i→ E33 Linguistic Object (our text, with footnotes)', 'The entry''s text is our own document about it.');

-- ---- what is not mapped yet -------------------------------------------------------------------------------------------
-- Every element of the live lists, left-joined to the mappings: no row → unmapped. enum_range(NULL::type) lists an enum's
-- values in order; unnest turns the array into rows.
CREATE VIEW ontology_unmapped AS
WITH elements(element_kind, element) AS (
  SELECT 'entry_type', unnest(enum_range(NULL::entity_type))::text
  UNION ALL SELECT 'relationship', code FROM relationship_types
  UNION ALL SELECT 'acquisition_method', unnest(enum_range(NULL::acquisition_method))::text
  UNION ALL SELECT 'holder_role', unnest(enum_range(NULL::holder_role))::text
  UNION ALL SELECT 'movement_kind', unnest(enum_range(NULL::movement_kind))::text
  UNION ALL SELECT 'provenance_status', unnest(enum_range(NULL::provenance_status))::text
)
SELECT e.element_kind, e.element
FROM elements e
WHERE NOT EXISTS (SELECT 1 FROM ontology_mappings m WHERE m.element_kind = e.element_kind AND m.element = e.element);
