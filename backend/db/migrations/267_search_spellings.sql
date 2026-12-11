-- Words written together or apart (owner 2026-12-11: "furu ike" found nothing, only "furuike" found Bashō's poem).
-- Romanised Japanese, German compounds and Dutch names are written both ways ("Furu ike" / "Furuike", "Kunst Haus" /
-- "Kunsthaus", "Van Gogh" / "Vangogh"), so the full-text search also tries the query's other spellings:
--   joined — two neighbouring words as one ("furu ike" → furuike),
--   split  — one word as two neighbouring words, as a phrase ("furuike" → "furu ike": 'furu' <-> 'ike').
-- Splits only for a word found nowhere as typed ("furuike" when the texts write "furu ike"): a phrase needs the words'
-- positions, and with common pieces ("kunst" <-> "haus") that cost 0.4 s on 10× data for a word found anyway. Joins are
-- single words, cheap, and always tried ("kunst haus" finds "Kunsthaus" too).
-- The spellings go in through the 'search_simple' configuration only: it keeps every word as written (no stemming, no
-- stop words). Under English a split "another" → "an other" would lose the stop word 'an' and match every "other";
-- as a simple phrase it matches only the text "an other". A split matches only where the two halves stand side by
-- side, so it needs no list of known words.
-- Not for queries with quotes (a phrase is meant as typed), minus words, "or", or punctuation inside a word.

CREATE FUNCTION search_spellings(q text) RETURNS text[]
LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
DECLARE
  t text[] := regexp_split_to_array(btrim(q), '\s+');
  n int := coalesce(array_length(t, 1), 0);
  plain bool[];
  out text[] := '{}';
  w text;
BEGIN
  IF strpos(q, '"') > 0 OR n = 0 OR n > 6 THEN RETURN out; END IF;
  FOR i IN 1..n LOOP
    plain[i] := t[i] ~ '^[[:alnum:]]+$' AND lower(t[i]) <> 'or';
  END LOOP;
  -- joined: each neighbouring pair of plain words once
  FOR i IN 1..n - 1 LOOP
    IF plain[i] AND plain[i + 1] THEN
      out := out || array_to_string(t[1:i - 1] || (t[i] || t[i + 1]) || t[i + 2:n], ' ');
    END IF;
  END LOOP;
  -- split: a plain word of 6–20 letters at every point leaving three letters or more on each side ("furu ike" yes;
  -- pieces like "ku", "us" would match many texts and cost time for nothing — "kunsthaus" on 10× data +0.4 s)
  FOR i IN 1..n LOOP
    w := t[i];
    IF plain[i] AND length(w) BETWEEN 6 AND 20
       AND NOT EXISTS (SELECT 1 FROM search_documents d WHERE d.doc @@ websearch_to_tsquery('search_simple', w)) THEN
      FOR k IN 3..length(w) - 3 LOOP
        out := out || array_to_string(t[1:i - 1] || format('"%s %s"', left(w, k), substr(w, k + 1)) || t[i + 1:n], ' ');
      END LOOP;
    END IF;
  END LOOP;
  RETURN out[1:40];
END $$;

COMMENT ON FUNCTION search_spellings(text) IS
  'The query''s other spellings: neighbouring words joined, a word found nowhere split into a phrase of two (267). Empty for quoted queries.';

-- the spellings as one tsquery (OR), NULL when there are none (an empty tsquery would raise a notice on every search)
CREATE FUNCTION search_spelling_query(q text) RETURNS tsquery
LANGUAGE plpgsql STABLE PARALLEL SAFE AS $$
DECLARE
  r tsquery;
  v text;
BEGIN
  FOREACH v IN ARRAY search_spellings(q) LOOP
    r := coalesce(r || websearch_to_tsquery('search_simple', v), websearch_to_tsquery('search_simple', v));
  END LOOP;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION search_query(q text) RETURNS tsquery
LANGUAGE sql STABLE PARALLEL RESTRICTED
RETURN (SELECT search_synonyms_apply(coalesce(b.q || search_spelling_query(search_query.q), b.q))
        FROM (SELECT websearch_to_tsquery('search_simple', search_query.q) || websearch_to_tsquery('search_en', search_query.q)
                     || websearch_to_tsquery('search_de', search_query.q) || websearch_to_tsquery('search_fr', search_query.q) AS q) b);

-- the passage marks the words of the other spellings too: search_headline(text, query, search_spelling_query(query)),
-- the spellings computed once per search, not once per hit (the existence check above is a query of its own)
CREATE FUNCTION search_headline(t text, q text, spellings tsquery) RETURNS text
LANGUAGE sql STABLE PARALLEL RESTRICTED AS $function$
  SELECT ts_headline(c.cfg, t, c.tq,
                     'MaxFragments=2, MinWords=6, MaxWords=20, StartSel=' || chr(1) || ', StopSel=' || chr(2) || ', FragmentDelimiter=" … "')
  FROM (VALUES (1, 'search_en'::regconfig), (2, 'search_de'), (3, 'search_fr'), (4, 'search_simple')) c0(n, cfg),
       LATERAL (SELECT c0.n, c0.cfg, search_synonyms_apply(coalesce(websearch_to_tsquery(c0.cfg, q)
                  || CASE WHEN c0.cfg = 'search_simple'::regconfig THEN spellings END,
                  websearch_to_tsquery(c0.cfg, q))) AS tq) c
  WHERE t IS NOT NULL AND to_tsvector(c.cfg, t) @@ c.tq
  ORDER BY c.n LIMIT 1
$function$;

-- "Did you mean …?" leaves a word alone when it and its neighbour written together are a known word: "furu ike" is
-- found as furuike, not corrected to "für ike"
CREATE OR REPLACE FUNCTION search_suggest(q text) RETURNS TABLE(word text, suggestion text, edits integer)
LANGUAGE sql STABLE
BEGIN ATOMIC
  WITH t AS (
    SELECT lower(f_unaccent(x.t)) AS w, x.o
    FROM regexp_split_to_table(search_suggest.q, '[^[:alpha:]]+') WITH ORDINALITY x(t, o)
    WHERE x.t <> ''),
  joined AS (
    SELECT a.w FROM t a JOIN t b ON b.o = a.o + 1 JOIN search_words k ON k.word = a.w || b.w
    UNION
    SELECT b.w FROM t a JOIN t b ON b.o = a.o + 1 JOIN search_words k ON k.word = a.w || b.w)
  SELECT x.w, best.display, best.d
  FROM (SELECT DISTINCT w FROM t WHERE length(w) >= 3 AND w NOT IN (SELECT w FROM joined)) x
  CROSS JOIN LATERAL (
    SELECT s.display, levenshtein(s.word, x.w) AS d
    FROM search_words s
    WHERE (s.word % x.w OR s.sound = dmetaphone(x.w)) AND s.word <> x.w
      AND levenshtein_less_equal(s.word, x.w, greatest(1, length(x.w) / 3)) <= greatest(1, length(x.w) / 3)
    ORDER BY levenshtein(s.word, x.w), s.sound = dmetaphone(x.w) DESC, s.n DESC, s.word
    LIMIT 1) best
  WHERE NOT EXISTS (SELECT 1 FROM search_words k WHERE k.word = x.w);
END;
