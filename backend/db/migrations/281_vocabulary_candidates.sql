-- Vocabulary numbers to review (ontology step 2, 2026-12-30). scripts/vocab-numbers.js takes an AAT, TGN or Iconclass
-- number only where it is certain (280); for the rest it keeps what it found here — Wikidata's number whose name is not
-- ours ("Supper at Emmaus" → Iconclass "the journey to Emmaus"), or the hits of Getty's name search none of which, or
-- several of which, fit. The CMS page /quality/batch/vocabulary shows them: the editor picks a candidate and says how
-- closely it matches (exact, close, broader, narrower, related), or that none fits.
--
-- CMS working data: not public (no grant to the API role), not audited — a decision's result is the entry_identifiers
-- row, which is audited. A row stays after its decision (decided_at, decision) so the script doesn't offer it again.
-- Postgres: candidates are a jsonb array [{value, label, parent, kinds, km}] — they are shown, never queried into.

CREATE TABLE vocabulary_candidates (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type  entity_type NOT NULL,
  entity_id    bigint NOT NULL,
  authority    text NOT NULL REFERENCES authorities (code) ON UPDATE CASCADE,
  found_by     text NOT NULL CHECK (found_by IN ('wikidata', 'search')),
  why          text NOT NULL,
  candidates   jsonb NOT NULL CHECK (jsonb_typeof(candidates) = 'array'),
  found_at     timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz,
  decided_by   bigint REFERENCES admin_users (id) ON DELETE SET NULL,
  decision     text CHECK (decision IS NULL OR decision ~ '^(none|exact|close|broader|narrower|related):?.*$'),
  UNIQUE (entity_type, entity_id, authority),
  CHECK ((decided_at IS NULL) = (decision IS NULL))
);
CREATE INDEX vocabulary_candidates_open ON vocabulary_candidates (authority, entity_type) WHERE decided_at IS NULL;

REVOKE ALL ON vocabulary_candidates FROM arthistory_api;
