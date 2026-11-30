-- 261 — Family ties and the family tree (owner 2026-11-30: "family trees on the person's site … statements for the
-- familial relationship like children with a person outside of the marriage, adopted etc."; Japanese adoptions to
-- hand on a house or business; a descent that is claimed but unproven, like the imperial line's).
--
-- 1. What kind of tie a family relationship is: a small vocabulary table, one row per (relationship type, kind).
--    relationships.kinship points at it with a COMPOSITE foreign key (relationship_type, kinship) — so a kind can
--    only be stored on the type it belongs to: "adopted" on child_of, "morganatic" on married_to, never the other way.
--    (A plain CHECK could do the same, but the table also carries the words the site and the CMS show, and a new
--    kind is an INSERT, not a schema change.)
-- 2. How a marriage ended (ended_by): death, divorce … — a CHECK, only on married_to.
-- 3. family_tree(): who belongs in a tree around one person — a recursive CTE up (parents) and one down (children),
--    with Postgres's CYCLE clause as the guard against a loop in bad data, plus spouses and siblings.

CREATE TABLE kinship_kinds (
  relationship_type text NOT NULL REFERENCES relationship_types (code) ON UPDATE CASCADE,
  code              text NOT NULL CHECK (code ~ '^[a-z]+(_[a-z]+)*$'),
  label             text NOT NULL,   -- read from the subject: "adopted child of"
  inverse_label     text NOT NULL,   -- read from the object: "adoptive parent of"
  tag               text NOT NULL,   -- the short word in the tree: "adopted"
  description       text NOT NULL,   -- the explanation behind an ⓘ / a tooltip
  line              text NOT NULL DEFAULT 'solid' CHECK (line IN ('solid', 'dashed', 'dotted')),  -- how the tree draws it
  sort_order        integer NOT NULL DEFAULT 0,
  PRIMARY KEY (relationship_type, code)
);
COMMENT ON TABLE kinship_kinds IS 'Kinds of family tie per relationship type (261): adopted, step, born outside marriage, morganatic …';

INSERT INTO kinship_kinds (relationship_type, code, label, inverse_label, tag, description, line, sort_order) VALUES
  ('child_of', 'biological', 'child of', 'parent of', 'by birth',
   'A child by birth — stated where a source says so expressly (most links leave the kind unstated).', 'solid', 10),
  ('child_of', 'outside_marriage', 'child (born outside marriage) of', 'parent (of a child born outside marriage) of', 'born outside marriage',
   'Born to parents who were not married to each other — for one parent, a child from outside the marriage.', 'solid', 20),
  ('child_of', 'legitimised', 'legitimised child of', 'parent (legitimised child) of', 'legitimised',
   'Born outside marriage and later legitimised — by the parents'' marriage or by an act of a ruler or court.', 'solid', 30),
  ('child_of', 'adopted', 'adopted child of', 'adoptive parent of', 'adopted',
   'Adopted: a child in law, not by birth.', 'dashed', 40),
  ('child_of', 'adopted_heir', 'adopted heir of', 'adoptive parent (heir) of', 'adopted heir',
   'Adopted — often as an adult — to carry on a family, its name, a house or a business. In Japan a common way to '
   'secure succession (yōshi, 養子), among samurai and merchant houses as among the hereditary schools of painters.', 'dashed', 50),
  ('child_of', 'adopted_son_in_law', 'adopted son-in-law of', 'adoptive parent (son-in-law) of', 'adopted son-in-law',
   'Married a daughter of the house and was adopted as its heir, taking the family name — in Japan mukoyōshi (婿養子).', 'dashed', 60),
  ('child_of', 'step', 'stepchild of', 'step-parent of', 'stepchild',
   'A child of one''s spouse from another relationship, not adopted.', 'dashed', 70),
  ('child_of', 'foster', 'foster child of', 'foster parent of', 'foster child',
   'Brought up in the family without adoption.', 'dashed', 80),
  ('child_of', 'claimed', 'claimed descendant of', 'claimed ancestor of', 'claimed descent',
   'A descent a family, a dynasty or a tradition claims, but no reliable source proves — such as the unbroken line of '
   'succession a ruling house traces back to a legendary founder.', 'dotted', 90),
  ('married_to', 'marriage', 'married to', 'married to', 'married',
   'A marriage.', 'solid', 10),
  ('married_to', 'morganatic', 'in a morganatic marriage with', 'in a morganatic marriage with', 'morganatic',
   'A marriage between partners of unequal rank in which the spouse of lower rank and the children had no claim to the '
   'other''s rank, titles or inheritance.', 'solid', 20),
  ('married_to', 'secondary_consort', 'secondary consort of', 'secondary consort of', 'secondary consort',
   'A recognised consort of lower standing beside a principal wife, as at many royal and noble courts (a concubine in '
   'the older sense).', 'dashed', 30),
  ('married_to', 'partnership', 'partner of', 'partner of', 'partners',
   'Partners who lived together without being married (or could not marry).', 'dashed', 40),
  ('sibling_of', 'full', 'sibling of', 'sibling of', 'full sibling',
   'The same father and the same mother.', 'solid', 10),
  ('sibling_of', 'half', 'half-sibling of', 'half-sibling of', 'half-sibling',
   'One parent in common.', 'solid', 20),
  ('sibling_of', 'step', 'step-sibling of', 'step-sibling of', 'step-sibling',
   'No parent in common: their parents married each other.', 'dashed', 30),
  ('sibling_of', 'adoptive', 'adoptive sibling of', 'adoptive sibling of', 'by adoption',
   'Siblings through an adoption.', 'dashed', 40);

-- the key a composite foreign key points at: (code, kind) must be unique in relationship_types × kinship_kinds —
-- the primary key above is that key.
ALTER TABLE relationships
  ADD COLUMN kinship  text,
  ADD COLUMN ended_by text CHECK (ended_by IN ('death', 'divorce', 'annulment', 'separation')),
  ADD CONSTRAINT relationships_kinship_fkey FOREIGN KEY (relationship_type, kinship)
      REFERENCES kinship_kinds (relationship_type, code) ON UPDATE CASCADE,
  ADD CONSTRAINT relationships_ended_by_marriage CHECK (ended_by IS NULL OR relationship_type = 'married_to');
-- MATCH SIMPLE (the default): a row with kinship NULL is not checked at all — every other relationship type stays as it is.
COMMENT ON COLUMN relationships.kinship IS 'Kind of family tie (261) → kinship_kinds; NULL = not stated';
COMMENT ON COLUMN relationships.ended_by IS 'How a marriage ended (261): death, divorce, annulment, separation';
CREATE INDEX relationships_family_idx ON relationships (relationship_type, subject_type, subject_id)
  WHERE relationship_type IN ('child_of', 'married_to', 'sibling_of');
CREATE INDEX relationships_family_object_idx ON relationships (relationship_type, object_type, object_id)
  WHERE relationship_type IN ('child_of', 'married_to', 'sibling_of');

-- Who belongs in the tree around (p_type, p_id): ancestors p_up generations up, descendants p_down down (generation
-- -1 = parents, +1 = children), the spouses of everyone in those lines, and the centre's siblings (by a shared parent
-- or a sibling_of link). One row per person, at the generation nearest the centre.
CREATE FUNCTION family_tree(p_type entity_type, p_id bigint, p_up integer DEFAULT 2, p_down integer DEFAULT 2)
RETURNS TABLE (entity_type entity_type, entity_id bigint, generation integer)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE
  up (t, id, g) AS (
    SELECT p_type, p_id, 0
    UNION ALL
    SELECT r.object_type, r.object_id, up.g - 1
    FROM up JOIN relationships r ON r.relationship_type = 'child_of' AND r.subject_type = up.t AND r.subject_id = up.id
    WHERE up.g > -p_up
  ) CYCLE t, id SET up_loop USING up_path,       -- stops a branch that comes back to someone already on it
  down (t, id, g) AS (
    SELECT p_type, p_id, 0
    UNION ALL
    SELECT r.subject_type, r.subject_id, down.g + 1
    FROM down JOIN relationships r ON r.relationship_type = 'child_of' AND r.object_type = down.t AND r.object_id = down.id
    WHERE down.g < p_down
  ) CYCLE t, id SET down_loop USING down_path,
  line AS (SELECT t, id, g FROM up WHERE NOT up_loop UNION SELECT t, id, g FROM down WHERE NOT down_loop),
  spouses AS (                                   -- married_to is symmetric: either end
    SELECT CASE WHEN (r.subject_type, r.subject_id) = (l.t, l.id) THEN r.object_type ELSE r.subject_type END AS t,
           CASE WHEN (r.subject_type, r.subject_id) = (l.t, l.id) THEN r.object_id ELSE r.subject_id END AS id, l.g
    FROM line l JOIN relationships r ON r.relationship_type = 'married_to'
      AND ((r.subject_type, r.subject_id) = (l.t, l.id) OR (r.object_type, r.object_id) = (l.t, l.id))
  ),
  siblings AS (
    SELECT c.subject_type AS t, c.subject_id AS id, 0 AS g          -- children of the centre's parents
    FROM relationships p JOIN relationships c ON c.relationship_type = 'child_of'
      AND (c.object_type, c.object_id) = (p.object_type, p.object_id)
    WHERE p.relationship_type = 'child_of' AND (p.subject_type, p.subject_id) = (p_type, p_id)
    UNION
    SELECT CASE WHEN (r.subject_type, r.subject_id) = (p_type, p_id) THEN r.object_type ELSE r.subject_type END,
           CASE WHEN (r.subject_type, r.subject_id) = (p_type, p_id) THEN r.object_id ELSE r.subject_id END, 0
    FROM relationships r WHERE r.relationship_type = 'sibling_of'
      AND ((r.subject_type, r.subject_id) = (p_type, p_id) OR (r.object_type, r.object_id) = (p_type, p_id))
  ),
  everyone AS (SELECT * FROM line UNION ALL SELECT * FROM spouses UNION ALL SELECT * FROM siblings)
  SELECT DISTINCT ON (t, id) t, id, g FROM everyone
  WHERE t IN ('person', 'artist')
  ORDER BY t, id, abs(g), g
$$;
COMMENT ON FUNCTION family_tree(entity_type, bigint, integer, integer) IS
  'The people in a family tree around one person (261): ancestors, descendants, their spouses, the centre''s siblings';
