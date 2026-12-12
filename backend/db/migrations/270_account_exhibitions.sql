-- Exhibition plans (owner 2026-12-12): a floor plan of one or several rooms drawn in metres — walls, doors and openings,
-- free-standing walls — then furnished in 3D: the database's artworks hung at their real size, sculptures on plinths,
-- vitrines, room texts and labels. Made by logged-in accounts and shared like boards (268): private · link
-- (/exhibitions/s/<share_code>) · public (listed under /exhibitions/shared). A plan never changes the database's entries.
-- The plan is plain JSON, stored whole as jsonb and checked by the route (src/admin/routes/site-exhibitions.js):
--   {v: 1, wallHeight, light: {ambient, kelvin, daylight, hour, spots}, floorColor, ceilingColor,
--    walls: [{id, a: {x, y}, b: {x, y}, t, h?, color?, color2?, free?}], openings: [{id, wall, at, w, h, kind: door | opening | window, sill?}],
--    rooms: [{id, name, x, y}], items: [{id, kind: work | text | label | plinth | vitrine, …}]}
-- Private like boards: not for the API role (249), not audited, not exported, emptied in the test copy.

CREATE TABLE account_exhibitions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id    bigint NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  title       text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 120),
  plan        jsonb NOT NULL DEFAULT '{"v": 1, "wallHeight": 4, "walls": [], "openings": [], "rooms": [], "items": []}' CHECK (jsonb_typeof(plan) = 'object'),
  -- counted on save, for the list: the works placed (hung, on plinths, in vitrines)
  work_count  integer NOT NULL DEFAULT 0,
  -- one up on every save of the plan: a save based on an older version is refused (another window saved meanwhile)
  version     integer NOT NULL DEFAULT 1,
  visibility  text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'link', 'public')),
  share_code  text UNIQUE CHECK (share_code ~ '^[A-Za-z0-9_-]{12}$'),
  copied_from bigint REFERENCES account_exhibitions(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_exhibitions_shared_has_code CHECK (visibility = 'private' OR share_code IS NOT NULL),
  CONSTRAINT account_exhibitions_plan_size CHECK (pg_column_size(plan) <= 2000000)
);
CREATE INDEX account_exhibitions_owner_idx ON account_exhibitions (owner_id, updated_at DESC);
CREATE INDEX account_exhibitions_public_idx ON account_exhibitions (updated_at DESC) WHERE visibility = 'public';
CREATE TRIGGER account_exhibitions_updated_at BEFORE UPDATE ON account_exhibitions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE account_exhibitions IS 'An account''s exhibition plans (270): floor plan + furnishing as jsonb; private | link | public like boards';
COMMENT ON COLUMN account_exhibitions.version IS 'One up on every save of the plan; a save naming an older version is refused (409)';

-- private: the public API's role reads none of it (249; test/e2e/api-grants.spec.js checks account_*)
REVOKE ALL ON account_exhibitions FROM arthistory_api;
