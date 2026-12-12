-- Boards edited together (owner 2026-12-11, step 4 of the boards plan): the owner invites others by a link
-- (/boards/join/<edit_code>); whoever opens it logged in and accepts becomes an editor — they open, change and rename the
-- board, live together through the WebSocket /site/boards/live (src/admin/board-live.js, a copy of piogino-board's
-- server module). Sharing, the invitation link, editors and deleting stay the owner's. A new link ends the old one;
-- ending the link keeps the editors. Like the boards themselves: private, not for the API role, emptied in the test copy.

ALTER TABLE account_boards ADD COLUMN edit_code text UNIQUE CHECK (edit_code ~ '^[A-Za-z0-9_-]{16}$');
COMMENT ON COLUMN account_boards.edit_code IS 'Invitation to edit (269): /boards/join/<edit_code>; NULL = no invitation open';

CREATE TABLE account_board_editors (
  board_id  bigint NOT NULL REFERENCES account_boards(id) ON DELETE CASCADE,
  user_id   bigint NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);
-- "the boards I edit": the list's second part
CREATE INDEX account_board_editors_user_idx ON account_board_editors (user_id);
COMMENT ON TABLE account_board_editors IS 'Who edits a board besides its owner (269): joined by the board''s edit_code';

REVOKE ALL ON account_board_editors FROM arthistory_api;
