-- Boards (owner 2026-12-11): an endless canvas of the account's own — words, notes, shapes, pictures, lines, and the
-- database's entries as cards with their relationships — like a Miro board. The canvas is the shared piogino-board
-- (/var/www/piogino-shared/board, React Flow); its doc is plain JSON and is stored here whole as jsonb.
-- Only logged-in accounts make boards; a board can be shared like a study set (219): private · link (anyone with
-- /boards/s/<share_code> may look) · public (listed under /boards/shared too). Looking never needs a login; changing is the
-- owner's alone (editing together comes later, with the live collaboration of the CMS).
-- Lines on a board never change the database's relationships (owner 2026-12-11): a board is a curated view.
-- Private like study sets and start views: not for the API role (249), not audited, not exported, emptied in the test copy.

CREATE TABLE account_boards (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id    bigint NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  title       text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 120),
  -- {v: 1, nodes: [...], edges: [...], viewport, grid} — checked by the route (src/admin/routes/site-boards.js)
  doc         jsonb NOT NULL DEFAULT '{"v": 1, "nodes": [], "edges": []}' CHECK (jsonb_typeof(doc) = 'object'),
  -- counted on save, for the list without reading every doc
  node_count  integer NOT NULL DEFAULT 0,
  -- one up on every save of the doc: a save based on an older version is refused (another window saved meanwhile)
  version     integer NOT NULL DEFAULT 1,
  visibility  text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'link', 'public')),
  share_code  text UNIQUE CHECK (share_code ~ '^[A-Za-z0-9_-]{12}$'),
  copied_from bigint REFERENCES account_boards(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_boards_shared_has_code CHECK (visibility = 'private' OR share_code IS NOT NULL),
  -- 2 MB of JSON at most (a few thousand elements); pictures are addresses, never stored in the doc
  CONSTRAINT account_boards_doc_size CHECK (pg_column_size(doc) <= 2000000)
);
CREATE INDEX account_boards_owner_idx ON account_boards (owner_id, updated_at DESC);
CREATE INDEX account_boards_public_idx ON account_boards (updated_at DESC) WHERE visibility = 'public';
CREATE TRIGGER account_boards_updated_at BEFORE UPDATE ON account_boards FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE account_boards IS 'An account''s boards (268): the piogino-board doc as jsonb; private | link | public like study sets';
COMMENT ON COLUMN account_boards.version IS 'One up on every save of the doc; a save naming an older version is refused (409)';

-- private: the public API's role reads none of it (249; test/e2e/api-grants.spec.js checks account_*)
REVOKE ALL ON account_boards FROM arthistory_api;
