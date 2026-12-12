-- A floor plan image under an exhibition plan (owner 2026-12-12: "import a floor plan image and trace over it"): a
-- scan or a photo of a real building's plan, shown faintly under the drawing to draw its walls over. One per plan, in a
-- table of its own so that the plan (jsonb, saved whole every few seconds) stays small: the plan only says where the
-- image lies and how large it is (`underlay` {x, y, w, h, opacity, v}); the bytes come from
-- GET /site/exhibitions/:id/underlay. Re-encoded by the server (sharp → WebP, at most 2400 px) — never stored as sent.
-- Private like the plans: not for the API role, emptied in the test copy (scripts/test-env.sh).

CREATE TABLE account_exhibition_underlays (
  exhibition_id bigint PRIMARY KEY REFERENCES account_exhibitions(id) ON DELETE CASCADE,
  image         bytea NOT NULL CHECK (octet_length(image) <= 4 * 1024 * 1024),
  mime          text NOT NULL DEFAULT 'image/webp' CHECK (mime IN ('image/webp', 'image/png', 'image/jpeg')),
  width         int NOT NULL CHECK (width > 0),
  height        int NOT NULL CHECK (height > 0),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE account_exhibition_underlays IS 'A floor plan image to trace over, under an exhibition plan (272): placement in the plan''s underlay';

REVOKE ALL ON account_exhibition_underlays FROM arthistory_api;
