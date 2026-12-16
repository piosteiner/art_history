-- 275 — How many facts rest only on Wikidata or Wikipedia, day by day (owner 2026-12-16: move away from them over the
-- long run — the statistics page shows the way there).
--   sources.cited_facts  facts with at least one valid citation: a field of an entry, a relationship, a provenance step,
--                        a further number, a name (pending and outdated citations left out — as citation_status)
--   sources.wiki_only    those whose every such citation is Wikidata or a page on wikidata.org / wikipedia.org (274)
-- Text footnotes aren't facts here (the Quality check wiki_sourced lists them). Counted hourly with the rest; no past.
CREATE OR REPLACE FUNCTION site_stats_counts() RETURNS TABLE (metric text, value bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT 'entries.artworks', count(*) FROM artworks
  UNION ALL SELECT 'entries.artists', count(*) FROM artists
  UNION ALL SELECT 'entries.people', count(*) FROM people
  UNION ALL SELECT 'entries.institutions', count(*) FROM institutions
  UNION ALL SELECT 'entries.places', count(*) FROM places
  UNION ALL SELECT 'entries.movements', count(*) FROM movements
  UNION ALL SELECT 'entries.events', count(*) FROM events
  UNION ALL SELECT 'entries.literary_works', count(*) FROM literary_works
  UNION ALL SELECT 'entries.polities', count(*) FROM polities
  UNION ALL SELECT 'entries.glossary', count(*) FROM glossary
  UNION ALL SELECT 'entries.bibliography', count(*) FROM bibliography
  UNION ALL SELECT 'content.provenance', count(*) FROM provenance
  UNION ALL SELECT 'content.relationships', count(*) FROM relationships
  UNION ALL SELECT 'content.citations', count(*) FROM citations
  UNION ALL SELECT 'content.images', count(*) FROM images
  UNION ALL SELECT 'project.relationship_types', count(*) FROM relationship_types
  UNION ALL SELECT 'project.migrations', count(*) FROM schema_migrations
  UNION ALL SELECT m.metric, m.value FROM (
    SELECT count(*) AS facts, count(*) FILTER (WHERE wiki) AS wiki FROM (
      SELECT bool_and(citation_wiki(cs.wikidata_item, cs.source_id, cs.url) IS NOT NULL) AS wiki
      FROM citation_status cs
      WHERE cs.pending IS NULL AND NOT cs.outdated
      GROUP BY cs.entity_type, cs.entity_id, cs.field, cs.relationship_id, cs.provenance_id, cs.number_id, cs.name_id) f) s
  CROSS JOIN LATERAL (VALUES ('sources.cited_facts', s.facts), ('sources.wiki_only', s.wiki)) m(metric, value)
$$;

SELECT record_site_stats();
