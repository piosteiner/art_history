-- 262 — Characters of a literary work (owner 2026-12-01, Macbeth: "links to the characters belonging to it and the
-- reverse links as well"). A character is a glossary term (Lady Macbeth, Banquo, the Three Witches — category
-- "mythology and legend"); it belongs to the play, not to another character, and it is not a narrower term of anything
-- (the broader term means "is a kind of"). So a relationship term → literary work, shown on both pages: "character in
-- Macbeth" on the character's, "characters: …" on the play's. Between characters "related to" (related_term) stays, with
-- the tie as its label ("married to").
INSERT INTO relationship_types (code, label, inverse_label, category, subject_types, object_types, description, sort_order)
VALUES ('character_in', 'character in', 'has character', 'literature', '{term}', '{literature}',
        'A figure of a literary work, kept as a glossary term: Lady Macbeth in Macbeth, Kriemhild in the Nibelungenlied. Link the whole work, or the chapter where the figure belongs only there.',
        97);
