-- Artist groups (owner 2026-12-28 — Fischli/Weiss, the Limbourg brothers): a duo, collective, workshop or family of
-- artists is an artist entry of its own, marked by group_kind. Its works are credited to the group only — never to the
-- group and its members side by side —, its members are linked by member_of (artist or person → the group, with a
-- period); a member's page shows the group's works without being credited with them (API `groups`).
-- As in the Getty ULAN (a "corporate body" with "member of"), and Wikidata (P527 has part / P463 member of).

CREATE TYPE artist_group_kind AS ENUM ('duo', 'collective', 'workshop', 'family');
ALTER TABLE artists ADD COLUMN group_kind artist_group_kind;
COMMENT ON COLUMN artists.group_kind IS
  'NULL = one person; else a group of artists (276): duo, collective, workshop, family (brothers …) — active period instead of dates of life, members by member_of';

-- member_of may point at an artist: the group (still at movements and institutions as before). No derived row
-- changes with it (no member_of points at an artist yet): the vocabulary trigger, which queues every entry
-- (derived_touch 'all.*' — 24,000 on production, 243,000 on the perf data), is skipped for this one update.
ALTER TABLE relationship_types DISABLE TRIGGER derived_touch;
UPDATE relationship_types SET object_types = array_append(object_types, 'artist'::entity_type),
       description = 'A member of a movement, an institution — or of a group of artists (an artist entry with a group kind: Fischli/Weiss, the Limbourg brothers), with the period'
 WHERE code = 'member_of' AND NOT 'artist'::entity_type = ANY (object_types);
ALTER TABLE relationship_types ENABLE TRIGGER derived_touch;

-- A group's name is not split into given and family name ("Fischli/Weiss", "Gilbert & George"): filed as written.
-- (to_jsonb: the same trigger function serves people, which have no group_kind)
CREATE OR REPLACE FUNCTION fill_person_names() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM entity_index e WHERE e.type = TG_ARGV[0]::entity_type AND e.slug = NEW.slug) THEN
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) ->> 'group_kind' IS NOT NULL THEN
    NEW.given_name := NULL; NEW.family_name := NULL;
    RETURN NEW;
  END IF;
  IF NEW.given_name IS NULL AND NEW.family_name IS NULL THEN
    SELECT s.given, s.family INTO NEW.given_name, NEW.family_name
    FROM split_person_name(NEW.name, NEW.name_lang IN ('ja', 'zh', 'ko') OR names_east_asian(NEW.names)) s;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER artists_fill_names ON artists;
CREATE TRIGGER artists_fill_names BEFORE INSERT OR UPDATE OF name, group_kind ON artists
  FOR EACH ROW EXECUTE FUNCTION fill_person_names('artist');

-- The members' names in a work's "Artist" search field: "Weiss" finds the works of Fischli/Weiss. NULL (= the shown
-- creators only, as before) unless a creator is a group with recorded members.
CREATE FUNCTION artwork_creator_match(p_artwork bigint) RETURNS text LANGUAGE sql STABLE AS $$
  WITH c AS (SELECT w.creator_id AS id FROM artworks w WHERE w.id = p_artwork AND w.creator_id IS NOT NULL
             UNION SELECT r.object_id FROM relationships r
              WHERE r.relationship_type = 'co_creator' AND r.subject_type = 'artwork' AND r.subject_id = p_artwork),
       m AS (SELECT e.name FROM c JOIN artists g ON g.id = c.id AND g.group_kind IS NOT NULL
               JOIN relationships r ON r.relationship_type = 'member_of' AND r.object_type = 'artist' AND r.object_id = g.id
               JOIN entity_index e ON (e.type, e.id) = (r.subject_type, r.subject_id))
  SELECT CASE WHEN EXISTS (SELECT 1 FROM m) THEN
    concat_ws(' ', (SELECT string_agg(x.value ->> 'name', ' ') FROM jsonb_array_elements(artwork_creators(p_artwork)) x),
                   (SELECT string_agg(DISTINCT m.name, ' ') FROM m)) END
$$;

DO $$
DECLARE
  def text := rtrim(rtrim(pg_get_viewdef('entry_search_fields'::regclass)), ';');
  s int := position($s$(1,'Artist'::text,$s$ IN def);
  a int;
BEGIN
  IF position('artwork_creator_match' IN def) > 0 THEN RETURN; END IF;
  IF s = 0 THEN RAISE EXCEPTION 'entry_search_fields: the artwork''s Artist field not found'; END IF;
  a := position('c(value)),NULL::text,' IN substr(def, s));
  IF a = 0 OR a > 400 THEN RAISE EXCEPTION 'entry_search_fields: the Artist field''s match not found'; END IF;
  a := s + a - 1 + length('c(value)),');
  def := substr(def, 1, a - 1) || 'artwork_creator_match(w.id)' || substr(def, a + length('NULL::text'));
  EXECUTE 'CREATE OR REPLACE VIEW entry_search_fields AS ' || def;
END $$;

-- Quality:
--  · artist_missing_dates leaves groups out (a group has no dates of life) — group_without_period asks for when it
--    was active instead, unless a member's membership is dated
--  · group_and_member_credited: a work credited to a group and to one of its members (the work is the group's)
--  · member_of_not_group: a member_of pointing at an artist who isn't marked as a group
DO $$
DECLARE
  def text := rtrim(rtrim(pg_get_viewdef('quality_issues_live'::regclass)), ';');
  s int := position($s$'artist_missing_dates'::text AS check_id$s$ IN def);
  w text := $w$WHERE ((a.active IS NULL) AND$w$;
  a int;
BEGIN
  IF position($x$'group_and_member_credited'::text$x$ IN def) > 0 THEN RETURN; END IF;  -- applied
  IF s = 0 THEN RAISE EXCEPTION 'quality_issues_live: artist_missing_dates not found'; END IF;
  a := position(w IN substr(def, s));
  IF a = 0 OR a > 2000 THEN RAISE EXCEPTION 'quality_issues_live: the artist_missing_dates condition not found'; END IF;
  a := s + a - 1;
  def := substr(def, 1, a - 1) || $r$WHERE ((a.group_kind IS NULL) AND (a.active IS NULL) AND$r$ || substr(def, a + length(w));
  EXECUTE 'CREATE OR REPLACE VIEW quality_issues_live AS ' || def || $v$
UNION ALL
 SELECT 'group_without_period'::text AS check_id,
    'warning'::text AS severity,
    'artist'::entity_type AS entity_type,
    a.id AS entity_id,
    ('group-period:' || a.id) AS issue_key,
    'a group of artists: when it was active (or its members'' dated memberships)'::text AS detail
   FROM artists a
  WHERE a.group_kind IS NOT NULL AND a.active IS NULL
    AND NOT EXISTS (SELECT 1 FROM relationships r WHERE r.relationship_type = 'member_of' AND r.object_type = 'artist'
                      AND r.object_id = a.id AND r.period IS NOT NULL)
UNION ALL
 SELECT 'group_and_member_credited'::text AS check_id,
    'warning'::text AS severity,
    'artwork'::entity_type AS entity_type,
    w.id AS entity_id,
    ('group-member:' || w.id || ':' || m.id) AS issue_key,
    (m.name || ' is credited beside ' || g.name || ', the group they belong to — the work is the group''s; their membership says the rest') AS detail
   FROM artworks w
   JOIN LATERAL (SELECT w.creator_id AS id
                 UNION SELECT r.object_id FROM relationships r
                  WHERE r.relationship_type = 'co_creator' AND r.subject_type = 'artwork' AND r.subject_id = w.id) cr ON cr.id IS NOT NULL
   JOIN artists g ON g.id = cr.id AND g.group_kind IS NOT NULL
   JOIN relationships mr ON mr.relationship_type = 'member_of' AND mr.subject_type = 'artist' AND mr.object_type = 'artist' AND mr.object_id = g.id
   JOIN artists m ON m.id = mr.subject_id
  WHERE m.id = w.creator_id
     OR EXISTS (SELECT 1 FROM relationships r WHERE r.relationship_type = 'co_creator' AND r.subject_type = 'artwork'
                  AND r.subject_id = w.id AND r.object_id = m.id)
UNION ALL
 SELECT 'member_of_not_group'::text AS check_id,
    'warning'::text AS severity,
    r.subject_type AS entity_type,
    r.subject_id AS entity_id,
    ('member-not-group:' || r.id) AS issue_key,
    ('member of ' || a.name || ', who is not marked as a group of artists — set its group kind, or link the person instead') AS detail
   FROM relationships r JOIN artists a ON a.id = r.object_id
  WHERE r.relationship_type = 'member_of' AND r.object_type = 'artist' AND a.group_kind IS NULL
$v$;
END $$;
