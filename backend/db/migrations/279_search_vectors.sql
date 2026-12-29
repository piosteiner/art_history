-- 279 — Full-text search on stored vectors (owner 2026-12-29: "fix the slow painting search so the site builds").
-- Until now every search document's tsvector was an expression (search_vector(…), 087) with a GIN expression index:
-- the index finds the rows, but Postgres keeps no value of an expression, so every hit's vector was built again — for
-- the recheck, ts_rank_cd() and ts_filter() — at ≈ 0.3 ms each (four configurations over name, other names, text …).
-- "painting" matches 4,813 documents since the European import: 1.8 s for the vectors alone, ≈ 3 s in all, past the
-- API's 5 s limit under load (503; the site's search test failed on it).
-- Now the vectors are stored: table search_vectors, one row per searched row (src = its table, src_id = its id),
-- written by triggers on the 13 tables from search_vector_of() — the one definition of what is searched (change it
-- there, then refill: UPDATE … or the backfill below). Not generated columns: the audit trigger stores to_jsonb(NEW),
-- so every history row would carry the whole vector. One partial GIN index per table: each branch of the view
-- (src = constant) reads only its own index. search_documents keeps its columns (doc is now v.doc) and adds the
-- searched row (src, src_id): the search builds a passage text (body) only for the hits it shows.

CREATE TABLE search_vectors (
  src     text NOT NULL,     -- the table of the searched row
  src_id  bigint NOT NULL,   -- its id
  doc     tsvector NOT NULL,
  PRIMARY KEY (src, src_id)
);
COMMENT ON TABLE search_vectors IS
  'The stored tsvector of every searched row (279) — written by triggers from search_vector_of(); read through the view search_documents';

CREATE FUNCTION search_vector_of(p_src text, p_id bigint) RETURNS tsvector LANGUAGE plpgsql STABLE AS $$
DECLARE v tsvector;
BEGIN
  CASE p_src
    WHEN 'artists' THEN SELECT search_vector(artists.name, name_alt_text(artists.name_ruby, artists.names), md_plain(artists.biography_md), artists.provenance_flag) INTO v FROM artists WHERE artists.id = p_id;
    WHEN 'artworks' THEN SELECT search_vector(artworks.title, name_alt_text(artworks.title_ruby, artworks.names), search_join(ARRAY[md_plain(artworks.description_md), artworks.kind, artworks.medium, search_join(artworks.materials)]), search_join(ARRAY[artworks.inventory_number, artworks.provenance_status_note])) INTO v FROM artworks WHERE artworks.id = p_id;
    WHEN 'institutions' THEN SELECT search_vector(institutions.name, name_alt_text(institutions.name_ruby, institutions.names), search_join(ARRAY[md_plain(institutions.description_md), institutions.kind]), search_join(ARRAY[institutions.address, institutions.provenance_flag])) INTO v FROM institutions WHERE institutions.id = p_id;
    WHEN 'people' THEN SELECT search_vector(people.name, name_alt_text(people.name_ruby, people.names), search_join(ARRAY[md_plain(people.description_md), people.kind, search_join(people.occupations)]), people.provenance_flag) INTO v FROM people WHERE people.id = p_id;
    WHEN 'movements' THEN SELECT search_vector(movements.name, name_alt_text(movements.name_ruby, movements.names), md_plain(movements.description_md), NULL::text) INTO v FROM movements WHERE movements.id = p_id;
    WHEN 'places' THEN SELECT search_vector(places.name, name_alt_text(places.name_ruby, places.names), md_plain(places.description_md), NULL::text) INTO v FROM places WHERE places.id = p_id;
    WHEN 'polities' THEN SELECT search_vector(polities.name, name_alt_text(polities.name_ruby, polities.names), search_join(ARRAY[md_plain(polities.description_md), polities.kind]), NULL::text) INTO v FROM polities WHERE polities.id = p_id;
    WHEN 'glossary' THEN SELECT search_vector(glossary.name, name_alt_text(glossary.name_ruby, glossary.names), search_join(ARRAY[glossary.definition, md_plain(glossary.description_md)]), NULL::text) INTO v FROM glossary WHERE glossary.id = p_id;
    WHEN 'bibliography' THEN SELECT search_vector(search_join(ARRAY[bibliography.name, bibliography.subtitle]), search_join(ARRAY[name_alt_text(bibliography.name_ruby, bibliography.names), search_join(bibliography.authors), search_join(bibliography.editors)]), search_join(ARRAY[bibliography.container, bibliography.series, bibliography.exhibition, bibliography.publisher, bibliography.place, search_join(bibliography.container_editors), search_join(bibliography.compilers)]), search_join(ARRAY[bibliography.year, bibliography.catalogue_number])) INTO v FROM bibliography WHERE bibliography.id = p_id;
    WHEN 'events' THEN SELECT search_vector(events.name, name_alt_text(events.name_ruby, events.names), search_join(ARRAY[md_plain(events.description_md), events.kind]), NULL::text) INTO v FROM events WHERE events.id = p_id;
    WHEN 'literary_works' THEN SELECT search_vector(literary_works.name, name_alt_text(literary_works.name_ruby, literary_works.names), search_join(ARRAY[md_plain(literary_works.description_md), literary_works.kind]), NULL::text) INTO v FROM literary_works WHERE literary_works.id = p_id;
    WHEN 'provenance' THEN SELECT search_vector(NULL::text, NULL::text, search_join(ARRAY[provenance.owner_label, provenance.label, provenance.exchanged_for_text, md_plain(provenance.notes_md)]), search_join(ARRAY[search_method(provenance.method), provenance.price_note])) INTO v FROM provenance WHERE provenance.id = p_id;
    WHEN 'provenance_records' THEN SELECT search_vector(NULL::text, NULL::text, search_join(ARRAY[r.room, r.document, r.note, r.date_label]), r.number) INTO v FROM provenance_records r WHERE r.id = p_id;
  END CASE;
  RETURN coalesce(v, ''::tsvector);   -- a row with nothing to search (a step without text): an empty vector
END $$;
COMMENT ON FUNCTION search_vector_of(text, bigint) IS
  'What full-text search finds in a row (279; the expressions of 087/104/193): weights A name, B other names, C text, D numbers and notes';

CREATE FUNCTION search_vectors_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    DELETE FROM search_vectors WHERE src = TG_TABLE_NAME;
  ELSIF TG_OP = 'DELETE' THEN
    DELETE FROM search_vectors WHERE src = TG_TABLE_NAME AND src_id = OLD.id;
  ELSIF TG_OP = 'INSERT' OR OLD::text IS DISTINCT FROM NEW::text THEN   -- as text: not every column type has an =
    IF TG_OP = 'UPDATE' AND OLD.id <> NEW.id THEN
      DELETE FROM search_vectors WHERE src = TG_TABLE_NAME AND src_id = OLD.id;
    END IF;
    INSERT INTO search_vectors (src, src_id, doc) VALUES (TG_TABLE_NAME, NEW.id, search_vector_of(TG_TABLE_NAME, NEW.id))
    ON CONFLICT (src, src_id) DO UPDATE SET doc = EXCLUDED.doc;
  END IF;
  RETURN NULL;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['artists', 'artworks', 'institutions', 'people', 'movements', 'places', 'polities', 'glossary', 'bibliography', 'events', 'literary_works', 'provenance', 'provenance_records'] LOOP
    EXECUTE format('INSERT INTO search_vectors (src, src_id, doc) SELECT %L, id, search_vector_of(%L, id) FROM %I', t, t, t);
    EXECUTE format('CREATE TRIGGER search_vectors_sync AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION search_vectors_sync()', t);
    EXECUTE format('CREATE TRIGGER search_vectors_truncate AFTER TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION search_vectors_sync()', t);
    EXECUTE format('CREATE INDEX %I ON search_vectors USING gin (doc) WHERE src = %L', 'search_vectors_' || t, t);
    EXECUTE format('DROP INDEX %I', t || '_search_idx');
  END LOOP;
END $$;

CREATE OR REPLACE VIEW search_documents AS
SELECT 'artist'::entity_type AS type,
    artists.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(artists.name_ruby, artists.names), md_plain(artists.biography_md), artists.provenance_flag), ''::text) AS body,
    v.src,
    v.src_id
   FROM artists
     JOIN search_vectors v ON v.src = 'artists' AND v.src_id = artists.id
UNION ALL
 SELECT 'artwork'::entity_type AS type,
    artworks.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(artworks.title_ruby, artworks.names), search_join(ARRAY[md_plain(artworks.description_md), artworks.kind, artworks.medium, search_join(artworks.materials)]), search_join(ARRAY[artworks.inventory_number, artworks.provenance_status_note])), ''::text) AS body,
    v.src,
    v.src_id
   FROM artworks
     JOIN search_vectors v ON v.src = 'artworks' AND v.src_id = artworks.id
UNION ALL
 SELECT 'institution'::entity_type AS type,
    institutions.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(institutions.name_ruby, institutions.names), search_join(ARRAY[md_plain(institutions.description_md), institutions.kind]), search_join(ARRAY[institutions.address, institutions.provenance_flag])), ''::text) AS body,
    v.src,
    v.src_id
   FROM institutions
     JOIN search_vectors v ON v.src = 'institutions' AND v.src_id = institutions.id
UNION ALL
 SELECT 'person'::entity_type AS type,
    people.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(people.name_ruby, people.names), search_join(ARRAY[md_plain(people.description_md), people.kind, search_join(people.occupations)]), people.provenance_flag), ''::text) AS body,
    v.src,
    v.src_id
   FROM people
     JOIN search_vectors v ON v.src = 'people' AND v.src_id = people.id
UNION ALL
 SELECT 'movement'::entity_type AS type,
    movements.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(movements.name_ruby, movements.names), md_plain(movements.description_md), NULL::text), ''::text) AS body,
    v.src,
    v.src_id
   FROM movements
     JOIN search_vectors v ON v.src = 'movements' AND v.src_id = movements.id
UNION ALL
 SELECT 'place'::entity_type AS type,
    places.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(places.name_ruby, places.names), md_plain(places.description_md), NULL::text), ''::text) AS body,
    v.src,
    v.src_id
   FROM places
     JOIN search_vectors v ON v.src = 'places' AND v.src_id = places.id
UNION ALL
 SELECT 'polity'::entity_type AS type,
    polities.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(polities.name_ruby, polities.names), search_join(ARRAY[md_plain(polities.description_md), polities.kind]), NULL::text), ''::text) AS body,
    v.src,
    v.src_id
   FROM polities
     JOIN search_vectors v ON v.src = 'polities' AND v.src_id = polities.id
UNION ALL
 SELECT 'term'::entity_type AS type,
    glossary.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(glossary.name_ruby, glossary.names), search_join(ARRAY[glossary.definition, md_plain(glossary.description_md)]), NULL::text), ''::text) AS body,
    v.src,
    v.src_id
   FROM glossary
     JOIN search_vectors v ON v.src = 'glossary' AND v.src_id = glossary.id
UNION ALL
 SELECT 'source'::entity_type AS type,
    bibliography.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, search_join(ARRAY[name_alt_text(bibliography.name_ruby, bibliography.names), search_join(bibliography.authors), search_join(bibliography.editors)]), search_join(ARRAY[bibliography.container, bibliography.series, bibliography.exhibition, bibliography.publisher, bibliography.place, search_join(bibliography.container_editors), search_join(bibliography.compilers)]), search_join(ARRAY[bibliography.year, bibliography.catalogue_number])), ''::text) AS body,
    v.src,
    v.src_id
   FROM bibliography
     JOIN search_vectors v ON v.src = 'bibliography' AND v.src_id = bibliography.id
UNION ALL
 SELECT 'event'::entity_type AS type,
    events.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(events.name_ruby, events.names), search_join(ARRAY[md_plain(events.description_md), events.kind]), NULL::text), ''::text) AS body,
    v.src,
    v.src_id
   FROM events
     JOIN search_vectors v ON v.src = 'events' AND v.src_id = events.id
UNION ALL
 SELECT 'literature'::entity_type AS type,
    literary_works.id,
    'entry'::text AS part,
    NULL::bigint AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, name_alt_text(literary_works.name_ruby, literary_works.names), search_join(ARRAY[md_plain(literary_works.description_md), literary_works.kind]), NULL::text), ''::text) AS body,
    v.src,
    v.src_id
   FROM literary_works
     JOIN search_vectors v ON v.src = 'literary_works' AND v.src_id = literary_works.id
UNION ALL
 SELECT 'artwork'::entity_type AS type,
    provenance.artwork_id AS id,
    'provenance'::text AS part,
    provenance.id AS provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, search_join(ARRAY[provenance.owner_label, provenance.label, provenance.exchanged_for_text, md_plain(provenance.notes_md)]), search_join(ARRAY[search_method(provenance.method), provenance.price_note])), ''::text) AS body,
    v.src,
    v.src_id
   FROM provenance
     JOIN search_vectors v ON v.src = 'provenance' AND v.src_id = provenance.id
UNION ALL
 SELECT 'artwork'::entity_type AS type,
    p.artwork_id AS id,
    'provenance'::text AS part,
    r.provenance_id,
    v.doc,
    NULLIF(concat_ws(' · '::text, search_join(ARRAY[r.room, r.document, r.note, r.date_label]), r.number), ''::text) AS body,
    v.src,
    v.src_id
   FROM provenance_records r
     JOIN provenance p ON p.id = r.provenance_id
     JOIN search_vectors v ON v.src = 'provenance_records' AND v.src_id = r.id;

ANALYZE search_vectors;
