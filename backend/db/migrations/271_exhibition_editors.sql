-- Exhibition plans edited together (owner 2026-12-12, after 270): like boards (269) — the owner invites others by a link
-- (/exhibitions/join/<edit_code>); whoever opens it logged in and accepts becomes an editor: opens, changes and renames
-- the plan, live together through the WebSocket /site/exhibitions/live (src/admin/exhibitions-live.js). Sharing, the
-- invitation, editors and deleting stay the owner's. A new link ends the old one; ending it keeps the editors.
-- Also: new plans start with rooms 5 m high (exhibition rooms are higher than living rooms — owner 2026-12-12).
-- Private like the plans: not for the API role, emptied in the test copy (scripts/test-env.sh).

ALTER TABLE account_exhibitions ALTER COLUMN plan SET DEFAULT '{"v": 1, "wallHeight": 5, "walls": [], "openings": [], "rooms": [], "items": []}';
ALTER TABLE account_exhibitions ADD COLUMN edit_code text UNIQUE CHECK (edit_code ~ '^[A-Za-z0-9_-]{16}$');
COMMENT ON COLUMN account_exhibitions.edit_code IS 'Invitation to edit (271): /exhibitions/join/<edit_code>; NULL = no invitation open';

CREATE TABLE account_exhibition_editors (
  exhibition_id bigint NOT NULL REFERENCES account_exhibitions(id) ON DELETE CASCADE,
  user_id       bigint NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  added_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (exhibition_id, user_id)
);
CREATE INDEX account_exhibition_editors_user_idx ON account_exhibition_editors (user_id);
COMMENT ON TABLE account_exhibition_editors IS 'Who edits an exhibition plan besides its owner (271): joined by its edit_code';

REVOKE ALL ON account_exhibition_editors FROM arthistory_api;
