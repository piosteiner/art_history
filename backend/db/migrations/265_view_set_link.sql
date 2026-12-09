-- 265: a start-map view and a study set connected (owner 2026-12-09): "a set should be able to be shown as a landing
-- page and a landing page should be able to be made into a set". A set is always shown on the start map from its
-- entries (the site's /?set=<id>, nothing stored); a saved view (227) can belong to a set — then it shows the set's
-- entries as they are now (its own query keeps only the time window and the layers), and a set made from a view stays
-- linked to it. One set may have several views (a window on 1880–1900, another on the whole time), a view one set.
ALTER TABLE account_views ADD COLUMN set_id bigint REFERENCES study_sets (id) ON DELETE SET NULL;
CREATE INDEX account_views_set_idx ON account_views (set_id) WHERE set_id IS NOT NULL;
COMMENT ON COLUMN account_views.set_id IS 'The study set this view shows (265): its entries now, the view''s query for the window and layers';
-- A filtered list sent to the start map names every entry: a few hundred slugs are longer than 227's 4,000 characters.
ALTER TABLE account_views DROP CONSTRAINT account_views_query_check,
  ADD CONSTRAINT account_views_query_check CHECK (length(query) <= 60000);
