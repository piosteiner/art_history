-- 274 — Facts that rest only on Wikidata or Wikipedia (owner 2026-12-16: "goal is to move away from these unreliable
-- sources over the long run"). A check of its own, `wiki_sourced` (info), per entry: its fields, relationships (listed
-- at the subject), provenance steps, further numbers and names whose every source is Wikidata or a Wikipedia article,
-- and the Wikipedia/Wikidata footnotes in its texts. `weakly_sourced` keeps the fields without a source and those
-- resting on other databases — a field only on Wikidata/Wikipedia is listed once, here.
--
-- Wikipedia/Wikidata are known by their address: a citation of a Wikidata item, a source whose address is on
-- wikipedia.org or wikidata.org, or a free-text citation with such an address. Such a source never counts as more than
-- a database (`source_reliability()`), whatever reliability it was given by hand (eight Japanese Wikipedia
-- revisions were "institution" until now).

CREATE OR REPLACE FUNCTION wiki_site(url text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $f$
  SELECT CASE WHEN url ~* '^https?://([a-z0-9-]+\.)*wikidata\.org(/|$)' THEN 'Wikidata'
              WHEN url ~* '^https?://([a-z0-9-]+\.)*wikipedia\.org(/|$)' THEN 'Wikipedia' END
$f$;
COMMENT ON FUNCTION wiki_site(text) IS 'Wikidata or Wikipedia when the address is on wikidata.org / wikipedia.org (274).';

CREATE OR REPLACE FUNCTION citation_wiki(item text, source bigint, url text) RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE AS $f$
  SELECT CASE WHEN item IS NOT NULL THEN 'Wikidata'
              WHEN source IS NOT NULL THEN (SELECT wiki_site(b.url) FROM bibliography b WHERE b.id = source)
              ELSE wiki_site(url) END
$f$;
COMMENT ON FUNCTION citation_wiki(text, bigint, text) IS
  'Wikidata / Wikipedia when a citation (wikidata_item, source_id, url) rests on one of them, else NULL (274).';

CREATE OR REPLACE FUNCTION source_reliability(b bibliography) RETURNS source_reliability
LANGUAGE sql STABLE AS $f$
  SELECT CASE WHEN wiki_site(b.url) IS NOT NULL THEN least(coalesce(b.reliability, 'database'), 'database'::source_reliability)
              ELSE coalesce(b.reliability, CASE WHEN b.primary_source OR b.kind = 'archival' THEN 'primary'
                                                WHEN b.kind IN ('web', 'video', 'other') THEN 'institution'
                                                ELSE 'scholarly' END::source_reliability) END
$f$;

-- a field whose every current source is Wikidata or Wikipedia
CREATE OR REPLACE FUNCTION wiki_only_field(t entity_type, i bigint, f text) RETURNS boolean
LANGUAGE sql STABLE AS $f$
  SELECT coalesce(bool_and(citation_wiki(cs.wikidata_item, cs.source_id, cs.url) IS NOT NULL), false)
  FROM citation_status cs
  WHERE cs.entity_type = t AND cs.entity_id = i AND cs.field = f AND cs.pending IS NULL AND NOT cs.outdated
$f$;

-- a citation of a name queues its entry (the check lists names)
DO $$
DECLARE
  def text := pg_get_functiondef('derived_touch'::regproc);
  m text := $m$      ELSIF kind = 'num' THEN$m$;
BEGIN
  IF position('kind = ''name''' IN def) > 0 THEN RETURN; END IF;
  IF position(m IN def) = 0 THEN RAISE EXCEPTION 'derived_touch: the num branch not found'; END IF;
  EXECUTE replace(def, m, $b$      ELSIF kind = 'name' THEN
        INSERT INTO derived_queue (type, id) SELECT n.entity_type, n.entity_id FROM entry_names n WHERE n.id = v;
$b$ || m);
END $$;
DROP TRIGGER derived_touch ON citations;
CREATE TRIGGER derived_touch AFTER INSERT OR DELETE OR UPDATE ON citations FOR EACH ROW
  EXECUTE FUNCTION derived_touch('@entity_type.entity_id', 'prov.provenance_id', 'rel.relationship_id', 'num.number_id', 'name.name_id');

DO $$
DECLARE
  def text := rtrim(rtrim(pg_get_viewdef('quality_issues_live'::regclass)), ';');
  s int := position($s$'weakly_sourced'::text AS check_id$s$ IN def);
  w text := $w$WHERE (((w.best IS NULL) OR (w.best <= 'database'::source_reliability)) AND$w$;
  l text := $l$'only Wikidata / databases / other sources: '::text$l$;
  a int;
BEGIN
  IF position($x$'wiki_sourced'::text AS check_id$x$ IN def) > 0 THEN RETURN; END IF;  -- applied
  IF s = 0 THEN RAISE EXCEPTION 'quality_issues_live: weakly_sourced not found'; END IF;
  a := position(w IN substr(def, s));
  IF a = 0 OR a > 3000 THEN RAISE EXCEPTION 'quality_issues_live: the weakly_sourced condition not found'; END IF;
  a := s + a - 1;
  def := substr(def, 1, a - 1)
    || $r$WHERE (((w.best IS NULL) OR ((w.best <= 'database'::source_reliability) AND (NOT wiki_only_field(w.entity_type, w.entity_id, w.field)))) AND$r$
    || substr(def, a + length(w));
  a := position(l IN substr(def, s));
  IF a = 0 OR a > 3000 THEN RAISE EXCEPTION 'quality_issues_live: the weakly_sourced label not found'; END IF;
  a := s + a - 1;
  def := substr(def, 1, a - 1) || $r$'only databases / other sources: '::text$r$ || substr(def, a + length(l));
  EXECUTE 'CREATE OR REPLACE VIEW quality_issues_live AS ' || def || $v$
UNION ALL
 SELECT 'wiki_sourced'::text AS check_id,
    'info'::text AS severity,
    k.entity_type,
    k.entity_id,
    ('wiki:' || k.entity_type || ':' || k.entity_id) AS issue_key,
    string_agg(k.phrase, ' · ' ORDER BY k.foot, k.wiki) AS detail
   FROM (
     SELECT g.entity_type, g.entity_id, g.wiki, g.foot,
       CASE WHEN g.foot THEN g.wiki || ' cited in the text (' || sum(g.n) || CASE WHEN sum(g.n) > 1 THEN ' sources)' ELSE ' source)' END
            ELSE 'only ' || g.wiki || ': '
              || string_agg(CASE WHEN g.ord = 1 THEN g.part
                                 ELSE g.n || ' ' || g.part || CASE WHEN g.n > 1 THEN 's' ELSE '' END END, ', ' ORDER BY g.ord, g.part) END
         AS phrase
     FROM (
       SELECT t.entity_type, t.entity_id, t.wiki, t.ord, t.part, t.ord = 6 AS foot, count(*) AS n
       FROM (
         -- fields: every current source Wikidata/Wikipedia
         SELECT cs.entity_type, cs.entity_id, 1 AS ord, cs.field AS part,
                string_agg(DISTINCT citation_wiki(cs.wikidata_item, cs.source_id, cs.url), ' or ') AS wiki
           FROM citation_status cs
          WHERE cs.entity_id IS NOT NULL AND cs.field IS NOT NULL AND cs.pending IS NULL AND NOT cs.outdated
          GROUP BY cs.entity_type, cs.entity_id, cs.field
         HAVING bool_and(citation_wiki(cs.wikidata_item, cs.source_id, cs.url) IS NOT NULL)
         UNION ALL
         -- relationships, at their subject
         SELECT r.subject_type, r.subject_id, 2, 'relationship',
                string_agg(DISTINCT citation_wiki(c.wikidata_item, c.source_id, c.url), ' or ')
           FROM relationships r JOIN citations c ON c.relationship_id = r.id
          WHERE c.pending IS NULL
          GROUP BY r.subject_type, r.subject_id, r.id
         HAVING bool_and(citation_wiki(c.wikidata_item, c.source_id, c.url) IS NOT NULL)
         UNION ALL
         SELECT 'artwork'::entity_type, p.artwork_id, 3, 'provenance step',
                string_agg(DISTINCT citation_wiki(c.wikidata_item, c.source_id, c.url), ' or ')
           FROM provenance p JOIN citations c ON c.provenance_id = p.id
          WHERE c.pending IS NULL
          GROUP BY p.artwork_id, p.id
         HAVING bool_and(citation_wiki(c.wikidata_item, c.source_id, c.url) IS NOT NULL)
         UNION ALL
         SELECT 'artwork'::entity_type, an.artwork_id, 4, 'further number',
                string_agg(DISTINCT citation_wiki(c.wikidata_item, c.source_id, c.url), ' or ')
           FROM artwork_numbers an JOIN citations c ON c.number_id = an.id
          WHERE c.pending IS NULL
          GROUP BY an.artwork_id, an.id
         HAVING bool_and(citation_wiki(c.wikidata_item, c.source_id, c.url) IS NOT NULL)
         UNION ALL
         SELECT en.entity_type, en.entity_id, 5, 'name',
                string_agg(DISTINCT citation_wiki(c.wikidata_item, c.source_id, c.url), ' or ')
           FROM entry_names en JOIN citations c ON c.name_id = en.id
          WHERE c.pending IS NULL
          GROUP BY en.entity_type, en.entity_id, en.id
         HAVING bool_and(citation_wiki(c.wikidata_item, c.source_id, c.url) IS NOT NULL)
         UNION ALL
         -- footnotes in the texts: [[source/…]] of a Wikipedia article or a Wikidata page
         SELECT l.entity_type, l.entity_id, 6, 'texts', wiki_site(b.url)
           FROM content_links_stored l JOIN bibliography b ON b.slug = l.target_slug
          WHERE l.target_type = 'source' AND wiki_site(b.url) IS NOT NULL AND l.entity_type <> 'source'
       ) t
       GROUP BY t.entity_type, t.entity_id, t.wiki, t.ord, t.part
     ) g
     GROUP BY g.entity_type, g.entity_id, g.wiki, g.foot
   ) k
  GROUP BY k.entity_type, k.entity_id
$v$;
END $$;
