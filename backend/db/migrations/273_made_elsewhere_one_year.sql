-- 273 — The check created_where_artist_was_not (213) failed for an artist whose only stay in the creation span lasts one
-- calendar year ("1986"): dropping the boundary years turned [1986-01-01, 1987-01-01) into daterange(1987, 1986), which
-- Postgres refuses ("range lower bound must be less than or equal to range upper bound"). The whole entry's findings
-- were then set aside (derived_failures) — Tinguely's Le Cyclop, 2026-12-15. A one-year stay has no core left after its
-- boundary years are dropped, so it proves nothing: soft_year_core() gives an empty range then, and the check stays quiet
-- as 213 intended.
CREATE OR REPLACE FUNCTION soft_year_core(m datemultirange) RETURNS daterange
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $f$
  SELECT CASE WHEN lo IS NOT NULL AND hi IS NOT NULL AND lo >= hi THEN 'empty'::daterange ELSE daterange(lo, hi) END
  FROM (SELECT
          CASE WHEN lower(m) = date_trunc('year', lower(m))::date THEN (lower(m) + interval '1 year')::date ELSE lower(m) END AS lo,
          CASE WHEN upper(m) = date_trunc('year', upper(m))::date THEN (upper(m) - interval '1 year')::date ELSE upper(m) END AS hi) x
$f$;
COMMENT ON FUNCTION soft_year_core(datemultirange) IS
  'The span of a presence without its boundary years when they are whole years (213); empty when nothing is left (273).';

DO $$
DECLARE
  def text := rtrim(rtrim(pg_get_viewdef('quality_issues_live'::regclass)), ';');
  s int := position($s$'created_where_artist_was_not'::text AS check_id$s$ IN def);
  a int;
  b int;
BEGIN
  IF s = 0 THEN RAISE EXCEPTION 'quality_issues_live: created_where_artist_was_not not found'; END IF;
  IF position('soft_year_core(' IN substr(def, s, 4000)) > 0 THEN RETURN; END IF;  -- applied
  a := position('datemultirange(daterange(' IN substr(def, s));
  b := position('END))) @> w.created' IN substr(def, s));
  IF a = 0 OR b = 0 OR b < a THEN RAISE EXCEPTION 'quality_issues_live: the soft-years expression not found'; END IF;
  a := s + a - 1;
  b := s + b - 1 + length('END))');
  def := substr(def, 1, a - 1) || 'datemultirange(soft_year_core(range_agg(e.period)))' || substr(def, b);
  EXECUTE 'CREATE OR REPLACE VIEW quality_issues_live AS ' || def;
END $$;
