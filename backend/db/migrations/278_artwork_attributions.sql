-- 278 — Attributions (owner 2026-12-29: "draft the attributions migration", after the data-model review).
-- Who made a work is often not a fact but an attribution by someone, at a time: "attributed to Titian; formerly
-- attributed to Giorgione", "workshop of Rubens", "circle of Weckmann". Until now a work had one creator_id and a
-- free text attribution_label (839 of them on 2026-12-29) — the qualifier, the history and the disagreement were
-- only words. Now every attribution is a row of artwork_attributions:
--   · the maker: an artist entry, or as written when there is none ("Anonymous, Japanese", "Reichenau scriptorium")
--   · a qualifier from attribution_qualifiers (by, attributed to, and workshop, workshop of, circle of, follower of,
--     school of, manner of, after) — after the Getty's Categories for the Description of Works of Art (CDWA 4.1.1
--     "Attribution Qualifier"); how sure is certainty (attested / probable / possible / disputed) as everywhere
--   · a status: current (the work is shown under it — at most one), alternative (another attribution held today:
--     sources disagree), former (superseded), rejected (refuted)
--   · when it was held (period), who made it (attributed_by, as written), sources through citations.attribution_id.
-- In CIDOC CRM an attribution is an E13 Attribute Assignment (see the ontology mappings at the end).
--
-- Step 1 (this migration): the main attribution only. Co-creators stay relationships (028) until step 2 moves them
-- here with a "main" flag. The CMS forms, the import and the Wikidata scripts keep writing artworks.creator_id and
-- attribution_label; triggers keep the current row in step with them, both ways:
--   · artworks → current row: an edit of the creator or the label CORRECTS the current attribution in place (an
--     edit can't tell a correction from a reattribution — the audit log keeps the old value either way); a
--     reattribution is recorded by demoting the current row to former and adding a new current one
--   · current row → artworks: creator_id = its artist, attribution_label = its label as written, else the
--     qualifier's wording ("Workshop of" — the site puts the linked name after a bare qualifier, as before).
-- A session setting (arthistory.attr_sync) keeps the two triggers from answering each other.

CREATE TABLE attribution_qualifiers (
  code        text PRIMARY KEY CHECK (code ~ '^[a-z_]+$'),
  label       text NOT NULL,       -- "workshop of" — what the site shows before (or after, see template) a name
  template    text NOT NULL CHECK (position('%s' IN template) > 0),   -- "workshop of %s", "%s and workshop"
  description text NOT NULL,
  position    int NOT NULL DEFAULT 0
);
COMMENT ON TABLE attribution_qualifiers IS
  'How an attribution names its maker (278) — after CDWA 4.1.1 Attribution Qualifier; a lookup table, not an enum, so editors can add one (with its ontology mapping)';
INSERT INTO attribution_qualifiers (code, label, template, description, position) VALUES
  ('by',            'by',             '%s',                'By the artist''s own hand, as far as the source says.', 0),
  ('attributed_to', 'attributed to',  'attributed to %s',  'Ascribed to the artist on grounds of style or evidence, without proof.', 1),
  ('and_workshop',  'and workshop',   '%s and workshop',   'The master with assistants of the workshop.', 2),
  ('workshop_of',   'workshop of',    'workshop of %s',    'Made in the master''s workshop or studio, under their direction; the master''s own hand not established.', 3),
  ('circle_of',     'circle of',      'circle of %s',      'By an artist close to the master in time and contact, not necessarily a pupil.', 4),
  ('follower_of',   'follower of',    'follower of %s',    'By a contemporary or near-contemporary following the master''s manner, not in the workshop.', 5),
  ('school_of',     'school of',      'school of %s',      'In the tradition of the master, by a pupil or a later artist of the same school.', 6),
  ('manner_of',     'manner of',      'manner of %s',      'In the master''s style, possibly much later (also "style of").', 7),
  ('after',         'after',          'after %s',          'A copy after a known work or design of the artist; the copied work, where we have it, by copy_after.', 8);

CREATE TYPE attribution_status AS ENUM ('current', 'alternative', 'former', 'rejected');

CREATE TABLE artwork_attributions (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  artwork_id     bigint NOT NULL REFERENCES artworks ON DELETE CASCADE,
  artist_id      bigint REFERENCES artists ON DELETE RESTRICT,    -- as artworks.creator_id
  maker_text     text,                                            -- the maker as written when no artist entry
  qualifier      text NOT NULL DEFAULT 'by' REFERENCES attribution_qualifiers ON UPDATE CASCADE,
  status         attribution_status NOT NULL DEFAULT 'current',
  certainty      certainty NOT NULL DEFAULT 'attested',
  label          text,                                            -- the attribution as written ("Titian and workshop")
  attributed_by  text,                                            -- who made it: "Rembrandt Research Project (1982)"
  period         daterange,                                       -- when it was held
  period_label   text,
  note_md        text,
  position       int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (artist_id IS NOT NULL OR btrim(coalesce(maker_text, '')) <> ''),
  CHECK (artist_id IS NULL OR maker_text IS NULL),
  CHECK (btrim(label) <> ''), CHECK (btrim(attributed_by) <> '')
);
COMMENT ON TABLE artwork_attributions IS
  'Attributions of a work (278): current (at most one — mirrored in artworks.creator_id / attribution_label), alternative, former, rejected';
-- the Postgres part: a PARTIAL unique index — uniqueness only among the rows the WHERE picks, so a work has any number
-- of former, alternative and rejected attributions but at most one current one
CREATE UNIQUE INDEX artwork_attributions_one_current ON artwork_attributions (artwork_id) WHERE status = 'current';
CREATE INDEX artwork_attributions_artwork ON artwork_attributions (artwork_id, position);
CREATE INDEX artwork_attributions_artist ON artwork_attributions (artist_id) WHERE artist_id IS NOT NULL;

CREATE TRIGGER artwork_attributions_audit AFTER INSERT OR UPDATE OR DELETE ON artwork_attributions
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER attribution_qualifiers_audit AFTER INSERT OR UPDATE OR DELETE ON attribution_qualifiers
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER artwork_attributions_updated_at BEFORE UPDATE ON artwork_attributions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER derived_touch AFTER INSERT OR UPDATE OR DELETE ON artwork_attributions
  FOR EACH ROW EXECUTE FUNCTION derived_touch('artwork.artwork_id', 'artist.artist_id');
-- both tables are public content (the API will read them): the default privileges' SELECT stays.

-- ---- wording ----------------------------------------------------------------------------------------------------
-- "Workshop of Francisco Goya" — the qualifier's template with the name, first letter capitalised; for "by" the name.
CREATE FUNCTION attribution_text(p_qualifier text, p_name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t = '' THEN NULL ELSE upper(left(t, 1)) || substr(t, 2) END
  FROM (SELECT btrim(format(q.template, coalesce(p_name, ''))) AS t FROM attribution_qualifiers q WHERE q.code = p_qualifier) x
$$;

-- Does a label name this artist (a word of ≥ 4 letters of the name in the label)? The site's namesCreator() in
-- frontend/src/views/detail-facts.ts — keep them alike.
CREATE FUNCTION attribution_names(p_label text, p_name text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT EXISTS (SELECT 1 FROM regexp_split_to_table(lower(p_name), '[^[:alpha:]]+') w
                 WHERE length(w) >= 4 AND w = ANY (regexp_split_to_array(lower(p_label), '[^[:alpha:]]+')))
$$;

-- The qualifier a written label gives, for the given creator: "Workshop of" or "workshop of Niklaus Weckmann" →
-- workshop_of; "Titian and workshop" → and_workshop; a qualifier followed by ANOTHER name ("copy after Vincent van
-- Gogh" on a copy by Judith Gérard) is not hers → by. Without a creator (maker as written) the label is the maker.
-- Only the part before "; formerly …" counts.
CREATE FUNCTION attribution_qualifier_of(p_label text, p_name text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  l text := btrim(split_part(coalesce(p_label, ''), ';', 1));
  q text; rest text;
BEGIN
  IF l = '' OR p_name IS NULL THEN RETURN 'by'; END IF;
  SELECT x.code, btrim(substr(l, length(m[1]) + 1)) INTO q, rest
  FROM (VALUES ('attributed_to', '^((?:traditionally )?attributed to|zugeschrieben)'), ('workshop_of', '^((?:workshop|studio|atelier|werkstatt) (?:of|des|der|von))'),
               ('circle_of', '^(circle of|umkreis (?:des|der|von))'), ('follower_of', '^(followers? of|nachfolger(?:in)? (?:des|der|von))'),
               ('school_of', '^(school of|schule (?:des|der|von))'), ('manner_of', '^((?:manner|style) of|art (?:des|der))'),
               ('after', '^((?:copy )?after|nach)\M')) x(code, re),
       LATERAL regexp_match(lower(l), x.re) m
  WHERE m IS NOT NULL LIMIT 1;
  IF q IS NOT NULL THEN
    RETURN CASE WHEN rest = '' OR attribution_names(rest, p_name) THEN q ELSE 'by' END;
  END IF;
  IF lower(l) ~ '\m(and|und) (workshop|studio|werkstatt)\M' AND attribution_names(l, p_name) THEN RETURN 'and_workshop'; END IF;
  IF lower(l) ~ '\(attributed\)\s*$' AND attribution_names(l, p_name) THEN RETURN 'attributed_to'; END IF;
  RETURN 'by';
END $$;

-- How sure a written label is: "probably Yi Jaegwan" → probable, "possibly by Matthys Cock" → possible — also the
-- words the Wikidata review writes for its P1480 qualifiers (presumably, hypothetically) — only at its
-- start — "Kei school (possibly Jōkei)" is sure of the school).
CREATE FUNCTION attribution_certainty_of(p_label text) RETURNS certainty LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN lower(btrim(p_label)) ~ '^(probably|presumably|wahrscheinlich|vermutlich)\M' THEN 'probable'::certainty
              WHEN lower(btrim(p_label)) ~ '^(possibly|hypothetically|vielleicht|möglicherweise)\M' THEN 'possible'::certainty
              ELSE 'attested'::certainty END
$$;

-- ---- keeping artworks and the current row in step -----------------------------------------------------------------
-- artworks → the current row (a correction in place; see the head of this file). During merge_entries an artist merge
-- moves creator_id and artist_id alike — the same thing.
CREATE FUNCTION artwork_attribution_from_artwork() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur artwork_attributions;
  nm text;
BEGIN
  IF current_setting('arthistory.attr_sync', true) = 'on' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.creator_id IS NOT DISTINCT FROM OLD.creator_id
     AND NEW.attribution_label IS NOT DISTINCT FROM OLD.attribution_label THEN RETURN NULL; END IF;
  PERFORM set_config('arthistory.attr_sync', 'on', true);
  SELECT * INTO cur FROM artwork_attributions WHERE artwork_id = NEW.id AND status = 'current';
  SELECT name INTO nm FROM artists WHERE id = NEW.creator_id;
  IF NEW.creator_id IS NULL AND btrim(coalesce(NEW.attribution_label, '')) = '' THEN
    DELETE FROM artwork_attributions WHERE id = cur.id;
  ELSIF cur.id IS NULL THEN
    INSERT INTO artwork_attributions (artwork_id, artist_id, maker_text, qualifier, certainty, label)
    VALUES (NEW.id, NEW.creator_id, CASE WHEN NEW.creator_id IS NULL THEN btrim(NEW.attribution_label) END,
            attribution_qualifier_of(NEW.attribution_label, nm), attribution_certainty_of(NEW.attribution_label), CASE WHEN NEW.creator_id IS NOT NULL THEN nullif(btrim(NEW.attribution_label), '') END);
  ELSE
    UPDATE artwork_attributions SET artist_id = NEW.creator_id,
           maker_text = CASE WHEN NEW.creator_id IS NULL THEN btrim(NEW.attribution_label) END,
           qualifier = attribution_qualifier_of(NEW.attribution_label, nm),
           certainty = CASE WHEN NEW.attribution_label IS DISTINCT FROM cur.label AND NEW.attribution_label IS DISTINCT FROM cur.maker_text
                            THEN attribution_certainty_of(NEW.attribution_label) ELSE cur.certainty END,
           label = CASE WHEN NEW.creator_id IS NOT NULL THEN nullif(btrim(NEW.attribution_label), '') END
     WHERE id = cur.id;
  END IF;
  PERFORM set_config('arthistory.attr_sync', '', true);
  RETURN NULL;
END $$;
CREATE TRIGGER artwork_attribution_sync AFTER INSERT OR UPDATE OF creator_id, attribution_label ON artworks
  FOR EACH ROW EXECUTE FUNCTION artwork_attribution_from_artwork();

-- A direct edit of an attribution: a changed maker or qualifier drops a label that no longer says it, and so does
-- leaving the current position (below).
-- And a row moved to another work (merge_entries — every foreign key is moved): where the kept work has a current
-- attribution already, the moved one is the same (dropped: it stays on the duplicate, which is deleted with it) or
-- another reading (alternative).
CREATE FUNCTION artwork_attribution_before() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('arthistory.attr_sync', true) IS DISTINCT FROM 'on'
     AND NEW.label IS NOT DISTINCT FROM OLD.label
     AND (NEW.artist_id, NEW.maker_text, NEW.qualifier) IS DISTINCT FROM (OLD.artist_id, OLD.maker_text, OLD.qualifier) THEN
    NEW.label := NULL;
  END IF;
  -- no longer current: a label that doesn't name its artist ("Workshop of", a bare qualifier beside the creator's name)
  -- says nothing on its own — the wording comes from the qualifier and the name again
  IF TG_OP = 'UPDATE' AND OLD.status = 'current' AND NEW.status <> 'current' AND NEW.artist_id IS NOT NULL AND NEW.label IS NOT NULL
     AND NOT attribution_names(NEW.label, (SELECT name FROM artists WHERE id = NEW.artist_id)) THEN
    NEW.label := NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.artwork_id <> OLD.artwork_id AND NEW.status = 'current' THEN
    IF EXISTS (SELECT 1 FROM artwork_attributions k WHERE k.artwork_id = NEW.artwork_id AND k.status = 'current'
                 AND (k.artist_id, k.maker_text, k.qualifier) IS NOT DISTINCT FROM (NEW.artist_id, NEW.maker_text, NEW.qualifier)) THEN
      RETURN NULL;
    ELSIF EXISTS (SELECT 1 FROM artwork_attributions k WHERE k.artwork_id = NEW.artwork_id AND k.status = 'current') THEN
      NEW.status := 'alternative';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER artwork_attribution_before BEFORE UPDATE ON artwork_attributions
  FOR EACH ROW EXECUTE FUNCTION artwork_attribution_before();

-- the current row → artworks (only for direct edits of attributions; a moved row is the merge's business)
CREATE FUNCTION artwork_attribution_to_artwork() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  w bigint;
  cur artwork_attributions;
BEGIN
  IF current_setting('arthistory.attr_sync', true) = 'on' THEN RETURN NULL; END IF;
  IF current_setting('arthistory.source', true) = 'merge' THEN RETURN NULL; END IF;
  FOR w IN SELECT DISTINCT x FROM unnest(ARRAY[CASE WHEN TG_OP <> 'INSERT' THEN OLD.artwork_id END,
                                               CASE WHEN TG_OP <> 'DELETE' THEN NEW.artwork_id END]) x WHERE x IS NOT NULL LOOP
    SELECT * INTO cur FROM artwork_attributions WHERE artwork_id = w AND status = 'current';
    PERFORM set_config('arthistory.attr_sync', 'on', true);
    UPDATE artworks SET creator_id = cur.artist_id,
           attribution_label = CASE WHEN cur.id IS NULL THEN NULL
                                    WHEN cur.artist_id IS NULL THEN cur.maker_text
                                    WHEN cur.label IS NOT NULL THEN cur.label
                                    WHEN cur.qualifier = 'by' THEN NULL
                                    ELSE attribution_text(cur.qualifier, NULL) END
     WHERE id = w AND (creator_id, attribution_label) IS DISTINCT FROM
           (cur.artist_id, CASE WHEN cur.id IS NULL THEN NULL WHEN cur.artist_id IS NULL THEN cur.maker_text
                                WHEN cur.label IS NOT NULL THEN cur.label WHEN cur.qualifier = 'by' THEN NULL
                                ELSE attribution_text(cur.qualifier, NULL) END);
    PERFORM set_config('arthistory.attr_sync', '', true);
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER artwork_attribution_to_artwork AFTER INSERT OR UPDATE OR DELETE ON artwork_attributions
  FOR EACH ROW EXECUTE FUNCTION artwork_attribution_to_artwork();

-- ---- the works' attributions so far ------------------------------------------------------------------------------
-- one current row per work with a creator or a label (the label kept as written: the site shows what it showed);
-- "…; formerly attributed to X" / "… (formerly attributed to X)" also a former row — X an artist entry when exactly
-- one is called so (name or another name), or one whose name begins it ("Giorgione da Castelfranco" → Giorgione —
-- not for two names: "Titian and Giovanni Battista Moroni" stays as written)
SELECT set_config('arthistory.attr_sync', 'on', true);
INSERT INTO artwork_attributions (artwork_id, artist_id, maker_text, qualifier, certainty, label)
SELECT w.id, w.creator_id, CASE WHEN w.creator_id IS NULL THEN btrim(w.attribution_label) END,
       attribution_qualifier_of(w.attribution_label, a.name), attribution_certainty_of(w.attribution_label),
       CASE WHEN w.creator_id IS NOT NULL THEN nullif(btrim(w.attribution_label), '') END
FROM artworks w LEFT JOIN artists a ON a.id = w.creator_id
WHERE w.creator_id IS NOT NULL OR btrim(coalesce(w.attribution_label, '')) <> '';

INSERT INTO artwork_attributions (artwork_id, artist_id, maker_text, qualifier, status, position)
SELECT w.id, a.id, CASE WHEN a.id IS NULL THEN f.name END,
       CASE WHEN f.how ~ 'attributed' THEN 'attributed_to' ELSE 'by' END, 'former', 1
FROM artworks w
CROSS JOIN LATERAL (SELECT btrim(m[2]) AS name, m[1] AS how
                    FROM regexp_matches(w.attribution_label, '[;(]\s*(formerly(?: attributed to)?)\s+([^;)]+)', 'gi') m) f
LEFT JOIN LATERAL (
  SELECT min(c.id) AS id FROM (
    SELECT x.id, 1 AS tier FROM artists x WHERE f_unaccent(lower(x.name)) = f_unaccent(lower(f.name))
    UNION SELECT x.id, 2 FROM artists x, jsonb_array_elements(x.names) n WHERE f_unaccent(lower(n ->> 'text')) = f_unaccent(lower(f.name))
    UNION SELECT x.id, 3 FROM artists x WHERE f_unaccent(lower(f.name)) LIKE f_unaccent(lower(x.name)) || ' %'
                AND f.name !~* '\m(and|und|or|oder)\M|[&,/]') c
  WHERE c.tier = (SELECT min(t) FROM (
    SELECT 1 AS t FROM artists x WHERE f_unaccent(lower(x.name)) = f_unaccent(lower(f.name))
    UNION SELECT 2 FROM artists x, jsonb_array_elements(x.names) n WHERE f_unaccent(lower(n ->> 'text')) = f_unaccent(lower(f.name))
    UNION SELECT 3 FROM artists x WHERE f_unaccent(lower(f.name)) LIKE f_unaccent(lower(x.name)) || ' %'
                AND f.name !~* '\m(and|und|or|oder)\M|[&,/]') tt)
  HAVING count(DISTINCT c.id) = 1) a ON true
WHERE w.attribution_label ~* '[;(]\s*formerly';
SELECT set_config('arthistory.attr_sync', '', true);

-- ---- sources: a citation may point at one attribution (like a further number, 081) ---------------------------------
ALTER TABLE citations
  ADD COLUMN attribution_id bigint REFERENCES artwork_attributions ON DELETE CASCADE,
  DROP CONSTRAINT citations_one_target,
  ADD CONSTRAINT citations_one_target
    CHECK ((entity_id IS NOT NULL)::int + (relationship_id IS NOT NULL)::int + (provenance_id IS NOT NULL)::int
           + (number_id IS NOT NULL)::int + (name_id IS NOT NULL)::int + (attribution_id IS NOT NULL)::int = 1);
CREATE INDEX citations_attribution_idx ON citations (attribution_id) WHERE attribution_id IS NOT NULL;
DROP INDEX citations_one_per_source;
CREATE UNIQUE INDEX citations_one_per_source ON citations
  (entity_type, entity_id, field, name_text, relationship_id, provenance_id, number_id, name_id, attribution_id, source_id)
  NULLS NOT DISTINCT WHERE source_id IS NOT NULL;
DROP INDEX citations_one_assumption;
CREATE UNIQUE INDEX citations_one_assumption ON citations
  (entity_type, entity_id, field, name_text, relationship_id, provenance_id, number_id, name_id, attribution_id, assumed_by)
  NULLS NOT DISTINCT WHERE assumed_by IS NOT NULL;

-- citation_status with the new target at its end (a view only grows at its end)
DO $$
DECLARE def text := rtrim(rtrim(pg_get_viewdef('citation_status'::regclass)), ';');
        p int := position(E'\n   FROM ' IN def);
BEGIN
  IF p = 0 THEN RAISE EXCEPTION 'citation_status: FROM not found'; END IF;
  EXECUTE 'CREATE OR REPLACE VIEW citation_status AS ' || substr(def, 1, p - 1) || ', c.attribution_id' || substr(def, p);
END $$;

-- a citation of an attribution queues its work's derived data (derived_touch kind 'attr')
DO $$
DECLARE def text := pg_get_functiondef('derived_touch()'::regprocedure);
        anchor text := $a$      ELSIF kind = 'num' THEN$a$;
BEGIN
  IF position(anchor IN def) = 0 THEN RAISE EXCEPTION 'derived_touch: the num branch not found'; END IF;
  def := replace(def, anchor, $b$      ELSIF kind = 'attr' THEN
        INSERT INTO derived_queue (type, id) SELECT 'artwork', a.artwork_id FROM artwork_attributions a WHERE a.id = v;
$b$ || anchor);
  EXECUTE def;
END $$;
DROP TRIGGER derived_touch ON citations;
CREATE TRIGGER derived_touch AFTER INSERT OR DELETE OR UPDATE ON citations FOR EACH ROW
  EXECUTE FUNCTION derived_touch('@entity_type.entity_id', 'prov.provenance_id', 'rel.relationship_id', 'num.number_id',
                                 'name.name_id', 'attr.attribution_id');

-- ---- ontology (277: every vocabulary value has its mapping) ------------------------------------------------------
ALTER TABLE ontology_mappings DROP CONSTRAINT ontology_mappings_element_kind_check,
  ADD CONSTRAINT ontology_mappings_element_kind_check
    CHECK (element_kind IN ('entry_type', 'relationship', 'acquisition_method', 'holder_role', 'movement_kind',
                            'provenance_status', 'field', 'attribution_qualifier', 'attribution_status'));

CREATE OR REPLACE VIEW ontology_unmapped AS
WITH elements(element_kind, element) AS (
  SELECT 'entry_type', unnest(enum_range(NULL::entity_type))::text
  UNION ALL SELECT 'relationship', code FROM relationship_types
  UNION ALL SELECT 'acquisition_method', unnest(enum_range(NULL::acquisition_method))::text
  UNION ALL SELECT 'holder_role', unnest(enum_range(NULL::holder_role))::text
  UNION ALL SELECT 'movement_kind', unnest(enum_range(NULL::movement_kind))::text
  UNION ALL SELECT 'provenance_status', unnest(enum_range(NULL::provenance_status))::text
  UNION ALL SELECT 'attribution_qualifier', code FROM attribution_qualifiers
  UNION ALL SELECT 'attribution_status', unnest(enum_range(NULL::attribution_status))::text
)
SELECT e.element_kind, e.element
FROM elements e
WHERE NOT EXISTS (SELECT 1 FROM ontology_mappings m WHERE m.element_kind = e.element_kind AND m.element = e.element);

INSERT INTO ontology_mappings (element_kind, element, scheme, match, target, target_uri, path, note) VALUES
  ('attribution_qualifier', 'by', 'crm', 'exact', 'P14 carried out by', NULL, 'E22 —P108i was produced by→ E12 Production —P14→ E21', NULL),
  ('attribution_qualifier', 'attributed_to', 'crm', 'close', 'E13 Attribute Assignment', NULL,
   'E13 —P140 assigned attribute to→ E12 —P177 assigned property of type→ P14 —P141 assigned→ E21', 'An ascription made by someone (attributed_by), not a fact about the production.'),
  ('attribution_qualifier', 'and_workshop', 'crm', 'close', 'P14 carried out by', NULL,
   'E12 —P9 consists of→ E12 (parts) —P14→ E21 and E74 Group (the workshop)', 'Linked Art: one part of the production per hand.'),
  ('attribution_qualifier', 'workshop_of', 'crm', 'close', 'P14 carried out by', NULL,
   'E12 —P14→ E74 Group (the workshop) —P107 has current or former member→ E21 (the master)', 'Carried out by the workshop, not by the master.'),
  ('attribution_qualifier', 'circle_of', 'crm', 'close', 'P15 was influenced by', NULL, 'E12 —P15→ E21',
   'Linked Art: influenced_by on the production; the maker unknown.'),
  ('attribution_qualifier', 'follower_of', 'crm', 'close', 'P15 was influenced by', NULL, 'E12 —P15→ E21',
   'Linked Art: influenced_by on the production; the maker unknown.'),
  ('attribution_qualifier', 'school_of', 'crm', 'close', 'P15 was influenced by', NULL, 'E12 —P15→ E21',
   'Linked Art: influenced_by on the production; the maker unknown.'),
  ('attribution_qualifier', 'manner_of', 'crm', 'close', 'P15 was influenced by', NULL, 'E12 —P15→ E21',
   'Linked Art: influenced_by on the production; the maker unknown, possibly much later.'),
  ('attribution_qualifier', 'after', 'crm', 'close', 'P15 was influenced by', NULL, 'E12 —P15→ E21; the copied work: E22 —P130 shows features of→ E22',
   'The copied work itself by the relationship copy_after.'),
  ('attribution_status', 'current', 'crm', 'related', 'E13 Attribute Assignment', NULL, NULL,
   'The assignment the work is shown under; the others stay beside it.'),
  ('attribution_status', 'alternative', 'crm', 'related', 'E13 Attribute Assignment', NULL, NULL,
   'Another assignment held today: the sources disagree.'),
  ('attribution_status', 'former', 'crm', 'related', 'E13 Attribute Assignment', NULL, 'E13 —P4 has time-span→ E52 (ended)',
   'An assignment held until a later one replaced it.'),
  ('attribution_status', 'rejected', 'crm', 'own', NULL, NULL, NULL,
   'CRM records assignments, not their refutation; a refuted attribution is an E13 by its author and a second E13 rejecting it — we keep it as one row with this status.');

-- ---- the YAML snapshot (content/, npm run export / import) ---------------------------------------------------------
-- An artwork's attributions in doc shape. The current one's maker and wording are the creator and attribution_label
-- fields: here only what they can't say (certainty, who, when, note, sources). Empty when there is nothing beyond them.
CREATE FUNCTION attribution_citation_docs(p_attribution bigint) RETURNS jsonb LANGUAGE sql STABLE
RETURN (SELECT jsonb_agg(citation_doc(c) ORDER BY c.id) FROM citations c WHERE c.attribution_id = p_attribution);

CREATE FUNCTION attribution_docs(p_artwork bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(jsonb_agg(d ORDER BY o, pos, id), '[]'::jsonb) FROM (
    SELECT x.id, x.position AS pos, CASE x.status WHEN 'current' THEN 0 WHEN 'alternative' THEN 1 WHEN 'former' THEN 2 ELSE 3 END AS o,
           jsonb_strip_nulls(jsonb_build_object(
             'status', x.status::text,
             'artist', CASE WHEN x.status <> 'current' THEN a.slug END,
             'maker', CASE WHEN x.status <> 'current' THEN x.maker_text END,
             'qualifier', CASE WHEN x.status <> 'current' AND x.qualifier <> 'by' THEN x.qualifier END,
             'label', CASE WHEN x.status <> 'current' THEN x.label END,
             'certainty', CASE WHEN x.certainty <> CASE WHEN x.status = 'current' THEN attribution_certainty_of(coalesce(x.label, x.maker_text)) ELSE 'attested' END
                               THEN x.certainty::text END,
             'attributed_by', x.attributed_by,
             'period', coalesce(x.period_label, CASE WHEN x.period IS NOT NULL THEN concat(lower(x.period), '/', upper(x.period) - 1) END),
             'note_md', x.note_md,
             'sources', attribution_citation_docs(x.id))) AS d
    FROM artwork_attributions x LEFT JOIN artists a ON a.id = x.artist_id
    WHERE x.artwork_id = p_artwork) q
  WHERE NOT (d = '{"status": "current"}'::jsonb)
$$;

-- ---- Quality --------------------------------------------------------------------------------------------------------
--  · attribution_contradicts_creator: a creator, yet the label says nobody known ("Anonymous") — one of them is wrong
--  · attribution_without_source: another, a former or a rejected attribution needs a source saying so (info)
DO $$
DECLARE def text := rtrim(rtrim(pg_get_viewdef('quality_issues_live'::regclass)), ';');
BEGIN
  IF position($x$'attribution_without_source'::text$x$ IN def) > 0 THEN RETURN; END IF;
  EXECUTE 'CREATE OR REPLACE VIEW quality_issues_live AS ' || def || $v$
UNION ALL
 SELECT 'attribution_contradicts_creator'::text AS check_id,
    'warning'::text AS severity,
    'artwork'::entity_type AS entity_type,
    w.id AS entity_id,
    ('attr-contradicts:' || w.id) AS issue_key,
    ('credited to ' || a.name || ', but the attribution reads "' || w.attribution_label || '"') AS detail
   FROM artworks w JOIN artists a ON a.id = w.creator_id
  WHERE lower(btrim(w.attribution_label)) ~ '^(anonymous|anonym|unknown|unbekannt|artist unknown)\M'
UNION ALL
 SELECT 'attribution_without_source'::text AS check_id,
    'info'::text AS severity,
    'artwork'::entity_type AS entity_type,
    x.artwork_id AS entity_id,
    ('attr-source:' || x.id) AS issue_key,
    (x.status::text || ' attribution to ' || coalesce(a.name, x.maker_text) || ' has no source') AS detail
   FROM artwork_attributions x LEFT JOIN artists a ON a.id = x.artist_id
  WHERE x.status <> 'current' AND NOT EXISTS (SELECT 1 FROM citations c WHERE c.attribution_id = x.id)
$v$;
END $$;
