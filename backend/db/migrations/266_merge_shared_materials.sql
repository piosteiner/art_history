-- 266 — A merge no longer fails on a material both entries have (2026-12-10).
-- merge_entries() moves every row that points at the removed entry to the kept one with one UPDATE per foreign key.
-- artwork_materials has the primary key (artwork_id, term_id): when both artworks list the same material (two Wikidata
-- items of Kirchner's "Tinzenhorn", both oil on canvas), moving the duplicate's row collides with the kept one's and the
-- whole merge stops ("duplicate key value violates unique constraint artwork_materials_pkey"). The same happens merging
-- two glossary terms that one artwork lists both. Now the duplicate's rows the kept entry already has are deleted first
-- — the kept entry keeps saying the same thing once.
-- The function is patched in place like 246: the anchor line must exist exactly once, else the migration stops.
DO $$
DECLARE
  def text := pg_get_functiondef('public.merge_entries(entity_type, bigint, bigint)'::regprocedure);
  anchor text := '    EXECUTE format(''UPDATE %I SET %I = $1 WHERE %I = $2'', r.child, r.col, r.col) USING keep_id, dup_id;';
BEGIN
  IF (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 THEN
    RAISE EXCEPTION 'merge_entries: anchor line not found exactly once';
  END IF;
  IF position('artwork_materials' IN def) > 0 THEN
    RAISE EXCEPTION 'merge_entries already mentions artwork_materials';
  END IF;
  EXECUTE replace(def, anchor,
       '    -- a material both have: the duplicate''s row would collide with the kept one''s (266)' || E'\n'
    || '    IF r.child = ''artwork_materials'' THEN' || E'\n'
    || '      EXECUTE format(''DELETE FROM artwork_materials d WHERE d.%1$I = $2 AND EXISTS (SELECT 1 FROM artwork_materials k'
    ||                   ' WHERE k.%1$I = $1 AND k.%2$I = d.%2$I)'', r.col, CASE r.col WHEN ''artwork_id'' THEN ''term_id'' ELSE ''artwork_id'' END)' || E'\n'
    || '        USING keep_id, dup_id;' || E'\n'
    || '    END IF;' || E'\n'
    || anchor);
END $$;
