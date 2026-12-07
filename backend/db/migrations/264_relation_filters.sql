-- 264: lists filtered by relationships (owner 2026-12-07) — "artists born in Switzerland or of Swiss nationality",
-- "artists who worked in Switzerland but not in Italy". A condition is a relationship (born in, nationality, worked in,
-- student of …, either direction) to one entry; a place stands for everything within it, so "worked in Switzerland"
-- finds an artist who worked in Zürich. Read over graph_links (the stored edges, 088/126: relationships and what is
-- derived from provenance — creator, owned by, kept in …), so an artwork can be "kept in Switzerland" too.

-- Every place with the places it lies within: itself, its parents up the tree (a recursive CTE over parent_id) and its
-- country today (place_country(): a parent's code, the boundary its point lies in …) — a place may not be linked up to
-- its country's entry, so the country comes in apart. Stored, like entry_regions (refreshed below).
CREATE MATERIALIZED VIEW place_within AS
WITH RECURSIVE up(place_id, within_id, depth) AS (
  SELECT id, id, 0 FROM places
  UNION
  SELECT up.place_id, p.parent_id, up.depth + 1
  FROM up JOIN places p ON p.id = up.within_id
  WHERE p.parent_id IS NOT NULL AND up.depth < 20
), country AS (
  -- the country's entry as place_country() picks it: the first by id where two share a code
  SELECT DISTINCT ON (country_code) country_code, id FROM places WHERE kind = 'country' AND country_code IS NOT NULL ORDER BY country_code, id
)
SELECT place_id, within_id FROM up
UNION
SELECT p.id, c.id FROM places p JOIN country c ON c.country_code = place_country(p.id)->>'code';
CREATE UNIQUE INDEX place_within_key ON place_within (within_id, place_id);
CREATE INDEX place_within_place ON place_within (place_id);
COMMENT ON MATERIALIZED VIEW place_within IS 'Every place with the places it lies within (itself, its parents, its country) — 264, refreshed with refresh_quality_global()';
GRANT SELECT ON place_within TO arthistory_api, arthistory_admin;

-- The entries of one type with a relationship to an entry: `rel` one relationship type (null = any), `inverse` read
-- from the other end ("teacher of" = the entry is the student_of's object), symmetric types (married to, sibling of)
-- both ways. A place target stands for every place within it.
CREATE FUNCTION relation_subjects(subject entity_type, rel text, inverse boolean, target_type entity_type, target_id bigint)
RETURNS SETOF bigint LANGUAGE sql STABLE PARALLEL SAFE AS $$
  WITH targets AS (
    SELECT w.place_id AS id FROM place_within w WHERE target_type = 'place' AND w.within_id = target_id
    UNION SELECT target_id WHERE target_type <> 'place'
  ), sym AS (SELECT coalesce((SELECT is_symmetric FROM relationship_types WHERE code = rel), false) AS s)
  SELECT g.subject_id FROM graph_links g, sym
  WHERE (NOT inverse OR sym.s OR rel IS NULL)
    AND g.subject_type = subject AND (rel IS NULL OR g.relationship_type = rel)
    AND g.object_type = target_type AND g.object_id IN (SELECT id FROM targets)
  UNION
  SELECT g.object_id FROM graph_links g, sym
  WHERE (inverse OR sym.s OR rel IS NULL)
    AND g.object_type = subject AND (rel IS NULL OR g.relationship_type = rel)
    AND g.subject_type = target_type AND g.subject_id IN (SELECT id FROM targets)
$$;
COMMENT ON FUNCTION relation_subjects IS 'Ids of entries of type `subject` with relationship `rel` (null = any; inverse = from the other end) to an entry — a place with everything within it (264)';

-- What can be asked of a type: each relationship and direction its entries have, the kinds of entry at the other end,
-- and every entry there with how many it would find — a place also counted for the places it lies within, so the
-- countries appear ("born in: Switzerland 117"). For the filter's menus; the API caches it per data version.
CREATE FUNCTION relation_options(subject entity_type)
RETURNS TABLE (rel text, inverse boolean, target_type entity_type, target_id bigint, n bigint)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  WITH links AS (
    SELECT g.relationship_type AS rel, false AS inverse, g.object_type AS t, g.object_id AS o, g.subject_id AS s
    FROM graph_links g WHERE g.subject_type = subject
    UNION ALL
    SELECT g.relationship_type, NOT rt.is_symmetric, g.subject_type, g.subject_id, g.object_id
    FROM graph_links g JOIN relationship_types rt ON rt.code = g.relationship_type WHERE g.object_type = subject
  ), widened AS (
    SELECT l.rel, l.inverse, l.t, coalesce(w.within_id, l.o) AS o, l.s
    FROM links l LEFT JOIN place_within w ON l.t = 'place' AND w.place_id = l.o
  )
  SELECT rel, inverse, t, o, count(DISTINCT s) FROM widened GROUP BY rel, inverse, t, o
$$;
COMMENT ON FUNCTION relation_options IS 'Per relationship and direction of a type''s entries: every entry at the other end (places also as what they lie within) with the number of entries linked (264)';

-- Refreshed with the global part of the derived data — but only after places (or the boundaries their countries come
-- from) changed: places change seldom, the refresh costs ~0.5 s. A change counts one up in a sequence (no row to lock,
-- so an edit never waits for a running refresh, like quality_changes); the refresh notes the count it saw.
CREATE SEQUENCE place_within_changes;
SELECT nextval('place_within_changes');   -- called once: last_value moves with the first change
ALTER TABLE quality_refresh ADD COLUMN place_within_seen bigint;
UPDATE quality_refresh SET place_within_seen = (SELECT last_value FROM place_within_changes);
CREATE FUNCTION place_within_touch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM nextval('place_within_changes');
  RETURN NULL;
END $$;
CREATE TRIGGER place_within_touch AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON places FOR EACH STATEMENT EXECUTE FUNCTION place_within_touch();
CREATE TRIGGER place_within_touch AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON boundaries FOR EACH STATEMENT EXECUTE FUNCTION place_within_touch();

DO $$
DECLARE
  def text := pg_get_functiondef('refresh_quality_global'::regproc);
  old text := 'REFRESH MATERIALIZED VIEW CONCURRENTLY entry_regions;';
  new text := 'REFRESH MATERIALIZED VIEW CONCURRENTLY entry_regions;
  IF (SELECT place_within_seen IS DISTINCT FROM (SELECT last_value FROM place_within_changes) FROM quality_refresh) THEN
    UPDATE quality_refresh SET place_within_seen = (SELECT last_value FROM place_within_changes);
    REFRESH MATERIALIZED VIEW CONCURRENTLY place_within;
  END IF;   -- 264';
BEGIN
  IF position('place_within' IN def) > 0 THEN RETURN; END IF;
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'refresh_quality_global: the entry_regions refresh not found once';
  END IF;
  EXECUTE replace(def, old, new);
END $$;
