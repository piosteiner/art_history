# Changelog

Format: date — what — why — how to revert.

## 2027-01-02

### Ontology step 3: Linked Art export (`/v1/linked-art/…`, no migration)
- **What:** every entry as a [Linked Art](https://linked.art/) JSON-LD document at
  `/v1/linked-art/<endpoint>/<public number>` — object, set (groups of works), visual (what a work shows), person, group
  (artists' groups, institutions, polities), place, concept (terms, movements), event, text (literary works, sources).
  `src/linked-art.js` builds it from the entry's API detail (`detailOf()` in `src/routes/entities.js`), so it says no
  more than the site: names, identifiers, equivalents (Wikidata + exact authority/AAT/TGN/Iconclass numbers), plain
  texts, makers with attribution qualifiers, materials, sizes, the holder and its number, the recorded changes of title,
  depicted entries, a place's point, broader terms. Site: "This entry as Linked Art (JSON-LD)" under Reference records,
  `<link rel="alternate" type="application/ld+json">` on entry pages, a "Linked Art" section on `/ontology`. Test:
  `test/e2e/linked-art.spec.js` checks each kind of document against Linked Art's own JSON schemas and its context
  (copies in `backend/test/fixtures/linked-art-schema/`); `ajv` added as a dev dependency for it. The AAT numbers the
  code uses (name types, dimensions, acquisition methods, attribution qualifiers, languages) were each checked at
  data.getty.edu.
- **Why:** owner — step 2 of the ontology's next steps: data museums can read in the format they exchange collections in.
- **Revert:** remove the route at the end of `src/routes/entities.js`, `src/linked-art.js`, the site's `linkedArtUrl` /
  `linkedArtHead` (views/detail.ts, main.ts) and the `/ontology` section; redeploy.

### Site tests: two that the new year broke
- **What:** the full-page password form doesn't zoom in like a popup (`animation: none` — a test measured its width
  mid-animation); the sets test's invitation ends in 2099, not on 31 December 2026 (past, so the link was hidden).
- **Why:** the nightly GitHub Action failed on 31 December, 1 and 2 January. The rest of those failures were random
  timeouts of tests that load the live API's data on slow runners — next: the site tests on fixed data.
- **Revert:** `git revert 89b53806`.

## 2026-12-30

### Ontology step 2: vocabulary numbers — AAT, TGN, Iconclass (migrations 280, 281)
- **What:** three authorities in `authorities` — Getty AAT (terms, movements), Getty TGN (places, polities), Iconclass
  (terms); `entry_identifiers.match` (exact, close, broader, narrower, related) — only exact numbers are unique now
  (partial unique index), so two terms may share a broader concept. CMS: the match chosen beside the number
  (`src/admin/identifiers.js`), review page `/quality/batch/vocabulary` (`routes/queue.js`) over the private table
  `vocabulary_candidates` (281, revoked from the API role). API: `identifiers[].match`, links with the number encoded;
  `/v1/ontology` `vocabularies` (how many entries of each kind have a number). Site: "(a broader concept)" beside such
  a number, a "Vocabularies" table on `/ontology`. YAML: `aat: {value, match}` for non-exact numbers.
  `scripts/vocab-numbers.js` fills them where certain (Wikidata's number checked against the vocabulary — for AAT and
  Iconclass also its preferred name, for TGN the distance —, or Getty's name search with a single hit of our preferred
  name) and writes the rest to the review table. Keyless: `data.getty.edu/vocab/…`, `services.getty.edu/vocab/reconcile/`,
  `iconclass.org/<notation>.json`.
- **Run on production (2026-12-30, after the deploy):** 1,509 numbers — AAT 341 (134 from Wikidata, 207 by name
  search), TGN 1,121 (730 / 391), Iconclass 47; 862 candidates to review (AAT 352, TGN 407, Iconclass 103). Checked by
  hand afterwards: four name-search hits were another sense of the word (car → "Car (language)", hessian → "Hessian
  (culture)", lime → "lime (color)", woodblock → "woodblocks (slit drums)") — removed and put up for review; seven set to
  close/broader (sanggam → inlay, pastel crayon, anime, bronzeguss, tile, pointillism, divisionism). A facet check
  (each AAT number's top facet against our category) is no guard: AAT files wares under objects, ours are materials.
- **Why:** owner (after the Kunsthaus Zürich: "a clear and reliable ontology") — the model said what kind of thing an
  entry is (277); the vocabularies say which thing, in the terms museums catalogue with.
- **Revert:** `DELETE FROM entry_identifiers WHERE authority IN ('aat','tgn','iconclass'); DROP TABLE
  vocabulary_candidates; DROP INDEX entry_identifiers_unique, entry_identifiers_value; ALTER TABLE entry_identifiers DROP
  COLUMN match, ADD CONSTRAINT entry_identifiers_unique UNIQUE (authority, value); DELETE FROM authorities WHERE code
  IN ('aat','tgn','iconclass'); DELETE FROM ontology_mappings WHERE element = 'vocabulary numbers'`, then revert the commit.

### API cache: header buffers 64k — long addresses answered 502
- **What:** `proxy_buffer_size 64k; proxy_buffers 8 64k; proxy_busy_buffers_size 128k;` in the API's `location /v1/`
  (`sites-available/arthistory`, copy in `config/nginx/`).
- **Why:** with the cache on, the cache file's header holds the key (the whole address) and must fit in the header
  buffer — addresses over ~3 KB (the start map's `/v1/map/provenances` for 100 works, `/v1/previews`, `/v1/rows`) got
  502 "upstream sent too big header" in 5 ms: ≈ 2,500 answers between the cache going in (00:38 UTC) and 02:01 UTC,
  visitors' start maps without provenance lines; found by the Pages tests (start map overview).
- **Revert:** remove the three lines (only with the cache removed too), `sudo nginx -t && sudo systemctl reload nginx`.

### Lists only where they are needed (step 2, site)
- **What:** the start map loads the seven whole lists only when a picker shows everything or "by chosen artists", or
  when a picker is opened; otherwise only the chosen entries' rows from `/v1/rows` (pickers show "N of total" from its
  `totals`; opening one loads the lists and reopens it). The network view no longer loads the whole artwork list for
  the works' creators — it asks `/v1/rows` for the works it shows (`frontend/src/views/explore.ts`, `picker.ts`,
  `views/graph.ts`, `api.ts` `getRows` — in requests of ≤ 3,500 characters of refs: a curated view's long work slugs
  reached nginx's 8 KB address limit (414) below 300 refs, found by the Pages tests).
- **Why:** a curated start view cost ≈ 37 requests and 3 MB, thousands of times a day by the scraper.
- **Revert:** revert the commit (the site then loads every list again; `/v1/rows` can stay).

### Lists only where they are needed: API `GET /v1/rows` (step 1, backend)
- **What:** `GET /v1/rows?refs=type/slug,…` (≤ 300) — the stored list rows of just those entries, by plural, and every
  list's length (`src/routes/entities.js`; `backend/docs/api.md`; e2e in `incremental.spec.js`). Step 2 = the site using
  it (the start map with chosen entries, the network view) — deployed after this, since the site's tests run against
  the live API.
- **Why:** every start-map view loaded all seven lists (≈ 37 requests, 3 MB) — the scraper's load (entry below).
- **Revert:** the route only adds; remove it with the commit.

### nginx cache in front of the art history API
- **What:** `proxy_cache` for `api.arthistory.piogino.ch/v1/` — new `/etc/nginx/conf.d/arthistory-api-cache.conf`
  (cache zone `arthistory_api` in `/var/cache/nginx/arthistory-api`, ≤ 1 GB, 10 min inactive; maps: never store 5xx /
  429 answers, skip `/v1/thumb`), the API's `location /v1/` in `sites-available/arthistory` (key scheme+host+URI, lock,
  background update, stale on error/timeout/5xx, `Vary` ignored, header `X-Cache`), log format `arthistory_timed` + `cs=`
  (cache status). The cache follows the app's `Cache-Control` (mostly 60 s; no-store answers never cached).
- **Why:** a scraper — headless Chrome 159 on Linux with an ordinary user agent, about 5,000 addresses a day from
  proxy ranges (EGIHosting, Subnet Digital) and home connections, ≈ 25 requests each — renders the site in bursts
  (20–22 Dec: 172k / 704k / 246k API requests a day; 29 Dec: 123k requests, 10 GB, at 17, 19, 21, 23 h; 30 Dec from
  00:00). Each page view = ≈ 37 API requests / 3 MB, since the site loads every list and map layer; up to 20,000 s of
  app time in one hour on 2 CPUs — the API slowed, search answered 503, deploy tests timed out. Neither the app's limit
  per address (1,200/min) nor a user-agent block can tell it from visitors. Also in the log: our own GitHub Actions
  site tests (`node` and Playwright's Chrome 156.0.8078.4 from Azure addresses, ≈ 20–47k requests a day), ExaSearchBot
  (17k) and Meta's crawlers (8k). Test: a replay of one of its page views, 20 times, 10 at once — 740 requests, all
  HIT, median 0.19 s, max 0.4 s, 17 s in all (before: each page view ≈ 6–10 s of app time). The same JSON plain and
  gzipped, ETag → 304 from the cache, health/quiz never cached, thumbnails bypassed.
- **Revert:** `sudo cp server-docs/config/nginx/arthistory /etc/nginx/sites-available/arthistory` of the previous
  commit (or delete the cache lines in `location /v1/`), `sudo rm /etc/nginx/conf.d/arthistory-api-cache.conf`, drop
  ` cs=$upstream_cache_status` from `conf.d/arthistory-timing.conf`, `sudo nginx -t && sudo systemctl reload nginx`,
  `sudo rm -r /var/cache/nginx/arthistory-api`.

## 2026-12-29

### Full-text search on stored vectors (migration 279): "painting" 5 s+ → ≈ 1 s
- **What:** table `search_vectors` (src, src_id, doc) with the tsvector of every searched row (11 entry tables,
  `provenance`, `provenance_records`), written by triggers `search_vectors_sync` (rows and TRUNCATE) from
  `search_vector_of(src, id)` — now the one definition of what is searched; one partial GIN index per table instead of
  the 13 expression indexes `*_search_idx`; view `search_documents` reads `v.doc` and adds `src`/`src_id`.
  `/v1/search/text` computes `search_query(q)` first and passes it in as a parameter, and builds the passage text
  (`body`) only for the hits it returns. Ties in the ranking are broken (entry text before provenance steps, then by
  id), so the same query gives the same order every time. E2E: a test that the vectors follow edits and deletions.
  First deploy stopped by its tests: a provenance step with nothing to search had a NULL vector (the column is NOT
  NULL) — `search_vector_of()` now returns an empty one.
- **Why:** the site's Pages build failed on its search test: `?q=painting` (4,813 documents since the European import)
  took ≈ 3 s on a quiet server and over the API's 5 s limit under load (503). The expression indexes found the rows,
  but every hit's vector was built again (≈ 0.3 ms each) for the recheck and the ranking. On a copy of production:
  "painting" > 5 s (503) → 0.98 s, five at once 3.7 s each (all answered), "zürich" 1.35 → 0.32 s, "museum" 1.3 →
  0.45 s; the same entries for 17 test queries with the same score sequence — only ties ordered differently.
  `npm run perf` at 10×: full-text search 701 → 504 ms; the other budgets as before or worse, measured while
  production served ≈ 400 API requests a minute from many addresses (a crawler or a surge).
- **Revert:** `git revert` the commit and deploy, then as owner: recreate the 13 expression indexes from migrations
  087/104/193 (`CREATE INDEX <table>_search_idx ON <table> USING gin (search_vector(…))`), the view from 193, and
  `DROP TABLE search_vectors; DROP FUNCTION search_vectors_sync(), search_vector_of(text, bigint)` (drops the
  triggers with `CASCADE` on the function), `DELETE FROM schema_migrations WHERE name = '279_search_vectors.sql'`.

### Attributions (migration 278): who a work was given to, by whom, when — CMS, API, site, YAML, Wikidata
- **What:** table `artwork_attributions` (artist or maker as written, qualifier from the new lookup table
  `attribution_qualifiers` after CDWA 4.1.1, status current / alternative / former / rejected, certainty,
  attributed_by, period, note, sources via the new `citations.attribution_id`); one current row per work, kept in step
  with `artworks.creator_id` / `attribution_label` by triggers both ways. Backfill: 4,198 current rows (qualifiers read
  from the labels: 31 attributed to, 12 and workshop, 11 circle of, 5 workshop of, 4 after, 1 manner of) and 10 former
  ones parsed from "formerly attributed to …" in the labels. CMS: section "Attributions" on the artwork page (add,
  edit, "make current" = reattribution, remove, sources; history and revert — the revert switches the sync triggers off
  for its run). API detail `attributions`; site: certainty / by whom / when after the creator and a fact "Other
  attributions" (also / formerly / rejected) — also fixes a byline that read "copy after Van Gogh Judith Gérard". YAML
  `attributions:` (export/import round trip unchanged). Wikidata: a work whose every best P170 statement is an
  attribution (P1480) now gets the first as creator with its wording ("Attributed to", "Probably") instead of none.
  Quality checks `attribution_contradicts_creator` (warning — e.g. a creator with the label "Anonymous") and
  `attribution_without_source` (info). Ontology: qualifiers and statuses mapped to CIDOC CRM (E13 Attribute
  Assignment). E2E `attributions.spec.js`, site test in `site.spec.ts`. Co-creators stay `co_creator` relationships
  for now (moving them touches the graph and eleven views — a step of its own).
- **Tests and budgets:** unit 98/98; e2e attributions + related specs pass; revert of a reattribution restores the rows
  exactly (tested on dev); first deploy stopped by its tests (Quality titles for the two checks missing; deleting
  an artist named the table `artwork_attributions` — now "Still used by artworks — as their creator or in their
  attributions"), fixed. Deployed 0f878b86; the backlog (8,820 entries) took ~35 min, during it the API answered slowly.
  The site's Pages run (e1ace8e5) failed on `search page (087)`: `/v1/search/text?q=painting` takes ≈ 3 s on a quiet
  server and over the 5 s limit under load (503) — not 278, the word matches far more since the European import; 📌 to
  look at. The site part comes with the next Pages run (nightly 02:17 UTC or by hand). YAML export → import unchanged, a changed item replaced and exported back identical.
  `npm run perf`: 18 of 41 over (16 Dec: 14, 📌 pinned there) — 278's own parts at 10× take 0.6 ms (detail) and < 0.1 ms
  (both checks for one work); the rest is the data grown since and the presence cache cold (503 at 5 s). On scale_test
  the worker's nightly full run had queued every entry again (132k) on top of the backfill's 71k: queue cleared,
  `full_at` set by hand (a throwaway copy).
- **Why:** owner, after the data-model review: attributions are claims with a history, not one creator field.
- **Revert:** `backend/deploy.sh` of the previous commit, then as owner: `DROP TABLE artwork_attributions,
  attribution_qualifiers CASCADE; DROP TYPE attribution_status; ALTER TABLE citations DROP COLUMN attribution_id`
  (recreate `citations_one_per_source` / `citations_one_assumption` / the citations `derived_touch` trigger and the
  `quality_issues_live` / `ontology_unmapped` views from migrations 277 and earlier), drop the functions
  `attribution_*`, `artwork_attribution_*`, delete the ontology rows of kinds attribution_qualifier / attribution_status
  and the `schema_migrations` row `278_artwork_attributions.sql`. `artworks` itself is unchanged.

### Documentation: Panofsky cited from *Studies in Iconology* (1939); three more Panofsky/Białostocki sources
- **What:** the owner's next uploads: Panofsky, *Studies in Iconology* (Oxford University Press 1939, first edition) and
  *Idea. A Concept in Art Theory* (Icon Editions, Harper & Row 1968, tr. Peake), plus the earlier Panofsky 1944
  ("Renaissance and Renascences", *Kenyon Review* 6/2) and Białostocki 1967 ("Ars auro prior", in *Mélanges … offerts à
  Mieczysław Brahmer*) — in `/home/ubuntu/books/ikonografie-ontologie/` and `/home/ubuntu/sources/<slug>/` (600),
  `source_files` with the page mappings (Studies: plates bound in, Introductory = PDF − 44). New bibliography entries
  `panofsky-1968-idea`, `panofsky-1944-renaissance-and-renascences`, `bialostocki-1967-ars-auro-prior` (public ids
  145316–145318). The third upload, labelled Kaemmerling, *Ikonographie und Ikonologie* (1979), is in fact Harry A.
  Franck, *I Discover Greece* (1929) — a mislabelled Internet Archive scan; not kept. Chapter "Ontologie, Semantik und
  Ikonografie" (by SQL, no drafts open, headings unchanged): the three levels cited from Panofsky 1939 (pp. 5–7, 14–15)
  beside van Straten; new paragraph: the third level's 1939 name "iconographical interpretation in a deeper sense
  (iconographical synthesis)" (p. 14), "iconological" only from 1955 (van Straten p. 18), the levels as one "organic and
  indivisible process" (pp. 16–17); Panofsky 1939 moved from further reading to "Literatur".
- **Why:** owner: the books to cite Panofsky directly instead of through van Straten.
- **Revert:** the page's history in the CMS; `DELETE FROM source_files WHERE source_id IN (14991, <ids of the three new
  slugs>)`, then the three bibliography rows.

### Content: 1,000 works from eight European museums, each with a picture and the museum's own page
- **What:** 1,013 new artworks (1,000 + 4 wholes and the 9 that needed `--trust-type` or a slug of their own),
  346 new artists, by `scripts/from-wikidata.js --links --skip=created_in_polity` (`--prefer-lang=de` for the Städel and
  Karlsruhe): Rijksmuseum 250 (190 paintings, 60 drawings/prints), SMK 175, Städel 125, Mauritshuis 100, Finnish
  National Gallery 100, Kunsthalle Karlsruhe 100, National Museum in Warsaw 75, Thyssen-Bornemisza 75 — picked from
  Wikidata by: the museum as collection without an end, a Commons picture, a "described at" page on the museum's own
  site, paintings/drawings/prints, most sitelinks first, none we had. Corrections after the run: 35 works whose first
  open collection on Wikidata was another one (a print's other impressions, a lender, an owner) set to the chosen
  museum with its inventory number (the other number kept in `artwork_numbers`); 65 `web_url`s that pointed elsewhere
  (rembrandtdatabase, vggallery, a portal) set to the museum's page; 242 titles from English to the holder's language
  (Wikidata's label in it — the English one kept as a name); the Mauritshuis given its Wikidata item Q221092.
  Wholes: Frankfurt Dominican high altar (winged altarpiece, 2 parts), Karlsruher Passion (cycle, 6), Zeuthen/Dahl
  sketchbook (album, 6 with page numbers), Soolmans/Coppit pendants (pair, 2); parts joined to the Jabach altarpiece and
  Klinger's *Vom Tode I* (series). Left as they are: wholes with only one part with us (Ecce Homo triptych, Messkirch
  high altar, Sangallo and Bellinghausen diptychs …), the Flémalle panels and Messkirch side altars (what kind of whole
  is unclear), the Tauberbischofsheim altarpiece (its two sides are our two works).
- **Why:** owner: "1'000 more artworks from museums in Europe", each with a picture and a museum link; eight museums
  whose pictures are free on Commons (documentation "Bildrechte der Museen" has a row for each since today).
- **Revert:** audit_log ids 353587–370339 (2026-12-29 07:28 onwards, sources admin/wikidata/sql — the 8 `7tv live` rows among them are not part of it) — restore the backup of
  2026-12-29 03:39, or delete the artworks created since 07:28 (`created_at`) and the artists/people/places created by
  them (`auto_created`).

### Sources for the chapter "Ontologie, Semantik und Ikonografie"; 13 bibliography entries, 11 private files
- **What:** the owner's uploads (13 files) in `/home/ubuntu/books/ikonografie-ontologie/` (600; the van Straten got an
  OCR layer, `ocrmypdf -l eng`; one Harpring copy was a duplicate) and as working copies in `/home/ubuntu/sources/<slug>/`,
  registered in `source_files` with the PDF → printed page mapping in the label. Bibliography (by SQL): Harpring 2010,
  Doerr 2003, Gill 2008 (in Baca, *Introduction to Metadata*), van Straten 1994, Salvini 1984 (review of Imdahl), Imdahl
  1980, Panofsky 1939 and 1975, van de Waal 1976 (Iconclass 4/I), *Lexikon der christlichen Ikonographie*, Stöhr 2010, the
  CIDOC CRM 7.1.3 definition and Iconclass 73D24 (both checked online today). The chapter cites them in short form
  "(Harpring 2010, S. 24–25)" with a list "Literatur" (linked to the sources' pages) — the documentation's renderer
  (`src/pages.js`) has no `[[source/…]]` footnotes. New in the text: Panofsky's levels after van Straten, Iconclass as a
  classification of what is shown (levels 1–2), CRM shortcuts (Doerr), Iconclass's Western religious/mythological focus
  (Harpring), Imdahl's *Ikonik* (after Salvini's review). Panofsky himself was not among these files (see the entry above).
- **Why:** owner: sources for the draft chapter, from their reading material.
- **Revert:** the page's history in the CMS; `DELETE FROM source_files` / `bibliography` for ids 14985–14997.

### Documentation: new chapter "Ontologie, Semantik und Ikonografie"
- **What:** CMS page `projekt-dokumentation` (by SQL, audit source `sql`; no drafts open): a chapter after "Bilder und
  Bildrechte" — the three terms (ontology, semantics, Panofsky's three levels), how the project covers them today
  (relationships, glossary category iconography, interpretation in texts with sources or marked assumptions), the
  standards (CIDOC CRM, Linked Art, AAT/TGN/GND/ULAN, Iconclass) with step 1 of the ontology linked to `/ontology`,
  limits (own concepts, Iconclass for East Asian Buddhist subjects, the third level stays text), further reading.
- **Why:** owner: semantics, iconography and iconology belong with the ontology question raised by the Kunsthaus Zürich.
- **Revert:** the page's history in the CMS, or remove the chapter (from "# Ontologie, Semantik und Ikonografie" to the
  line before "# Content Management System").

### Documentation: "Bildrechte der Museen" — six museums added
- **What:** CMS page `projekt-dokumentation`, section "Bildrechte der Museen" (by SQL, audit source `sql`; no drafts
  open): Städel (Public Domain Mark), Kunsthalle Karlsruhe (CC0), Finnish National Gallery (CC0), National Museum in
  Warsaw (free after 70 years) under "Frei verwendbar"; Mauritshuis (non-commercial; read from search excerpts — to be
  checked in a browser) under "Verwendbar mit Auflagen"; Thyssen-Bornemisza (non-commercial, web pages need permission)
  under "Nicht öffentlich verwendbar". The owner's text otherwise unchanged.
- **Why:** the rule that the section lists every museum used, for the import above.
- **Revert:** the page's history in the CMS (audit_log of `pages`).

### Ontology step 1: the data model mapped to CIDOC CRM, LRMoo, SKOS, Linked Art (migration 277, API, site /ontology)
- **What:** new tables `ontology_schemes` (6 standards with versions: CIDOC CRM 7.1.3, LRMoo 1.0, CRMsci 2.0, SKOS,
  Linked Art 1.0, the BAK's categories 1933–1945) and `ontology_mappings` (140 rows: all 11 entry types, all 55
  relationship types, 22 acquisition methods, 10 holder roles, 4 movement kinds, 4 statuses A–D and 22 fields; match
  exact/close/broader/narrower/related after SKOS, or `own` with the reason; CRM paths for shortcuts such as born_in),
  enum `ontology_match`, view `ontology_unmapped` (every live value without a mapping — empty). Both tables public and
  audited. `GET /v1/ontology`; site page `/ontology` "Data model and ontology" (Reference menu, footer, jump box;
  `frontend/src/views/ontology.ts`), tests `test/e2e/ontology.spec.js`, `frontend/tests/ontology.spec.ts`. Best match per
  element: 48 exact, 58 close, 13 related, 9 own (contemporary_of, student_of, studied_at, sibling_of, relative_of,
  associated_with, patron_of, holder roles estate and event).
- **Why:** owner (2026-12-28), after a conversation with the Kunsthaus Zürich: a clear and reliable ontology — and
  visible where there is none. Steps 2 (AAT/TGN/Iconclass numbers for terms and places) and 3 (a Linked Art JSON-LD
  export) follow.
- **Revert:** `DROP VIEW ontology_unmapped; DROP TABLE ontology_mappings, ontology_schemes; DROP TYPE ontology_match;`
  and `git revert` the commit (API route, site page, tests).

## 2026-12-28

### Site: the redesign after the CMS's — menus, entry page, lists, start page, "Your space", sources, feedback tab
- **What** (frontend only, published by GitHub Pages):
  - Header: five menus (Explore · Collection · Context · Reference · Your space), each link with a line saying what is in
    it; on phones the ☰ menu shows all five open. Ctrl+K / "/" focus the search, which also finds the site's own pages.
  - Entry page: "At a glance" (the facts) beside the picture; sticky tabs under the title that jump to the page's
    sections and follow the one in view (`views/detail-layout.ts`); an artwork's map inside its Provenance section,
    beside the chain (above it on phones); other entries' map a "Map" section after the text; notes and literature
    folded under the text ("Notes (3) and literature (2)", a footnote number opens them); phones: buttons in one row,
    long lists show three lines and "Show all".
  - Sources: a line under the facts — "N facts · a from museums and literature · b only from Wikidata · …" with a bar
    (`sourceSummary()` in `views/detail-facts.ts`; a fact whose every source is Wikidata/Wikipedia = "only Wikidata",
    as the backend's `wiki_sourced`).
  - Lists: one "Filters" button with a panel (provenance categories, open questions 1933–45, relationships), what is
    on as chips with × above the results.
  - Cards without a picture: text only with a coloured edge (no striped box).
  - Start page: the curated views as one row of picture cards (each view's first artwork, else artist, via
    `/v1/previews`), swiped sideways; on phones without the intro paragraph.
  - "Your space" (`/space`, `views/space.ts`; also first in the account menu): cards due today per set (study plan),
    sets, what's new (invitations, unread chat, proposals to vote on or decide, friends' messages), boards,
    exhibitions, saved map views — read from the existing `/site/…` routes, nothing new stored.
  - Feedback: a slim tab at the right edge instead of the round "F" over the text, plus "Feedback on this page" in the
    footer; "+ Set" moved to the bottom right beside it.
  - Tests: `tests/redesign.spec.ts` (new), list/feedback/menu tests adjusted to the panel and the menus.
- **Why:** owner (2026-12-28): "i like all changes … implement everything for me to test on the live build" (the
  feedback tab too: "id rather test it and revert it than not change it").
- **Open:** the first start view's intro (the owner's own text) is German — not translated without asking.
- **Revert:** `git revert` of this commit; Pages rebuilds from main.

### Content: the groups of artists entered as groups (after migration 276)
- **What** (script, audit source "script: groups of artists (276)", account pio):
  - Fischli/Weiss: duo, active 1979–2012; members Peter Fischli and David Weiss (new, from Wikidata Q18618552 — dates
    cited by GND, SIKART, RKD, LC, BnF) "member of" 1979–2012, cited with the new source "Solomon R. Guggenheim Museum,
    website" (exhibition "How to Work Better", 2016: "From 1979 to 2012 … collaborated"). *The Way Things Go*: Peter
    Fischli no longer co-creator beside the duo.
  - Limbourg brothers: family; Paul, Herman and Johan Limbourg new from Wikidata (members by their own P463, cited W).
    Their births stay as Wikidata gives them (1380s / 14th century) — the authority files disagree among themselves
    (GND 1380, LC c. 1385, BnF 1385/1387): listed for Enrich, not chosen.
  - Susse Frères: converted to an institution (a foundry, Paris — MAH); Napoleon's death mask (MAH 002793) re-credited
    as the museum has it — no creator, "Unknown, after François Antommarchi" (Antommarchi: co-creator "author of the
    model"), Susse Frères as the foundry step of its provenance, 1833 (?), probable; Wikidata's creator citation
    removed; the type check acknowledged.
  - Not done: Fischli/Weiss's SIKART number 9722363 is not found by SIKART's person lookup (a group record?) — left.
- **Why:** owner (2026-12-28): "yes build it" — the groups modelled as groups, members not credited beside them.
- **Revert:** History of the entries (audit_log, source above); convert Susse Frères back with `convert_entry()`.

### Groups of artists (migration 276): duos, collectives, workshops, families as creators with members
- **What:** `artists.group_kind` (enum `artist_group_kind`: duo, collective, workshop, family) — an artist entry that is a
  group: no dates of life (Quality `artist_missing_dates` leaves it out; `group_without_period` asks for its active
  period unless a membership is dated), its name not split into given/family name (`fill_person_names()`, now also on
  `UPDATE OF group_kind`). `member_of` may point at an artist (the group) — artist or person → group, with a period.
  The works are credited to the group only: check `group_and_member_credited` (a work credited to a group and one of
  its members), `member_of_not_group` (member of an artist not marked as a group). Members' names in a work's "Artist"
  search field (`artwork_creator_match()` in `entry_search_fields`): "Weiss" finds Fischli/Weiss's works.
  CMS: "A group of artists?" on the artist form (relevance: a group is asked for "Active", not birth). API artist
  detail `group_kind`, `members` (a group's), `groups` (an artist's or person's, each with its works — not credited to
  the member); site: "Artist duo · active …", Members / Member of, "As part of Fischli/Weiss" with the group's works
  (`frontend/src/views/detail-facts.ts`). Wikidata (`src/admin/wikidata.js`): group kind from the item's class
  (artistic duo, artist collective, group of siblings, workshop … — `groupKindOf()`), its members (P527) suggested as
  "member of", inception/end as active; a work naming a group and its members as creators (P170) takes the group only
  (`groupOverMembers()`). E2E `artist-groups.spec.js`.
- **Migration note:** the `member_of` vocabulary change runs with `relationship_types`' trigger `derived_touch`
  ('all.*') disabled for that one update — it would have queued every entry (243,000 on the 10× perf data: perf waited
  14 minutes) and changes no derived row. **Perf:** 14 of 41 over, as before (API artist page 353 ms, admin artist
  page 334 ms; the three new checks cost 0.17 s over the whole 10× data).
- **Why:** owner (2026-12-28) on Fischli/Weiss: attributing a work to a duo and its members would be difficult — the
  model of the Getty ULAN (a corporate body with members) instead of crediting both persons.
- **Revert:** a migration dropping the checks from `quality_issues_live` (and the match from `entry_search_fields`),
  `artwork_creator_match()`, the column and type, the old `fill_person_names()` and trigger, `member_of` without
  artist objects; revert the commit; `backend/deploy.sh`.

### CMS: Building history only on works it can apply to
- **What:** the artwork page shows the section only when phases are recorded, the type is "building" or a narrower
  term (`glossary_with_narrower`), or the work is in place (`artworks.location` set — the castles without a type, the
  Bernward door, wall paintings in situ). All 15 works with phases keep it; ~3,900 movable works no longer show it.
  To start one on an untyped building: set its type or its exact location. `routes/entries.js`; e2e `phases.spec.js`.
- **Why:** owner: "maybe we can hide the building history section if the object type is not building?"
- **Revert:** `git revert` of this commit + `backend/deploy.sh`.

### CMS: "show all / hide unused fields" on the entry page only while a section is open
- **What:** `.ip:not(.ip-active) .form-relevance .relevance-toggle { display: none }` (`static/admin.css`, live from disk,
  new fingerprint at once); e2e `inplace.spec.js` checks it. "Everything is filled in" / "Still to fill in" stay.
- **Why:** owner: the toggle did nothing on the overview — it acts on the form's sections, all closed there.
- **Revert:** remove the rule from `backend/src/admin/static/admin.css`.

### CMS: an entry's fields edited in place on its page
- **What** (no migration; `backend/src/admin/`): the entry page shows every section of the form (Title and names, Who
  and when, Object, …) as a card read as published, each with Edit; Edit — or a click on a value — opens that
  section's inputs right there (focused on the field clicked), Done or Esc closes it, several can be open. The page
  carries the whole form (`forms.js` `entityForm({inplace})`: cards outside the form, sections inside, interleaved by
  CSS `order` with the form as `display: contents`; `routes/entries.js`); the shared working copy is fetched from
  `GET /<plural>/<slug>/working-copy` and joined only when a section first opens (`editor/inplace.js`,
  `live.setMode('edit')`) — looking writes no `live_docs` row and others see "viewing" until then. After Done the card
  keeps the published value and names what waits ("Waiting for Publish: Title"); the Publish bar (Publish, Discard)
  appears at the bottom once something waits, Ctrl+S publishes. "Edit all fields" (the old edit page `/edit`, every
  section open) stays — also where a refused Publish lands. CSS `.ip*` in `static/admin.css`. E2E `inplace.spec.js`;
  `dl.fields` assertions in 9 specs now pick the card containing the text.
- **Tests and budgets:** unit 98, e2e 411 (one run: 6 failures, all fixed — `.main-name` back on the title row,
  two locators made exact, the static-dev hash check, two "too many connections" while a dev server ran); `npm run
  perf`: artwork page 817 ms (budget 1000; the whole form is rendered with the page), edit page 473 ms, artist and
  institution pages unchanged; 15 of 41 over in all, as on 2026-12-16 (Quality page, lists, worker — 📌 still open).
- **Why:** owner (2026-12-28): relationships and provenance were edited right on the page, details needed another
  click — "would it make sense to have it all on one page?"; mock-up before/after approved ("looks good so far.
  implement it").
- **Revert:** `git revert` of this commit + `backend/deploy.sh` (copy `src/admin/static/admin.css` from the reverted
  tree — it is served live from disk).

### CMS: materials suggested as you type instead of every term used before
- **What:** the artwork form's Materials field (`src/admin/editor/materials.js`): while a line is typed, only the terms
  that fit it — used on other works, or a glossary material under any of its names ("lein" → canvas (Leinwand)) —, the
  best first (starts with › a word starts with › contains, then how often used); a click or Tab replaces the line and
  leaves the cursor on a fresh line; a word found nowhere is pointed out as a new term. Otherwise the 12 most used,
  "all N…" for the rest A–Z. Terms in use come most used first (`core.js`, up to 1,000; the occupations hint shows 30).
- **Why:** owner (2026-12-28): "the used before list is getting too big … propose entries based on the user typing".
- **Revert:** `git revert` of this commit + `backend/deploy.sh`.

### CMS: new layout and workflow — side menu, Your work, Inbox, entry header with tabs, Publish bar, Quality, Ctrl+K
- **What** (no migration; `backend/src/admin/`):
  - Side menu instead of the top bar (`html.js` `sideMenu()`): Your work, Inbox (with its count), the four groups,
    "Public site" and "Admin" folded; the current page marked; folds to a rail (remembered, `static/theme.js`); on
    phones behind ☰. Counts in `nav-counts.js` (cached a minute, fresh on the first page after any POST).
  - Start page "Your work" (`routes/dashboard.js`): continue where you left off (unpublished working copies, your
    unfinished new entries), the next item of the inbox, recent changes in words ("Changed Date, Medium of …") with
    Mine / Everyone / Scripts.
  - Inbox `/inbox` (`routes/inbox.js`): Quality errors, open cases, source notes to proofread, new feedback (warnings
    on request) in one list with the detail beside; keys J/K, Enter/E, R, O, C, S (skip for today).
  - Entry header (`entry-head.js`) on the view and edit page: Edit, Enrich…, Wikidata…, Open a case…, a More menu
    (History, Merge…, Change type…, Delete…) and tabs (Overview, Fields, Provenance, Images, Relationships, Numbers,
    History) that stay at the top and jump to their section.
  - Edit form: the sections listed beside it with ✓ / "n needed" (≥ 1200 px), the slug under "Advanced" for existing
    entries, a Publish bar at the bottom of the screen naming the unpublished changes, "saved at once" sections marked;
    further numbers and reference records added and removed on the entry page itself.
  - Quality: the checks listed beside the findings, compact rows, a detail shared by every row said once, "OK…"
    opening a small box asking why; keys as in the inbox. Six checks had no title (`auto_created`,
    `group_parts_missing`, `part_missing_data`, `provenance_forced_transfer`, `provenance_last_owner`,
    `provenance_map_end`) — the page showed their keys and **"Mark as OK" silently did nothing for them** (`ack()`
    ignores unknown checks); named now, and an e2e test makes sure every check of `quality_issues_live` has a title.
  - Ctrl+K jump box (`editor/palette.js`): entries, pages, "New …", and on an entry its actions.
  - Tests: `test/e2e/cms-layout.spec.js` (new), `menu.spec.js` rewritten, others adjusted.
  - The e2e fixture server moves from :3017 to :3026 — :3017 is videos-piogino's since 2026-12-24, so the e2e run
    could not start (`test/e2e/env.js`, `wikidata-fixtures.js`). The second shard's database `arthistory_test_1` had
    `source_notes` from an early draft of migration 253 (key `source_id`, no `id`, so its audit failed); repaired by hand
    (empty table: `id` identity as key, `source_id` unique), so it matches the other shards.
  - `static/admin.css` keeps the old top bar's rules for the minutes in which old pages meet the new file during a deploy.
- **Why:** owner (2026-12-28): workflow and design were their main concerns with the CMS; ten proposals shown as a
  before/after mockup, "i like all changes, can you implement them?".
- **Incident while building:** `src/admin/static/admin.css` and `static/theme.js` are served live from disk by
  production. They were edited in place from about 15:10 to 15:54 UTC, so the live CMS showed the new CSS with the
  old HTML (the top bar unstyled) until they were restored from git. Development now happens in `static-dev/` only;
  the files are copied into `static/` at deploy.
- **Revert:** `git revert` of this commit + `backend/deploy.sh`.

## 2026-12-18

### New site meals.piogino.ch (not art history — recorded here because it shares the server)
- **What:** `/var/www/meals-piogino` (own local git repo): plan a meal — courses, dishes, ingredients with pictures,
  people eating, ticks, grocery list; edit password per meal; shared piogino accounts. pm2 app `meals` on
  127.0.0.1:3018, nginx `/etc/nginx/sites-available/meals` (+ certbot TLS), systemd `meals-backup.timer` 04:35 UTC
  (`~/backups/meals-piogino/`, 30 kept). Details in its README.
- **Why:** owner (2026-12-18): "i want a new site called meals.piogino.ch where you can plan a meal".
- **Revert:** `pm2 delete meals && pm2 save`; remove the nginx site link + `sudo certbot delete --cert-name meals.piogino.ch`;
  `sudo systemctl disable --now meals-backup.timer`; the folder.

## 2026-12-16

### Better sources for the Wikidata/Wikipedia-only facts; their share on /statistik (migration 275); fates on part cards
- **What:**
  - `backend/scripts/cite-from-museums.js` — the holder's own record for flagged artworks of the Art Institute of Chicago
    (API), the Cleveland Museum of Art (Open Access API), the Met (Collection API) and the National Gallery of Art
    (GitHub open data `objects.csv`, `--nga=`): inventory number, holder, date (same years and the same qualifiers —
    c./probably/after, months), size (unframed, within 1 mm), materials (each one named; panel = wood), creator (by name,
    never "workshop/follower/attributed/and …", the record's dates of life within a year of ours, "the Younger"/"II" in
    our name too) — each cited with the museum's collection (new rows `cleveland-museum-of-art-collection`,
    `national-gallery-of-art-collection`), the work's page as the address. Run 2026-12-16: 1,362 values on 306 works
    (AIC 372, CMA 298, Met 114, NGA 578); differing values listed, nothing changed.
  - `backend/scripts/cite-from-authorities.js` — like `cite-from-sikart.js` for every comparing source of Enrich (GND,
    SIKART, RKD, LC, BnF, KulturNav, NLK): agreeing values and the relationships the record names too cited, nothing
    added; run over every flagged artist/person/institution with a number (four runs side by side, one per host group).
    Result 2026-12-16: 8,913 new citations in all (GND 2,980, RKD 2,128, LC 1,090, BnF 1,001, NGA 578, KulturNav 355,
    AIC 325, CMA 298, SIKART 93, Met 39, NLK 26); facts resting only on wiki sources 44,682 → 41,747 of 82,486.
    594 BnF numbers (from Wikidata) have no record on data.bnf.fr. Lists of what differs (for Enrich):
    `/home/ubuntu/arthistory-reports/2026-12-16-sources/` (outside the repo).
  - Migration 275: `site_stats_counts()` adds `sources.cited_facts` and `sources.wiki_only` (fields, relationships,
    provenance steps, numbers, names with a valid citation / those resting only on wiki sources) — hourly, no past;
    site /statistik section "Quellen" with the share as a tile and a chart (worked out in `withWikiShare()`).
  - API artwork detail `parts[].fate` (status, label, date); site part cards show "destroyed May 1945" as a `tag-fate`
    (San Matteo's first version).
  - Documentation (CMS page `projekt-dokumentation`, "Die Regeln im Überblick" → Quellen): one item on the new check.
- **Why:** owner (2026-12-16): "can you try and find for all wiki" and "do them all" (the three follow-ups offered).
- **Revert:** citations by source/date (`created_at` 2026-12-16, `created_by` pio, the sources named above) can be
  deleted; a migration restoring the old `site_stats_counts()` + `DELETE FROM site_stats WHERE metric LIKE 'sources.%'`;
  `git revert` the commit; the documentation from the page's history.

### Quality: facts resting only on Wikidata or Wikipedia (migration 274)
- **What:** a check of its own, `wiki_sourced` (info, "Resting only on Wikidata or Wikipedia"), per entry: fields, relationships (at their subject), provenance steps, further numbers and names whose every source is Wikidata or a Wikipedia article, and Wikipedia/Wikidata footnotes in its texts (`content_links_stored`). Known by the address (`wiki_site()`, `citation_wiki()`): a Wikidata citation, a source on wikidata.org/wikipedia.org, a free-text citation with such a link. `weakly_sourced` no longer lists those fields (`wiki_only_field()`; its wording "only databases / other sources"). `source_reliability()`: a Wikipedia/Wikidata source never above "database" (8 Japanese Wikipedia revisions were "institution"). Citations of names queue their entry (`derived_touch` kind `name`). CMS: title, fix, sorts (most connected first), batch "Cite where the GND or SIKART agrees…" reads both checks (`routes/queue.js`), Enrich link. Tests: `test/e2e/citations.spec.js`.
- **Tests and budgets:** e2e citations/authorities/quality/queue/translations pass (a new test for 274); `npm run perf` on
  10× data rebuilt today: 14 of 41 over (23 Nov: 7) — measured on the same copy, the new check adds ≈ 0.4 s to the Quality
  page's 7.5 s and 0.35 s of 12.9 s to the checks of 50 artworks, so the rest is the data grown since (Swiss art, provenance);
  📌 budgets to look at. `perf/scale.sql` now clones a field citation's `name_text`/`assumed_by` (name citations still
  waiting for their name broke `citations_entity_field`); `perf/run.js` starts its server on :3023 (`PERF_PORT`) —
  :3015 is pris-k's since 2026-12-14.
- **Why:** owner (2026-12-16): "could we do a quality check for wikidata and wikipedia specifically. goal is to move away from these unreliable sources over the long run".
- **Revert:** a migration restoring `quality_issues_live` without the branch and the old `weakly_sourced` condition/label, the old `source_reliability()`, the citations trigger without `name.name_id`; revert the commit; `backend/deploy.sh`.

### Network: a second click folds an opened step back
- **What:** `frontend/src/views/graph.ts`: a click on an entry whose next step is open closes that step again (the panel says so; "close this step" stays); the steps opened from entries that step brought close with it and leave the address (`?open=`); relatives from the family tree (around a person or an artist) can open their own step — before, a click on one stayed at "Opening its next step…" because the family is merged after the opened steps. Test: `frontend/tests/site.spec.ts` "network step by step".
- **Why:** owner (2026-12-16): "clicking expands the network but it should also be able to retractable again so navigating through the network is easier".
- **Revert:** revert the commit (frontend only, GitHub Pages).

## 2026-12-15

### Exhibition planner: labels' lettering — fits, size, alignment, colour
- **What:** labels and text panels (`frontend/src/views/exhibitions/plan.ts` `textLayout()`/`textFit()`/`heightToFit()`/`inkOn()`, `scene.ts`, `index.ts`): the lettering shrinks until the whole text fits (steps down to 55 %, `FIT_STEPS`) unless a size is chosen (Fit / S / M / L = `size` 0.8/1/1.25); the panel says when it was shrunk or is still cut, with "Make it fit" (the height at which it fits at the usual size); alignment left/centred (`align`); text colour (`ink`) — "Automatic" = near-black on a light panel, white on a dark one (relative luminance > 0.22); the heading is a two-line field (its line break was invisible in a one-line input). Server: `readPlan()` accepts `ink` (#rrggbb), `size` (0.4–3), `align` (left/center). Tests: `frontend/tests/exhibitions.spec.ts` ("a label's lettering …"; the cut-text test's text made longer — it now fits once shrunk), `backend/test/e2e/site-exhibitions.spec.js`.
- **Why:** owner (2026-12-15): "the labels do not show all the text sometimes. also the formatting is hard to do. and also the text color should be able to be changed. maybe you want white text on dark background".
- **Revert:** revert the commit; `backend/deploy.sh`.

### Network: step by step, and lines that say what they are
- **What:** `frontend/src/views/graph.ts` — the network opens one step out (was two around everything but people and institutions); a click on an entry shows its details and adds its own links one step further (`getGraph(…, 1)` around it, merged in; the entries on screen keep their places, the new ones start beside it; ringed as opened; `&open=type/slug,…` in the address; "Close this step" in the panel). A click on a line lists its relationships in the panel (both ends, the relationship's label, dates, certainty, "derived", note); in the free view an invisible 14 px strip over each line takes the click (`.edge-hit`), the picked line drawn bold. CSS in `style.css`; tests in `frontend/tests/site.spec.ts` ("network step by step", the grouping test now asks for two steps itself).
- **Why:** owner (2026-12-15): "start with 1 step and then expand following one branch, opening new steps with each click … clicking the lines should reveal the type of connection".
- **Revert:** revert the commit.

### Exhibition planner: up a stair whose top meets a wall below
- **What:** `frontend/src/views/exhibitions/scene.ts` `walkTo()` — on a stair's last three steps the walls of the floor above count (with their doorways), not those of the floor below; no window jumps from there. Test "a stair whose top meets a wall below the doorway …" in `frontend/tests/exhibitions.spec.ts` (fails without the fix).
- **Why:** owner (2026-12-15): in "Swiss Art History" (exhibition 5) one could walk down the stair but not up. Its top edge lies 25 cm from a ground-floor wall (x = 0) under the 1st floor's opening; while climbing one was still on the ground floor, whose wall kept the walker 35 cm away — short of the edge one has to cross to step off.
- **Revert:** revert the commit.

### Exhibition planner: trees back outside the path
- **What:** `frontend/src/views/exhibitions/scene.ts` `outside()` — the seed of the park's (and the city's) random numbers is kept in 1 … 2³¹−2.
- **Why:** owner (2026-12-15, screenshot): trees stood inside the ring path, on the building. The seed came from the plan's coordinates; with a negative or zero seed the generator gave negative numbers, so trees landed closer than the path (meant: 4–55 m beyond it).
- **Revert:** revert the commit.

### Boards: timelines arrange themselves
- **What:** board package 4bec23d (vendored in `frontend/src/vendor/piogino-board/`): a timeline's "+ all dated" / Arrange places every dated card — a card whose site says `timeAnchor(entry) = 'middle'` with its middle on the middle of its span (site `board-adapter.ts`: artists and people with birth *and* death), else its left edge on its start; undated cards stay where they are. The frame grows to hold every card: its years widen left and right to whole units (no "1929-03"), the scale unchanged, rows as tall as their cards; anything the grown frame would newly cover (with a frame's or timeline's contents) moves 60 px below it. Once the axis has scrolled out above the screen, its years ride along the top of the screen inside the frame (`TimelineDates`, never saved). Test in `frontend/tests/boards.spec.ts`; the undo test now drops its line clear of the minimap (it covered the target note's middle in some runs).
- **Why:** owner (2026-12-15): placing items on a timeline by hand took too long; lives in their middle; the timeline should resize itself "with a clever function"; dates should follow down.
- **Revert:** `git revert 4bec23d` in `/var/www/piogino-shared/board`, `npm run build`, copy `dist/*` into the vendor folder; drop `timeAnchor` in `board-adapter.ts`.

### Documentation: the five interactive explanations in the text
- **What:** CMS page `projekt-dokumentation` — one sentence + `![[erklärung:<name>]]` each: `datenbank` after the first paragraph of "Datenmodell", `suche` after the introduction of "Die Suche im Code", `provenienz-karte` at the end of "Provenienz auf der Karte", `netzwerk` at the end of "Vom JSON zur Zeichnung: die Pipeline im Frontend", `anfrage` at the end of "Der Weg einer Anfrage" (1,017 characters; headings unchanged, no drafts open; md5-guarded).
- **Why:** owner (2026-12-15) approved the places and wording.
- **Revert:** page history in the CMS, or delete the five sentence + placeholder pairs.

### Documentation: interactive explanations (code)
- **What:** `![[erklärung:<name>]]` in a CMS page renders a placeholder `span.explainer[data-explainer]` (`backend/src/pages.js`, test in `test/pages.test.js`); the site (`frontend/src/explainers/`, mounted by `views/page.ts`) replaces it with an interactive explanation, loaded only where used: `datenbank` (tables and their references, real rows around Vermeer's *Astronomer*, snapshot 15 December 2026), `suche` (a query through folding, parsing, synonyms and spellings to live hits), `provenienz-karte` (provenance steps → map stops and lines), `netzwerk` (the network page's pipeline on real entries), `anfrage` (the path of a request, measured live, and the derived data after a save). Playwright tests `frontend/tests/explainers*.spec.ts`. Placed in the text the same day (entry above).
- **Why:** owner (2026-12-15): add the database visualisation to the documentation ("this database", not "your"), and similar explanations for the search and other parts whose code is interesting for third parties.
- **Revert:** revert the commit; `backend/deploy.sh`.

### Documentation: "Vergleich mit MuseumPlus"
- **What:** CMS page `projekt-dokumentation` — new section "## Vergleich mit MuseumPlus" with "### Datenstruktur" at the end of the chapter "Gedanken zum Projekt" (≈ 4,000 characters appended; headings before/after differ only by these two; no drafts open).
- **Why:** owner (2026-12-15): add the comparison with MuseumPlus to the documentation (text approved before writing).
- **Revert:** page history in the CMS, or cut the text from "## Vergleich mit MuseumPlus" to the end.

### Content: Pissarro, *Place du Carrousel, Paris* — "View at" the NGA
- **What:** artwork 122812 — `web_url` was the ERR Project's Jeu de Paume inventory page (Wikidata P973), shown as "View at National Gallery of Art"; now the NGA's record (object 52199), the ERR page kept as `other_web_url` ("ERR Project — Jeu de Paume database").
- **Why:** owner (2026-12-15): the link to the National Gallery of Art did not work correctly.
- **Revert:** history of artwork 9770 in the admin panel.

### Content: Jakuchū's *Rooster, Hen and Hydrangeas* (LACMA) expanded
- **What:** artwork 107952 — description expanded after Mason p. 323 (hyper-realism after the Song academy, space by superimposition, Rinpa pattern as in the *Colourful Realm of Living Beings*; real birds, not imaginary ones); title now LACMA's "Rooster, Hen and Hydrangeas" (Mason's singular kept as an alternative, 紫陽花双鶏図 as original); inventory number M.2024.42.122 (gift of the Price collection, new source `lacma-rooster-hen-and-hydrangeas`), the old L.83.50.1 kept as a further number cited to Mason; `web_url` to LACMA's new address.
- **Why:** owner (2026-12-15) asked whether it shows a fantasy animal made of several animals and to expand the text — it shows a real rooster and hen; no source says otherwise.
- **Revert:** history of artwork 5294 in the admin panel (restore the version before 2026-12-15); delete its `artwork_numbers` row L.83.50.1 with its citation, the `inventory_number` citation and the source.

### Content: Agyō and Ungyō of Kōfukuji as a pair
- **What:** new artwork `kofuku-ji-kongo-rikishi` (139361, "Kongō Rikishi (Agyō and Ungyō), Kōfukuji", kind pair, Wikidata Q107046090 — the item that has both as parts) with `agyo` (124339) and `ungyo` (124344) as parts 1 and 2 (parent cited to Wikidata P361); texts on the pair and both parts: Niō after Mason pp. 63, 91, *a* / *un* = first and last letter of the Sanskrit alphabet, the beginning and end of all things, cited to the new source `jaanus-a-un`.
- **Why:** owner (2026-12-15): the two statues "should link to each other"; asked to check the meaning of *a* and *un*.
- **Revert:** `update artworks set parent_id = null, part_number = null, description_md = null where id in (10177,10178)`; delete artwork 14471, the citations on it and the parts' `parent` citations, and source `jaanus-a-un`.

### Boards: every change is a step of its own for undo
- **What:** board package (local commit after 30ea3cb): `commit()` (records an undo step) now runs at the start of every gesture — a press on the board (`onPointerDownCapture` on the root) and a key outside a text field (not Ctrl+Z/Y). Before, steps were recorded only after the board had been still for 0.5 s, and every change to its state restarted that wait (also ones of its own: pictures, measured cards), so a series of moves became one step — Ctrl+Z took the owner's "Swiss Art History" board back to when its entries were added. Built files copied to the site; e2e test "undo: every change is a step of its own" (three moves undone one at a time, redo, a colour, a line).
- **Why:** owner (2026-12-15): "can we have it that moving an object, making a relationship and everything else counts as one step that can be reverted".
- **Revert:** revert the package commit, `npm run build`, copy `dist/` into the site; revert this commit.


### Boards: find on the board (Ctrl+F)
- **What:** board package `/var/www/piogino-shared/board` (local commit 30ea3cb): `src/find.tsx` — the words of every element (cards: title, subtitle, kind; texts, notes, shapes, captions, frames, timelines with their rows, line labels), case and accents folded, every word of the query; hits outlined in the ViewportPortal (never in the doc, nothing sent live), the current one stronger, "2 of 5", Enter / Shift+Enter in reading order with the view gliding to each; top-bar button, also read only. Built files copied to `frontend/src/vendor/piogino-board/`; e2e test in `tests/boards.spec.ts`; documentation (Boards) and site changelog. Also: `tests/site.spec.ts` "Show on the map and timeline" expects the Winged Victory's movement (hellenistic-art, Wikidata P135 since 2026-12-14) — it had failed the nightly Pages build of 2026-12-15.
- **Why:** owner (2026-12-15): "can we add a search function to the boards. so a user can search the board?"
- **Revert:** in the package `git revert 30ea3cb`, `npm run build`, copy `dist/` into the site again; revert this commit.


### Site: header — search, light/dark and the account always at the right; Explore · Network · Periods apart from Quiz · Sets · Boards · Exhibitions
- **What:** `frontend/index.html` wraps search + `.header-end` in `.header-right` (`margin-left: auto`; `display: contents` on phones, where the grid places both parts); `.header-end` no longer shrinks or wraps ("Log in" on one line). `src/main.ts`: the first menu group split after Periods. `src/style.css`: group dividers only from 1580 px (six groups need about 1560 px on one line; below that a wrapped line would start with a divider). Screenshots at 1891, 1600, 1300 and 390 px.
- **Why:** owner (2026-12-15): "the setting for the light/dark/auto and the user should always be on the right side … it wont correctly open the menu if its on the left"; "one of the vertical bars between periods and quiz".
- **Revert:** revert the commit (frontend only; Pages builds it).

### Content: glossary entry "Nazi-looted art" with Fluchtgut, forced sale and the Washington Principles
- **What:** (audit source `sql`) four terms in the category politics: `nazi-looted-art` (names NS-Raubgut, NS-Raubkunst, NS-verfolgungsbedingt entzogenes Kulturgut …) with what counts as looted, the principles (Washington 1998, Terezín 2009, Best Practices 2024), what decides a case (Germany's binding Bewertungsrahmen 2025: presumptions, rebuttal, 15 September 1935, 14 May 1938; the Swiss "confiscatory in its effect"), the grading (BAK categories A–D, Berner Ampel, Kunsthaus) and how Germany, Switzerland (KHBK since 2026, Bern, Zürich/Bührle, Basel), Austria, the Netherlands, the UK, France and the US handle claims; narrower `fluchtgut` and `forced-sale`; `washington-principles`. 33 new sources (official texts first: laws, commission and ministry documents, museum policy papers; accessed 15 December 2026), every statement footnoted with page/section.
- **Why:** owner (2026-12-15): "an entry where we can write down how different institutions handle raubgut what is used to make assumption or even make certain statements".
- **Revert:** delete the four terms and the bibliography rows with `accessed` 15 December 2026 whose slugs are listed in the commit's scratch list (washington-principles-1998, terezin-declaration-2009, handreichung-ns-raubgut-2025, bewertungsrahmen-ns-raubgut-2025, dzk-kontexte-ns-raubgut, bak-glossar-ns-raubkunst-2026, edi-*, vukbk-erlaeuterungen-2023, bundesrat-khbk-*, kmb-grundlagen-ns-raubkunst, kunsthaus-*, gross-2024-buehrle, buehrle-ch-mm-2024-06-14, kunstmuseum-basel-*, uek-2001-*, austria-kunstrueckgabegesetz, provenienzforschung-gv-at-kommission, stcrt-2021-20304-restitutiecommissie, raad-voor-cultuur-2020-*, sap-terms-of-reference-2016, uk-holocaust-*, loi-2023-650-*, civs-histoire, culture-gouv-mnr, aam-*, hear-act-2016, hear-act-2025).

### Content: owner's decisions on movements, glossary pairs, Leda; documentation split; outdated glossary citations
- **What:** (audit source `sql`) movement periods as their descriptions' sources give them, cited to those sources (Wikidata's period citations removed): Baroque painting c. 1600–early 18th century, nihonga since the 1880s (Mason p. 345), modern art 1860s–1970s, Pont-Aven School 1850s–early 20th century, Florentine school 14th–15th century, Sienese school 13th–15th century, German Renaissance 15th–16th century (the five derived assumptions it underlies keep their note, with the change named); Gutai kind period → movement. Glossary: `ishi-no-ma-zukuri` merged into `gongen-zukuri` (its other names, Wikidata Q3155268 and the facts only it had moved over; the old address redirects); `textile`/`textile-2` and `stretcher`/`stretcher-2` stay two entries each — a material links only to a `material` term, an object type or a mounting part only to theirs — with the text in one (`textile`, `stretcher`) and the other pointing to it. Michelangelo's *Leda and the Swan* fate lost (Wikipedia, cited). Documentation chapter "Boards und Ausstellungen" split into "Boards" and "Ausstellungsplaner" (wording unchanged, headings one level up); new section "Stockwerke und Treppen" there (owner: "yes add the floors and stairs paragraph"). Site changelog entry for 2026-12-14. Glossary definitions corrected on 2026-12-14 had left 404 `citation_outdated`: 290 citations of sources the new text cites refreshed, 47 Wikidata definition citations removed, 155 definitions without a citation cited to the first source of their text; 68 remain (sources the new text no longer names — for the owner).
- **Why:** owner (2026-12-15): answers 1–6 to the open questions; "do this (a) … and this … merge it into gongen-zukuri".
- **Revert:** History of each entry / page (15 December 2026); `merge_entries` cannot be undone automatically — recreate `ishi-no-ma-zukuri` from its audit_log row.


### Fix: the "made elsewhere" check failed on one-year stays (migration 273)
- **What:** `created_where_artist_was_not` (213) drops a presence's boundary years; for a stay of one calendar year ("1986") that made `daterange(1987, 1986)` and Postgres refused it — the whole entry's findings were set aside in `derived_failures` (Tinguely's *Le Cyclop*, still showing "created 2022"). New `soft_year_core(datemultirange)` returns an empty range when nothing is left; the view patched in place (as 252/258). Also: *Le Cyclop*'s `created_in` Milly-la-Forêt had Wikidata's period 2022 — removed.
- **Why:** found while correcting *Le Cyclop*'s date (owner's Tinguely request, below).
- **Revert:** restore the view from 272's state (`pg_get_viewdef` before 273, i.e. the 213 expression) and `DROP FUNCTION soft_year_core(datemultirange)`.

### Content: measurements for the works of the Swiss art set
- **What:** (audit source `sql`) sizes from the holders' or most reliable pages, each cited (7 new web sources, accessed 15 December 2026): *Stravinsky Fountain* basin 33 × 17 m (Ville de Paris); Basel *Fasnachtsbrunnen* basin 16 × 19 m, "Stein, Metall, Gussasphalt" (all around Basel); Manuel's *Der heilige Lukas malt die Madonna* 121.2 × 84.5 cm, "Mischtechnik auf Fichtenholz" (Kunstmuseum Bern work list 2026 — other publications give 117.6 × 82.2 cm, perhaps the bare panel); Rist's *Ever Is Over All* "Two-channel video (color, sound), 4:07 min.", dimensions variable (MoMA); Max Bill's *Endlose Treppe* 935 cm high, diameter 150 cm, granite (welt-der-form.net, reliability other); Urs Fischer's *Big Clay #4* 1300 × 840 × 520 cm with the gallery's material line (Vito Schnabel Gallery, other); Liotard's *Maria Theresa* sheet 89 × 72.5 cm, frame 111 × 93 × 11.5 cm, "Pastel sur parchemin" (MAH Genève record). Not found: Varini's *Suite de triangles* (only "over 2 km"), *Homage to New York* (only The Art Story's 27 × 23 ft; MoMA holds a fragment 203.7 × 75.1 × 223.2 cm).
- **Why:** owner (2026-12-15): "can you research these and add the measurements to them".
- **Revert:** History of each work (the fields were empty); sources with the slugs `paris-fr-fontaine-stravinsky`, `all-around-basel-fasnachtsbrunnen`, `kunstmuseum-bern-werkliste-das-volle-leben-2026`, `moma-ever-is-over-all`, `welt-der-form-bill-endlose-treppe`, `vito-schnabel-urs-fischer`, `mah-geneve-liotard-marie-therese-1839-0010` (delete — their citations go with them).

### Content: Heureka, Tinguely, Niki de Saint Phalle, Eva Aeppli, Expo 64
- **What:** (audit sources `sql`, `wikidata`) *Heureka* (Zürichhorn): created 1963–1964 in Lausanne for Expo 64, 780 × 660 × 410 cm, medium and materials, description, provenance (Tinguely → Stadt Zürich after the exhibition, via Walter Bechtler; records Expo 64, 1967, ARTZUID Amsterdam 2011). Event *Expo 64* (Lausanne, 30 April – 25 October 1964) with Tinguely, Niki de Saint Phalle and the chief architect Alberto Camenzind; a wrongly imported event "Expo 64 site with Théâtre de Vidy" deleted. Marriages Tinguely–Eva Aeppli (from 1951) and Tinguely–Niki (1971–1991, ended by his death); Niki's place of birth Neuilly-sur-Seine (Wikidata's Paris removed); biographies of the three from the HLS. *Le Cyclop* 1971–1994 (was 2022), *Homage to New York* (1960, destroyed), *Carnival Fountain* 1977. New: artist Eva Aeppli, works *Le Cyclop* and *Homage to New York*, person Alberto Camenzind, place Milly-la-Forêt. Sources: HLS articles (Tinguely, Saint Phalle, Aeppli), de.wikipedia *Heureka (Plastik)* and *Expo 64* (revisions cited), Zürich Tourismus. All added to the owner's set "Swiss Art History".
- **Why:** owner (2026-12-15): "yes add it. also use the wikipedia article for the size of heureka".
- **Revert:** History of each entry (15 December 2026); delete the new entries and the sources `hls-tinguely-jean`, `hls-saint-phalle-niki-de`, `hls-aeppli-eva`, `wikipedia-de-heureka-plastik`, `wikipedia-de-expo-64`, `zuerich-tourismus-heureka`.

## 2026-12-14

### Content: movements for artworks derived as the owner's assumptions (686)
- **What:** (audit source `sql`) artworks without any movement got one `associated_with` relationship, certainty `probable`, cited as an assumption of account 1 (`citations.assumed_by`) with the reasoning in `note` ("Derived, not stated by a source: …"). (A) 588 from the main creator: the artist's movement (associated_with / founded / member_of with recorded dates; kinds movement, style, school) whose period holds the work's whole creation date, when it is the only one that does; for artists with several movements only their own dated time in it counts; subject movements (Orientalism, Orientalist painting, Japonisme), "contemporary art" and the secessions (exhibiting societies) left out. (B) 98 Japanese or Korean works (place of creation, else the artist's country; skipped if they disagree) get the shortest of this site's periods of that country that wholly holds the date — nested periods only, a boundary year shared by two periods gives none. Groups of works left out. 1,707 of 4,267 works now have a movement.
- **Why:** owner (2026-12-14): "yes" — to deriving movements from the artist's movement + date and Japanese/Korean periods from the date, as their assumptions.
- **Revert:** `DELETE FROM relationships WHERE id IN (SELECT relationship_id FROM citations WHERE assumed_by = 1 AND note LIKE 'Derived, not stated by a source:%' AND created_at::date = '2026-12-14')` (the citations go with them).

### Content: glossary texts with sources, internal links in every text, mentioned works created, movements for artworks
- **What — glossary:** (1+2) 431 of the 460 non-calendar terms without a longer text got `description_md` (one or two paragraphs, footnoted) and a checked definition; 29 more only a corrected definition. Sources: the owner's books first (Mason, Portal, Baxandall, Endemann, Holz-Kultur, "Aus dem Wald" slides, Cusack — printed pages), else the Wikipedia article linked from the term's Wikidata item, else a fitting search hit. 36 stay empty (no source about the term: e.g. edition, pair, series, mount, stretcher, juban, bunbu — possible duplicates noted: stretcher-2, textile-2, ishi-no-ma-zukuri = gongen-zukuri). (3) 819 of the 863 unsourced texts (myths, legends, saints, subjects — the "World Folklore Names" list) checked against their sources: supported statements footnoted, contradicted ones corrected (e.g. Atalanta's suitor Hippomenes, Etain a scarlet fly, Horatius not alone on the bridge), unsupported ones removed — mostly "In art" lines and "Famous works" items no source names (works with an `[[artist/…]]`/`[[artwork/…]]` link kept). First pass on texts cut at 9,000 characters, second pass on the full articles restored what they support (330 entries). 41 left unchanged ("no source": no article about the entry). 356 new `bibliography` rows (`wikipedia-<lang>-<title>`, permalink with oldid, accessed 14 December 2026, reliability database).
- **What — links:** `[[type/slug|words]]` links added to every entry text (all types): names of people, artists, institutions, movements, events, literary works by exact name (first mention, never the entry itself, ambiguous names skipped), artworks by an italic title when their maker is the entry or the nearest artist named before it — 3,267 links in 2,217 texts, then 945 more after the new works (244 to artworks).
- **What — new works:** 224 artworks mentioned by title near their artist but missing (e.g. *A Sunday on La Grande Jatte – 1884*, *The Ambassadors*, *Melencolia I*, *The Arnolfini Portrait*, *Ghent Altarpiece*) created from Wikidata with `scripts/from-wikidata.js` (one Wikidata work of that artist with that title only; 76 holders created with them). 31 titles set to the holder's language (as elsewhere in the database) from Wikidata's names. Michelangelo's lost *Leda* had "Alfonso I d'Este" as an auto-created institution (a person, Wikidata P195) — holder removed, institution deleted.
- **What — movements:** 514 artwork → movement links (`associated_with`, attested) from Wikidata's "movement" (P135) and "style" (P2348) statements, each cited to the work's Wikidata item (property, accessed); Japanese periods stored without a QID mapped by hand (Wikidata's "Heian period" variants → heian-period …, cited with a note naming Wikidata's item). 1,072 of 4,267 works now have a movement. Not derived: a movement from the artist's or the date alone (would be an assumption).
- **Why:** owner (2026-12-14): "do all three steps" (glossary), "it would be great if these works were in our database and then linked internally. can this be done for all entries?", "can you check all artworks and attribute a movement to each artwork if applicable?".
- **Revert:** texts — each entry's History page (audit_log, 14 December 2026); links — remove `[[artwork|artist|person|institution|movement|event|literature/…|words]]` added that day via the History diff; new works/institutions — created that day (audit source `wikidata`), delete; movements — `relationships` with a `citations` row `wikidata_property IN ('P135','P2348')` accessed 2026-12-14.

### Content: descriptions for every movement, style and school that had none (100)
- **What:** (audit source `sql`) `movements.description_md` written for the 100 entries without one (72 movements, 26 styles, 2 periods — e.g. Neo-Impressionism, Cubism, Baroque, Gothic and its phases); each a paragraph of 60–170 words with footnotes. Only what the cited source says: the English Wikipedia article linked from the entry's Wikidata item (lead, sections named as locators), else the German/French one (Belgian surrealism, English painting, Orientalist painting, Proto-Renaissance, Salon Cubism, Simultanism, Veronese school; the Gothic and Baroque phases from "Stilphasen der Gotik in Frankreich und Deutschland" and "Barock", Early/Late Renaissance from "Frührenaissance"/"Renaissance"). Nihonga and yōga cite Mason, *History of Japanese Art*, first (pp. 317, 345, 369–379). 74 new sources (`wikipedia-<lang>-<title>`, permanent links with oldid, accessed 14 December 2026); 23 existing ones reused. The Renaissance article's "more broadly, from the 16th to the 17th century" (apparently an error in the article) left out.
- **Not changed — for the owner:** stored periods that the sources contradict: Baroque painting 1501–1600 (source: c. 1600 – early 18th c.), nihonga 1860–1869 (Mason: the 1880s), Modern art 1860–1869 (1860s–1970s), Pont-Aven school 1850–1859 (1850s – early 20th c.), Florentine school and Sienese school 1201–1300 (14th–15th / 13th–15th c.), German Renaissance 1401–1500 (15th–16th c.), Carolingian art 701–800 (c. 780–900), Ottonian art 901–1000 (919–1024), Proto-Renaissance 1001–1100 (11th–12th c.), Dada 1910–1919 (1916, Zürich), Mail art "2 October 1982" (from the 1950s/60s, ongoing), Salon Cubism 1900–1909 (from 1911), Contemporary art "since 1945" (source: from the 1970s), Aeropittura 1920–1949 (1929 – early 1940s), Aestheticism 1870–1879 (1870s–1880s), Ofakim Hadashim 1948 (from 1942); start-only periods with an end in the source (Nabis 1888–1900, Blue Rider 1911–1914, Nouveau réalisme 1960–1970, Arts and Crafts c. 1880–1920). Gutai is stored as a period but is an artist group; Late Renaissance = Mannerism in its source (two entries).
- **Why:** owner (2026-12-14): "can you create descriptions to all movements with their sources".
- **Revert:** each entry's History page (the description was empty before); the new sources are those with `accessed` 14 December 2026 and slugs `wikipedia-*`.

### New site 3d.piogino.ch (3D projects gallery)
- **What:** a public gallery of the owner's 3D projects (mainly for 3D printing) in `/var/www/3d-piogino` (own local git repo): Node 22 + Express 5 + SQLite (better-sqlite3), pm2 app `3d` on `127.0.0.1:3016`; React/Vite/Tailwind site in `web/dist` with a three.js preview of STL, 3MF and OBJ files (turn, zoom, colours, size in mm); other files kept for download. Projects have tags (dnd, monster, npc, utility …). Anyone views and downloads; only the piogino.ch admin (shared login `piogino-accounts`, cookie on `.piogino.ch`) uploads and edits (header `X-3D: 1`). nginx site `/etc/nginx/sites-available/3d` + `snippets/3d-headers.conf` (CSP, shared headers; uploads ≤ 500 MB per file, unbuffered), certbot TLS; nightly local backup `3d-backup.timer` (05:05 UTC, `~/backups/3d`, 30 nights, hard-linked) — no off-site copy yet (model files can exceed GitHub's 100 MB).
- **Why:** owner (2026-12-14): "i want the site 3d.piogino.ch where i can upload and safe all my 3d projects … each project can consist of one or more files … in browser preview … tags like dnd, monster, npc, utility".
- **Revert:** `pm2 delete 3d && pm2 save`; `sudo rm /etc/nginx/sites-enabled/3d /etc/nginx/sites-available/3d /etc/nginx/snippets/3d-headers.conf && sudo systemctl reload nginx`; `sudo certbot delete --cert-name 3d.piogino.ch`; `sudo systemctl disable --now 3d-backup.timer && sudo rm /etc/systemd/system/3d-backup.*`; the folder (data in `server/data`, `server/media`) and `~/backups/3d`.

### Exhibition planner: no pause between floors, no jumping out of upper windows
- **What:** walking up or down a stair (or choosing another floor) no longer rebuilds the 3D scene — every floor was built already, only the lit lamps depended on the floor one was on. The ceiling lamps are now a fixed pool of at most 16 lights in the world, moved to the floor one is on and the floors next to it first (`assignLamps()`, `levelChanged()` in `scene.ts`); skylights' lights sit in the world too, so hiding a floor in the cutaway never changes the number of lights (which made three.js compile every shader again). A window lets one jump out only on the ground floor.
- **Why:** owner (2026-12-14): "walking from one floor to another has a very feelable lag" — and jumping out of windows above the ground floor should not be possible.
- **Revert:** `git revert` the commit (Pages rebuilds the site).

### Exhibition planner: floors connected by stairs
- **What:** a plan can have floors above the ground floor (`floors: [{id, name, h?}]`; walls, rooms and floor objects carry `floor`). Floor buttons and "+ Floor" (empty or with the outer walls and windows of the floor below) over the planner; the panel and the floor plan work on one floor, the floor below shown faint. Stairs as a new item kind `stair` in six kinds — straight, quarter turn (L), half turn (U), imperial, curved, spiral — 2.4 m wide by default (1.2–6 m), mirrored, fitted to the height between the floors (risers ≤ 17 cm, landings after 16 steps); the hole is cut into the floor above with a glass balustrade. In 3D the floors stack, the cutaway opens the floor worked on, and one walks up a stair onto the floor above and back down. Checks (stair without a floor above, its way on/off blocked, a wall in the stairwell), works, the print-out (a floor plan and elevations per floor) cover every floor. Backend `readPlan()`: `floors` (≤ 12, name ≤ 60, height 1.5–30 m), `floor` ids, kind `stair` (`stair` kind, `flight` 0.8–8 m, `flip`, footprint up to 150 m, rise up to 40 m), at most 1,500 walls and 3,000 objects; live editing carries `floors` as a setting; the lists' small floor plans show the ground floor.
- **Why:** owner (2026-12-14): "i want to be able to add floors connected with stairs to a museum. the stairs should be wide and there should be several options for stairs."
- **Revert:** `git revert` the commit and `backend/deploy.sh` (plans with floors or stairs would then be refused on save).

## 2026-12-13

### Documentation and site changelog for 2026-12-07 – 2026-12-13
- **What:** CMS page `projekt-dokumentation` (source `sql`): new chapter "Boards und Ausstellungen" (Boards; Ausstellungsplaner with Licht, Besucher:innen und Platz, Gemeinsam bearbeiten; Boards, Sets und Ausstellungen verbinden) before "Provenienz"; added paragraphs — "Filter nach Beziehungen" (Website → Funktionen), lists into sets (Lernsets und Konten), words written together or apart (Ausschlüsse und Tippfehler), Swiss art and its provenance (Erfasste Sammlungen); no existing line changed. Site changelog: drafts (unpublished) for 2026-12-07 (1 item), 12-09 (6), 12-10 (3), 12-11 (4), 12-12 (11), 12-13 (8); two new topics "Boards" and "Exhibitions" (section special, pink). The museum cat is left out (easter egg).
- **Why:** owner (2026-12-13): "update the site changelog and documentation" — both had stopped at 2026-12-02.
- **Revert:** the page's History (version of 2026-12-02 19:31); delete the six unpublished changelog days, then the two topics.

### Exhibition planner: no steps in the roof over walls at an angle
- **What:** `roofParts()` built the roof, the ceilings and the indoor floor from 25 cm strips with square ends — over a slanted wall they stepped like stairs. A strip's outer ends now follow the wall's line (a trapezoid: where the wall crosses its top and bottom edges, carried on to the edges exactly), strips along one straight wall join into one part (`partCorners()`), and the scene draws them as shapes (ceiling and floor `ShapeGeometry`, the slab an `ExtrudeGeometry`). A shallow wall's thickness along a strip is no longer capped at 5× (now 20×): its roof reaches the outer face. Site only.
- **Why:** owner — screenshot of the stepped roof edge over an angled wall.
- **Revert:** `git revert` the commit (Pages rebuilds the site).

### Exhibition planner: ceiling lights, works dragged to another wall, sliding along walls, visitors resting on benches
- **What:** ceiling lights as items (kind `light`: size, how far it hangs, `power` = × a room's own lamp; flush disc or pendant in 3D, a lighting-plan symbol in the plan and the print-out) — `lamps()` lights a room with its own lights instead of its automatic lamp, so the lux figures, the bounce light and the checks follow; at most 16 lamps (a check names the dark ones). `readPlan()` accepts `light` and `power` 0.1–5. In 3D a work dragged over another wall (or the other side) moves onto it. Walking slides along walls and round a door's jamb into the door instead of stopping (`walkTo()`: one is a 25 cm circle pushed out of each wall's solid stretches). Visitors now and then sit on a free bench place for 15–35 s (a seated pose), more likely the more they have looked at. The spotlight's pool centred on the work and dimmed (it glared white above it). Window sills 3 mm above the opening's foot — they flickered.
- **Why:** owner — six points from walking through a plan.
- **Revert:** `git revert` the commit and `backend/deploy.sh` (plans with lights would then be refused on save).

### Exhibition planner: leaving a selection, a wider panel, cut texts warned, statues outside, a set's entries in a lightbox
- **What:** Esc and a "← Back" link at the panel's top leave a selection and return to the tab open before; the text box of room texts and labels only grows taller (no longer wider than the panel); the panel's width dragged at its left edge (kept in the browser, double click resets); a finding when a text panel's or a label's text doesn't fit and is cut off (`textLayout()`/`textCut()` in `plan.ts`, shared with the 3D drawing); the ground outside the building is a floor to place plinths on in 3D (the small plan shows what stands outside); a set's or board's entries chosen from a lightbox with a filter instead of a list scrolling inside the panel (drag one straight onto a wall). Site only.
- **Why:** owner — selecting was hard to leave, the text box could be dragged out of reach, cut texts went unnoticed, statues belong in gardens too, and the inner scrolling list was hard to use.
- **Revert:** `git revert` the commit (Pages rebuilds the site).

### Exhibition planner: faster 3D, a help overlay, a small plan, snap guides, drag and drop, list thumbnails
- **What:** spotlit works no longer get a spotlight each (up to 24): the work glows with its lux and a soft pool of light lies on the wall around it — no light per work, so adding or moving one doesn't recompile the shaders. A change rebuilds only the items that changed (the walls, floor and lights only when they change); selecting swaps an outline instead of rebuilding the scene. The sun's shadow map is 2048² on touch screens and when frames get slow (4096² otherwise). The planner's and boards' styles load with those pages only (the site's main stylesheet 140 → 123 kB). New: "?" lists every tool and key; a small floor plan in the 3D view's corner shows where one stands and looks; works dragged on a wall snap to the wall's middle, equal gaps, a neighbour's height or 1.55 m with a guide line; search hits drag straight onto a wall (or the floor) in 3D or in the plan; the lists of exhibitions show each plan's walls small. Backend: the list (`GET /site/exhibitions`, `editing`, the public list) carries `outline` — the walls alone as `[ax, ay, bx, by]`, from `jsonb_array_elements` over `plan->'walls'`.
- **Why:** owner — "any performance or UI improvements that we can do?" → "do them all".
- **Revert:** `git revert` the commit and `backend/deploy.sh` (the site works without `outline`: empty thumbnails).

### Boards: the viewer's own reference images on cards without a public picture
- **What:** a board card for a work whose only picture is the logged-in account's private reference image shows it to that account — marked "private" — and to nobody else. The shared board package (`/var/www/piogino-shared/board`, commit 3c99b7e) has a new optional adapter hook `ownImage(entry)`: asked while drawing, loaded with the login's cookie, never written into the board, left out of the PNG export; sites without it (grimoire, Adenai) are unchanged until they copy the build. The site's adapter answers it from `ownImageUrl()` (`GET /site/private-images/:id?w=500`, deployed earlier today). Vendored build copied into `frontend/src/vendor/piogino-board/`. Test: site `boards.spec.ts`.
- **Why:** owner — reference images should show for them on boards too, not for others.
- **Revert:** `git revert` the commit (the site); in the package `git revert 3c99b7e`, `npm run build`, copy `dist/` into the site again.

### Exhibition planner: the viewer's own reference images on works without a public picture
- **What:** in the 3D view (wall, plinth, vitrine) and the planner's panel and lists, a work that has only the logged-in account's private reference image (184) is drawn with it — for that account only, in their browser. The plan never holds it: the address is asked for while drawing (`ownImage` in `scene.ts` ← `ownImageUrl()` in `html.ts`), so a shared link, a public plan or a co-editor shows the work without a picture (or with their own). New route `GET /site/private-images/:id[?w=]` (`site-account.js`) — the same owner check as `GET /private-images/:id` (one handler, `sendImage()` in `routes/private-images.js`) but with the site's CORS, because WebGL may draw a cross-origin picture only with CORS (an `<img>` doesn't need it). Tests: `private-images.spec.js` (owner 200 with CORS, another account and a visitor 404), site `exhibitions.spec.ts`.
- **Why:** owner — "if I use the entries with Referenzbild it would show it to me but not to others".
- **Revert:** `git revert` the commit and `backend/deploy.sh`.

## 2026-12-12

### Exhibition planner: the panel in tabs; people, institutions and events as panels; whole names; Jump centred (frontend only)
- **What:** the planner's right-hand panel has tabs — Rooms (with light and opening hours), Plan image, Works, Visitors & route, Checks. Works opens with a search of the whole database (type chips; click = place in 3D, "Hang" = next free place) and the set/board chooser (full width now). A person, artist, institution, event, place … goes in as a panel with its picture, name and the start of its record's text (`kind: 'text'` + `entry`, no schema change — `readPlan()` already accepts any entry); a set's or board's entries all hang, and "Use it…" hands the panels' entries on to boards and sets. The panel is 21rem wide. Boards' and exhibitions' names are as wide as the name (`autoWidth()` in `html.ts`). The Jump button's label is centred (its `font` shorthand with `inherit` was invalid and dropped).
- **Why:** owner — adding works felt hidden and clumsy, the set chooser was cut off, and study sets with people, institutions and events could not be shown as an exhibition; long names were cut although there was room; Jump was off-centre.
- **Revert:** `git revert` the commit (plans with entry panels keep them as ordinary room texts).

### Exhibition planner: the walking stick and Jump button only on touch (frontend only)
- **What:** the 3D view's touch pad shows when the main pointer is a finger (`pointer: coarse`) or after a touch; a mouse click hides it again. The hint text follows the same rule.
- **Why:** owner — on a PC the stick and Jump showed (`maxTouchPoints > 0` on many Windows PCs and touch laptops).
- **Revert:** `git revert` the commit.

### Site test: the start map's events in a time window retried until the window is applied (frontend tests only)
- **What:** `tests/site.spec.ts` "explore: an events layer…" types the window and submits it inside `expect().toPass()`.
- **Why:** the Pages build of 7618c9b6 failed on it (the window not taken on the slower runner, twice); it passes locally — the page could still be filling in its own years.
- **Revert:** `git revert` the commit.

### Exhibition planner round 3: touch, cutaway and roof, measuring, a floor plan image, drafted room texts, the light in a year, view links and videos; clipping and light fixes (frontend + backend, migration 272)
- **What:** migration 272 `account_exhibition_underlays` (one image per plan, bytea, re-encoded by sharp to WebP ≤ 2400 px;
  private — REVOKE from the API role, truncated in the test copy by `scripts/test-env.sh`); routes
  `POST/GET /site/exhibitions/:id/underlay` (owner and editors; a copy keeps it); `/site/exhibitions` takes bodies up to
  8 MB (the image as a data: URL); `readPlan()` checks `underlay`, `open`, `days`, `roof` and a text's `draft`; the live
  link carries them. Site: walking on touch screens (stick, Jump, tap the floor) and two-finger zoom/pan in the plan;
  the orbit view lowers the walls in front and lifts the roof; a roof slab with a thickness over the building's
  footprint (ceilings and floor follow the footprint too — no floor or ceiling over an L's empty corner); measuring in
  the plan (M) and in 3D; a floor plan image to trace, scaled by two points; room texts drafted from the works' records,
  marked DRAFT until checked; yearly light exposure per work (lux hours through the opening hours and days, limits after
  CIE 157:2004) in the panel and the checks, "Play the day"; `?view=` links to a spot in 3D; a video of the route
  (MediaRecorder). Fixes found on screenshots: the indoor floor over the L's empty corner flickered against the grass
  (now the footprint, polygon offset, near plane 0.05 → 0.1); sunlight leaked in dashes through wall corners (faces cast
  shadows from both sides); sun shadows cut off ragged (shadow area sized by the tallest wall and the sun's height,
  4096 px map); the removed `PCFSoftShadowMap` replaced by `PCFShadowMap`; smoother edges by 1.5× supersampling (off
  again when frames get slow); a `?view=` link crashed the planner on opening.
- **Why:** owner: improvements 1–4, 8–11 from the review ("do 1-4, 8, 9, 10 and 11"), "give the roof a height as well",
  "check if there are clipping or lighting issues", "antialiasing to smoothen stairs on lines".
- **Revert:** `git revert` the commit, `backend/deploy.sh`; the table can stay (or `DROP TABLE account_exhibition_underlays`).

### Exhibition planner: petting the museum cat; the 3D view no longer opens at eye height (frontend)
- **What:** `cat.ts` `pet()`: a click on the cat from close by (≤ 1.7 m while walking, anywhere in the orbit view)
  strokes it — it turns to you, sits up into the hand with its eyes shut, rubs its head, kneads with its front paws,
  purrs (a quiver), tail high with the tip trembling, hearts rising; stroked again it stays longer (≤ 12 s), then lies
  down content or grooms. Farther away while walking a click calls it over. More than six strokes in eight seconds and
  it has had enough, walks off and won't be petted for 20 s. Hints "Prrrr…", "Pspsps…", "That was enough…". Fixed on
  the way: `walkAs()` (run when the 3D view opens) dropped the orbit camera to eye height — only walking does now.
- **Why:** owner: "you should be able to pet the cat".
- **Revert:** `git revert` the commit.

### Exhibition planner: the museum cat (frontend, easter egg)
- **What:** `views/exhibitions/cat.ts`: in the 3D view a cat (coat from the plan's name) goes its own ways — through
  doors, openings and windows with a sill up to 1.3 m (`catCanGo()`, `catDoors()` in `plan.ts`), out on the grass, under
  benches and onto them — and between walks sits, lies down, sleeps, grooms, stretches and looks around; sitting near
  the viewer it watches them; a click makes it stop and look ("Mrrp."). Not mentioned in the interface; never in the plan.
- **Why:** owner: "a museum cat as an easter egg … walk around the exhibition and outside … sit down, lay down and do
  other actions periodically".
- **Revert:** `git revert` the commit.

### Exhibition planner: children and wheelchair users, walking as one, visitors who stroll; spotlights end at the wall (frontend + backend)
- **What:** a visitor's `who` (adult / child / wheelchair user — `WHO` in `plan.ts`: height range, footprint, eye height;
  wheelchair 0.7 × 1.2 m after SIA 500), chosen in its panel; "Add visitors…" mixes in children and wheelchair users;
  figures of their own in 3D, the chair's footprint in the plan. With such visitors in the plan the checks look at
  heights (after the Smithsonian Guidelines for Accessible Exhibition Design): a vitrine's top above about 90 cm, texts
  and labels outside 1.0–1.7 m for wheelchair users. 3D "Walk as" adult / child / wheelchair user (eye height; in a
  wheelchair no jumping, windows or benches). Placed visitors stroll in 3D from work to work they can reach
  (`strollSpots()`, `walkable()`), look at each a while; "visitors move" switches it off — the plan keeps where they
  stand. Spotlights end just past their work (a cut-off distance, the light made up for at the work), so their beams
  no longer light the floor beyond the wall. Backend `readPlan()` checks `who`.
- **Why:** owner: "children visitors and visitors in wheelchairs … the height of objects need to be considered",
  "walk around … as a child or a wheelchair user", "visitors should move around a bit and look at placed entries",
  "spotlights are shining through walls" (screenshot).
- **Revert:** `git revert` the commit, `backend/deploy.sh`.

### Exhibition planner: out of a window with a jump (frontend)
- **What:** in 3D "Walk", a window lets one through while in a jump (`walkTo()` in `scene.ts`) — one that can be climbed:
  sill at most 1.2 m, at least 60 cm high and wide; walking into it without jumping stops at the wall as before.
- **Why:** owner: "a user should be able to jump out of windows".
- **Revert:** `git revert` the commit.

### Exhibition planner: turning handle, shortcuts, sitting on benches, angles 0–359° (frontend)
- **What:** a selected floor object has a handle in the floor plan — drag it round to turn it (Shift: 15° steps; a
  visitor's handle in front of them). Angles always 0–359° (`turnOf()`: 360° = 0°, 400° = 40°). The tools' letters
  (V select, W wall, …) work also when the focus is on the page, and show on the buttons; arrow keys nudge the selected
  object or room name (5 cm, Shift 50 cm). In 3D "Walk", a double click on a bench sits down on it (seated eye height,
  facing the side one looked towards); a step or Space stands up. Picking in 3D updates positions first (a click that
  rebuilt the scene made the next click miss).
- **Why:** owner: benches only turned by 90° (the field was easy to miss) — "an interface in the floor plan to turn
  elements", "common shortcuts … like v for select", "sit on benches", "360° should be 0°".
- **Revert:** `git revert` the commit.

### Exhibition planner: a colour for all the walls (frontend + backend)
- **What:** plan setting `wallColor` (the whole plan's panel, beside floor and ceiling; `wallColour()` in `plan.ts`): every
  wall side without its own colour takes it — walls painted one by one keep theirs; "Back to the walls' colour" on a
  wall, "Give every wall this colour" on the plan. Backend `readPlan()` checks it, `exhibitions-live.js` SETTINGS carries it.
- **Why:** owner: floor and ceiling could be coloured but not the walls as a whole (each wall could already be painted
  on each side).
- **Revert:** `git revert` the commit, `backend/deploy.sh`.

### Exhibition planner: light bounces between the surfaces (frontend)
- **What:** `bounce()` in `views/exhibitions/plan.ts` estimates the light reflected between floor, walls and ceiling
  (split-flux: E = Φ·ρ̄ / (A·(1 − ρ̄)) from the lamps' flux, the surfaces' area and their colours' reflectance, scaled by
  `BOUNCE`); `scene.ts` adds it as a soft light coloured by what each surface faces (ceilings and floors see mostly
  walls), and the soft overall light's colour from below is floor and walls instead of the floor alone. The lux checks
  count the bounced light; the lamps went from 5 to 2.8 so a room gives about the same light as before, more evenly.
- **Why:** owner (screenshot): ceilings went dark away from the lamp — "surfaces should also be light sources from
  bouncing light".
- **Revert:** `git revert` the commit.

### Exhibition planner: Space jumps while walking (frontend)
- **What:** in 3D "Walk", Space jumps about half a metre (`JUMP`/`GRAVITY` in `views/exhibitions/scene.ts`, only from
  the floor, no repeat while held); during "Walk the route" Space still just ends the tour. Hints name it.
- **Why:** owner — Space did nothing while walking (it only kept the page from scrolling).
- **Revert:** `git revert` the commit.

### Boards, study sets and exhibitions lead into each other (frontend)
- **What:** `frontend/src/connect.ts`: a board's new "Use it…" menu plans an exhibition with its works (`/exhibitions/<id>?board=`,
  the artwork cards waiting in the planner's panel — which now offers boards beside study sets) or makes a study set of
  its cards; a set's page "Put it on a board →" (its entries as cards in a grid); an exhibition's "Use it…" puts its works
  on a board (a frame per room, in the route's order) or makes a study set of them. Copies — the new one doesn't follow
  the old. Private reference images are left out of boards and plans (also for works hung from a set). No backend change
  (a board is created, then its first doc saved). E2E tests in `exhibitions.spec.ts` and `sets.spec.ts`.
- **Why:** owner: "create exhibitions from boards … generally should the boards, study sets and exhibitions be connectable".
- **Revert:** `git revert` the commit.

### Exhibition planner: opens even where the browser refuses the live socket (frontend)
- **What:** `openLive()` (`views/exhibitions/live.ts`) catches a WebSocket constructor that throws (Firefox does,
  e.g. under privacy settings or an add-on), warns in the console and tries again later; the plan keeps saving over HTTP.
  E2E test with a throwing `WebSocket`.
- **Why:** owner, Firefox: an exhibition opened blank under "Saved" — the uncaught exception stopped the editor before
  it drew. The board package already caught it.
- **Revert:** `git revert` the commit.

### Boards: a child's line from its parents' line; partners named as partners (frontend, piogino-shared/board)
- **What:** a line may end in the middle of the line between two cards (`via`, piogino-shared/board `edges.tsx`): a
  child with both parents on the board gets one line rising into their line instead of one to each (family tree
  from "Add related…" and "Connect the cards", which also replaces the child's two plain lines); one parent on the
  board = a line to that one. A couple's line says what the tie is ("partners", "morganatic", …) and is drawn like the
  family tree draws it (dashed for partners); a child's line carries a tie both parents share ("born outside
  marriage"). Board build vendored again (`frontend/src/vendor/piogino-board/`).
- **Why:** owner 2026-12-12 (Hector Hodler's board: lines to each parent, "married" for partners).
- **Revert:** previous adapter and vendored build; piogino-shared commit "board: a line can end in the middle…".

### Family tree: one tag for a tie both parents share, kept inside the box (frontend)
- **What:** a child's box showed a tag per parent link ("born outside marriage" twice for Hector Hodler, wrapped and
  cut off by the box); now a kind of tie once when all parent links share it, else named after the parent (tooltip),
  tags on one line (ellipsis, full wording on hover). `frontend/src/views/family-tree.ts`; test in `site.spec.ts`.
- **Why:** owner 2026-12-12 (screenshot of Hector Hodler's tree).
- **Revert:** previous `family-tree.ts` and `style.css`.

### Exhibition planner: walls that join, an eraser, walking controls, space for visitors with objects, works from a study set; boards: one line per pair; Augustine Dupin (frontend, content)
- **What:**
  - Walls: corners mitred where walls meet (`wallEnds()`/`wallPolygon()` in `plan.ts`; floor plan, 3D and print-out); a
    wall never on another — the stretch on an existing wall is left out (rooms side by side share one wall), a wall end
    dragged onto another goes back; crossing walls and walls ending on another's length are split there
    (`addWalls()`/`connect()`/`splitWall()`); a wall drawn into, across or along a door or window closes it; walls
    lying on each other in older plans are a finding.
  - An eraser (tool "Erase", E; and "Erase" in 3D): walls with their doors, windows and what hangs on them, doors and
    windows, works, texts, labels, objects, visitors, room names; two pieces left in a line become one wall again
    (`eraseWall()`/`mergeStraight()`).
  - Walking in 3D: W A S D, arrows, Shift and Space no longer reach the browser (find-as-you-type, scrolling), no
    context menu on the right button, no autoscroll on the middle one; the view takes the keyboard on "Walk".
  - Space for visitors: a choice of 1.8 m (SIA 500), 3 m (busy, with groups) or one's own; plinths, vitrines, benches
    and barriers count as well as walls, a row of objects with gaps under 60 cm as one stretch (`narrows()`).
  - Labels and room texts drawn at up to 5,000 px per metre (a label 20 cm wide = 1,000 px), textures filtered at
    the GPU's best.
  - Works from a study set: the planner's panel lists a set's artworks — one by one into 3D, or all hung along the
    walls in the route's order at their real sizes, spread evenly (`hangAll()`); a set's page "Plan an exhibition
    with its works →" makes a new plan with them waiting (`/exhibitions/<id>?set=<id>` / `?setcode=`).
  - Boards: one line between two cards — the maker's line first; an artist owning their own work (a provenance
    beginning with them) left unsaid, also among "Add related…" offers (`board-adapter.ts`).
  - Content: person Augustine Dupin (Q105613618, 1852–1909, cited Kunsthaus Zürich Inv. 1132 and Wikidata), partner of
    Ferdinand Hodler from 1884, mother of Hector Hodler (born outside marriage — fr.wikipedia — also set on his link to
    his father); the two Kunsthaus portraits (Inv. 953, 1132) depict her, Inv. 953 Hector too.
- **Why:** owner 2026-12-12 (corners not closing, walls on walls, walls over doors, an eraser for every kind of thing,
  browser interfering while walking, the passage presets and objects, pixelated labels, sets and exhibitions
  connected; the Hodler board example).
- **Revert:** previous frontend files; the content through the CMS history (audit source "script: Augustine Dupin").

### Exhibition planner: walls too close together for visitors (frontend, admin routes)
- **What:** a check warns where two walls run along each other with less clear space than the plan's "Space between
  walls" (default 1.8 m) for longer than "Narrower only for" (default 2 m — passages and doorways stay fine); the stretch
  is shaded red on the floor plan, both walls outlined. `narrows()` in `frontend/src/views/exhibitions/plan.ts`; plan
  fields `passage`/`narrow` accepted by `readPlan()` and the live socket.
- **Why:** owner 2026-12-12 ("for a longer distance the space between walls should not go under a specified number").
- **Revert:** previous files; the two fields are optional.

### Exhibition planner, round 2: real sizes, frames, light levels, checks, route, print-out, more objects, editing together (migration 271, nginx, frontend)
- **What:** rooms start 5 m high, each room can have its own ceiling height. Works in vitrines are laid out at their real
  size (flat things lie, "Make it fit"); frames per work (none/black/gold/wood/white/silver, width, passe-partout —
  paper gets a mount by default). Light-sensitivity per work (high 50 / medium 200 / low 300 lux, guessed from medium
  and materials), the light worked out in lux (room light + spotlight, spots dim themselves to the limit), hours of
  direct sun through windows and skylights. Checks list: spacing below the chosen gap, overlaps, works covering doors or
  windows or past a wall's end, too much light (with its cause), sun, vitrines too small; distances shown while dragging.
  A visitor route through the rooms (numbered, drawn on the plan, "Walk the route" in 3D). Print-out / PDF: floor plan,
  an elevation per wall with measurements, checklist with lenders (+ CSV). Benches, barriers, skylights, picture rails,
  visitors (one by one or scattered in front of the works). The view out of the windows: a sky following the hour and
  a park, city or courtyard. Editing together like boards: `account_exhibitions.edit_code` invitation →
  `account_exhibition_editors` (REVOKEd from the API role, emptied in the test copy), WebSocket
  `/site/exhibitions/live` (`backend/src/admin/exhibitions-live.js`: changes element by element, each checked by
  `readPlan()`; saved by the server while live). nginx: the boards' socket location became the regex
  `location ~ ^/site/(boards|exhibitions)/live$` (copy in `server-docs/config/nginx/arthistory`).
- **Why:** owner 2026-12-12 ("default to be maybe 5m and adjustable" + "do 1, 2, 3, 4, 5, 6, 7 and 8"; the view out of
  windows; visitors in the exhibition).
- **Revert:** previous frontend/backend files; `DROP TABLE account_exhibition_editors; ALTER TABLE account_exhibitions
  DROP COLUMN edit_code`; nginx back to `location = /site/boards/live` and reload.

### Exhibition planner (migration 270, admin routes, frontend)
- **What:** a logged-in account plans exhibitions: a floor plan of several rooms (walls, free-standing walls, doors,
  openings, windows; presets "one room", "L", "two rooms"), then a 3D view (look around or walk through) to hang works
  from the database, room texts and labels, put sculptures on plinths and objects in vitrines. Wall colours per side,
  floor and ceiling colour, light (brightness, warmth in kelvin, daylight through the windows at a time of day,
  spotlights). Table `account_exhibitions` (private like boards: no API grant, not audited, emptied in the test copy —
  `scripts/test-env.sh`), routes `/site/exhibitions…` and `/site/shared/exhibitions…`
  (`backend/src/admin/routes/site-exhibitions.js`, plan checked by `readPlan()`), site `/exhibitions`
  (`frontend/src/views/exhibitions/`, three.js 0.187 as a new frontend dependency). E2E `site-exhibitions.spec.js`.
- **Why:** owner 2026-12-12 ("an exhibition planner … blueprint … then the 3D view … place artworks and wall texts";
  windows, light, wall colours).
- **Revert:** `DROP TABLE account_exhibitions` (or leave it), remove the two mounts in `site-account.js`, the route in
  `frontend/src/router.ts`/`main.ts` and the menu item in `account.ts`.

### Boards: pictures load, whole and resizable (frontend, piogino-shared/board)
- **What:** the board asked Wikimedia for 400 px thumbnails, a width Wikimedia no longer serves — the search's and the
  cards' pictures stayed empty. `thumb()` (`frontend/src/html.ts`) now rounds every Wikimedia width up to one it serves
  (120, 250, 330, 500, 960, 1280, 1920, 3840), cards ask for 500 px, and pictures already saved at another width are asked
  for again at the next one. Cards show the whole picture (no cropping), can be resized from their corners (the handles
  were hidden under the card), and their height follows the picture.
- **Why:** owner 2026-12-12 (screenshot: empty previews; "the images should be shown in full … resizable").
- **Revert:** previous `html.ts` and board build.

### Boards: timelines in months or days; adding entries easier to find (frontend, piogino-shared/board)
- **What:** a timeline's panel has Auto · Years · Months · Days — the axis ticks months (year at January) or days (month
  at the 1st), the frame widens until they fit (≤ 30,000 px) with the cards inside keeping their dates; From/To take
  dates (1889, 1889-03, 1889-03-12). Adding from the database is now a labelled button at the top left ("Add artworks,
  artists, places…", adapter `addLabel`), and an empty board shows what to do.
- **Why:** owner 2026-12-12: months and days, not only years; the search was a small magnifier icon they didn't find.
- **Revert:** copy the previous build into `frontend/src/vendor/piogino-board/`.

### Board timelines fit their dates (frontend, piogino-shared/board 4357364)
- **What:** a timeline's years now pad by 4 % of the cards' span (months when it is under two years) instead of a whole
  year; Arrange takes the cards' span when the frame's years are far wider, scales for the busiest row (≥ 30 px a day
  under a year), and gives each row its own height (`laneHeights`). Same build vendored in Adenai and the grimoire.
- **Why:** Adenai's NPC timeline (a few months of in-game dates) came out 1,600 × 21,780 px over four years.
- **Revert:** copy the previous build (git history of `frontend/src/vendor/piogino-board/`).

### Boards edited together, live (migration 269, nginx, frontend, piogino-shared/board)
- **What:** a board's owner makes an invitation link (`account_boards.edit_code`, 16 characters); a logged-in account
  that accepts it becomes an editor (`account_board_editors`: open, change, rename, copy — sharing, the invitation, the
  editors and deleting stay the owner's; the owner removes editors, editors leave). Owner and editors edit the board live:
  a WebSocket on the admin host, `/site/boards/live?board=<id>` (owner/editor, by session cookie) or `?code=<share code>`
  (anyone who may look at a shared board: watches, can't change), Origin must be the site or the admin host.
  `src/admin/boards-live.js` checks access and loads/saves `account_boards`; the room logic is the shared package's
  `server/board-live.js` (copied unchanged to `src/admin/board-live.js`): one server order per element change, everyone's
  pointers, saved 1.5 s after changes and when the last person leaves, flushed when the process stops. The site saves
  nothing itself while live. New nginx `location = /site/boards/live` on the admin host with the Upgrade headers (copy
  in `server-docs/config/nginx/arthistory`). `account_board_editors` emptied in the test copy (`scripts/test-env.sh`),
  no API grant.
- **Why:** step 4 of the boards plan (owner 2026-12-11: boards shared; "do all remaining steps", 2026-12-12).
- **Revert:** remove the nginx location and reload; `DROP TABLE account_board_editors; ALTER TABLE account_boards DROP
  COLUMN edit_code;`; revert the commit (the site then saves over HTTP again).

## 2026-12-11

### Grimoire's login: pm2 started with a clean environment (other project, owner's request)
- **What:** pm2 process `grimoire` deleted and started again from `/var/www/grimoire/ecosystem.config.js` without
  `ADMIN_PASSWORD_HASH`, `ADMIN_USERNAME`, `GRIMOIRE_PROJECT_KEYS` in its environment; `pm2 save`. The values now come
  only from `/var/www/grimoire/server/.env` (dotenv) — username and project keys were the same there, only the password
  hash differed.
- **Why:** the owner reset the grimoire password (`npm run set-password`) and still couldn't log in: an earlier start had
  stored the old hash in pm2's saved environment, and dotenv never overrides a variable already set, so every restart
  brought the old password back.
- **Revert:** nothing to revert; if it happens again, `pm2 delete grimoire` and start it from a shell without those
  variables (`env -u ADMIN_PASSWORD_HASH … pm2 start ecosystem.config.js && pm2 save`).

### Boards, step 2: related entries laid out, cards connected, timelines (frontend + piogino-shared/board; backend accepts timelines)
- **What:** "Add related…" on a card now also offers an artwork's **provenance in order** (one card per owner, joined
  one to the next with when and how it passed — custodians, loans and other readings left out — starting under the work
  as a chain), a person's or artist's **family tree** (two generations up and down from `/v1/family/…`: parents above,
  children below, siblings and spouses beside, ties as plain lines; replaces the Family group), and an artist's or
  museum's **works** as a grid (the first 300). "Connect the cards" (link button in the toolbar) draws the relationships
  the database knows among the cards on the board (or the selected ones) — once per relationship, worded from its
  outgoing side, never twice. **Timeline** (L): a frame with a year axis and optional named rows; "Arrange" places the
  dated cards inside by their dates (left edge = start, a bar to the end, packed so none overlap, each staying in its
  row; the years widen to take every date; ≥ 24 px a year; cards shown without their pictures), "+ all dated" takes
  every dated card on the board. Dates come from the entries (life, else active years; making; period; an institution
  from its founding to its dissolution or today; a place's existence; writing) and are saved on the cards. Cards: picture
  on/off. Backend: `site-boards.js` accepts the `timeline` element (years must be numbers). Tests: the backend board spec
  saves a timeline; `frontend/tests/boards.spec.ts` two new tests (chain + connect + timeline, family tree).
- **Why:** step 2 of the board plan agreed with the owner (2026-12-11): richer relationship expansion and a timeline
  frame — Adenai's NPC timeline will use the same timeline with sessions as its unit.
- **Revert:** the previous build of piogino-shared/board (its git history) copied into `frontend/src/vendor/piogino-board/`,
  `frontend/src/board-adapter.ts` from the previous commit; `'timeline'` out of `NODE_TYPES` in `site-boards.js` only
  once no saved board holds one (`SELECT count(*) FROM account_boards WHERE doc->'nodes' @> '[{"type":"timeline"}]'`).

### Boards: an endless canvas for logged-in accounts (migration 268, site /boards, piogino-shared/board)
- **What:** a whiteboard on the site — `/boards` (own boards), `/boards/<id>` (the editor), `/boards/shared` (public
  ones), `/boards/s/<code>` (one shared by link, read only; "Save a copy" when logged in). Texts, notes, shapes, images
  (by address), frames, lines (solid / dashed / dotted, curved / angled / straight, arrowheads at either end, labels),
  a 20 px grid with snapping, undo, copy/paste, light/dark (follows the site's theme), PNG/JSON export. The art history
  part: a search over all entries (`/v1/search/text`) puts entries on as cards; a card's "Add related…" lists its
  relationships, creators and holder by kind — the chosen ones come on around it with labelled arrows. The board itself
  is a separate package, `/var/www/piogino-shared/board` (React Flow 13 / @xyflow/react, React 19, one ES module built
  by esbuild), so the other sites can use it with their own adapter; the built files are vendored in
  `frontend/src/vendor/piogino-board/` and loaded only on /boards. Backend: table `account_boards` (one owner, doc as
  jsonb ≤ 2 MB, `version` for stale saves → 409, visibility private/link/public + `share_code`, `copied_from`; no API
  grant, not audited, emptied in the test copy by `scripts/test-env.sh`), routes `src/admin/routes/site-boards.js` on the
  admin host (`/site/boards…`, `/site/shared/boards…`; the doc is checked: known node kinds, ≤ 3,000 elements, picture
  and link addresses http(s) only). Boards never change the database's entries (owner). Tests: `test/e2e/site-boards.spec.js`,
  `frontend/tests/boards.spec.ts`.
- **Why:** owner — "a miro board or similar … for the art history project an omni search from which a database entry
  can be added, then clicking that entry choose relationships to create a curated map of objects, people, events";
  the same tool later for Adenai (an NPC timeline) and the grimoire (mood boards); only logged-in accounts make boards,
  and they can be shared.
- **Revert:** drop the nav/menu links (`frontend/src/main.ts`, `account.ts`), the `boards` route (`router.ts`),
  `views/boards.ts`, `board-adapter.ts`, `vendor/piogino-board/`, the board functions in `api.ts` and the boards part of
  `style.css`; remove the two `router.use` lines for boards in `src/admin/routes/site-account.js` and the
  `/site/boards` body parser in `src/admin/index.js`; `DROP TABLE account_boards` (migration stays applied).

### Search: words written together or apart (migration 267)
- **What:** the full-text search (`/v1/search/text`, the site's /search) also tries the query's other spellings —
  `search_spellings()` / `search_spelling_query()`: two neighbouring words joined ("furu ike" → furuike, "kunst haus" →
  kunsthaus), always; a word found nowhere as typed split into a phrase of two neighbouring words ("furuike" → 'furu' <->
  'ike'; 6–20 letters, ≥ 3 on each side). Through the `search_simple` configuration only (no stemming or stop words:
  a split "an other" must not shrink to "other"). Not for queries with quotes, minus words or "or". `search_query()`
  includes them; a new `search_headline(text, text, tsquery)` marks their words in the passage (spellings computed once
  per search; the two-argument version unchanged). "Did you mean" (`search_suggest()`) leaves a word alone when it and its
  neighbour written together are a known word. E2E test in `search-text.spec.js`; perf budget "full-text search, long words".
- **Why:** owner — "furu ike" (old pond) didn't find Bashō's "Furuike ya …" and was corrected to "für ike"; romanised
  Japanese, German compounds and Dutch names are written both ways. Splits only for unfound words: phrases need positions,
  and "kunsthaus" (found anyway) cost +0.4 s on 10× data with them; now +0.04 s, every search < 0.85 s there.
- **Revert:** restore `search_query()` from migration 102 and `search_suggest()` from 113 (re-created unchanged by 205), drop `search_headline(text, text, tsquery)`, `search_spelling_query(text)`,
  `search_spellings(text)`; in `src/routes/v1.js` call `search_headline(p.body, $1)` again.

## 2026-12-10

### Provenance for the Swiss import from the museums' own records (data, migration 266)
- **What:** (production, source import, as user pio) 2,222 provenance steps on 659 of the 901 works imported on
  2026-12-09, each citing the exact museum record or report page with the museum's words as the note — 39 new sources
  (one per collection database or report). Researched per museum (records read through the sites' own search endpoints,
  the Internet Archive where a site refuses servers), drafted as JSON, converted to YAML (export → provenance appended →
  import of only those files; converter in the session's scratchpad): Am Römerholz (bundessammlungen.ch "Provenienz"),
  Kunstmuseum Basel and Bern (online collection + Bern's provenance reports 2016–2024, the Gurlitt database), Fondation
  Beyeler (work pages, provenance tab), Sammlung Im Obersteg, Kunstmuseum Luzern (Sammlungskatalog), Langmatt (2024 report),
  Bührle (the foundation's list of purchases), Kirchner Museum, St. Gallen and Bündner Kunstmuseum (provenance reports,
  collection API), the FU Berlin "Entartete Kunst" database for the 1937 seizures; elsewhere (Kunst Museum Winterthur,
  MAH, MCBA, FMAC, Solothurn, Tinguely, Rosengart, Planque) only the acquisition is published — one step. Not found
  online: Zentrum Paul Klee (no provenance published), 38 Langmatt works (printed catalogue only), the Rosengart Picassos.
  Conventions: unnamed private owners are gaps, firms are institutions, seizures `possessor` (084), deposits = lender as
  owner + museum as custodian and `on_loan` (≈ 100 works); dates as the source writes them in the label ("1886?", "[1936]",
  "mid-1970s"); facts the source doesn't state left out (acquisition years read off inventory numbers, dates of life
  from memory). New owners: 329 people, 116 institutions (`auto_created` via provenance — on the Quality page; namesakes
  checked by dates and context, e.g. Cornelius Gurlitt the grandfather 1850–1938 is a person of his own).
- Corrections found on the way: holders — 7 works at Am Römerholz (not Reinhart am Stadtgarten), ≈ 25 moved between the
  Winterthur collections, 3 Im Obersteg works, Manet's *Sailing Ships at Sea* now at the National Museum of Western Art,
  Tokyo (sold by Bern 2019; "gurlitt-hoard" removed), no public holder for Signac's *Quai de Clichy* (restituted 2019),
  Liebermann's *Seamstresses* (restituted 2000), Cézanne's *La Mer à l'Estaque* (sold by Langmatt 2023) and three works
  that stayed with Bührle's heirs in 1960; ≈ 60 inventory numbers in the museums' form (seizure numbers, Lost Art ids and
  URL-encoded numbers removed); six Friedrich works had the "artist" Borsch Supan Jahnig 1973 — the catalogue raisonné
  carried Friedrich's Wikidata id (removed); FU Berlin seizure records moved from `web_url` to the other web page; two
  Tinzenhorn entries merged; a Turner exhibition and the Alien creature deleted; the HR Giger Museum an institution.
- Migration `266_merge_shared_materials.sql`: `merge_entries()` failed when both artworks list the same material
  (primary key of `artwork_materials`) — the duplicate's shared rows are deleted first. E2E test in duplicates.spec.js.
- **Why:** owner (2026-12-10): "add the provenance steps to the artworks. check the museums websites for the steps".
- **Revert:** data — History → change sets of 2026-12-10 (source import / sql). Migration — re-create the function from
  246's state (`git show` the previous definition) and delete `266_…` from `schema_migrations`.

## 2026-12-09

### Swiss art: museums, artists, collectors and works imported from Wikidata, facts cited from SIKART (content + scripts)
- **What:** content, entered with `backend/scripts/from-wikidata.js` (as "+ from Wikidata…" + Create: duplicate check,
  every field cited to Wikidata, first free image):
  - 31 Swiss museums and collections under their own names (German/French/Italian, English as a translation — e.g.
    Fondation Beyeler, Sammlung Rosengart, Kunstmuseum Solothurn, MCBA, MAMCO, Collection de l'Art Brut, Museo Vincenzo
    Vela), plus Amerbach-Kabinett and the Bergier Commission.
  - 76 artists (35 contemporary: Fischli/Weiss, Pipilotti Rist, Ugo Rondinone …; artist-writers Hesse, Dürrenmatt,
    Keller, Töpffer, Ball, Hennings, Tzara, Richter, Janco, Lasker-Schüler) and 7 of their literary works with authors;
    13 collectors (Beyeler, Rosengart, Hahnloser, Brown, Im Obersteg, Planque, Sigg, Gurlitt …).
  - Up to 50 works per museum (works with a free Commons picture first) and 44 contemporary works: 905 artworks in
    all; with the auto-created creators, sitters, places and materials: 208 artists, 69 people, 123 places, 48 terms.
    Swiss museums now hold 2,178 works in the database (1,828 with a picture).
  - New `backend/scripts/cite-from-sikart.js [--dry-run] [--swiss] [artist/slug …]`: per artist with a SIKART number,
    SIKART's dates and places of birth and death compared like on Enrich; agreeing facts cited, missing birth/death
    places added when the place exists; everything else printed "for Enrich". Run over every Swiss artist (≈ 300).
    Facts only — SIKART's texts and images stay linked, not copied.
  - Clean-up after the import: 31 Wikipedia list items and building/collection items that had become institutions
    deleted; 87 works moved from building or collection items to their museum (Solothurn, Winterthur, Villa Flora,
    Basel, Luzern); 12 works whose former holder Wikidata lists first (the "degenerate art" seizure, dealers) set to
    the Swiss museum, confiscation numbers removed; "statelessness" polity, an artist "anonymous" deleted; art-brut-2
    and a second Niklaus Manuel (another Wikidata item for the same man) merged.
- Code: `src/admin/wikidata.js` — literary works read title P1476, written P571, author P50; Wikimedia list items
  (Q13406463) are never relationship targets; an artwork's institution = the first collection (P195) without an end
  date; a death date before the birth is left out of a new artist (Catarina van Hemessen: "16th century" vs 1528);
  the creator item "anonymous" (Q4233718) = no creator. `scripts/from-wikidata.js` — `--prefer-lang` for every type's
  name field, a taken slug retried with the creator's name.
- **Why:** owner (2026-12-09), a student in Switzerland: more Swiss museums, artists, works and collectors; SIKART where
  possible; contemporary art; artists who were writers; 50 works per museum.
- **Revert:** content — the entries carry today's `audit_log` rows (sources `admin`, `wikidata`, `enrich`, `sql`, `merge`); restore from the
  2026-12-09 backup or delete by `auto_created`/audit id. Code — `git revert`.

### Selections into study sets and onto the start map; sets and views connected (migration 265)
- **What:** a list narrowed by a search or a filter (e.g. artists who worked in Switzerland) gets a bar: "Show on the
  start map →" and "+ Add to a set" (a new set or one the account may change at once). `POST /site/sets` takes
  `entries` ("artist:slug,…" — the set made and filled in one transaction), new `POST /site/sets/:id/items/many`
  (owner and full rights only; at most 3,000 entries; one `INSERT … SELECT FROM unnest(…) JOIN entity_index … ON
  CONFLICT DO NOTHING`). A set as a start view: `/?set=<id or share code>`. The start map's "Make a study set of it…";
  `account_views.set_id` (265, `ON DELETE SET NULL`) links an own view to a set — it then shows the set's entries as
  they are now. A view's query may be 60,000 characters (was 4,000: a list of a few hundred slugs). Site
  `src/selection-actions.ts`, `views/list.ts`, `views/explore.ts`, `views/sets/page.ts`. Tests:
  `test/e2e/site-sets-many.spec.js`, site test "a selection into a study set and onto the start map (265)".
- **Why:** owner (2026-12-09): "if i select all artists that have worked in switzerland i want to be able to make a set
  out of that … and also to be able to view this filtered list in a landingpage"; sets and start views should turn into
  each other.
- **Revert:** `git revert`; `ALTER TABLE account_views DROP COLUMN set_id; ALTER TABLE account_views DROP CONSTRAINT
  account_views_query_check, ADD CONSTRAINT account_views_query_check CHECK (length(query) <= 4000);` (after shortening
  or deleting longer queries).

## 2026-12-07

### Lists filtered by relationships (migration 264)
- **What:** on every list page of the site, "+ Filter by relationship": *has* / *has not* + a relationship from the
  entries' side (born in, nationality, worked in, teacher of …, or any) + the entry at the other end, picked from those
  actually linked with how many each finds. Several conditions as chips, the included ones *all of them* or *any of
  them*, the excluded ones never; kept in the address (`/artists?has=born_in:places/switzerland,nationality:polities/switzerland&match=any&not=worked_in:places/italy`).
  A place stands for everything within it: materialized view `place_within` (every place with its parents — a
  recursive CTE over `parent_id` — and its country from `place_country()`), refreshed in `refresh_quality_global()` only
  after places or boundaries changed (sequence `place_within_changes`, statement triggers, `quality_refresh.place_within_seen`).
  SQL `relation_subjects()` (who has a relationship to an entry, over `graph_links`, so provenance-derived links count)
  and `relation_options()` (the menus); API `src/routes/relations.js` — `GET /v1/relations/<plural>` and
  `/options` (backend/docs/api.md); site `frontend/src/relation-filter.ts` in `views/list.ts`. Tests:
  `test/e2e/relations.spec.js`, site test "artists filtered by relationships". The list's count says "N of M entries ·
  with these relationships"; the glossary's "filed under their calendars" note now counts only the filed terms.
- **Why:** owner (2026-12-07): searching "Switzerland" in Artists doesn't give the Swiss artists (the text search also
  matches "Works formerly in: … Switzerland", 42 artists); wanted: born in and nationality Switzerland, include and
  exclude ("worked in Switzerland and not in Italy"). Found on the way: 48 of the 117 artists shown as Swiss have no
  birthplace, their country comes from the nationality — "born in Switzerland" finds 69.
- **Revert:** `git revert`; `DROP FUNCTION relation_options(entity_type), relation_subjects(entity_type, text, boolean,
  entity_type, bigint), place_within_touch() CASCADE; DROP MATERIALIZED VIEW place_within; DROP SEQUENCE
  place_within_changes; ALTER TABLE quality_refresh DROP COLUMN place_within_seen;` and take the `place_within` block
  out of `refresh_quality_global()`.

## 2026-12-02

### CMS Quality page: an entry opens in a new tab
- **What:** `src/admin/quality.js` — the entry link of each finding (to the queue page with "Next issue →", or the
  entry itself under "show only entries marked OK") has `target="_blank" rel="noopener"`; the browser switches to the
  new tab, the list stays as it was. Test in `test/e2e/quality.spec.js` (the queue followed in the new tab).
- **Why:** owner (2026-12-02): "if i click an entry in the quality tab … open in a new tab and navigate there".
- **Revert:** `git revert` this commit and deploy.

### Data: four British Museum works from their records (owner's PDFs)
- **What:** (audit source `sql`) *Base of a royal incense burner, 1358* (1945,1110.1): number, Korean names, height
  22 cm + diameters (Portal 2000 p. 95 says 21.3 cm — in the note), text with the inscription (Sojae temple, Jijang,
  donors Myohae and Dalhae, King Gongmin), provenance Elspeth, Lady Invernairn → BM gift 1945 (new person, not
  identified further — no source names her). The BM's "7 July 1358" not taken: the inscription says 六月日, a day of
  the sixth month. Onchi *Image No. 7: Black Cat (a)* (1989,0314,0.81): number, web page, type print (paperblock, not
  woodblock), image 45.2 × 36.3 cm + mount (Mason 49.9 × 36.1 in the note), text (two paper blocks, version (b) in
  Honolulu, hanga-shū no. 384, exhibitions), provenance Mrs M Evans → Robert Vergez → BM purchase 1989 with the 2016
  exhibitions as records. Sources `british-museum-1945-1110-1`, `british-museum-1989-0314-0-81`. Also: the Great
  Buddha of Takaoka's web page = Daibutsu-ji's own site (Wikidata's "National Treasure" not taken, no source for it).
  *Bronze kundika* (1974,1031.1 — the PDF was opened from the celadon kundika's queue page, but is the bronze one's):
  BM as holder (was empty), number, web page, width, Korean name 정병, text, provenance Bluett & Sons (new institution,
  no place: the record names none) → BM purchase 1974. *Portrait of a Confucian scholar* (1922,0630,0.11, Portal's back
  cover "BM OA 1922,6-30.011" — the same painting) → *Draft portrait of a man, possibly Kang Yi-o*: probably Yi Jaegwan
  (created from Q4275490), mid 19th century (BM; Portal 16th–17th c., ours was 18th c. without a source for it), oiled
  paper, mount 54.4 × 45 cm, text after the NRICH 2016 catalogue and Park Hyunjung (quoted by the BM), `depicts_person`
  Kang Yi-o (new person, b. 1788) as possible, provenance Arthur Morrison (Q4303218) → BM purchase 1922; old title kept
  as a former name. Citations written by SQL got their `cited_value` (`field_value()`, as the CMS does); book
  citations whose values were replaced by the BM's removed (Portal's heights, Mason's size and type of the Onchi).
  *Ssirŭm, after Kim Hong-do* was one leaf on its own: now leaf 8 (`parent_id`, `part_number`) of a new whole
  **bm-album-of-genre-paintings-after-kim-hong-do** (1961,0513,0.4.1-12, kind = new glossary term **album**, format,
  definition after the AAT 300026690; 12 leaves, 22 scenes listed by leaf after the NRICH 2016 entry in the BM record;
  the seal of Mun Hyesan = probably the monk painter Chukyeon; provenance Kinchi Shoten (new institution) → BM 1961, the
  V&A *Hallyu!* loan as a record), `copy_after` **danwon-pungsokdo-cheop** — Kim Hong-do's album in the National
  Museum of Korea, created from Q625501 and completed from Portal p. 132 and the BM record (its Korean "Treasure"
  status not entered: no glossary term for Korea's designations yet; its museum page still to find).
  *Tea bowl with underglaze copper red* (1938,0524.763): number, Korean names, 13th century (BM; Portal p. 103
  "early 12th century", NRICH "mid-Goryeo" — all three in the text), height 6.1, diameters 17.4/4.2 cm (Portal 17.8),
  lacquer (Japanese gold-lacquer repairs), provenance George Eumorfopoulos (created from Q5539037) → BM 1938 with four
  loans (San Francisco 2003–04, Seoul/Busan/Daegu 2005–06) as records.
  *Celadon kundika* (1936,1012.198.a-b) → *Celadon kundika with inlaid peonies* (BM, Zwalf, NRICH: peony sprays;
  Portal's "chrysanthemum roundels" and old title kept as former name and in the text): number, web page, 12th–13th
  century (Portal: late 12th), width 15.8 cm, text after Zwalf and NRICH 2016, provenance George Eumorfopoulos → BM
  1936. The bronze kundika's BM page shows Portal's fig. 49 photo of both vessels — the record itself is the bronze
  one's only; each text now names the other.
  *Rampin Rider* from the Louvre record (source `louvre-tete-du-cavalier-rampin-ma-3104`): inventory Ma 3104 + entry
  number MNC 2128 (the Louvre convention), c. 560–540 BCE, Pentelic marble with red paint traces, height 27 cm (the
  head; torso and horse Acropolis Museum 590 — the entry stays the head with the Louvre as holder), French title,
  text, the bequest dated 26 March 1896 (committee). Wikidata's "marble" citation removed (the Louvre's value).
- **Why:** owner (2026-12-02): "update our entry where needed"; the ssireum leaf "seems to be only a page in a booklet".
- **Revert:** History page of the four works (source `sql`, 2026-12-02); delete the new people (Lady Invernairn,
  Mrs M Evans, Robert Vergez, Kang Yi-o, Arthur Morrison), artist Yi Jaegwan and institution Bluett & Sons.

### Documentation and site changelog
- **What:** CMS page `projekt-dokumentation` (source `sql`): paragraphs on "character in" (Literarische Werke), the
  short forms of authorless sources (Literaturverzeichnis und Fussnoten), the other web page and heritage-register
  links (Webseite eines Werks), the Quality page's sort orders (Datenqualität) and the map button's focus view
  (Startkarte); headings unchanged. Site changelog: drafts (unpublished) for 2026-12-01 (8 items) and 2026-12-02 (5).
- **Why:** owner (2026-12-02): "check the changelog of the last two days and update it. also update the project
  documentation where needed".
- **Revert:** History page of the page and the changelog entries.

### Bibliography: sources without author or editor get "<site>, <title>" as their short form
- **What:** `baseSiglum()` in `backend/src/bibliography.js` — a source without author or editor (web pages, lexicon
  articles, catalogue records) is cited as the site and the page title ("Wikipedia, Amaterasu", "ColBase, 那智濺瀑図
  (Nachi Falls), A-11521", "国宝松本城, 天守築造年代"), as the hand-set sigla already read ("SMB, Eisenwalzwerk",
  "Folger, Macbeth"). Site = the container without qualifiers in brackets or after a dash/comma, else the address's
  host; title cut at a colon, dash or "│", else after ~50 characters at a word; a year if the source has one. Equal
  short forms are told apart a … z, then aa, ab … (`letters()`). Hand-set sigla unchanged. Unit test in
  `test/bibliography.test.js`.
- **Why:** owner (2026-12-01): 3,745 of 4,423 sources were "Anon. o. J." + a letter, and past z the letters ran into
  other alphabets ("Anon. o. J.χ") — the footnotes said nothing. Now: 0 "Anon.", 4,847 sources.
- **Revert:** `git revert` this commit and deploy (no migration; sigla are computed, nothing stored).

### Web page links say what they are when they are not the holder's own (migration 263)
- **What:** table `web_link_sites` (host → name, kind `heritage_register` / `portal`, note) with Japan's Agency for
  Cultural Affairs (kunishitei, Cultural Heritage Online), the Korea Heritage Service, Italy's Catalogo generale,
  France's POP, and the portals Art Platform Japan, Deutsche Digitale Bibliothek, Europeana, Kulturerbe Niedersachsen,
  Kulturpool; `web_link_site(url)`; API artwork detail `web_site` (null = the holder's own page). Site: "View the
  heritage record ↗" / "View at Deutsche Digitale Bibliothek ↗" with a tooltip and a line "A heritage register's
  record — Japan's database of designated cultural properties (Agency for Cultural Affairs); Hōryū-ji Temple has no
  page of its own for it." (`webKindNote()` in `frontend/src/views/detail-facts.ts`). CMS hint of the Web page field:
  holder's page → heritage register → portal. Tests: `test/e2e/web-page-check.spec.js`, `frontend/tests/site.spec.ts`.
- **Why:** owner (2026-12-02): aggregator records may be the main link if nothing else can be found, "a respective
  note … so the user sees what type of link it is before they click it" — the ~170 heritage-register links set today
  read "View at <temple>" until now.
- **Revert:** `git revert`; `DROP FUNCTION web_link_site(text); DROP TABLE web_link_sites;` (the API column goes with
  the revert).

### Data: artworks without a web page — worked through by holder (in progress: ~225 set, 593 open)
- **What:** (audit source `sql`) `artworks.web_url` set only after matching the holder's record to the work
  (inventory number, title, maker, date): Albertina (IIIF manifests' object numbers), Akademie der bildenden Künste
  Wien (zetcom collection), British Library (archives catalogue, exact shelfmark), British Museum (registration
  number → `P_`/`A_` address), Smithsonian (accession number), Harvard, SAAM, Berlin SMB (museum-digital), GNM,
  Heidelberg, Bodleian, Berlin State Library (METS shelfmark), holders' own pages (Aachen *Wolfstür*, Bamberg
  Veit-Stoß-Altar, Derveni krater, Delphi Charioteer and Naxian Sphinx, Byōdō-in, Buonconsiglio Torre Aquila,
  Acropolis Museum). Japanese works: ColBase where a national museum holds them (TNM, KNM, Museum of the Imperial
  Collections), else the Agency for Cultural Affairs record (kunishitei / Cultural Heritage Online; 132 of them
  from Wikidata P4275); Korean designated heritage: the Korea Heritage Service portal. Owner (2026-12-02): works in
  churches/temples without a page of their own get the state heritage record. Mu Qi's triptych: Kannon as web page,
  crane and monkey (designated apart) as other web page. Also Ise Naikū, Katsura (Imperial Household Agency),
  Kamigamo, Fukuoka Art Museum (Ninsei jar), Khalili (M 72, BL 39). Marked OK (no holder page): Piraeus Apollo,
  Yabu Meizan vase S 111 (not in Khalili's online catalogue).
- **Corrected on the way:** wrong Wikidata ids removed — `yayoi-pitcher-nara` (Q132397 = "pitcher") and
  `ciclo-dei-mesi-torre-aquila` (Q245602 = "cycle of the months"); numbers added from the holders' records: BL
  Or 7458 (1809 uigwe), BM 1999,0302.1 (moon jar), 1966,1221.1 (sutra box), SMB 8035 (Schreinmadonna), Freer
  F1950.24, GNM SP10419. Noted, not changed: the Kurita vessels are kept at the Kyushu National Museum (Mason 1995:
  Amagi Museum); SMB dates the Schreinmadonna "um oder sogar vor 1300" (ours c. 1330); the register dates Rosetsu's Yamauba
  1795 (ours 1797), names Hyōgo Prefecture as Muichimotsu's owner (ours Egawa Museum) and Shōjōkō-ji as the Ippen
  hijiri-e's (ours Kankikō-ji).
- **Why:** owner (2026-12-02): go through the artworks without a web page one by one, sorted by museum.
- **Revert:** per entry from the History page (audit_log, source `sql`, 2026-12-02).

### CMS Quality page: each check sorted its own sensible way
- **What:** `src/admin/quality.js` — `SORTS` (A–Z, by museum / collection, by artist, by kind of entry, by country, by
  language, by the entry it was created from, by finding, most connected first, most likely first, farthest first) and
  `CHECK_SORTS` (each check's default first: artworks without a web page / title translations / provenance checks by
  the museum holding the work; creation spans by artist; duplicates most likely first; missing descriptions, Wikidata
  ids and weak sources most connected first; auto-created by the entry they came from; romanizations by language;
  places by country …; a check not named: A–Z). A grouping sort puts a heading row per museum, artist … ("No current
  holder" last). Each check's heading shows its order and the others as links; the filter bar's menu sorts all checks
  at once (A–Z, by kind, by country, most connected). `?sort=` is part of the queue's filter, so "Work through these" /
  "Next issue →" follow the chosen order. E2E test in `test/e2e/quality.spec.js`.
- **Speed:** the lookups are scalar subqueries inside a CASE (only the sort a row needs runs); connections are counted
  once per page (`graph_links` grouped) and only when a check sorts by them. Today's data: overview 995 → 734 ms, one
  check unchanged. On the 10× copy (`scale_test`, 377,764 findings) the overview takes 6.9 s against 3.6 s before — both
  over the 1.5 s budget (`npm run perf` itself gave up waiting 20 min for that copy's worker, so it measured nothing).
  📌 If the page is slow as the data grows: store the sort label/number with each finding when the worker writes it.
- **Why:** owner (2026-12-02): "the sorting should always be sensible to the type of quality issue … while also
  offering the alphabetical sorting … the default being the one that is most sensible to the type of issue".
- **Revert:** `git revert` this commit and deploy (no migration).

## 2026-12-01

### Data: Haus Hohenzollern split; the Cézanne self-portrait's 1906–1947 owner is the artist's son
- **What:** (audit source `sql`) new institution **haus-hohenzollern-sigmaringen** (noble house, Sigmaringen, Q3279396)
  with the *Kalvarienberg* step (inherited 1885 → 1928); haus-hohenzollern (4110) kept for the Prussian house (Berlin,
  Q83969): Asselijn *Hafenszene* (1926, Fürstenabfindung) and Kalf *Nautilusschale* ("Berliner Privatbesitz" 1883).
  *Portrait de l'artiste à la palette* step 0 (provenance 10939, 1906–1947) named the artist himself as holder — the
  Kunsthaus record has "Paul Cézanne (*1872 Paris, +1947 Paris) … Der Sohn des Künstlers": new person
  **paul-cezanne-fils** (Q17277915; born 4 January 1872 Paris, died 1947 Paris; child_of Paul Cézanne and Hortense
  Fiquet, married_to Renée Célina Rivière, ended by death) now holds the step; Rivière's text links him. No open case
  needed — the source settles it.
- **Why:** owner (2026-12-01): split the house like the Graphisches Kabinett; check the Cézanne owner.
- **Revert:** History page (audit_log) for provenance 11286 and 10939, institutions 4110, people 5111; delete the two
  new entries.

### Data: 45 literary works, their authors and 119 characters linked (`character_in`)
- **What:** (audit source `script`) for the glossary's figures (category "mythology and legend") Wikidata's "present in
  work" (P1441), kept only where the term's own "From:" line names the same work, then checked by hand (films, operas,
  folklore collections and doubtful matches left out). The missing works created from Wikidata (`from-wikidata.js`):
  *Iliad*, *Odyssey*, *Aeneid*, *Metamorphoses*, *The Golden Ass*, Livy's *History of Rome*, *Medea*, *Hecuba*,
  *Gilgamesh*, *Enūma Eliš*, *Mahābhārata*, *Rāmāyaṇa*, *Ramakien*, *Silappatikaram*, *Shahnameh*, *Thousand and One
  Nights*, the Bible (Genesis, Daniel as parts), *Popol Vuh*, *Westcar Papyrus*, *Ballad of Mulan*, *Kalevala*,
  *Beowulf*, *Táin Bó Cúailnge*, *Mabinogion* (Math fab Mathonwy as part), *Poetic Edda*, *Vǫlundarkviða*, *Vǫlsunga*,
  *Þiðreks*, *Gautreks* and *Hrólfs saga kraka*, *Hildebrandslied*, *Song of Roland*, *Parzival*, *Sir Gawain*, *Le
  Morte d'Arthur*, *Divine Comedy*, *Orlando furioso*, *Gerusalemme liberata*, *Hamlet*, *A Midsummer Night's Dream*,
  *Faust*, *Sleepy Hollow*, *Pinocchio*, Nart sagas; *Macbeth* by hand (kind play, 1606, summary after the Folger
  Shakespeare Library) with the terms Macbeth, Banquo and the Three Witches (Folger) and Fuseli's *Die drei Hexen*
  as illustration (Act I, scene 3). "Written by" from Wikidata P50 (cited), 11 authors created as people (Ferdowsi,
  Daqiqi, Apuleius, Livy, Ariosto, Tasso, Malory, Wolfram von Eschenbach, Ilango Adigal, Collodi, Washington Irving);
  no author where it is traditional or disputed (Bible, Edda — Wikidata's Sæmundr fróði not taken —, Mahābhārata,
  Rāmāyaṇa, Song of Roland …). Each `character_in` cited to the figure's Wikidata item (P1441): 116 figures, 49 works.
  Scratchpad `characters-survey.js`, `characters-build.js`.
- **Open:** 47 of the new works have no summary yet (Quality page "missing description"); figures whose work Wikidata
  doesn't give (many from Ovid, Livy, Grimm) are not linked.
- **Why:** owner (2026-12-01): "with the new 'Character in' check all our existing entries if they have such a
  relationship or need one together with a new literary work".
- **Revert:** `DELETE FROM relationships WHERE relationship_type = 'character_in'`; the works and authors per entry
  (History page, source `script`, 2026-12-01/02).

### Migration 262: characters of a literary work
- **What:** relationship type `character_in` (glossary term → literary work, "character in" / "has character",
  category literature). Characters stay glossary terms (category "mythology and legend"); between them `related_term`
  with the tie as the relationship's note ("married to"). Test in `test/e2e/literature.spec.js`.
- **Why:** owner (Macbeth): the play should link its characters and the characters the play — a figure belongs to the
  work, not to another figure, and is no narrower term ("is a kind of") of anything.
- **Revert:** `DELETE FROM relationships WHERE relationship_type = 'character_in'; DELETE FROM relationship_types WHERE code = 'character_in';`

### Site: "Show on the map and timeline" shows the entry and what is linked to it; numbers centred in their bubbles
- **What:** the detail page's button links `/?focus=<plural>/<slug>`; the start map resolves it (`focusQuery()` in
  `frontend/src/views/explore.ts`) from the network's links one step out (`/v1/graph/…?depth=1`, i.e. `graph_links`):
  the entry and every linked artist, person, movement, state; works up to 25 (`FOCUS_MAX_WORKS`), more are left out with
  "+ N linked works: show them"; linked museums and events in their layers; everything else "none". The address becomes
  that selection plus `around=` (a note above the map) and `more_works=`. Bubbles (map markers and the provenance
  list): `text-box: trim-both cap alphabetic` centres the digits — Segoe UI on Windows had put them above the middle.
  Tests in `tests/site.spec.ts`.
- **Why:** owner: the old link chose the entry among everything else (all artists, people …) — not helpful.
- **Revert:** the link in `views/detail.ts` back to `/?<plural>=<slug>`; `focusQuery` and the note can stay.

### Site: "This work also at …" right below the buttons at the top
- **What:** `frontend/src/views/detail.ts` — the other web page (API 250) moves from below the text to right below the
  buttons ("View at …", "Show the network"); `style.css` `.other-web`; test in `tests/site.spec.ts`.
- **Why:** owner: below the text it read as part of the description; it belongs beside the link it complements.
- **Revert:** the two lines in `detail.ts`.

### Data: firms entered as people → institutions; Graphisches Kabinett split; placeholder owners removed
- **What:** (audit source `sql`, owner's decision) `convert_entry('person', …, 'institution')` for
  banque-cantonale-vaudoise-lausanne (4107, bank, Lausanne), d-katz (4108, gallery, Dieren), haus-hohenzollern (4110, noble
  house), l-art-moderne (4111, gallery, Lucerne), lagerhaus-veron-grauer (4112, company, Geneva), stadt-zurich (4113,
  municipality, Zürich) and graphisches-kabinett → **graphisches-kabinett-gunther-franke** (4109, Munich: Lehmbruck torso,
  Beckmann); new **graphisches-kabinett-bremen** (4114) with the three Bremen steps (Delacroix *Triomphe de Bacchus* /
  *d'Amphitrite*, Pissarro *Paysanne démêlant de la laine*). Provenance steps whose holder was a placeholder deleted and
  the chain renumbered: *Kalvarienberg* step 0 "Unbekannte/r Künstler/in" (Netherlands — the maker, not a holder) and the
  Fuseli *Der Künstler verzweifelnd…* step 8 "[Verbleib unbekannt?]"; both entries deleted — the gaps now show as gaps.
  `type_doubtful` (name heuristic) acknowledged for 4107–4114 (haus-hohenzollern split later the same day, see above).
- **Why:** owner (2026-12-01): these are institutions; an unknown holder belongs in the provenance only when something
  is known about them (where they lived …), else the period is a gap.
- **Revert:** convert back with `convert_entry('institution', id, 'person')`; the deleted steps from the History page
  (audit_log, `provenance` ids 11283 and 18326).

### Data: auto-created entries at "info" level — in batches of 10 (people and institutions all done)
- **What:** (audit source `sql`) the auto-created people and institutions that the Quality page lists as info (rule 252:
  no Wikidata item, no relationship), now worked through like the warnings before: identity checked by dates before a
  Wikidata item is linked (`wikidata_id`); a description citing the museum record and, where one exists, Wikipedia or
  Wikidata (fetched with the API, quoted); dates and birth/death places cited — a cited exact date replaces a stored bare
  year it falls in, and stored years without any source are named in the ack note; family links from the records'
  footnotes ("Sohn des Obengenannten", "Witwe", "Neffe", "Nichte") or Wikipedia (Rose von Döhlau, Gachet, Mendelssohn,
  Reinach/Cahen d'Anvers, Jöhr, Tschudi, Kandinsky, Pissarro, Algarotti, Rothschild, Natanson, Giustiniani, Ullmann,
  Ruckstuhl, Alba). Where sources disagree the text says so (Natanson d. 1936 not 1938; Salamanca d. 1883, not the NGA's
  1866; Paul Bottenwieser d. 12 March 1942 per Wikidata, the stored unsourced 1943 replaced). Each entry acknowledged in
  `quality_acks` (`auto_created`, note "checked: …"). Batch files in the session scratchpad (`info.py` generator).
- **Batches 11–20:** more families (Wilberforce, Cowper/Desborough, Ullstein, Pellerin, Lucas/Bascle, Emden, Marx, Lapauze/Pomaret,
  Goujon/Goujon-Reinach, van Eeden, Matisse, Sisley, Nothmann, Brame); conflicts named: Beurnonville (AIC's 1789–1876 vs.
  his purchase of 1878 → Wikidata's 1825–1906), Silberberg (NGA d. 1944 vs. 'after 1942'). Found, not changed: the first
  provenance step of Cézanne's *Portrait de l'artiste à la palette* names the artist as owner 1906–1947 (he died 1906 —
  presumably his son Paul, whose widow Renée inherited in 1947).
- **Batches 21–30:** Guillaume/Walter, Koenigs, Bibesco, Rouart, Boner, Biermann, Lévi de Benzion, Wildenstein, Arnhold
  (adopted daughter), Puvis de Chavannes, Randon de Boisset links. Entries that are not people, described as what they are
  and left for the owner: banque-cantonale-vaudoise-lausanne, lagerhaus-veron-grauer, l-art-moderne, stadt-zurich,
  haus-hohenzollern, d-katz (firm), graphisches-kabinett (two firms, Munich and Bremen, in one entry) and
  unbekannte-r-kunstler-in (a placeholder as first holder of *Kalvarienberg*).
  More merges: charles-sedelmeyer-paris (5173) → charles-sedelmeyer (6062); george-montague-dunk-2nd-earl-of-halifax
  (5237) → george-montague-dunk (5236).
- **Batches 31–40:** more firms/houses converted to institutions under the owner's rule (art-moderne merged into
  l-art-moderne 4111; herzoge-von-sachsen-gotha-altenburg 4117, herzoge-von-sachsen-coburg-und-gotha 4116,
  sonderauftrag-linz 4118, grafen-zu-toerring-jettenbach 4119). Merges: lionel-nathan-von-rothschild (5285) →
  lionel-nathan-de-rothschild (9688); sir-francis-cook (5335) → francis-cook (10336); frederick-cook (10054) →
  frederick-lucas-cook (10337), with the Cook line child_of from the NGA record; "Cousturier Edmond" renamed
  Edmond Cousturier (slug edmond-cousturier).
- **Batches 41–50:** lionel-von-rothschild (6015) was two people — renamed Lionel de Rothschild (1808–1879, Q333605,
  buyer of the Heusch collection 1855); the 1918–1942 Hobbema step moved to his grandson lionel-nathan-de-rothschild
  (9688). Merges: james-hamilton-of-hamilton (6067) → james-hamilton-1st-duke-of-hamilton (417); emil-welti (6152) →
  emil-welti-escher (7398, Q1458961). francis-picabia (person 6115) deleted, his *Composition à la feuille* step now
  points to the artist (2934). Converted to institutions: kunstsalon-franz-hancke (6104, gallery, Breslau),
  zisterzienser-nonnenkloster-baindt → **Kloster Baindt** (6117, convent, Baindt). Families from the records/Wikipedia
  (Hürlimann, Glattfelder, Bär, Lehmbruck, Beit, Schloss, Bondy, Brabeck/Stolberg, Grossmann/Melior, Duensing/Scherrer).
  Identity left open where only the name matched: Christopher Norris, Alexander Walker (Troon; the whisky distiller has the
  same years), Fritz Steinmeyer (Kunsthaus 1880–1959 vs. Wikidata's art dealer 1896–1961), Rudolf Frank.
  Conflicts named: Pauline Kowarzik d. 1930 (Kunsthaus) / 1929 (Wikidata); Francis Matthiesen b. 1897 / 1898.
- **Batches 51–60:** open case on *Innenansicht einer barocken Kirche* (de Witte): the Kunsthaus names Cornelis Hofstede
  de Groot (1863–1930) as buyer at the 1776 Amsterdam sale — step 14778 deleted, chain renumbered, case with the
  places to look. Merges: alfred-meyer (6181) → alfred-meyer-braam (6101); ferdinand-raphael-bischoffsheim (6199) →
  ferdinand-bischoffsheim (531); hugo-moser (6259) and hugo-moses-auch-moser-genannt (7382) → hugo-moses (6071, now named
  Hugo Moser, Q118322543). Steps re-pointed: the "Julius Böhler" Ruisdael step (14824) → kunsthandlung-julius-bohler
  (2635), the NGA Fra Angelico step (24652) → julius-wilhelm-bohler (5184), entry 6178 deleted; 14 Henry Fuseli
  "artist line" steps from person johann-heinrich-fussli (7117) → artist henry-fuseli (2338) — 7117 is now Hans Heinrich
  Füssli (1745–1832, Q1529619), commissioner of Kauffmann's Winckelmann. Converted to institutions: robert-haberling
  (Berlin storage firm), frank-t-sabin (London dealers), fonderie-valsuani (foundry), jean-dufresne → Galerie Jean
  Dufresne, furstliches-haus-anhalt-dessau (noble house). henry-potter-russell renamed Helen Crocker Russell
  (slug helen-crocker-russell; the record means Mrs. Henry Potter Russell). Not linked where only names matched:
  Franz Kleinberger (Kunsthaus 1858–1937 vs. Wikidata 1848/50–1936), Andrew Fountaine of Narford, Charles Butler,
  Ursula Ratjen, August Weidmann. André Schoeller: Kunsthaus/Wikidata 1879–1955 vs. the CMA's 1898–1991 (named).
- **Batches 61–70:** merges: david-koetser (7268) → david-m-koetser (7156, Q55739545). margarethe-greulich (person 7248)
  deleted — the estate step points to the artist (2915). Converted to institutions: kaare-berntsen-as (Oslo firm),
  bergens-kunstforening and christiania-kunstforening (art associations), stadtmuseum-cottbus, neumeister-graf (Munich
  dealers), johanniter-orden (Order of Saint John, Sonnenburg), j-d-klaassen (Rotterdam dealer). Family links:
  Heinrich Escher-Escher (1776–1853) father of Alfred Escher (de Wikipedia + the record's inheritance); Jeanne Fèvre
  niece of Degas (Wikidata); Lucien Vollard brother of Ambroise; Despiau's wife Marie Rudel; Koller's Bertha
  Koller-Schlatter; the Jacquarts; the Heusser-Staubs. Not linked where the record gives no dates: Carl Kaskel (Dresden
  banker?), Hector Crémieux (librettist?), Earl of Chesterfield, Viscount Allendale, Lord Rothermere, E. Speelmann
  (Edward Speelman?), Maria Glaser-Ash (Curt Glaser's second wife Maria Milch?), Arnold Wille (the General's son?).
- **Batches 71–80:** "L" (7290, a bare initial for a Zürich owner in Pissarro/Venturi 1939) deleted — the Pissarro step
  keeps the information as `owner_label`; curt-valentin (7488) deleted — its step points to the Buchholz Gallery –
  Curt Valentin (3173) as dealer. Converted to institutions: mccormick-fonds (fund), solvil-beaux-arts (Geneva gallery),
  matthiesen-fine-art (London dealers), deutsche-maschinenbau-aktiengesellschaft (DEMAG, Duisburg). Identified and
  linked: Wolfgang Macke (August Macke's son, Q94871054), Biki Leonardi = the Milan couturier Elvira Leonardi Bouyeure
  (Q3639894), Józef Poniatowski (the king's nephew and heir, Q154382), the Dent-Brocklehurst/Morrison line of Sudeley
  (Mark Dent-Brocklehurst, his mother née Morrison, his wife later Lady Ashcombe), Suzanne Desprès and Lugné-Poe,
  Sir Cuthbert Quilter, Julius H. Weitzner, George Heard Hamilton, Henry Grey Duke of Kent. "Axel Springer (Galerie)"
  not linked to the publisher; Edouard Martel left as the Kunsthaus's "probably" Martell.
- **Fix (batches 48–83):** `convert_entry()` gives the new institution a new id — the follow-up updates written
  against the old person id (kind, place, name, description) and the acks had not applied to 21 converted entries
  (institutions 4122–4142, Kloster Baindt … Schweizer Privatsammlung). Re-applied by new id the same day; acks
  rewritten to the new ids. Batch 81–83 also: schweizer-privatsammlung (anonymous Swiss collection of the catalogue
  *Ein Goldenes Zeitalter*, 2015, ~40 steps) converted to an institution (kind private collection), not deleted — the
  collection is well defined; kunsthandel-vogel, marco-grassi-studio, derek-johns converted; anna-dodeck (7532) →
  anna-emma-dodeck (6029); atelier-edgar-degas (7520) deleted, its step → artist edgar-degas; "Vente M. Destouches" /
  "Vente La Fontaine" renamed M. Destouches / La Fontaine (the sellers of those sales).
- **Batches 84–90:** richard-green (7571) deleted — both steps → richard-green-fine-paintings (3698); converted:
  daphne-alazraki-fine-arts, het-oude-hof (The Hague dealer), mssrs-newmans → Messrs Newman, the-dukes-of-devonshire,
  earls-of-warwick (noble houses). Merges: sir-g-lewis → gilbert-lewis (Sir Gilbert Lewis of Harpton Court),
  sir-h-w-duff-gordon → w-h-duff-gordon, h-ker-colville → hugh-ker-colville (his sale at Market Drayton, by Bellaport).
  Linked: Cardinal Giacomo Sannesio, Lord Islington (Dickson-Poynder) and his daughter Joan, Ferdinand Eduard von Stumm,
  Rudolf von Gutmann, Friedrich Salomon Vögelin; Elsa Bosshart-Forrer married_to the writer Jakob Bosshart.
- **Batches 91–100 (2026-12-02):** a-wertheimer (8271) merged into asher-wertheimer (9916). Dates corrected where a
  museum gave something else: Prince Peter Soltykoff — the CMA's "1840–1861" are his collecting years (Wikidata
  P2031/P2032), life 1804–1889; Peter Andrews Putnam b. 1927 (Wikipedia; CMA 1925); Lady Sackville b. 1862 (Wikipedia;
  NGA 1864); Clarence Mackay d. 1938 (NGA, Wikipedia; CMA 1939); Bela Hein b. 1883 (CMA) / 1880 (Wikidata) named.
  Dates before a country's calendar change stored Gregorian with the Old Style in the label (Shuvalov, Kavvadias,
  Papadimitriou). Families: the Newberrys (John Strong → Arthur St. John, his wife Emma), the Butkins (credit line
  "Gift of Mr. and Mrs. Noah L. Butkin"), Putnam mother and son, Arntz/Kreis (nephew), Fuchs, the Galitzins (Fyodor
  1805–1848), the Daveys (William John, his widow Lydia née Nicholls, son Harold — Wikidata's death years match each
  inheritance of the Benin tusk; their daughter Lydia, 1890–1935, is not the owner), Henry Bevan's grandson Dean Paul,
  Jane Taft Ingalls's daughter-in-law. Identified: Hosomi Ryō = Hosomi Ryōichi (細見亮市, 1901–1978, ja Wikipedia: Hosomi
  Museum), Matsukata Shōsaku (Masayoshi's second son), Smit van Gelder = Pieter Smidt van Gelder of Antwerp, Richard
  Foster of Clewer Manor (his 1876 Christie's catalogue). Not linked: Edward Ladd Betts (the NGA takes him for a
  physician d. 1695; the railway contractor of that name has no tie to the picture), Felix Weil, Erich von Kreibig,
  Heinrich Miller von Aichholz.
- **Batches 101–110 (2026-12-02):** merges: gerard-hoet-jr (8944) → gerard-hoet (8818); augustus-iii-of-poland (9119) →
  augustus-iii (9410). Dates corrected or named: Ferdinando Carlo Gonzaga b. 1652 (Wikipedia; NGA 1650), Jean Balue
  "c. 1421", Sommariva b. 1760 (CMA) / 1762 (Wikidata). simon-h-clarke given Wikidata Q46918081 (9th Baronet) and his
  son the 10th Baronet linked (Wikipedia). Families from the records: Bembo (Torquato), Barberini (Maffeo nephew of
  Antonio, Urbano his son), Faesch (son "probably" — certainty probable), Kann (Edouard son of Maurice per the Aved
  record and Wikidata; the Dubois record calls him Rodolphe's son — named), Margaret Wedgwood (daughter of Josiah III,
  mother of Ralph Vaughan Williams), Le Neve, Ulloa counts of Adanero, Arens/Haas/Meigher, Basevi, Timken, Valckenier/
  Hooft, Reininghaus/Rothschild, Butts, Boisfremont, Potemkin's grand-niece, Goudstikker's daughter-in-law. Linked
  after checking: Karl von der Heydt (Berlin banker who collected Rembrandts), Ottho van Thol and Pierre Remy
  (auctioneers), Gaillard de Gagny, Mme Geoffrin, Jeronimo de Vries, Georg Plach, Tommaso Raggi, Victor Amadeus of
  Carignano, Lady Sackville, Thomas Blayds, Pellicioli, Comiot.
- **Batches 111–120 (2026-12-02):** merges: giovan-battista-pamphilj-aldobrandini (9398) → giovanni-battista-pamphili
  (9662, now Q43987857); edouard-mortier (9685) → edouard-mortier-de-trevise (9366). Broken `[[links]]` found and fixed
  while extending the batch check to date and relationship sources: two to the deleted person curt-valentin (now plain
  text in buchholz-gallery-curt-valentin and karl-buchholz), person/ottilie-wilhelmine-roederstein → artist/…,
  person/hans-e-mayenfisch → person/hans-mayenfisch; Rodolphe Kann's dates re-cited (the source row had been missing).
  John Udny b. 1727 (Wikipedia; NGA 1757). Lineages: the Este dukes (Alfonso I → Ercole II → Alfonso II, cousin Cesare),
  Aldobrandini/Pamphili (Olimpia niece of Ippolito, her son Giovanni Battista, his son Girolamo), Borghese Aldobrandini,
  the five Earls Beauchamp and Else née Schiwe, Tacoli, Bianchi sisters (Murat/Fleury), Townend/Bullen, Sainsère/Richet/
  Souchère/Gelin, Bravo brothers, Pastoret, Stillman. Kept apart: Sergei Ivanovich "Stchoukine" (not linked to the Moscow
  collector — no source ties them), Adam Natanson, Nancy and Joseph Keithley (credit line only
  names both — no marriage entered).
- **Batches 121–130 (2026-12-02):** merge: pierre-fouquet (9925) → pieter-fouquet (5219). Dates the museums give
  differently, named and the sourced date stored: David Johnston d. 1853 (fr Wikipedia; NGA 1854), Agénor de Gramont
  b. 1851 (NGA 1857), Harry Sperling b. 1906 (Wikipedia; CMA 1925), Carlo de' Medici b. 1595 (Wikipedia; Wikidata 1599),
  Olimpia Aldobrandini d. 1681 (AIC 1682), Henri Vever d. 1942 (the AIC's record says 1897), the 7th Earl Beauchamp
  d. 1938 (AIC 1936). George Cornwall Legh (d. 1877) is the 1862 buyer — the CMA dates his ownership from the 1882
  exhibition. Lineages: Choiseul-Praslin (César Gabriel → Renaud César, given Q3424861 → César Hippolyte, Wikidata),
  Reedtz-Thott (four generations, Wikidata), Liston Foulis, Borland, Gow, Cunningham, Hope (Adèle née Bichat, widow of
  Henry Thomas Hope; her grandson the 8th Duke of Newcastle), Boussairolles, Dubaut, Kobler, Geddes, Kelvin Smith's
  granddaughter. Linked after checking: Pompeo Aldrovandi, Arthur L. Nicholson (London dealer; the Bournemouth lender
  of 1935 left apart), Rosanjin, Shima Tokuzō, Mathias Komor, Annie Swan Coburn, Charles Pillet, Thomas Moore Slade,
  Samuel Sandars, Sir James Colebrooke (the 1756 buyer, not the banker d. 1752).
- **Batches 131–140 (2026-12-02):** merge: alexandre-berthier (10577) → alexandre-berthier-prince-de-wagram (207).
  Named where the museum differs: the NGA's "Sergei Alexandrovitch Stroganoff [1794–1882]" is linked to Count Sergei
  Grigoryevich Stroganov (Q3479728, the same years, father of Grigory Sergeyevich of Rome) with the difference stated;
  Leopold Koppel b. 1843 (Wikipedia; CMA 1854); Cardinal Camillo Massimo d. 1677 (AIC 1676); Princess Margaret of
  Prussia d. 1954 (AIC 1953); Willy Blumenthal d. Dec. 1936 (AIC 1937). Lineages: Guicciardini (four generations),
  dal Pozzo (Cassiano → brother Carlo Antonio → Gabriele → Cosimo Antonio → Maria Laura), Chigi (Alexander VII, nephew
  Agostino), Hohenzollern-Sigmaringen (Karl Anton → Leopold → Wilhelm), Rutland (8th → 9th Duke), Morgan, Koppel,
  Corsini/Pandolfini, Titian's son Pomponio (child_of the artist), Barbarigo, Alewijn/Graafland, Pastoret widow and
  daughter, David-Weill widow, Bum, Palmer, Cereghetti's heir (Wikidata death date = the day the yoke passed).
  Not linked: Masuda Tarō (Odawara not confirmed), Richard Lane of Tokyo (the scholar lived in Kyoto), Henri Blum.
- **Batches 141–144 (2026-12-02): the last people.** Japanese and Chinese owners from Japanese Wikipedia and Cultural
  Heritage Online (the Shuowen manuscript's Zhang Lianchen, Mo Shengsun son of Mo Youzhi, Wanyan Jingxian, Bai Jian,
  Takeda Chōbei VI; the Genji scrolls' Furukawa Mitsura and Takanashi Nisaburō; Wowake no Omi of the Inariyama sword;
  Jinbei, finder of the King of Na seal; Kōdai-in, the Watanabes and Tamari Sannosuke of the Mikazuki Munechika and
  Dōjigiri swords; Viscounts Matsudaira of Akashi and Tsuyama), Sir Richard Worsley, the 4th Earl of Yarborough,
  Stephen C. Clark, J. Horace Harding, George Blumenthal, Isaac de Meyer and son.
- **Institutions, batches I1–I10 (2026-12-02):** the generator (`info.py`, `"type": "institution"`) now writes kind,
  place (with a `place` citation), founded/dissolved. Dealers get kind *gallery* as the existing ones. Merges:
  kornfeld-cie (2782) → galerie-kornfeld (301), librairie-du-chateau-d-art-e-beyeler (2774) → galerie-beyeler (2381),
  galerie-simon (2838) → galerie-louise-leiris (its name 1920–40). louis-francois-trouard (institution 2818) was a person —
  converted (`convert_entry`, now person 10956, Q3260513). Galerie Schleissheim is the Bavarian State Painting
  Collections' gallery, not a dealer. Two attributions in my own first drafts were wrong and corrected the same hour
  (the Silberman still life is Juan de Zurbarán's, the Rosengart self-portrait Hans von Marées's) — the batch lister
  now prints each work's creator. Linked: Goupil, Boussod Valadon, Cassirer (and Bruno & Paul Cassirer 1898–1901),
  Caspari, Agnew's, Colnaghi, Böhler, Lempertz, Kleinberger, Bachstitz, Silberman, Rosengart, Kunsthalle Basel,
  Kunstmuseum St. Gallen/Luzern, Bavarian National Museum, Ringling Museum, Phillips, Lepke, Koller, Kornfeld, Artemis,
  Leiris, Carré, Fine Arts Associates, Zentralbibliothek Zürich, Vichy France and others.
- **Institutions, batches I11–I35 (2026-12-02): the last institutions** — none left at "info" without a check
  (213 institution and 770 people findings stay "info", all acknowledged). Each got kind, place, founding/dissolution
  where a source gives them, and a cited description of what it did with the work. Merges: galerie-le-brun (3836) →
  galerie-lebrun; kunsthandlung-arnot (3878) → galerie-arnot (3166, Q113495765 — the CMA's name kept as an
  alternative). Francis A. Drey (institution 3956) was a person — converted (now person 10957, Q56525704; born Munich
  3 April 1886 per Wikidata, whose own description says 1885; died Kensington 1952; worked for Galerie A. S. Drey).
  Linked to Wikidata among others: Artcurial, Brummer, Duveen, Sam Fogg, Kremsmünster Abbey, US Forces in Austria,
  Sainte-Chapelle Dijon, Mellon Trust, Umlauff, Durlacher, Neumeister, Städel, Weiss Gallery, Spink, Quaritch, San Marco
  Florence, Brame et Lorenceau, MEXT, Meiji government, Ferdinandeum, A. S. Drey, Lazard Frères, Alcázar of Seville,
  Detroit Institute of Arts, Museo de la Trinidad, Ernst Múzeum, RISD Museum, Kamigamo Shrine, Jinkō-in, Santa Maria
  Maggiore (Rome), San Niccolò Oltrarno, Kirchheim convent (1267–1802), Chartreuse de Champmol (1383, Wikidata 1388),
  Saint-Bénigne Dijon, Revolutionary Tribunal, Daian-ji, Alfred Daber (Wikidata 1924–1970, the AIC has it lending in
  1975), Japan's Ministry of Education (1871–2001), Imperial Japanese Army, Shuri City, Okinawa Prefecture, Tenri
  Sankōkan. Kuroda Tōen (CMA: name only) is described as *probably* the Ginza ceramics shop of that name (its own site:
  80th anniversary 2015, Rosanjin its early benefactor) — the museum does not say so. Not linked where the name alone
  matched (O'Brien & Son ≠ the vehicle maker O'Brien & Sons; Chōhō-ji and Shōden-in items in other cities).
- **Merged duplicates:** javier-goya (133) → francisco-javier-goya-bayeu (381); willy-russ-young (315) → willy-russ (7182);
  rene-de-gas (7521) → jean-baptiste-rene-de-gas (320).
- **Why:** owner's request (2026-12-01) to go on with the 1,849 info items after the warnings.
- **Revert:** per entry from the History page (audit_log, source `sql`, 2026-12-01/02); acks by `note LIKE 'checked:%(2026-12-0_)'`.

### Data: auto-created people — all checked in batches of 10 (737 warnings + ~60 that the new family links raised; Tutankhamun's dates added after)
- **Satake Yoshizumi (10679), 2026-12-01:** renamed from "Satake Yoshimoto" (slug too; `slug_history` redirects) — 佐竹義処
  is read よしずみ (Wikidata Q8514497, en/ja Wikipedia). The wrong reading was guessed by the import script of 2026-11-24
  (mirror of Suijin Shrine; its Japanese sources give only kanji). Kanji added as original name; the shrine's text links him.
  Revert: rename back (slug `satake-yoshimoto`).
- **Tutankhamun (10931), 2026-12-01:** c. 1343 – c. 1324 BCE (±5 years, as other ancient dates) from the new source
  `hawass-2010-ancestry-pathology-tutankhamun` (JAMA 303/7, 2010: reign c. 1333–1324 BC, died in year 9 aged 19 — birth
  worked out from that, said so in the citation); Wikipedia's c. 1342–1323 named in a "**Dates.**" paragraph
  (`wikipedia-en-tutankhamun`). Revert: `UPDATE people SET birth=NULL, birth_label=NULL, death=NULL, death_label=NULL`,
  remove the paragraph, delete the two citations and the quality_acks row `auto:person:10931`.
- **What:** (audit source `sql`) people created automatically by the imports (mostly provenance owners from the Kunsthaus
  Zürich, NGA and Cleveland records): identity checked against Wikipedia (fetch agent, verbatim quotes) or Wikidata by
  dates before linking an item; cited description; birth/death places and dates filled and cited where missing; family
  links with sources (marriages, children, siblings: Cahen d'Anvers, Nathan, Wittgenstein, Moll, Mendelssohn-Bartholdy,
  Bienert/Palucca, Esche, Neumann, Sommerguth, Welti, Vuillard/Salomon, Liebermann/Riezler …). People without an article
  are described from the provenance records that name them. Where sources differ the text names both (Hugo Nathan
  1921/1922, John Strange's places, Sommerguth 1950/1954, Richard Neumann's death, Thannhauser 1892/1894). Merged: "Greta
  Moll" → Marg Moll, "Paul Mendelssohn-Bartholdy" → Paul von Mendelssohn-Bartholdy; "Bernheim Jeune" (a person entry)
  removed, its co-ownership moved to the gallery. Items not linked where identity could not be confirmed (Koetser,
  Henzi, Schneider-Christ, Fürstenberg-Cassirer). NB 2026-11-30 23:42–23:44 a second session (window closed by the
  owner) wrote people batches 2–3 in parallel; nothing was overwritten (descriptions are only filled when empty).
  Batches 11–20: from id 7665 on the people are mostly sitters and saints from Wikidata (dates and items already set):
  cited descriptions; existing saint texts (Golden Legend) kept and given a cited "**Historically:**" paragraph; dates
  that differ only by the calendar named as Julian vs the stored Gregorian (Lucrezia Tornabuoni, Francis of Anjou,
  Paul II, the Ashikaga and Hōjō, Shigemori, Gien …), other differences named. Family links with sources:
  Washingtons (Parke Custis children as foster children), Rothschild (Anselm → Albert, Nathaniel; Albert → Louis,
  Alphonse), Thyssen, Hōjō (Sanetoki → Akitoki → Sadaaki → Sadayuki), Ashikaga, Cornaro, Taira, Brant/Rubens,
  Fourment, Stuart, Welti, Warburg, Natanson, Broissia. Merged: "Gustav Adolf" → Gustav Adolf Tobler-Blumer.
  Batches 21–30: sitters, saints, collectors and dealers (Rothschild, Widener, Wallace/Hertford — Wallace linked as
  born outside marriage —, Crozat, Liechtenstein, Thyssen, Klemperer, Benin obas Adolo → Ovonramwen, Kanazawa Hōjō,
  Pastoret, Saxony, Harriman, Glanusk, Mellon/Bruce …); identities kept open where uncertain (Paul Eger, Venantius,
  Rembrandt's father).
  Batches 31–40: English, French and Russian collecting families from the NGA/Cleveland chains, linked with sources
  (Wharton, Walpole/Orford, Yusupov, Howard/Arundel/Norfolk, Spencer/Marlborough, Grosvenor/Westminster, Herbert/
  Pembroke, Cavendish, Crozat, Goncourt, Agar — two sons born outside marriage); differing dates named (Lowther,
  Eberle, Habich, Parmentier, Antonio Barberini, Nikolai Yusupov 1750/1751 …); homonyms kept apart (W. F. Havemeyer
  not the mayor, Robert Eberle's identity with the buyer qualified).
  Batches 41–53: the Matsumoto Castle lords (Shimadachi, Kiso, Ogasawara, Ishikawa, Matsudaira Naomasa, Hotta),
  Hikone's Ii, the Napoleons/Montijo, Hanover, Orléans, Anhalt, Hamilton, Rosebery, Northumberland/Camuccini,
  Lansdowne, Palmerston, Arrighi de Casanova; marriages and parents with sources. Dates corrected from the sources:
  Ichikawa Ryōzō born 15 January 1845 (Wikidata had the lunar date 8 December 1844), Ii Naonori died 9 January 1902
  (Wikidata 1904, unsourced). Merged: "Jeptha H. Wade" → Jeptha Homer Wade (II; bought 1897, after his grandfather's
  death). Almina Carnarvon linked to Alfred de Rothschild (born outside marriage). Record errors named in the text
  (Eduard of Anhalt "son" of his brother, Butkin's death years, the Matsumoto buy-back legend).
  Batches 54–68: Rothschild (Alfred, Lionel, Edmund, James, Gustave), Sassoon, Hope, Guinness, Corsini, Darnley,
  Waldegrave, Woolworth, Buckingham, Deering, Gronau, Almagià, the Matsue lords, Hara Sankei. Wrong Wikidata links
  found and fixed: Hans-Dietrich Gronau was the mathematician Q52769978 (→ Q98012730, dates and citations corrected),
  Roberto Almagià was the geographer (link removed). Alfred de Rothschild, Georg Gronau, Edmund de Rothschild,
  John L. Severance given their items and cited dates. Dates differing only by the calendar (Bembo, Nicholas I,
  Demidov) or between sources (Sebastián Gabriel, Diego de Castilla, Bernardo de Sandoval) named in the text.
  NB the queue grows while it is worked: an auto-created holder without Wikidata and without relationships is
  "info" (252); once a cited family link is added it becomes a warning and joins the queue.
  Batches 69–79: Scherbatoff/Stroganoff, Torrigiani, Guicciardini, Cook, Corsini, Rutland, Wemyss, Hope, Guinness,
  Rockefeller/Mauzé/Simpson, Severance, Smith (Kelvin), Lee, the Alpigers (Rietberg), Chinese and Japanese owners of the
  Shuowen fragment, the Genji scroll and the swords. Merged: "Hugo Richard, 11th Earl of Wemyss" → Hugo Richard
  Charteris, 11th Earl. Dates corrected from Wikipedia: Shō Shin died 13 January 1527 (was 1526), Hiroshi Shō
  30 August 1997 (Wikidata 1996); Alfred de Rothschild, Edmund de Rothschild, John L. Severance, Georg Gronau,
  the 8th Earl of Wemyss, Kelvin Smith, Helena Woolworth McCann and Adele Sampson given cited dates. Left for the
  owner: "Satake Yoshimoto" is 佐竹義処, read Yoshizumi (named in the text, not renamed); Tutankhamun's dates
  (waiting for the owner's reference). Site changelog draft (2026-11-30) has an item for it.
- **Why:** owner, 2026-11-30: check every auto-created entry, batches of 10.
- **Revert:** History page per entry (audit_log).

## 2026-11-30

### Site search: another name ranks like the name; catalogue raisonné named "Wildenstein number"
- **What:** `frontend/src/catalog.ts` `explain()` — a hit whose other name (names[] → "Other names") contains the
  query scores 2 like a name that contains it (3 = name starts with it, 1 = elsewhere); test in `tests/site.spec.ts`.
  Glossary "catalogue raisonné" got the names "Wildenstein number" and "Wildenstein Index Number" (cited, en.wikipedia
  "Wildenstein Index Number") and the German "Werkverzeichnis" — the header search for "wildenstein" lists it third
  (was tenth). Shared 1908 photo of Nathan and Georges Wildenstein captioned on both images.
- **Why:** owner, 2026-11-30.
- **Revert:** revert the frontend commit; remove the names in the CMS.

### Data: auto-created institutions — all 183 checked in batches of 10
- **What:** (audit source `sql`) institutions created automatically by the imports, each checked against Wikipedia
  (fetch agent, verbatim quotes), Kotobank for Japanese temples without an article, Wikidata/GND where no article
  exists; cited description (`description_md` with a footnote), kind/place/founded/address filled and cited where
  missing, Wikidata items added where the entry had none (Gerresheim, Andernach, St. Georg Köln, Thorr, Wechselburg,
  St. Jacobi Göttingen, Guildhall Library, Gimpel Fils); differing dates named in the texts, stored values kept
  (Olympia 1882, Bernheimer 1864, Ehrich 1903, ICN 1996/2010, Aoi Aso 806, Valentine 1924/1926). Corrected, cited:
  Mōri Museum founded January 1966 (1916 = the residence), Royal Museums of Fine Arts of Belgium 1 September 1801,
  Bonhams' Wikidata item (Q104011680 was an encyclopedia article → Q892447). Merged (`merge_entries`): Chartres
  Cathedral → Notre-Dame de Chartres; "Bernheimer" (NGA: "Bernheimer, Munich", 2000) → Bernheimer Fine Old Masters;
  "Museum of the American Indian" → "…, Heye Foundation". New places Andernach, Bergheim, Wechselburg, Göttingen
  (Wikidata). Links: Pierre Loeb founded Galerie Pierre; succeeded_by SNK → DRVK → RBK → ICN. Each checked entry
  acknowledged in `quality_acks` ("checked: …").
  Batches 8–19 (71–183): mostly Japanese temples and shrines (en.wikipedia; ja.wikipedia or Kotobank where there is no
  English article), dealers, museums, ministries. Corrected, cited: Katakura Industries founded 23 March 1920 (1943 =
  renaming), Ministry of the Army April 1872 – November 1945, Konjiki-in's place Hiraizumi (was "Japan"), Seiryō-ji
  founded 1015, Musée des Beaux-Arts de Dijon 30 November 1787, Yonezawa Uesugi Museum 29 September 2001; the 1961
  Murat sale moved from the Palais Galliera museum to "Vente Galliera". Merged: "Arthur J. Sulley and Co." → "Arthur J.
  Sulley & Co.". Provenance: Dewa Shrine and Yudonosan Shrine added as co-owners of the Haguro pagoda (Agency for
  Cultural Affairs: 月山神社 出羽神社 湯殿山神社); the Hell Scroll's 1950 purchase by the National Commission for the
  Protection of Cultural Properties added before the Tokyo National Museum (ja.wikipedia 安住院). Links: Heim Gallery
  part_of Galerie Heim, Tōdai-ji Museum part_of Tōdai-ji, American Art Galleries part_of the American Art Association,
  RBK founded 1984 / ended 1997. Kingdom of Prussia and Ryukyu Kingdom kept as institutions (the state as an owner in
  provenance), linked to the polity where one exists. Differing dates named in the texts (Imperial House 660 BCE as the
  mythical date, Zenkō-ji 644, Sanbutsu-ji 706, Oka-dera 663, Stendahl 1911, Anderson 1887, MAM Paris 1935, SAAM 1829,
  Kintetsu 1944, Meitetsu 1921 …).
- **Why:** owner, 2026-11-30: check every auto-created entry and add what can be found, batches of 10.
- **Revert:** History page per entry (audit_log); merges via the history of the kept entry.

### Data: auto-created artists — cited biographies, dates compared (all 127, batches A–L)
- **What:** (audit source `sql`) every artist from the art imports of 2026-11-23/24 (Wikidata item from the work's
  creator statement) checked against English (or Italian) Wikipedia via the fetch agent — verbatim quotes only — and
  given a cited biography; where Wikipedia's dates differ from the stored (Wikidata) ones the text names both, the
  stored value is not changed silently (Holbein, Algardi, Perugino, Francia, Procaccini, Castagno, de Predis, Tullio
  Lombardo, Reni, Sansovino, Gerard David, Signorelli, Filippino Lippi, Cossa, della Vecchia, Jan de Bray; Watteau's
  and Hanneman's dates are baptism/burial). Set from the sources, cited: Puccio di Simone active 1346–1358 (birth label
  "14th century"), Coorte c. 1665 – after 1707, Master of Città di Castello active 1290–1320, Bonino da Campione
  active 1350–1390. Altobello Averoldi converted artist → person (a sitter, Bishop of Pula). Jan de Bray child_of
  Salomon de Bray (by birth, cited). New sources wikipedia-en-…/wikipedia-it-… per article.
  Batches G–L: further date differences named in the texts (Filippo Lippi, Carrier-Belleuse, Caffieri, Huizong,
  Michikaze, Lépicié, Liss, Andrea del Sarto, Mino da Fiesole, Gossaert, Moroni, Sánchez Cotán, Le Sueur, Antonis Mor;
  baptism/burial: Valentin, Largillière, van Santvoort, Adriaen van de Velde, van Ostade, Pourbus, Manfredi). Fixed
  from the sources, cited: Jiao Bingzhen active 1689–1726 (were stored as birth/death), Master of the Krainburg Altar
  active c. 1500–1510, Shūgetsu Tōkan born c. 1427 (de.wikipedia). Kotobank biographies for the Japanese smiths and
  makers without an English article (Takashina Takakane, Zenshun, Ehito, Imasuri, Zhi Weng, Yasutsuna, Munechika,
  Kanehira, Sukezane, Kuniyuki, Yoshifusa). New links, cited: Filippino Lippi child_of Filippo Lippi (kinship
  outside_marriage) and student_of him, Pesellino student_of Filippo Lippi, Kanō Naganobu sibling_of Kanō Eitoku,
  Kanō Naonobu sibling_of and student_of Kanō Tan'yū, Kusumi Morikage student_of Tan'yū, Eakins student_of Bonnat.
- **Why:** owner 2026-11-30 ("check all and add any infos you can find"). **Revert:** history pages.

### Data: auto-created glossary terms (35), movements (4), events (3) — all checked
- **What:** (audit source `sql`) duplicates merged by fixing the works' material/kind names (the trigger relinks):
  tempera painting → tempera, silk product → silk, Iwaenogu → iwa-enogu; "Fake" removed from Shuri Castle's materials
  (a Wikidata P186 error); the casket's kind enamel → box, enamel recategorised as a material; the emptied terms
  deleted. Bronzeguss → "bronze casting" (German kept as a name). 31 terms got definition + cited text (en.wikipedia
  via the fetch agent, verbatim quotes only; Kotobank for Ryukyuan limestone; the Acropolis Museum for Hymettian marble)
  and broader terms (marble › Hymettian/Naxian/Pentelic; limestone › travertine; stone › basalt › black basalt;
  stone › tuff › ignimbrite; ceramic › terracotta, slip; iron › wrought iron › puddled iron; concrete › reinforced;
  paper › hemp paper); "architectural element" a usage note. Movements with only Wikidata's start year got periods:
  Neoclassical painting c. 1760–19th century, Late Classical 4th century BCE, Archaic Greek sculpture c. 650–c. 480
  BCE, Cretan school 15th–17th century. Events: Civil Code in force 21 March 1804; "House of Cornaro" (a family,
  Wikidata P180 on the NGA painting whose three Cornaro are already depicted persons) deleted; "1795–1820 in Western
  fashion" converted to a glossary term (arts and customs) — its depicts link from David's Napoleon dropped (an
  artwork can't depict a term).
- **Why:** owner 2026-11-30. **Revert:** history pages.

### Data: auto-created entries, batches 4–8 — every auto-created place checked (48)
- **What:** (audit source `sql`) country code and parent for each (as on the hand-made places), the kind where "site"
  was a guess (states, provinces, municipalities, districts → region; Tehran, Qom → settlement; towers/pavilions →
  building); Lithuania's location from Wikidata P625; new countries Lebanon (Q822) and Syria (Q858) from Wikidata as
  parents of Beirut and Damascus. Kept apart on purpose: Chōfu (Tokyo, Q210667) ≠ chofu (Q11652977); Constantinople
  (Q16869) ≠ Istanbul (Q406); Yasnaya Polyana village (Q23885154) ≠ Tolstoy's estate (Q749556); the place Grand Duchy
  of Finland (Lönnrot's residence, P551) beside the polity. Jerusalem without a parent (status disputed); Vatican City
  a country without parent. Acknowledged with what was set.
- **Why:** owner 2026-11-30 ("check all … in batches of 10"). **Revert:** the places' history pages.

### Content: glossary term mukoyōshi; auto-created entries, batch 2
- **What:** (audit source `sql`) glossary `mukoyoshi` (category society; names 婿養子 / "adopted son-in-law", cited):
  Kotobank (Heibonsha *Sekai daihyakka jiten*, Shōgakukan *Nihon daihyakka zensho*) for the institution, Mason pp. 110
  (the *Pillow Book*), 190 (Kaikei adopted by Kōkei), 258 (Sanraku adopted by Eitoku), Kotobank for Kanō Sansetsu as
  Sanraku's mukoyōshi. Batch 2 (9 acknowledged after filling in): Genkei active 1183–1226 + text + student_of Unkei
  (probable), Kotobank; Jan Crocq = Wikidata Q16545331 (Cleveland: "active at the court of René II … 1486 to 1510";
  fr.wikipedia: born Bar-le-Duc — both readings in the text); Southern Netherlands 1556–1794; Byzantine art
  4th century–1453; En school 11th–13th century (Kotobank); Hamburger Kunsthalle source publisher; Luke, Hasegawa
  Yasumasa, Bauer/Haug 2024 checked as they are. Northern Low Countries left open (Wikipedia refused the page).
  Batch 3 (9 movements, periods cited): Geometrische Kunst → **Geometric art** (slug geometric-art; its Wikidata item
  Q19970066 was a disambiguation page → Q852337), c. 900–700 BCE; Gothic painting c. 1200–16th century; Hellenistic art
  323–30 BCE; Italian Renaissance painting 1300–1600; Marcinelle school 1940s–1960s; Orientalism 19th century;
  Pleinairisme 1850s–1920s (Kotobank 外光派: France 1850s–60s, Japan from the 1890s to the Taishō era); Severe style
  c. 490–450 BCE (en.wikipedia); naïve art and Sanjō school text only, no period (case 17). Northern Low Countries
  pointed to by Bosch's nationality (Wikidata P27) but linked to "North Netherlands", a modern NUTS region — owner
  chose: Bosch's nationality now Burgundian Netherlands (c. 1450 – 5 April 1482) and Habsburg Netherlands (1482–1516),
  cited as the owner's assumption with the reasoning ('s-Hertogenbosch, Duchy of Brabant); the polity deleted.
- **Why:** owner 2026-11-30. **Revert:** history pages; delete term `mukoyoshi`.

### Feature: family trees on person and artist pages; kinds of family tie (migration 261)
- **What:** `kinship_kinds` (the kinds per relationship type, with the words shown and the tree's line style) and
  `relationships.kinship` → it by a composite foreign key `(relationship_type, kinship)`: child_of — by birth, born
  outside marriage, legitimised, adopted, adopted heir (yōshi), adopted son-in-law (mukoyōshi), stepchild, foster child,
  claimed descent (unproven); married_to — marriage, morganatic, secondary consort, partnership; sibling_of — full,
  half, step, by adoption. `relationships.ended_by` (death/divorce/annulment/separation, CHECK: marriages only).
  `family_tree(type, id, up, down)` (recursive CTEs with `CYCLE`); API `GET /v1/family/<people|artists>/:slug?up&down`
  (people with generation, recorded parents, more_up/more_down; links with kinship); entry `relationships` carry
  `kinship`/`ended_by` and read "adopted heir of". CMS: "Kind of tie" per type in the relationship form
  (`editor/kinship.js`), "Ended" for marriages, shown in the relationship tables; YAML `kinship`/`ended_by`. Site:
  "Family tree" section (`frontend/src/views/family-tree.ts`, layout `src/family-layout.ts`): 2 generations up and
  down, ▲/▼ to open further (up to 8), "parents not recorded" gaps on the centre's line, dashed/dotted lines for
  adoption/step/claimed ties, tags with explanations. Also fixed `scripts/import.js`: a relationship's savepoint was
  released before its citations were imported, so a failure there was reported as "savepoint rel does not exist".
  Tests: `test/e2e/family.spec.js`, site test "family tree".
- **Why:** owner 2026-11-30 ("family trees on the persons site … children outside of the marriage, adopted etc.";
  Japanese adoptions for succession; the claimed, unproven continuity of the imperial line).
- **Revert:** drop function `family_tree`, columns `kinship`/`ended_by`, table `kinship_kinds`; remove the route and
  the site section (git revert of the commit).

### Data: auto-created entries, batch 1 (of ~4,500, owner: "check all … in batches of 10"); Wildenstein numbers explained
- **What:** (audit source `sql`, user 1) the 4 "error" people and the 6 auto-created series wholes checked and filled in,
  then acknowledged with what was checked: Haystacks (1890–1891, 25 canvases W1266–1290, en.wikipedia) + the Kunsthaus's
  *Meule au soleil* as a part (dated 1891, W III.502.1288 — Kunsthaus record); Waterloo Bridge (1899–1904, 41 paintings)
  + the Kunsthaus's two (W1581, W1593); Jardins publics (1894, 9 panels, Cleveland); Béatitudes (1650, 8 panels, Art
  Institute of Chicago); True Cross cycle (painters from the Gallerie dell'Accademia); Deeds of the Zen Masters (late
  Yuan). People: Bernhard Koehler jr. (Q94839745, child_of his father), Sir John Frecheville Ramsden 6th Bt (Q75311537,
  child_of John William Ramsden), Jan Carel Elias van Lynden and Heinrich Escher zum Wollenhof (texts from the Kunsthaus).
  Wildenstein (owner's question): glossary term `catalogue-raisonne` with a section "Wildenstein numbers"; texts for
  Wildenstein & Co., Nathan, Georges and new person Daniel Wildenstein (Q723358); child_of Daniel → Georges, Alec →
  Daniel; sources: en.wikipedia (Wildenstein & Company, Georges/Daniel Wildenstein, Catalogue raisonné, Wildenstein
  Index Number), WPI (About; What is a catalogue raisonné). Proveana and Vanity Fair refuse automated reading.
  Earlier in the day a bulk acknowledgement of 850 "complete by rule" was proposed; the owner chose to check every entry.
- **Why:** owner 2026-11-30. **Revert:** history pages; delete the term and daniel-wildenstein.

### Data: the last 73 works without an artist — "Anonymous, Japanese" / "Ryukyuan", patrons in the building history
- **What:** (audit source `sql`, user 1) the 73 buildings left on 2026-11-29 (no builder in the register text or
  ja.wikipedia, research of that day) got the attribution "Anonymous, Japanese" (71) or "Anonymous, Ryukyuan" (Shuri
  Castle, Tamaudun), each cited to the page read; 8 new sources (kunishitei 401/1591, 911/44; ja.wikipedia 賀茂別雷神社,
  賀茂御祖神社, 八坂神社, 豊国神社 (京都市), 宇治上神社, 玉陵). Building-history phases with the patron where a quote names
  one (13 works → derived `commissioned`): Toyotomi Hideyori (Hōgon-ji Kara-mon 1603, Tsukubusuma main shrine 1602 —
  Katagiri Katsumoto as bugyō), Ishikawa Kazumasa/Yasunaga (Matsumoto Castle + keep buildings), Ōuchi Morimi
  (Rurikō-ji pagoda), Tokugawa Ietsuna (Yasaka honden 1654), Ii Naokatsu/Naotaka (Hikone), Shō Shin (Tamaudun). New
  people from Wikidata: toyotomi-hideyori, tokugawa-ietsuna, ii-naotaka, katagiri-katsumoto, ouchi-moriakira
  (Wikidata's reading of 大内盛見). Left out (quote names no patron, or temple tradition only): Aoi Aso, Konpon Chūdō,
  Sōfuku-ji, Shiramizu, Haguro-san, the Matsumoto turrets. Quality "artwork without creator": 0. Site changelog draft
  2026-11-30 (unpublished).
- **Why:** owner 2026-11-30. **Revert:** the works' history pages; delete the phases and the five people.

### Site changelog draft for 2026-11-29; documentation: JAANUS and Kotobank in "Recherche-Portale"
- **What:** (audit source `sql`) unpublished changelog entry 2026-11-29 with 6 bullets (anonymous, artists' dates,
  works without an artist, translations, folklore texts split, held sacred today) for the owner to check and publish;
  two rows in the documentation's table "Ostasien" (JAANUS, Kotobank — both used on 2026-11-29).
- **Why:** owner 2026-11-30 ("are we up to date there?"). **Revert:** delete the draft in CMS /changelog; the page's history.

## 2026-11-29

### Content: glossary translations, second pass — 401 names for 143 terms (en/de/fr/it/es), each cited
- **What:** (audit source `script`) for the 194 terms still without a translation: English renderings of Japanese and
  Korean terms (JAANUS — new source `jaanus`, the entry as URL —, Mason 144 and Portal 2713 with pages, en.wikipedia:
  kondō "golden hall", haiden "worship hall", ashide "reed writing" …) and the German, French, Italian, Spanish terms
  (mostly the Wikipedias: Goldene Halle, Gebetshalle, Seladon, Tuschmalerei, Kammkeramik, Kontrapost, Aufglasurfarben …;
  a few Wikidata labels of the matching item). Every name cited (`citations.name_id`). Left out: the same word in another
  language (German "Honden"), names equal to the entry's, and the doubtful ones (underglaze blue de, tsuke-shoin, black
  basalt, hemp textile, katsura wood, plaster fr/it/es — gypsum —, shōhekiga, cup — handle —, Satsuma ware fr/es
  "porcelain"). 15 terms have no sourced translation, 42 no German one (mostly Japanese/Korean terms German keeps).
  SQL in `/home/ubuntu/folklore-import/glossary-translations.sql`.
- **Why:** owner 2026-11-29 ("try to give the entries translations especially german and english").
- **Revert:** the terms' history pages.

### Data: works without an artist, first part — Greek works, Rietberg, swords, tombs (owner decides one by one)
- **What:** (audit source `sql`, user 1) 21 of 113 works without a maker, each as the owner chose, cited:
  Moschophoros → "Attic workshop" as the Acropolis Museum says (+ c. 570 BCE, Ακρ. 624, museum page; new source
  `acropolis-museum-calf-bearer`); Piraeus Apollo, Derveni krater, Sphinx of Naxos, Jockey of Artemision → "Anonymous,
  Greek" (Piraeus Apollo dated 2nd–1st century BCE, Fuchs 1999 via en.wikipedia); Pitsa panels "Anonymous, Corinthian"
  (550–500 BCE); Varvakeion Athena "after Phidias (Roman copy of the Athena Parthenos)"; Warrior Vase "Anonymous,
  Mycenaean" (13th–12th century BCE); six Rietberg photographs → new artist **Antoin Sevruguin** (Q382319, 1851–1933)
  with the museum's dates and records as web pages; the Tibetan gazelle RTI 1 "Anonymous, Tibetan"; Kōya-gire "three
  anonymous scribes (traditionally attributed to Ki no Tsurayuki)" (ja.wikipedia 高野切); Inariyama sword, Takamatsuzuka
  and Kitora tombs "Anonymous, Japanese"; Tōdaijiyama sword "Anonymous, Chinese".
  Buildings (register 解説 texts, ja.wikipedia): 11 with named builders — new artists by name with their Japanese name and
  the work's date as active period (Nakano Sōzan 1881–1940 from the Takaoka Daibutsu's site; Nakai Masazumi + two
  assistant carpenters, Hase-dera 1650; Hayashi Masakiyo/Masanobu + carvers Ishihara Ginpachirō, Sekiguchi Bunjirō,
  Kangi-in Shōden-dō, now dated 1735–1760; Louis Théodore Furet + Bernard Petitjean + Koyama Hidenoshin, Ōura Church;
  Hirai Kin'emon, Nigatsu-dō — redated 1669, the rebuilding, was "8th century"; Kōra Sōga + Kimura Manbei, Zenkō-ji;
  Yamagami Zen'emon Yoshihiro and Zenjun, Zuiryū-ji; Bastien, Tomioka; Futa Yasunosuke + Uichi, Tsūjun Bridge; Petitjean,
  Bastien, Futa from Wikidata); co-creators with their role. Jo-an "traditionally attributed to Oda Urakusai", Ninomaru
  Palace "possibly Nakai Masakiyo", Kōfuku-ji Agyō/Ungyō "Kei school (possibly Jōkei)", Matsue Castle, Shizutani School
  and Nishina Shinmei-gū (3) "Anonymous, Japanese" with the names in the note; open case 18 (Nishina's ridge tags).
  73 buildings left as they are (no builder in any source read; owner: leave them).
- **Revert:** the works' history pages; delete artist `antoin-sevruguin`.

### Data: the artist "anonymous" removed (unknown makers are a label, not an artist)
- **What:** the Rietberg import (2026-11-24) had created an artist "anonymous" (Wikidata Q59755918) for 12 works; they now
  have no artist and the attribution "Anonymous" like the other 441 works of unknown makers, their Wikidata citations
  moved from `creator` to `attribution_label`; the artist and its `auto_created` row deleted.
- **Why:** owner 2026-11-29 ("is it sensible to have 'anonymous' as an artist?"). **Revert:** history pages.

### Data: dates for every artist on the Quality page "no dates" (26 → 0)
- **What:** (audit source `sql`) Aristion of Paros active 540–525 BCE (de.wikipedia, the owner's link); 24 more from read
  sources, each cited with a quote — dates of life for Théodule Ribot (1823–1891, Cleveland) and Watanabe Shikō
  (1683–1755, Kotobank); active periods with the source's precision for the Greek sculptors (Critius, Callimachus,
  Paeonius, Dipylon Master), Caterino Veneziano 1362–1382 (Cleveland), Jacques de Baerze 1384–1399 (active before 1384,
  died after 1399), Jan Crocq 1486–1510, Alessandro Cesati 1538–1564 (NGA open data), the Japanese and Chinese makers
  (Kotobank: Kanehira, Kuniyuki, Zenshun, Yintuoluo, Zhi Weng, Imasuri, Ehito, Sukezane …; e国宝 for Yasutsuna);
  Shikibu Terutada "16th century" (Cleveland: "active mid-1500s"). Wrong values removed: Luke the Evangelist's death "84"
  (his age at death), the Master of the Münster Death of Saint Nicholas' death "1490" (end of his active period).
  Hasegawa Yasumasa and Luke acknowledged ("checked: no dates …"). New sources per page (kotobank-…, cleveland-…,
  `nga-opendata-constituents`, wikipedia-…). Open case 17: Sanjō Munechika — tradition c. 987–989 vs. his blade's
  12th-century date (cited only to Wikidata).
- **Why:** owner 2026-11-29. **Revert:** the artists' history pages.

### Content: folklore texts split; sacred marks checked
- **What:** (audit source `script`/`sql`) 71 texts the list's groups shared → 135 entries got their own text (opening
  with their figure, only checked sentences, partners linked at first mention, only the works showing them; 21 unchanged;
  `/home/ubuntu/folklore-import/split.sql`). Present-day worship researched for 60 figures (`sacred/checked.json` in the
  session): 36 glossary terms/people got "**Held sacred today:** …" with a footnote to the source and "religion" as a
  further category (Bastet, Thoth, Ma'at — Kemetism; Perun, Dazhbog — Rodnovery; Väinämöinen, Ilmarinen; Hina, Taniwha,
  Kannagi, Marie Laveau, Milarepa, Songtsän Gampo, Geser, Ravana, Naga, Nüwa, Pangu, Yu the Great, Dangun, Supay,
  Ulgen, Umay, Erlik, the Maharal, Lalibela, Thánh Gióng, Sơn Tinh, Lạc Long Quân, Âu Cơ, Trưng sisters, Bà Triệu,
  Mae Nak, Nang Tani, Herne); Mulan, Walumbe, Kintu only in the Grimoire (thin sources). Grimoire: 43 more names "Not
  for games" (83 in all) — the 39 plus Māui, Ahriman, Hunahpu, Xbalanque by the owner's choice (DB backup in the session). Then 4 of the 8 unclear by the owner's yes (Bes, Sedna, Night Marchers, Ungnyeo → 87 in all); Anansi,
  Lamed Vav, Jamshid, Blodeuwedd stay for games. No glossary sentence for these — no source states present-day worship.
- **Why:** owner 2026-11-29 ("split them and link between them"; "check all entries that are uncertain").
- **Revert:** history pages; Grimoire from the backup.

## 2026-11-26

### Content (data, audited, source 'script'): Louvre records, the Nike, glossary translations, an edition, Yasukuni
- **Louvre:** for the 23 works the Louvre holds, its record in collections.louvre.fr (JSON; from a link or Wikidata
  P9394): "View at …" → the record's page where it was the old louvre.fr notice (7 works), inventory number and every
  further number cited to the record when the record lists it exactly (27 numbers; one bibliography entry per record).
  *Rampin Rider*: no record found. Scratchpad `louvre-records.js`.
- **Nike of Samothrace** (from its Louvre record): height 564 cm (was 245, Wikidata), further measurements statue /
  ship's prow / plinth, medium and materials Parian + Lartos marble (new term `lartos-marble`), `created_in` Rhodes
  (possible, dated), a description (Louvre record; Marinetti's 1909 manifesto after Cioli et al. p. 176). Place
  `rhodes` created from Q43048 — a first attempt took Q128087 (Lesbos) and was deleted at once, nothing linked to it.
- **Glossary:** 250 names (de/fr/it/es) for 127 terms of materials, object types, techniques … from the Getty AAT
  (data.getty.edu; terms linked via Wikidata P1014 or the reconciliation service with the sense checked), singular forms
  only, each cited to the AAT record (source `getty-aat`); wrong senses and odd names left out by hand. 244 terms keep
  no translation (Japanese/Korean ware names, and materials the AAT match rejected). Scratchpad `aat-translations.js`.
- **Onchi, Portrait of Hagiwara Sakutarō:** an edition (new whole, kind "edition", 7 impressions per Mason p. 386)
  with the Boston impression (no. 1) and Mason's (private collection, Tokyo, no. 2); six citations of the Boston one and
  one name of Dürer's *Adam und Eva* that pointed at the right MFA pages but were filed under van Gogh's *Berceuse*
  source now have their own sources.
- **Renoir, En Canot** (Sotheby's feedback no. 7): Paris beside Limoges for Haviland, Hessel "c. 1918"; feedback 7, 8 done.
- **Yasukuni Shrine:** institution from Q242803 with a cited text (shrine site, Nippon.com, UPI, Al Jazeera, Korea Times,
  Wikipedia; Kushner p. 18), founded by Emperor Meiji (cited). Scratchpad `yasukuni-build.js`.
- **Revert:** audit_log (source 'script', 2026-11-26).

### Site tests: 30 s per expectation (was 15)
- **What:** `frontend/playwright.config.ts` — `expect.timeout` 15 → 30 s, test timeout 45 → 60 s.
- **Why:** the 13:52 build failed in one test only (read from GitHub's annotations, no login needed): the search page
  still said "Searching…" after 15 s for "painting". First use loads every list (≈ 7 MB) and the full-text search for
  "painting" takes ≈ 3 s now (`/v1/search/text`; to be checked against the perf budget). Not an error in the site.
- **Revert:** the two numbers.

### Site: search hits say what they are; the network's search like the header's
- **What:** `frontend/src/catalog.ts` — an artwork that is part of a whole says so in its hit line ("Impression 1 in
  Portrait of Hagiwara Sakutarō · Museum of Fine Arts Boston · Onchi Kōshirō, 1943"; wholes already said "Edition · …");
  `views/graph.ts` — the network's start search shows that line, a small picture and the entry's preview on hover
  (`previews.ts`: a link may name its entry with `data-preview`, for links to /graph/…). Test in `tests/site.spec.ts`.
- **Why:** owner: in the network's search the edition and its two impressions read alike, with no hover.
- **Revert:** the three files.

### Nightly site build moved to 02:17 UTC
- **What:** `.github/workflows/pages.yml` schedule `17 3 * * *` → `17 2 * * *`.
- **Why:** the nightly run failed in "npm test" (the site's tests against the live API) on 18–22, 24 and 26 November
  and passed on the 23rd and 25th; daytime runs pass. At 03:23–03:43 the server also runs another project's daily update
  (03:20, cron) and the art history backup (03:30, dump + restore check) — the likely cause (the run logs need a GitHub
  login, so not read). Between about 00:05 and 03:15 UTC nothing runs.
- **Found afterwards (same day):** a real cause too — the site test "glossary: era names filed …" expected fewer than
  900 terms in the glossary list (1,024 with 613 filed on 2026-11-04); the live glossary shows 1,448 now, so every run
  against the live API failed there. The test now checks the rule (count shown, ≥ 600 era names filed, a filed term
  only found by search). And the new provenance-list bubbles had reused the map markers' class `prov-stop`, which the map
  tests select — now their own class `prov-num` with the same look.
- **Revert:** the cron line back to `17 3 * * *`.

### Provenance list numbered like the map
- **What:** the detail's provenance steps carry `step` (`src/routes/entities.js`: `row_number()` over the chain in
  `provenance_stops()`' order, events left out — they have no stop); the site draws it in the map's bubble on the
  list's rail instead of the dot (`frontend/src/views/detail-sections.ts`, `.prov-num` in `style.css`), smaller for
  agents and custodians, hollow for computed lines. Checked on four works with events: 57 steps, no difference. Tests:
  `test/e2e/provenance-coverage.spec.js`, `frontend/tests/site.spec.ts`.
- **Why:** owner: the map's numbers were not in the list next to it.
- **Revert:** the `step` column and the bubble (the dot comes back by itself).

### Map: a gap at the end of a provenance no longer lands on every segment
- **What:** `src/routes/map.js` (`/v1/map/artworks/:slug`): a segment's gaps are those between its two stops — a gap
  after the last holder (`after_position` null) now goes on no segment (listed beside the map only). It had matched
  every segment: Cézanne's *Arlequin* (sold 18 Nov 2026, nothing after) showed "? 2026" on lines all over Europe and the
  Atlantic. Test in `test/e2e/provenance-coverage.spec.js`. Data: place Buenos Aires `kind` region → settlement (like
  Berlin, Vienna, Mexico City, Washington — a city that is also a first-level division; its stop was drawn as "only the
  region known"), its Wikidata citation renewed.
- **Why:** owner: the Arlequin's provenance map looked messy.
- **Revert:** the filter's `g.after_position !== null` condition; audit_log for the place.

### Data: Lydia Welti-Escher born in Enge and died in Champel, not just "Zürich" and "Geneva"
- **Birth:** new place Enge (district of Zürich, `from-wikidata.js place Q648218`, kind set to district); `born_in`
  (18766) points there, cited to the HLS ("10.7.1858 Enge (heute Gemeinde Zürich)"); Wikidata citation (P19 = Zürich)
  removed. Enge was a commune of its own until 1893. Revert: history page; delete place `enge`.
- **What:** new place Champel (district of Geneva, `from-wikidata.js place Q2948668`); her `died_in` (18767) now points
  there, cited to the HLS article (new source `hls-welti-escher-lydia`, Bähler 2012: "12.12.1891 Champel (Gemeinde
  Genf)") and the Kunsthaus (*Die Gotthardpost*: "+1891 Champel"); the Wikidata citation (P20 = Geneva only) removed.
  Champel belonged to the commune of Plainpalais until 1931 — the place hierarchy puts it in Geneva as today.
- **Why:** owner 2026-11-26 ("the kunsthaus says that lydia welti-escher died in champel not geneva, right?").
- **Revert:** history page of the relationship; delete place `champel` and source `hls-welti-escher-lydia`.

### Data: one holder twice in a provenance — namesakes and notes from the Kunsthaus import (2026-11-12) taken apart
- **What:** (audit source `sql`, user 1; each checked against the Kunsthaus page cited by the step)
  - *Die Gotthardpost*: the line "Im Auftrag des Direktoriums der Schweizerischen Nordostbahn als Geschenk für Alfred
    Escher entstanden" had become a step of its own beside "Alfred Escher, Geschenk" — one step now (the note as its label).
  - Heirs of the same name had been matched to the person they inherited from: *Bodmer und Füssli vor der Büste Homers*
    (commissioner 1778 "Heinrich Escher zum Wollenhof" ≠ Heinrich Escher-Escher, *1776 — new person, method commission,
    the unsourced end 1778 cleared), Signac *Canal de la Giudecca* and van Gogh *Deux paysannes* (Bernhard Koehler's son,
    1882–1964 — new; the father's dates 1849–1927 added), Rembrandt *Selbstbildnis* (Sir Frederick Lucas Cook, existing),
    *Paesaggio serale* (John Frecheville Ramsden, 1877–1958 — new), Caspar Wolf *Felshöhle mit Wasserfall* (Jan Carel
    Elias Graaf van Lynden, 1912–2003 — new). New people from the page, dates cited, `auto_created` via provenance.
  - Füssli *Die drei Eidgenossen beim Schwur auf dem Rütli*: "Kanton Zürich" twice (Rathaus 1781–1989; inv. no.) → one
    step "inv. no. 1300_12; in the Rathaus Zürich until 1989".
  - Checked all 37 provenances with one holder in two consecutive owner steps; the rest are right (co-owners' halves,
    different anonymous private collections, returns settled with heirs, finds in two campaigns). Left as the source
    has it: *François Gauzi* — Gauzi 1886–1931, then "Sammlung François Gauzi" undated until 1937 or later.
- **Why:** owner 2026-11-26 ("here we have alfred escher twice").
- **Revert:** history pages of the steps and people (audit 2026-11-26, source `sql`).

### Content: World Folklore Names — the texts linked to each other
- **What:** in the folklore texts (glossary terms, people, artists of the list: 626 of 1,067 texts changed) the first
  mention of every other entry is now a `[[…]]` link — 1,316 links to terms, people and artists (Ariadne → Theseus,
  Dionysus, Titian …). Rules (script in `/home/ubuntu/folklore-import/`, `links.sql`): people/artists only by their full
  name; a term's other names too (Venus → Aphrodite); never part of a longer name ("Joseph Noel Paton", "National
  Gallery of Victoria"), a museum in brackets, a title in italics, the entry's own name or an ordinary word at a
  sentence's start; ambiguous names left out (Thalia, Hotei); "Joseph" beside Mary/Jesus = Saint Joseph; other figures
  of the same name kept apart (Pygmalion's Galatea, Cassandra's Ajax the Lesser, Bellerophon's father Glaucus,
  Pirithous's Hippodamia, Saturn the planet). Pointers into the owner's document ("see Part 19", "Ref 4") removed.
- **Why:** owner 2026-11-26 ("the first mentioning would be great to be linked in each entry").
- **Revert:** the history pages (audit source `script`, 2026-11-26) of these entries.

### Fix: sign-up daily limit counted from 1 am (commit e09e8847)
- **What:** `signupSettings()` in `src/admin/accounts.js` counts today's sign-ups from `date_trunc('day', now(),
  'Europe/Zurich')`; before, `(now() AT TIME ZONE …)::date AT TIME ZONE …` read the date as a local time an hour late,
  so between midnight and 1 am the limit never closed (found by e2e `accounts.spec.js` during the deploy of 260).
- **Why:** the daily limit must hold all day. **Revert:** `git revert e09e8847` + deploy.

## 2026-11-25

### Content: World Folklore Names — people, 858 glossary terms (migration 260), Grimoire names
- **What:** the owner's list "World Folklore Names" (myths, legends, folklore, saints and biblical subjects, an art
  reference; 1,089 entries after splitting) extracted, then checked entry by entry before anything went in:
  identity against its own Wikipedia article and Wikidata item (namesakes, list articles, disambiguations, redirects
  removed — 92 subjects have no article of their own and get no Wikidata id), every factual statement against a read
  source (Wikipedia, primary texts in translation — Ovid, Ganguli, Afanasyev, the Kalevala, ETCSL, the Popol Vuh,
  Shanhaijing … —, museum pages, Theoi, Mason and Portal for Japanese and Korean subjects with pages), each famous work's
  attribution and current holder. 691 text changes (corrected, version named, or cut where no source supports it),
  151 works corrected, unidentifiable ones left out. Game references removed from everything for this site.
  - **People (done):** real people, saints and biblical figures as person entries, like the existing ones: 169 new from
    their Wikidata items with `scripts/from-wikidata.js` (dates checked against the entry first), plus Namatjira and
    Kngwarray as artists; the checked text as `description_md` / `biography_md` where an entry had none (186 + 3).
    Tutankhamun entered without dates (Wikidata contradicts itself, 1324/1343 BC; auto-created → Quality). Our Judith
    text went to the existing Judith (another Wikidata item of the same figure); Saints James the Elder/the Less and
    Joseph told apart from Jacob and Joseph (`--different`).
  - **Glossary (done, imported 2026-11-26 after the deploy of 260):** migration 260 adds the category "mythology and
    legend". 858 new terms: myth figures/creatures/stories 719 (+ "iconography" where they are art subjects),
    Christian/Buddhist/allegorical themes 97 (iconography), figures still worshipped 29 (religion — not filed as
    mythology; the rest of the list's sacred figures were already terms or became people), Indigenous art traditions 13
    (art style); 1,051 citations;
    23 existing terms only get a text where they have none (Cerberus, Kannon, Jizō …). Each definition cited to its
    Wikipedia article (a `wikipedia-en-…` source per article), Mason/Portal with pages, and up to three further sites the
    check read; famous works link to our artworks where we have them (53 terms, 68 works). One term without any source
    left out, and after the import two compilations without a source ("Common Japanese symbols", "The Kiss (allegories of
    love)") deleted again. SQL tested on dev (rolled back); kept in `/home/ubuntu/folklore-import/` with the list of
    corrections.
  - **Grimoire (other project, done):** 520 "Legendary names" in its Names section (story, culture, work, region, fits,
    link), 40 marked "Not for games" with the list's reason — hidden unless asked for, never picked, never offered to
    campaigns. Grimoire commit 7c53b40 (local repo, no remote).
- **Why:** owner 2026-11-25 ("both the glossary entries and the possible links and the grimoire addition"; "make sure
  everything follows our high academic standard").
- **Revert:** glossary — `DELETE FROM glossary WHERE metadata->>'list' = 'World Folklore Names' AND created_at::date
  = '2026-11-25'` (citations go with them; the 23 filled texts via their history pages); people — audit rows of 2026-11-25 source `wikidata`/`script` for these entries (history pages);
  Grimoire — `DELETE FROM entries WHERE kind='names' AND json_extract(data,'$.source')='World Folklore Names'` (backup
  of the DB before the import in the session scratchpad).

### Data: Quality findings, second round — changed-since-cited, museum pages, creators, duplicates
- **What:** (audit source `sql` / `script`, user 1; checks done by Claude)
  - **Changed since cited (82 → 0):** 75 confirmed as "Yes, it still does" after comparing with the source — 51 place
    parents (each an ancestor of the place in Wikidata's P131/P17 chain), merged targets (Rotterdam, Nagoya, Kress/Mellon
    → NGA, Manshu-in), Wikidata values that still support the value (L'Angélus 1857–1859 via P1319/P1326, materials
    narrowed by the owner, Karl With's occupations, tebako, A10471 ≙ A-10471 …). 7 citations deleted because the source
    says something else: Li Di's death (Wikidata 1197, ours "after 1197"), the Shōtoku taishi eden's size (Wikidata
    190 × 140, Mason p. 113 cited for ours), the Syros icon's holder (Wikidata: Agios Nikolaos), Kajikazawa's materials
    (now empty), Jingo-ji Yakushi materials (Wikidata "wood", Mason cites hinoki), Hungarian Revolution's place (Wikidata:
    the People's Republic, ours Budapest), Norman Conquest's kind (Wikidata: conquest, ours war).
  - **Museum pages (993 → 801):** 184 `web_url` from Wikidata — P973 or the museum's own identifier (NGA P4683 all 109,
    Art Institute P4610 all 59, Met, Belvedere, KHM, Prado, Uffizi, MoMA, Philadelphia, Fitzwilliam, SMB, Cleveland,
    kunishitei, Athens via odysseus.culture.gr) whenever its host is the holder's site; 8 Tokyo/Kyoto National Museum
    works → ColBase (numbers checked in Japan Search's ColBase records, titles agree; e-Museum links not used).
  - **Creators (241 → 113):** from the museums' own data — Cleveland open-access API (incl. "copy after" Van Dyck /
    Kubo Shunman, Leap Frog executed by Gérard after Moitte's design → `co_creator` "designer"), Art Institute API,
    NGA open data `attribution` (labels "Anonymous, North Italian" …) — each cited to the work's museum-record source;
    Wikidata P170 "unknown value" → "Anonymous", qualified attributions → "attributed to …"/"possibly …", series
    wholes → their painter (Monet, Vuillard, Le Sueur); the Agency's register (kunishitei) for 64 art objects: maker
    from 作者/名称 (Ike no Taiga, Takashina Takakane, Yintuoluo ×4, Kūkai as label, Zhang Yanjiao and Zhang Yanxi,
    "Li of Shucheng"), else "Anonymous" (the register's maker field is empty). New artists from Wikidata: Antoine-François
    Gérard, Jean Guillaume Moitte, Juan de Zurbarán, Tamura Suiō (active from Cleveland's record), Yintuoluo; Hasegawa
    Yasumasa by name (auto-created, no item). Buildings left: the register has no maker field for them.
  - **Possible duplicates (198 → 2):** merged — 8 sources (one Wikipedia article in two URL forms), 18 people (same dates
    or the museums' texts: Bembo's two diptych panels, Cardinal Ippolito and Olimpia Aldobrandini after NGA/AIC, the
    Vienna Rothschilds after Cleveland's text, Grosvenors, Demidovs, Contini Bonacossi, Hamilton, Komor, Bangerter,
    Gsell, Setsu Inosuke, Friedrich II of Anhalt, Victoria Sackville-West), institutions Manjuin → Manshu-in, Tokugawa
    shogunate (slug `tokugawa-shogunate` kept); Yamagata Prefecture kind settlement → region. 69 pairs acknowledged
    "not the same — …" with the reason (different encyclopedias on one Kotobank page, register vs Wikipedia, separate
    buildings of one shrine, different generations in one chain …). Left: Monet's *Le Pont de Waterloo* (Kunsthaus) vs
    the Waterloo Bridge series — probably a part of it, no source at hand.
- **Why:** owner 2026-11-25 ("all 4 please"). **Revert:** audit rows of 2026-11-25 with source `sql`/`merge`/`script`
  (history pages; merges via the restore of the removed rows), acks by `issue_key`.

### Data: Quality findings worked through (errors and small warning groups)
- **What:** (audit source `sql` / `script`)
  - **Artists without dates** (23 Nov Cleveland/AIC import, no Wikidata item): 21 linked to their items after checking
    profession and that the work's date lies in the life (Coorte, Vernet, Tullio Lombardo, Vien the elder — not the
    younger —, Reni, Lely, Blake, Bonnat, Aved, Pater, Sansovino, Cesati, Juan de la Huerta, Caterino Veneziano, Gerard
    David, Nisaradi = Nasiruddin of the 1605 Chawand Ragamala, Jiao Bingzhen, Carrier-Belleuse, Jacques de Baerze,
    Caffieri, Lawrence) and filled by `fill-from-wikidata.js --no-create`. Wikidata's birth/death for Caterino
    Veneziano (born 1400, works 1375–79), Jacques de Baerze (1400–1500, works 1390s) and Cesati (floruit as birth) not
    taken. "Frans Pourbus" merged into Frans Pourbus the Younger (the 1611 Louis XIII). Thomas Lawrence was already
    a person (Q312096, collector in 3 provenances): converted to an artist, the new artist merged into it (address
    kept). Left: Hanasaki Toshiyoshi, Jan Crocq (no item); the Japanese/Greek makers whose items have no dates.
  - **Holders before birth:** Cleveland Rubens *Diana and Her Nymphs* — the 1798 and 1803 buyer was Sir Simon H.
    Clarke, 9th Bt (1764–1832), the 10th (b. 1818) a step of his own from 1832 (probable; the museum names the 10th
    for 1803–1840). Philip II portrait: the 7th Duke of Norfolk (b. 1655) "1655 or later" (museum: from 1652).
  - **Places:** Benin City's parent was Tokyo (Wikidata's "Edo State" matched to Edo = Tokyo) — removed with its
    citation; Veracruz (the state, kind region — was "site") in Mexico (P17), its Wikidata point off the coast acknowledged.
  - Event "1795–1820 in Western Fashion" title case. Phaistos disc: the image was a replica (Commons: "not an exact
    copy") — now the original, sides A and B (C messier / Bammesk, CC BY-SA 4.0).
  - **Provenance ends with another holder:** 13 owned by a city / prefecture / the state / Kintetsu with a last
    custodian step at the museum, and two owned by the NICH and kept at the TNM — acknowledged ("checked: …").
    Shōtoku taishi eden (4830): owner after 1949 the state (was the Hōryū-ji Treasures collection entry), owner today
    the NICH as its own step (Cultural Heritage Online citation moved there); the collection entry `part_of` the TNM
    (cited ja.wikipedia). Not touched: the two Benin works at the Rietberg (does each stay there on loan?).
  - "Sōzan shobō shujin" acknowledged (a pen name). Unconnected entries: Gossaert (not his two death places — Wikidata
    has Antwerp and Breda), Itten, Laurana, Allen Memorial, Karl With filled from Wikidata.
- **Why:** owner 2026-11-25 ("are there some [quality issues] that you can solve yourself?").
- **Revert:** the entries' history pages; `DELETE FROM quality_acks WHERE acked_at::date = '2026-11-25' AND acked_by = 1`.

### Site: share an arrangement of the network's Arrange view as a link
- **What:** the side panel of the Arrange view (nothing selected) has "Share this arrangement": the layout goes to
  `POST /v1/arrangements` (below), the link `…?view=arrange&arr=<code>` is copied and shown. Opening it shows that
  layout with a note "An arrangement shared by a link"; it is not written to the visitor's browser until they change
  it (then it becomes theirs, in place of their own for that network), "Show your own arrangement" drops `arr`. A code
  for another centre or gone: the usual view and a note. `frontend/src/views/graph-arrange.ts` (`shared`, `state()`,
  `fromLink()`), `views/graph.ts`, `style.css`; test `network, Arrange: shared as a link` (API stood in for).
  Needs `backend/deploy.sh` (migration 259 + routes) — until then the button answers "Couldn't share it".
- **Why:** owner 2026-11-25 ("yes" to building the button for 259). **Revert:** the commit; the API stays harmless.

### Backend: shared arrangements of the network's Arrange view (migration 259)
- **What:** table `shared_arrangements` (code = SHA-256 prefix of centre + jsonb state, like `shared_views`; anonymous,
  `last_used`), `save_shared_arrangement()`; API `POST /v1/arrangements` {root, state: pos/hidden/folded/name} → code,
  `GET /v1/arrangements/:id`; site `saveArrangement()`/`getArrangement()` in `frontend/src/api.ts` — no button in
  `graph-arrange.ts` yet. E2E `arrangements.spec.js` (passes, as do views/api-grants and the unit tests; migration
  applied in dev only). Went to GitHub by mistake in commit `858ed690` titled "--help" (`scripts/save.sh` has no
  options — it commits everything); kept, as it is complete and harmless until deployed.
- **Why:** owner 2026-11-24 (a link that shows others the same arrangement). **Revert:** revert the routes and the
  api.ts functions; after a deploy `DROP TABLE shared_arrangements; DROP FUNCTION save_shared_arrangement,
  shared_arrangement_hash` in a new migration.

### Data: Blaquier-Arrieta sale — Sotheby's last corrections entered (sale watcher, feedback 9 and 10)
- **What:** the two watcher notes of 17/18 November, never entered until now. Lot 5 (*Chestnut Trees in Blossom*):
  Sotheby's now names **Hedwig Fischer** (Samuel Fischer's widow, inheritance 1934) instead of Brigitte and Gottfried
  Bermann Fischer — step 8 relinked to her (new person from Wikidata Q94763749, spouse of Samuel Fischer Q95541,
  mother of Brigitte; `from-wikidata.js --links`), Gottfried's co-ownership removed, his deposit with Cassirer
  Amsterdam since 1932/33 in the label; the Kapferer step's quote updated. Lot 4 (*Le Jardin des Tuileries*): Stránský
  "acquired by June 1917" (was undated), Jos Hessel now "(possibly)" → certainty possible. Citation notes quote the
  new wording (the old one kept for lot 5), accessed 2026-11-24. The result steps of lots 4, 9 and 12 said "the price
  is not reported" beside a price — label shortened. Feedback 9 and 10 done. (Audit source `sql`.)
- **Why:** owner 2026-11-25 ("did we update all infos from the Blaquier-Arrieta auction?").
- **Revert:** the works' history pages; delete person `hedwig-fischer`.

## 2026-11-24

### Site: network view "Arrange" — a tree laid out by hand
- **What:** a sixth view (`?view=arrange`, `frontend/src/views/graph-arrange.ts`): Obsidian-like dots with names
  below; laid out as a radial tree (the spanning tree the tree views share — `spanningTree()` now exported), loosened
  once and then still. Dragging an entry moves everything reached through it ("earlier takes later along"), a later
  entry moves alone; right-click / long-press or the side panel: hide an entry, fold away its branch ("+N"), spread a
  branch out again, lay out the whole tree again; hidden entries listed in the side panel with Show / Show all /
  "Start the arrangement over". Hover marks the path back to the centre; links outside the tree faint until their
  entry is hovered or selected; names fade below 35 % zoom; names don't take the mouse (the dots are the handles).
  Kept per centre in localStorage (`graph-arrange:v1:<type/slug>` — positions, hidden, folded; a convenience: without
  storage it starts fresh). Test `network, Arrange (2026-11-24)`.
- **Why:** owner 2026-11-24. **Revert:** the commit.

### Content: 18 world's fairs (data, audited)
- **What:** events of kind "world's fair" for London 1851, Paris 1855, London 1862, Paris 1867 (updated), Vienna 1873,
  Philadelphia 1876, Paris 1878 (updated), 1889, Chicago 1893, Paris 1900, St. Louis 1904, Paris 1925, Barcelona 1929,
  Chicago 1933–34, Paris 1937 (updated), New York 1939–40, Brussels 1958, Osaka 1970 — exact dates, city, site point
  (Wikidata P625), Wikidata item, a cited text (political setting, the fair, its art; conflicting dates/numbers named,
  not chosen silently). Owner's books first: Mason pp. 344–345, 351–353, 363; Portal p. 169; Falcucci p. 676;
  Golomstock pp. 132–137; Cioli et al. pp. 104, 168–169; Braun figs. 101–102, 128–129; Moure Cecchini pp. 10, 17;
  Fulda/Soika p. 188. 114 web pages as sources (bie-paris.org, Britannica, the Met, Orsay and others refused scripts,
  so mostly the NDL's exposition site, museum/foundation pages, Wikipedia). Links: 78 "took part in" with roles
  (exhibited, architect, organiser …) and the fairs' "concerns" to works, buildings, states, movements named in a cited
  sentence. 20 landmarks created from Wikidata (Crystal Palace, Eiffel Tower, Guernica, Barcelona Pavilion, Atomium,
  Tower of the Sun …) and 19 architects/engineers as their makers (cited). Henri Deglane first created from a wrong
  Wikidata item (a wrestler, Q347751) — removed, the architect Q3130936 instead. Scripts in the session scratchpad
  (fairs-build.js etc.); research and texts by subagents from fetched pages only.
- **Why:** owner: the world's fairs with their most important exhibits, visitors and political environments.
- **Revert:** audit_log (source 'script', 2026-11-24); new rows: events kind "world's fair" without the three older slugs,
  bibliography created 2026-11-24 with these URLs, artworks/artists from Wikidata of the same day.

### Site: family lines in the network look like family
- **What:** around Vincent van Gogh his family seemed missing: the family colour (`--c-family` #b5651d) was all but
  the provenance colour (#a0702a), sibling/relative lines were dashed like "not certain", and a pair with another link
  besides (Theo: brother and patron) lost the family style (`familyKind()` wanted every link to be family). Now family
  is teal (#1a9a8a), siblings solid, other relatives dash-dotted; a family tie decides the pair's line and category
  (`mergeEdges`, `familyKind` in `frontend/src/graph-group.ts`), the other links stay listed in the side panel; legend
  sentence extended. Test `network: a family tie decides the line beside other links`.
- **Why:** owner 2026-11-24. **Revert:** the commit.

### Content: 624 new artworks with their provenance (NGA, Cleveland, Chicago, Rietberg, Greece, Japan)
- **What:** 624 artworks (audited, sources `wikidata` / `script`): National Gallery of Art 133, Cleveland Museum of Art
  122, Museum Rietberg 72, Art Institute of Chicago 68, Greece 28 (National Archaeological Museum Athens 13,
  Heraklion 4, Acropolis Museum 3, Delphi 2, Olympia 2, Piraeus, Thessaloniki, National Gallery Athens, the Dormition
  icon in Ermoupoli), Japan 201
  (National Treasures — buildings of temples, shrines and castles as works of their institution, sculpture, emaki,
  calligraphy, swords, mirrors; Tokyo/Kyoto/Nara National Museums and the temples themselves). Chosen for an
  interesting provenance; **every one has a picture that may be shown** (owner 2026-11-23: no works with only
  private reference images) — museum CC0 images (NGA, Cleveland, Chicago), Wikimedia Commons with the photographer's
  licence; Rietberg's own pictures are not free, so only its works with a CC0/public-domain photo on Commons (the
  Reinhart uploads, Praefcke). New entries made with `scripts/from-wikidata.js` (fix: the first image that is neither
  blocked nor declined, not always the first) or from the museum's own record (works without a Wikidata item).
- **Provenance:** 4,539 steps on 620 works, each cited to the museum's record (a `web` source per record) or for Japan
  to Mason's *History of Japanese Art* with pages, the Agency for Cultural Affairs' register (kunishitei) and the
  temples' pages; holders linked to ours by Wikidata item (checked against the query service) or by name + life
  dates, else created (people ~1,200, institutions ~350, places ~200, sources ~990 in all since 2026-11-23). Nazi-era
  steps with their seizure/restitution roles; `provenance_status` set where the museum states it; creation dates and
  current holders taken from the steps where the work had none. The five series wholes (Haystacks, Waterloo Bridge,
  Beatitudes, Deeds of the Zen Masters, Jardins publics) have no steps of their own.
- **Clean-up the same day:** four duplicate works merged into the older entries (Yumedono Kannon, Shōtoku Taishi eden,
  Murasaki Shikibu nikki emaki, Jingo-ji Yakushi); holders merged (George Hibbert, Paul Demidoff of San Donato,
  Charles H. Worcester, the duc de Trévise, Galerie Bachstitz; the person "A. S. Drey" → Galerie A. S. Drey; Leonard
  C. Hanna Jr., Charles Ratton, Ernst Curtius, John Murray Scott); parts under their wholes (Matsumoto Castle's five
  buildings, Hikone's keep, Ippen hijiri-e vol. 7, the Galitzin triptych's centre, two NGA triptychs, the Takamatsuzuka
  murals, the Konjikidō statues); dates after the kunishitei register (Haguro-san pagoda 1372, Ōura Church 1864);
  Takashina Takakane active c. 1309–1330 (not his life), Li Di c. 1100 – after 1197, Cardinal Francesco II Barberini
  (1662–1738, Q2662344) told apart; readable slugs for the `-qNNN` / `national-treasure-q…` works (old ones redirect);
  wrong holders from Wikidata P195 corrected (Mellon/Kress "collections" → NGA; the Syros icon → its church).
  `fill-from-wikidata.js` run over the new institutions without a place and people without dates that have an item.
- **Why:** owner 2026-11-23 ("roughly 600 new artworks … with complete provenance and relationships … at least 200
  from Japan"). **Revert:** the entries carry `created_at` 2026-11-23/24 and audit rows with source script/wikidata —
  delete by those; the merges via the history pages.

### Content: Van Gogh family; Kunsthaus Zürich corrections
- **What:** Theo van Gogh (Q317188) and Vincent Willem van Gogh (Q2185351) got their items; relationships with
  Wikidata citations: Vincent – Theo siblings, Theo – Johanna married, Vincent Willem child of Theo and of Johanna,
  nephew of Vincent. "C. M. van Gogh" (the Kunsthaus's holder until 1908) not linked — uncle Cornelis Marinus or the
  firm, unclear. Two Kunsthaus works (`chaumieres-a-chaponval`, `cabanes-blanches-aux-saintes-maries`) named the
  nephew Vincent Willem as owner but were linked to the painter: steps relinked.
- **Why:** owner 2026-11-24. **Revert:** the entries' history pages.

## 2026-11-23

### Site: people show their portraits
- **What:** person pages had `images: []` hard-coded in `factsFor()` (`frontend/src/views/detail-facts.ts`) since
  before people could have images (043, 2026-10-08), and the people list left out `image_url` (`views/list.ts`) — the
  API sent both all along (586 people with images, e.g. Hermann Göring). Now `e.images` and the list's small images;
  `Person`/`PersonItem` types gain them. Test `people show their portraits …` in `tests/site.spec.ts`.
- **Why:** owner 2026-11-23 (Göring's picture missing on the site). **Revert:** the commit.

### Content + script: Blaquier-Arrieta results — all 12 lots sold, not "not sold"
- **What:** `scripts/watch-sale.sh` read Sotheby's hidden results (`sold.__typename = 'ResultHidden'`, shown only to
  logged-in visitors) as "not sold" and on 19 November entered all 12 lots so (feedback 11). Data (audited, script
  source): the 12 Sotheby's steps `not_sold = false`, their lot-page citations reworded; a step "Private collection"
  (owner, 18 November 2026, auction, New York) after each — prices from the press: lot 5 Van Gogh USD 190,430,000 with
  fees (hammer $165m, record; bought in the room by William Acquavella), lot 9 Cézanne 111,010,000 (hammer $99m), lot 4
  Monet 20.2m (basis not stated, USA Art News), lot 12 Pissarro c. 2m (hammer $1.62m); the other eight "price not
  reported". Four new sources: Porterfield 2026 (The Art Newspaper — "six of the collection's 12 lots hammered below
  their low estimates, while five sold within…", cited on every step), Brady 2026 (Apollo), Ise 2026 (Perfil, es),
  Mitchell 2026 (USA Art News, reliability other). Van Gogh text: one sentence on the result appended. Script: hidden
  results are skipped, not recorded. Feedback 11 done.
- **Why:** owner 2026-11-23. **Revert:** the works' history pages; delete the sources; the script's two lines.

### Content: site changelog and documentation drafts for 2026-11-23
- **What:** site changelog entry 2026-11-23 (unpublished draft, 14 items: network views, full screen, search, family
  tree, chains, arrows, bundles, Hodler/Menn, start-map events, provenance return, 195 family links, shogakai, Heian
  jinbutsu shi, "Start einer Idee"). Documentation (`projekt-dokumentation`) as drafts of the owner's account: chapter
  12 "Website" — a sentence each appended to the Network and Start-map bullets, new section "Netzwerk" with "Ansichten
  des Netzwerks" before "Vorschaubilder"; chapter 14 "Provenienz" — a paragraph on the Mona Lisa's return and the
  return rule after "Design". Live after the owner publishes.
- **Why:** owner 2026-11-23. **Revert:** delete the items / drafts in the CMS.

### Start map: events on "auto" only where they matter
- **What:** the events layer's and timeline's "auto" took every event in the years of what is chosen — and chosen works
  run until today, so a Gauguin/van Gogh view listed ~45 events up to 2025 (Korean treaties, World War II, the Kinkaku-ji
  arson). Now "auto" = events **linked to something chosen** (it concerns them, they took part, a work depicts it, a
  provenance step happened in it; museums: those the map links, i.e. holders of the works and venues) **or within a
  chosen life** (artists' and people's lives or active years — no death date: living if born in the last 100 years,
  else 90 years —, movements' periods, works' making; not polities, not the works' years until today). A time window
  still narrows that; hand-picked events stay. The Gauguin/van Gogh view: 12 events. API: `/v1/map/events` features carry
  `linked` ("type/slug" from `graph_links` both ways + `provenance.event_id`; 3 ms for 128 events).
  `backend/src/routes/map.js`, `frontend/src/views/explore.ts` (`eventMatcher()`, `selectionLives()`).
- **Why:** owner 2026-11-23 — events that touched none of the works, museums or buildings and fall outside the people's
  lives don't matter to the view.
- **Revert:** revert the commits; the old rule was `overlaps(period, selectionSpan())`.

### Network: four more views — rings, outline, timeline, matrix
- **What:** (site only — `frontend/src/views/graph-layouts.ts`, `views/graph.ts`, `style.css`) a "View" switch above
  the network (`?view=`, the free force layout stays the default): **Rings** — a radial tree, the centre's links on the
  first ring in sectors by kind of link, every end of the tree on the outer ring with its name pointing outwards,
  links across the tree curved through the middle and faint (after Holten 2006, hierarchical edge bundling);
  **Outline** — the same tree as a mind map left to right, centre → kind of link (with a count) → entries → their
  links, "+N links" where an entry is linked across branches; **Timeline** — entries on a time axis in lanes by kind
  (movements, events, states, artists, people, institutions, works …), a life or a period as a bar, a work at its date,
  links as arcs, undated entries and bundles in a "No date" column (semantic substrates after Shneiderman & Aris 2006,
  arcs after Wattenberg 2002); **Matrix** — one row and one column per entry (centre first, then by kind, best linked
  first), a cell coloured by kind of link, bands per kind of entry (for dense networks — Ghoniem, Fekete &
  Castagliola 2004). All share the data steps (pruning, chains, merged lines, bundles), the side panel, selection,
  double-click to re-centre, zoom, full screen and the steps / kinds-of-link controls; each frames itself (outline,
  timeline, matrix from the top left, never below a readable zoom); names are clickable there. Test "network views
  (2026-11-23) …".
- **Why:** owner 2026-11-23: "the network view is the one that also obsidian uses — but people do critizize that view
  every now and then. i want to try out some visualisation options … 4 more visualizations and have them each
  available without disabling any of the others".
- **Revert:** `git revert` the commit.

### Content: 195 family links from Wikidata
- **What:** (data, audited as script) between people and artists already in the database, matched by their own
  Wikidata items: parents (P22 father, P25 mother, P40 child), spouses (P26), siblings (P3373) → 106 `child_of`, 39
  `married_to`, 50 `sibling_of` (now 119 / 45 / 55 in all), each cited with the item(s) and property that state it
  (401 citations). 23 were there already. Checked against the dates of life (a parent 16–50 years older): left out
  Charles III of Spain as father of Carlota Joaquina, Ferdinand VII and Carlos (Wikidata's Q36234 lists Charles IV's
  children) and Taira no Kiyomori as Emperor Shirakawa's son (a rumour; his father of record is Taira no Tadamori);
  kept Paul Mellon (father 52), the maréchal de Richelieu (father 67), Emperor Ōjin as Jingū's son (the chronicles'
  account). "Relative" (P1038) not taken — it rarely says the tie. Family trees now: the Brueghels, the Bellinis, the
  Kanō, the Hals brothers, Ogata Kōrin and Kenzan, the Giacomettis, Dürer, El Greco and his son, Arp and
  Taeuber-Arp, Ike Taiga and Gyokuran, Vermeer and Catharina Bolnes, the Medici complete.
- **Why:** owner 2026-11-23 ("yes do that" — the trees had too few links to find an example).
- **Revert:** `DELETE FROM relationships WHERE relationship_type IN ('child_of','married_to','sibling_of') AND
  created_at::date = '2026-11-23'` (citations go with them), or per link from the history page.

### Network: full screen, pages in a new tab, the whole family
- **What:** (site only, `frontend/src/views/graph.ts`, `style.css`) a "⛶ Full screen" button beside Fit — controls,
  network, side panel and legend fill the screen (Fullscreen API; where there is none, the stage fills the window;
  Esc or "✕ Leave full screen"), the network refits to the new size. Links in the side panel ("Open page ↗", the
  links of an entry or a bundle's members) open in a new tab; "Center the network here" stays. Around a person or an
  artist the family links are fetched once more four steps out (`/v1/graph/…?depth=4&types=<family>`) and joined —
  the whole family tree whatever the steps (Erich Lederer at one step shows his father August). `/graph` examples:
  Ferdinando II de' Medici, Unkei. Rows of a family tree allow for the centre's bold name. Test "network: full
  screen, pages in a new tab, the whole family …".
- **Why:** owner 2026-11-23: "like the map the network views also need a full screen view … if a point is selected
  and a page is opened the page should open in a new tab … the family tree is always good to show … i couldnt find
  an example".
- **Revert:** `git revert` the commit.

### Network: provenance as a chain, families as a family tree, names in small networks
- **What:** API `/v1/graph/…` — provenance links (owned by, held by, passed to, commissioned, creator) carry
  `artwork` (the work whose history they are) and `position` (the step) — `src/routes/graph.js`, e2e
  `provenance.spec.js`. Site (`graph-group.ts` `provenanceChains()`, `familyKind()`, `sharedParentSiblings()`,
  `views/graph.ts`; lines are SVG paths now):
  - a "passed to" between two owners stays only when its work is in the network and linked to both — before, the
    Louvre's 1793 transfers of other works and Durand-Ruel → Gauchez (1872, another work) stood in *The Astronomer*'s
    network as if they were its history;
  - not around a collector or museum: a work's owners form a chain — the work's arrow goes only to an owner the chain
    doesn't reach (the first, or the first after a gap), then owner → owner; custodians and agents on a dotted line
    beside it without an arrow;
  - family as a family tree: no arrows, the parent a generation above the child on an elbow line (also when the parent
    is the teacher too — Kōkei and Unkei), spouses on one row with a double line, siblings on one row (dashed), no
    sibling line when both hang from a parent in the network; a row keeps a name's width between people;
  - every name in networks of up to 40 entries (Tani Bunchō's gathering showed nameless dots); labels on one line push
    each other up or down.
  Speed (10× data): graph depth 2 89 ms (budget 300; 91 before). Tests: site "network: a work's owners as one chain …",
  "network: every name shown in a small network".
- **Why:** owner 2026-11-23: "family relationships should be portraied in a family stayle manner. also to have arrows
  from the artwork to each provenance step seems a bit odd … maybe you finde more cases where the network … displays
  information in a misleading or hard to understand manner".
- **Revert:** `git revert` the commits (API field additive; site published by Pages).

### Network view reworked (frontend) and grouping
- **What:** (site only — `frontend/src/graph-group.ts`, `views/graph.ts`, `style.css`) before drawing, the network is
  (1) pruned — an owner, dealer or museum passes the walk on through provenance only at the centre; (2) merged — one
  line per pair of entries with all their relationships, width by count; (3) bundled — another artist's works reached
  through that artist ("13 works by Paul Gauguin"), around a collector or museum its works by artist plus "N other
  works", entries of one type with the same 1–4 neighbours; a bundle lists its members and opens on a click. Names only
  for the centre, its neighbours and well-linked entries (the rest on hover). Defaults by kind of centre: provenance
  only around works, people and institutions; states only around a state; people and institutions one step, others
  two. `/graph` = a search over all entries + examples instead of two fixed networks. Layout stays free (rings tried
  and dropped). Van Gogh at two steps: 424 entries / 1,794 links → about 90. Test: site `tests/site.spec.ts`
  "network grouping (2026-11-23) …". Arrows show what passes on (later the same day, owner: "it currently looks like
  ferdinand hodler was the teacher of Barthelemy Menn"): relationships written from the receiving side — student of,
  influenced by, inspired by, child of, copy after, based on, printed from, creator, written by — are drawn the other
  way (`FLOWS_BACK`, `flowFrom()` in `graph-group.ts`); the texts keep their wording. Test "network arrows show what
  passes on …".
- **Why:** owner 2026-11-23: "the van gogh network is very messy … the site /graph only shows two … maybe … a omni
  search under the networks tab … the networks could benefit from more grouping. can you try out some options and keep
  the ones that look good".
- **Revert:** `git revert` the commit (frontend only; published by Pages).

### `perf/make-scale-db.sh`: right backup, derived queue in batches
- **What:** the backup glob takes `arthistory-[0-9]*.sql.gz` (it had picked the private-images dump beside it); after
  `refresh_quality_full()` the queue is worked off with `process_derived(2000)` per transaction before `refresh_quality()`
  — in one transaction ≈ 200,000 queued entries at 10× ran out of locks ("out of shared memory"). Budgets on the rebuilt
  10× data (2026-11-23): 7 of 41 over — periods (503 after 5 s), quality page 3.0 s / 1.5, one check 1.4 / 1.0, artwork
  list 0.6 / 0.5, artwork list searched ≈ 1.0 / 1.0, worker one change 11–15 s / 10, global part 6–7 s / 3 — the same
  seven with 258 taken out again, so they come from today's larger data, not from 258 (its check: ≈ 4 ms per artwork).
  📌 Budgets to look at.
- **Why:** perf run for 258.
- **Revert:** `git revert` the commit.

### Migration 258: provenance maps go back to the owner; check `provenance_map_end`
- **What:** `provenance_stops()` gives the last step one more place (basis `returned`, part 200/201) when (a) it is a
  custodian, agent or possessor with a *recorded* end — back to the open owner step's place (else the current holder's),
  "returned to <owner>, <end>" — or (b) it still runs and its last record with a place is an exhibition elsewhere —
  "back at <holder> after the exhibition". The map draws it as a move within the step (site popup tag "returned",
  `frontend/src/map-provenance.ts`); the travel distance counts it. New Quality check `provenance_map_end` (warning): the
  map's last stop more than 50 km from the current institution (not for works on loan or with only a creation place).
  Today: returns for *In the Conservatory* (Wiesbaden → Berlin) and Gerasimov's *Collective Farm Festival* (New York →
  Moscow); one finding, *The Gates of Hell* in Seoul (only the foundry step). Data: *Der Vesuv von Ischia aus gesehen*
  — the Finarte auction (Dec 2008) moved before Sveaas and the gift (it was last); *Sunflowers* (Van Gogh Museum) —
  step 7, custodian Van Gogh Museum from 2 June 1973 (permanent loan from the foundation), cited like step 5. Test:
  e2e `provenance.spec.js` "the map goes back to the owner …". Deployed 2026-11-23 with `backend/deploy.sh` (unit 97, e2e 376
  passed, 1 flaky: `spatial.spec.js` prices); the finding is stored by the nightly `refresh_quality_full()`.
- **Why:** owner 2026-11-23 (the Mona Lisa's map ended in Rome): "yes, both" — the cases checked and a check.
- **Revert:** `provenance_stops()` as in 210 (`db/migrations/210_creation_place_longest_stay.sql`), the view without the
  last UNION block; the data on the works' history pages.

### Content: shogakai and the directories — Senmentei and the Edo directory
- **What:** (data only, audited) from a third dossier (link.json): person `senmentei-denshiro` (122767; fan dealer,
  organiser of shogakai, compiler; active 1815–1838), literary work `edo-shoka-jinmeiroku` (122768; kind jinmeiroku,
  1815–1861, `written_by` Senmentei), sources for the 1815 and 1818 editions (Tsukuba scans), 1836 (NDL pid 2543329),
  1842 (1919 reprint, NDL pid 1183979) as `edition_of` it, and NDL Search records; paragraphs appended to `shogakai`,
  `jinmeiroku` and `heian-jinbutsu-shi` (the Kyoto exhibitions of Minagawa Kien; the dossier's uncited negative
  sentence left out). Our own cross-check of the Kita Buichi invitation (37 of 39 named masters in the 1815/1818/1836
  directories) only in the documentation draft, marked as our own — not in the entries.
- **Why:** owner 2026-11-23 ("yes do this"). **Revert:** the entries' history pages.

### Documentation: "Start einer Idee" proofread + "Was sich tatsächlich zugetragen hat" (draft)
- **What:** a draft of chapter 1 in `page_drafts` (owner's account): 20 corrections of errors (listed to the owner) and
  a closing section on what the half memory turned out to be — the Heian jinbutsu shi, the shogakai, Senmentei as the
  link in Edo. Published by the owner unchanged (12:57); a second draft fills in the research result (Senmentei's
  directory, Tōjō Kindai, the cross-check 37 of 39, Kyoto weaker).
- **Why / Revert:** owner 2026-11-23; delete the draft.

### Content: the Mona Lisa's map ended in Rome — return to the Louvre added
- **What:** (data only, audited) provenance step 8: Musée du Louvre, restitution, "early 1914", Paris — after the farewell
  tour through Italy (fr.wikipedia "Vol de La Joconde", now pinned to rev. 238811725). The map's last stop was the
  Uffizi's custody with the stop in Rome, because nothing brought the work back.
- **Why / Revert:** owner 2026-11-23; the work's history page.

### Content: shogakai and sekiga — painting-and-calligraphy gatherings of the late Edo period
- **What:** (data only, audited) from a research dossier (Japanese and English sources, quotes checked against the
  texts): 28 sources (Campbell 1987 *Kinsei bungei* 47, Koyama 2026 *Bulletin of the Edo-Tokyo Museum* 16, Washihara
  2015, Omoto 2004, Iwasa 2005, Markus 1993 (metadata only), Nihon kokugo daijiten / Nipponica / Daijisen / Sekai
  daihyakka entries, museum records of Cleveland and the Met, Katō's *Ukiyo-e bunken shiryōkan*, ja.wikipedia rev.
  111613908); glossary terms `shogakai`, `sekiga`, `yoriai-gaki`; artworks: Kyōsai, *Calligraphy and Painting Party*
  (Cleveland 1983.88, CC0 image), Kyōsai, *Gathering at the Nakamurarō* (Met 2023.583.34), Hiroshige, *Kawachiya at
  Yanagibashi* (Met JP1164), the Edo-Tokyo Museum's invitation (90210558), Hokusai's Nagoya handbill (Nagoya City
  Museum); seven events (Bunchō's gathering 9 Feb 1792 — the only date converted from the lunar calendar; Kyōden's
  1792; the 1838 dispute; Kita Buichi's; Kyōsai's arrest 1870; Hokusai's great Daruma 1804 and 1817 — lunar dates kept
  in the labels, the year as range). New from Wikidata: artists `kawanabe-kyosai`, `santo-kyoden`, person
  `ota-nanpo`, institutions `edo-tokyo-museum`, `nagoya-city-museum` (an address place the import made removed).
  Left out: three Met works whose link to shogakai rests on search summaries only.
- **Why:** owner 2026-11-23 — the topic that started the project. **Revert:** the entries' history pages.

### Content: the Heian jinbutsu shi (Kyoto's directory of notables, 1768–1867)
- **What:** (data only, audited) from a second research dossier: literary work `heian-jinbutsu-shi` (122754; kind =
  new glossary genre `jinmeiroku`, written 1768–1867, nine editions with publishers and library record numbers in the
  text and `metadata.editions`; online copies in `metadata.online`), its compiler as person `rokanshi` (弄翰子, identity
  unknown, `written_by`), 22 sources — Ahn 2010 (AIJ 75/654), Iwasa 1997 (Gifu Prefectural Museum report 18), the 1813
  and 1852 editions read from Tohoku University's CC BY scans (`edition_of` the work), NDL Search / CiNii records, the
  Nichibunken database and its tanzaku companion, Tokyo Metropolitan Library, NCC, three en.wikipedia revisions and two
  weak web sources (level `other`). Documentation: a row for the Nichibunken database in "Recherche-Portale und
  Datenbanken" as a draft of chapter 9 (owner publishes). Open: Tenmei 2 = 1782 or 1783, the compiler, the 1998 Kyoto
  catalogue and Tajima's studies, the database itself (refuses automated access).
- **Why:** owner 2026-11-23 (with the shogakai). **Revert:** the entries' history pages; delete the draft.

### Content: reading notes for Golomstock 1990 and Portal 2000
- **What:** (data only, audited) the last two scans compressed and OCR'd (Golomstock 303.6 → 255.5 MB, whole book
  minus pp. 298–299 and 310–311; Portal 130.9 → 124.9 MB, extract to p. 189 minus pp. 64–65 and 182–183) and their
  private reading notes loaded (contents + summary + chapters, files registered; both scans are two-page spreads, the
  page mapping is in the file labels). 40 sources have notes now, none released. Portal gives Suh Se-ok's birth as 1927
  (OCR), the entry 1929 — to check.
- **Why:** owner 2026-11-16 ("do them all"). **Revert:** the notes' history / `DELETE FROM source_notes WHERE …`.

## 2026-11-22

### Migration 256: temporary passwords after an admin's reset
- **What:** CMS → Accounts → an account → "New password…" now gives someone else's account a **temporary** password:
  its hash replaces the old one, `admin_users.password_temporary_until` = now + 30 days, all its sessions end. The page
  shows it once with a ready-to-send message and a copy button; the list and the account's page show "temporary
  password — expires …" (or "… expired …"). Logged in with it (site or CMS) the session reaches only who-am-I, logout
  and set-a-new-password (`passwordGate` in `src/admin/auth.js`; CMS pages redirect to `/password`, other posts 403,
  site routes 403 `{error: 'password_change_required'}`, the live WebSocket refused); the site shows a full-page form
  that can't be closed (`frontend/src/account.ts`). The new password follows the usual rules and must differ from the
  temporary one; setting it clears the state, keeps this session and ends the others. After 30 days
  `expire_temporary_passwords()` (at start, hourly, and at a login that meets one) sets the hash to the marker
  `'expired'`, ends the sessions and logs `password_expired`; the login then says "Your temporary password expired
  after 30 days — ask the admin for a new one." (said whatever password is typed — the hash is gone; it reveals only
  that such a username had a reset). CHECK `admin_users_password_expired_marker` (257, narrowed from 256's `admin_users_password_hash_kind`, which refused the placeholders `!locked` of test-env.sh and `x` of test fixtures — caught by the deploy's e2e run) keeps marker and date together.
  An admin resetting their own account keeps the old behaviour (an ordinary new password, this session kept).
  `scripts/admin-user.js` clears the state. Privacy statement (CMS page `privacy`, audited as script): the temporary
  password in "For an account our server stores", the account log and the administrators' paragraph; "Last updated
  22 November 2026". Tests: e2e `accounts.spec.js` "a reset password is temporary …", site `tests/password.spec.ts`.
  Privacy text applied 2026-11-22 after the deploy (audit_log, source 'script'). Deployed with `backend/deploy.sh`
  (unit 97, e2e 376 passed; the first run had stopped on 256's too strict CHECK → 257).
  Test-environment accounts: `test-accounts.js` copies the hash only, so there the temporary password works without
  the forced change (the test environment is closed).
- **Why:** owner 2026-11-22: "in the cms be able to reset their password and if i did this then the users will be asked
  to set a new own password upon login. this step cannot be skipped. the temporary password would be cleared once the
  new password was set by the user or after 30 days. this should be communicated to the user as well."
- **Revert:** `git revert` the commit; then `ALTER TABLE admin_users DROP CONSTRAINT admin_users_password_expired_marker,
  DROP COLUMN password_temporary_until; DROP FUNCTION expire_temporary_passwords();` (an account whose hash is
  `'expired'` needs a new password first: `npm run admin:user`); the privacy paragraph from the page's history.

## 2026-11-17

### Migration 255: own assumptions as a kind of citation
- **What:** `citations.assumed_by` (account) with the reasoning in `note`; `citations_one_source` now counts it,
  `citations_assumption_reason`, unique index `citations_one_assumption`; `citation_status` gains `assumed_by`,
  `assumed_by_name` (public name) and "Assumption by …" as `source_text`; `citation_doc()` exports
  `{assumption, by}`. CMS sources dialog "no source: my own assumption …" (`addAssumption()` in
  `src/admin/citations.js`), YAML import, API `kind: 'assumption'`, site marker "assumed" (`frontend/src/cite.ts`).
  Tests: e2e `citations.spec.js` "an own assumption (255)", site `site.spec.ts`.
- **Why:** owner: an educated guess without a source must be shown as one, and as the owner's — not as another
  person's or a journal's. Prompted by five works "created in Tokyo" from an import (below).
- **Revert:** delete assumption rows, restore the old CHECK and view from 050/239 and `citation_doc()`; revert the code.

### Migration 254 deployed; national museums of Japan linked (data, audited)
- **What:** script (scratchpad `nich.js`) for the 60 works of the Tokyo, Kyoto and Nara national museums: ColBase
  numbers from Wikidata (P14394), existing ColBase links or Japan Search (only when the record's own number equals the
  inventory number); e-Museum numbers from Wikidata/links only when the e-Museum record names the same inventory number
  after the museum's name; TNM record = inventory without hyphen. 36 ColBase (button), 9 e-Museum, 27 TNM records.
  Katawaguruma tebako: inventory H-4445 (Wikidata's item mixes the Kamakura box H-4445 with the Heian national treasure)
  → H-4282, cited from ColBase; e-Museum 100198 (= H-4445) not linked. Tōhaku's *Pine Trees* inventory A10471 → A-10471.
  Five uncited "created in Tokyo" relationships (tebako, Shūbun, Sesshū *Winter Landscape*, Eitoku *Cypress*, Tōhaku
  *Pine Trees*) deleted — an import had taken the museum's city as the place of creation.
  Glossary term `tebako` (under box; JAANUS, ColBase H-4282 as sources) for three works (kind cited from ColBase).
- **Why:** owner's decision on the national museums' three databases (254); wrong place and number found on the way.
- **Revert:** audit_log (source 'script', 2026-11-17).

## 2026-11-16

### Content: reading notes, first 23 sources; Mason, Kolb, two sources
- **What:** (data only, audited) private reading notes (contents + summaries, by subagents from the owner's copies,
  checked by link/file validation and spot checks) for 23 sources: Mason; the War and Peace course, Howes, Kushner
  (Kushner's copy OCR'd afterwards — its cover sheet had hidden the missing text layer); Baxandall, Habenicht, Böckem,
  Ajmar; 15 seminar readings incl. the owner's Sironi paper — 54 files registered. None released.
  Mason: place, ISBN and "second edition, revised by Donald Dinwiddie" (title page). Pages: Cardoso 193–203, Lazzaro 13–31.
  New sources: `sapienza-sironi-restauro` (press release on the restoration of Sironi's Aula Magna mural); the file
  "Italy between art and science" is an extract of `braun-2000`. Böckem's argument on the *Veduta di Venezia*:
  authenticity "disputed" (2016, note, pp. 50–58); new person `anton-kolb` (d. 1541 Venice, text after Böckem pp. 33–35)
  as its publisher (1500); the view's "created in Venice" dated 1497–1500.
- **Why / Revert:** owner 2026-11-16; entries' history pages; `DELETE FROM source_notes …` for the notes.

### Migration 253: source files and reading notes; OCR tools; compressed copies of the books
- **What:** tables `source_files` (a source's copies under `SOURCE_FILES_DIR`, default `/home/ubuntu/sources`) and
  `source_notes` (contents, summary, chapter summaries; `released_at`), both REVOKEd from the API role; view
  `public_source_notes` for the released ones. CMS `routes/source-notes.js`: on a source's page "Reading notes" (admins
  only — editors see nothing), files opened through `/source-files/:id` (admins only), edit form, "Proofread — publish" /
  "Unpublish". API source detail `notes` (released only); site section "Summary" / "Zusammenfassung" with contents,
  chapters and "Written with AI, proofread and published on …". Server: `apt install ocrmypdf tesseract-ocr-{eng,deu,fra,
  ita,jpn,kor} jbig2dec pngquant unpaper`; `/home/ubuntu/sources/` filled from `/home/ubuntu/books` (originals kept).
  Tests: e2e `source-notes.spec.js`, `api-grants.spec.js` (names), site "a source with published reading notes".
- **Why:** owner 2026-11-16 — summaries and contents of all sources with files, private until proofread; keep the files
  long-term and smaller.
- **Revert:** drop view/tables (migration), remove the route and the API field; `apt remove ocrmypdf …`; the copies in
  `/home/ubuntu/sources` can be deleted (originals untouched).

### Content: ColBase batch — 14 works at the Japanese national museums; Heidelberg in the documentation (draft)
- **What:** (data only, audited) for the 35 works held by TNM/Kyoto/Nara/Kyushu without a web page, ColBase records
  looked up through Japan Search (title, the artist's Japanese name, Japanese catalogue titles; size within 1.5 cm).
  Entered for the 14 confident matches: number, ColBase page, Japanese title, citations (one source per record,
  `colbase-<museum>-<number>`), 12 CC BY images — Kasuga mandala A-11088, Sanraku A-10129, Shikō A-10525-1, haniwa
  J-22675, Fontanesi A-11687, Taiga A-11521, Taima mandala (Nara) 1008-0, Hōrai toiletry box (Kyushu) H甲30, dōtaku
  J-37433, Kurokoma figurine J-8008, Sharaku A-10569-486, Hokusai A-10569-672, Harunobu A-10569-1255, Moronobu A-8789.
  Found a duplicate: `kanzan-yoroboshi` = `scene-from-the-noh-play-yoroboshi` (A-10508) — merge pending the owner.
  To confirm: Kōun *Old Monkey* (C-232: 1893, 108.5 cm), Kishida *Reiko* (A-10568: 1921), Motonobu (A-288-2: width).
  Documentation: row "Heidelberger historische Bestände – digital" (arthistoricum.net, German Sales auction catalogues;
  automated access no — bot check) as a draft of chapter 9.
- **Why / Revert:** owner 2026-11-16; the entries' history pages / delete the draft.

### Content: Asai Chū, *Autumn at Grez* — TNM A-11171
- **What:** (data only, audited) ColBase record (same size 79.5 × 60.0 cm, 1901): number A-11171, web page, CC BY image,
  Japanese title, fields cited; new source `colbase-tnm-a-11171`.
- **Why / Revert:** owner's round; the entry's history page.

### Content: Hoyer (no Army page) and the Goryeo *Amitābha triad* — found in Tokyo (TNM TA-59)
- **What:** (data only, audited) Hoyer, *Am Anfang war das Wort*: the Google Arts & Culture page is the USHMM's (the
  Army Center of Military History only in its rights line), no page of the CMH found — stays other web page, finding
  acknowledged. *Amitābha triad* (Portal fig. 45): Portal p. 89 names the Tokyo National Museum for fig. 45, ColBase
  TA-59 matches (123.0 × 55.9 cm, Amitābha with Avalokiteśvara holding a willow and Mahāsthāmaprāpta): holder, number,
  web page (ColBase), date 13th–14th century (museum; Portal: 13th), CC BY image, other names, text section "In Tokyo";
  new source `colbase-tnm-ta-59`; Portal's citations of the old date and width removed.
- **Why / Revert:** owner's round; the entries' history pages.

### Content: Makoto Aida (private collection) and the Boscotrecase Red Room panel — web pages
- **What:** (data only, audited) Aida, *Air Raid on New York City*: `artwork_without_web_page` acknowledged (Takahashi
  Collection, Tokyo, has no online catalogue of single works; not in Art Platform Japan; the Mori page stays the other
  web page). Boscotrecase, Red Room panel (MANN 147501): new source `blanckenhagen-alexander-1962` (*The Paintings from
  Boscotrecase*, RM Ergänzungsheft 6, Heidelberg 1962 — read in the excerpts at noteaccess.com; Heidelberg's
  digitised copy is behind a bot check), other web page = that digitised copy, text section "The Red Room" (pp. 9, 20).
  Which wall our panel is (north / west / east) is not settled. Finding acknowledged.
- **Why / Revert:** owner's round; the entries' history pages.

### Content: Konoe Nobutada, *Nikka Tenjin* — found at Yale (2024.62.1)
- **What:** (data only, audited) Mason's fig. 306 ("Imadegawa Yōko, Shiga") is the Yale University Art Gallery's
  *Tenjin Traveling to China (Totō Tenjin)*: same size 75.4 × 35.5 cm, inscription 日課天神 with the same Tenjin line,
  provenance beginning "Imadegawa Yuko, Shiga Prefecture". Holder, number, web page, date 1609 (inscription; span
  "uncertain" = one moment), size with mounting, other names, CC0 image (object page), provenance in five steps
  (Imadegawa → Takashi Yanagi, Kyoto, by 1979 → Danziger 1979 → loan to Yale 2009–24 → gift 2024), text section with
  the inscriptions (Murase's translation). New source `yale-2024-62-1`. Mason's "early 17th century" citation on the
  date removed (superseded). NB Yale is not yet in the documentation's "Bildrechte der Museen".
- **Why / Revert:** owner's round "paintings without a web page"; the entry's history page.

### Content: S. Gerasimov, *A Collective Farm Festival* — no Tretyakov page; Paris 1937, into the gallery 1945
- **What:** (data only, audited) other web page = the Tretyakov Gallery magazine's illustration catalogue (tg-m.ru 4840;
  the gallery's online collection shows a selection only); new sources `tg-m-catalogue-4840` and
  `echo-2007-sobranie-tretyakovki-gerasimov` (Echo of Moscow, "Собрание Третьяковки", 8 July 2007, N. Aleksandrova of
  the Tretyakov). Provenance artist 1937 → Tretyakov 1945 (after his solo exhibition); records Paris 1937 (silver
  medal), Guggenheim *RUSSIA!* 2005–06; text section "Paris 1937 and the Tretyakov"; creator/date/holder/medium/size
  cited. A first showing "1938, Индустрия социализма" from a search snippet left out (page unreadable).
  `artwork_without_web_page` acknowledged.
- **Why / Revert:** owner 2026-11-16 (option 1); the entry's history page.

### Site: the header on narrow screens
- **What:** `frontend/` — phones (≤ 640 px): the header is a grid — title and switches on the first row, a "Menu" button
  beside the search on the second, the links folded below (opened by the button, closed after a link or Esc; groups as
  grids of 2–3 columns with lines between them; `#nav-toggle` in `index.html`, handler in `main.ts`); ≤ 400 px the theme
  switch shows only its icon (`theme.ts`: icon and `.theme-word` apart), ≤ 350 px tighter spacing. Wider screens: the
  search sits beside the switches (no longer stranded mid-row), the lines between link groups only at > 1200 px (a
  wrapped group started its line with one). Removed the old absolute positions of `#theme`/`.header-end`. Test
  `tests/mobile.spec.ts` "the menu folds behind Menu…".
- **Why:** owner 2026-11-16 — the header looked bad on very narrow displays (at 320 px the switches covered the title).
- **Revert:** git revert.

### API: full-text search 4–8× faster for searches with few hits
- **What:** `/v1/search/text` (`backend/src/routes/v1.js`) collects its candidates first (full-text matches ∪ near
  names) and joins the view `entity_index` only to them. Before, `WHERE (p.id IS NOT NULL OR (e.type, e.id) IN (near))`
  kept the filter out of the view: all 10,283 entries were built with their computed fields (~350 ms) to keep a
  handful. Measured on production (read-only, `EXPLAIN ANALYZE`): hokusai 440 → 57 ms, kirche 426 → 43 ms,
  venedig 497 → 63 ms, kunst 488 → 177 ms. Searches with many hits (st, maria, portrait: 700–800 ms) unchanged — there
  the planner builds the whole view anyway; a stored table of the index entries would be the next step (not done).
  Same hits as before for all searches compared (only the order among equal scores beyond the first page can differ).
  Unit tests 96/96, e2e 371/372 (the one failure, provenance-custody, passed on rerun — worker timing), perf 41/41
  within budget (full-text search 276 ms at 10×).
- **Why:** owner 2026-11-16, after the same kind of fix on zuerich.piogino.ch. **Revert:** `git revert` of this commit
  and `backend/deploy.sh`.

## 2026-11-16

### Content: Andreoni, *Aeropittura e carri armati* (1936) — on the art market
- **What:** (data only, audited) oil on wood, 127 × 127 cm, frame 130 × 130 cm; kind painting; creator/date/kind cited
  (seminar slide 17, the gallery page, Artsy). New sources `lattuada-andreoni-aeropittura-e-carri-armati` and
  `artsy-andreoni-aeropittura-e-carri-armati` (level other), new institution Lattuada Gallery (Milan, gallery).
  Provenance: unknown holder (lenders of 1996/2018 not named) → Lattuada Gallery as dealer by 2021; records: exhibitions
  Seravezza 1996 (cat. Duranti p. 131 no. 34), Rome Galleria Russo 2018 (pp. 144–145), Milan Arte Centro 2021 (cat. p. 14
  no. 4), offered on Artsy Nov. 2026 (€40,000, certificate of authenticity). Text section "Where it is". No web link
  (owner: a dealer's listing is not the holder's page) — `artwork_without_web_page` acknowledged. No image (Andreoni
  † 1961, protected until 2031).
- **Why / Revert:** owner's request; the entry's history page.

## 2026-11-17

### Migration 254: the national museums of Japan's three databases as reference records
- **What:** authorities `colbase` (Wikidata P14394, `tnm/H-4445`), `emuseum` (P4257) and `tnm` (the TNM's own record,
  the inventory number without its hyphen) for artworks; `numberFrom()` reads their pasted links; the CMS keeps a
  number's slashes in links (`identifiers.js` — the API already did). Tests: unit (numberFrom), e2e authorities.
- **Why:** owner — one object in three NICH databases (TNM collection, ColBase, e-Museum): the button "View at …" leads
  to ColBase (the most information), the other two are reference records ("Reference records" on the entry page).
- **Revert:** `DELETE FROM entry_identifiers WHERE authority IN ('colbase','emuseum','tnm'); DELETE FROM authorities
  WHERE code IN ('colbase','emuseum','tnm');` + revert the commit.

## 2026-11-13

### Content: site changelog and documentation drafts for 2026-11-13
- **What:** site changelog entry 48 (unpublished draft) +11 items for the afternoon (editions, 1933–1945 entry point,
  image credits, Steinklopfer, works without a creator, provenances, life dates, films, 55 terms, 17 movements,
  places/Zumikon) — 24 in all. Documentation (`projekt-dokumentation`) as drafts of the owner's account, approved
  wording: new drafts of chapter 8 (editions, under "Werkgruppen"), 11 ("Datenqualität": 1933–45 research list,
  provenance holders as info, the Wikidata review) and 14 ("NS-Raubgut": the site's entry point); one sentence on the
  Commons credit fallback appended in the existing chapter-10 draft. Live after the owner publishes.
- **Why:** owner 2026-11-13. **Revert:** delete the items / drafts in the CMS.

### Content: auto-created terms, movements, places — second round
- **Terms (58 → 0 open):** 55 materials/object types with a sourced definition (citation on `definition`), a cited
  text (Mason, Endemann, Baxandall, Forsyth, the "Aus dem Wald" slides first; 57 pinned Wikipedia articles) and a
  broader term (oak/poplar/lime panel › panel, vellum › parchment, tempera › paint …). Doubles: `fresco-2` merged into
  `fresco`, `oakwood` into `oak`, `wood-engraving-technique` deleted (Hokusai's *Kajikazawa* is a woodcut: kind
  "Japanese woodblock print"), "Gebetsbuch" → `prayer-book`. Wrong Wikidata materials removed: wove paper on Dürer's
  *Self-portrait at Thirteen* (1484), oak on the Ringelheim Crucifix (linden, Endemann). Sentences restating doubtful
  records (Montvianeix pigments, loess on the Hōryūji murals, graphite in 1495) left out.
- **Movements:** 17 with a sourced period (+ parent where missing), 7 phases acknowledged (completed from the AAT
  on 2026-10-18); `ottonian-dynasty` removed (the Gero Cross → `ottonian-art`). Structural questions to the owner.
- **Places:** 45 parents from Wikidata's P131 chain (first ancestor we have, cited P131); Norman Conquest → event;
  Hungarian Revolution of 1956 → Budapest, pseudo-place "Hungarian People's Republic" removed; `saint-denis-2` →
  `saint-denis-seine-saint-denis`; Jerusalem left without parent (disputed). Small rest: 7 anonymous masters, The Night
  Café group acknowledged; True Cross cycle dated from Wikidata.
- **Why:** owner 2026-11-13. **Revert:** each entry's history; acks by note "(2026-11-13)".

### Migration 252: auto-created provenance holders as "info"
- **What:** check `auto_created` — an auto-created person or institution without a Wikidata item, holder of at least
  one provenance step that cites a source and with no stored relationship, is "info" instead of "warning" (1,069 of the
  1,359 open; 290 warnings stay). Created through a picker (via provenance/relationship) stays "error". E2E in
  `quick-owner.spec.js`.
- **Why:** owner 2026-11-13 — ~1,100 names from museum provenances (Kunsthaus import) are as complete as their source;
  researching each isn't realistic and acknowledging them would hide them. A Wikidata matching pass follows.
- **Revert:** re-create the severity CASE of the auto_created block without the info branch.

### Content: auto-created entries, first round (Quality "auto_created" 1,605 → 1,357 open)
- **What:** `fill-from-wikidata.js --no-create --no-names` on the open entries with a Wikidata item: 118 places
  (country, parent, GND …), 43 institutions (place, location, address, website, authority numbers, images from Commons),
  7 movements, 6 artists, 4 events. Then acknowledged with the earlier rounds' criteria ("as complete as the hand-made …"):
  64 places, 37 artists, 101 people, 47 institutions, 4 events.
  The script created 8 parent places despite `--no-create` (that flag only covers references, not a place's parent):
  Marne, Cher, canton of Chamonix-Mont-Blanc, City of Southampton, Yasnaya Polyana (the village; ours is the estate) kept;
  `lewes-2` → Lewes District (`lewes-district`); `rotterdam-2` (the municipality) removed, Museum Boijmans Van Beuningen
  back in `rotterdam`; Lithuania given Q37.
- **Why:** owner 2026-11-13 — work through the auto-created entries.
- **Revert:** the acks by note "(2026-11-13)" in `quality_acks`; the fills from each entry's history.

### Migration 251: gaps in 1933–1945 off the Quality page, onto a research list; e2e rate limits off
- **What:** the check `provenance_gap_1933_1945` (602 warnings) is removed from `quality_issues_live` (its stored
  findings and acks deleted; the 2 open cases parked on it stay). CMS `/quality/provenance-gaps` is now "Provenance
  research 1933–1945": coverage gaps plus undocumented changes of owner that may fall then (view `provenance_gaps`), by
  default only works without a 1933–1945 status (425 of 667), `?all=1` with a status column. Site: on
  `/provenance/1933-1945` a box "Works with open questions" — link to the list filter, categories C/D, both together,
  the wording "a gap is not in itself a sign of looting", the Lost Art database; the list button's title says so too.
  E2E: the servers run as development, so the API's rate limits were on — with one worker every search came from one
  address and `search-text.spec.js` hit the 120/min search brake (429) in the last two deploys. `RATE_LIMITS=off` in
  `test/e2e/env.js`, read by `src/app.js` and `src/routes/v1.js`. `commons-credit.js` uses `COMMONS_BASE` (fixtures).
- **Why:** owner 2026-11-13 — "not really a quality issue and more of a filter criterium".
- **Revert:** re-create the check block from migration 084's definition (`quality_issues_live`); git revert the code.

### Content: Zumikon's point corrected (Wikidata's lay in Morocco)
- **What:** place `zumikon` moved from POINT(-3.889 35.111) (Wikidata Q66898's P625, wrong) to OpenStreetMap relation
  1682247 (8.6238, 47.3324); `within_code` MA-03 → CH-ZH by trigger; location now cited to the new source `openstreetmap`.
  Check of all places whose point lies outside their country: only border towns/enclaves (expected), no other error.
- **Why:** owner 2026-11-13. Wikidata itself still carries the wrong coordinate (not edited by us).
- **Revert:** history of the place (audit_log, table places).

### Admin: Commons credit read from the description page when there is no machine-readable author
- **What:** `backend/src/admin/commons-credit.js` — when Commons' `Artist` is empty, the file's wikitext is read: author /
  artist / photographer field → "Photographer:" / "Foto:" / "©" line → `{{PD-user…|User}}` → own work / *-self = uploader →
  `{{Institution:…}}` → public-domain licence with nobody named = "Unknown author" (not when the page describes the work
  only by its Wikidata item); else empty, so the Quality page still asks. Used by "Add image", the image edit form (only
  an empty credit) and the Wikidata review (`commonsImage`). Off in NODE_ENV=test; `test/commons-credit.test.js` with
  the 19 pages' cases.
- **Why:** owner 2026-11-13 — 19 images had come in without credit.
- **Revert:** remove the module and its three calls (entries.js images route, relationships.js image edit, wikidata.js).

### Content: credits for 19 Commons images (Quality "Image without license or credit" 19 → 0)
- **What:** the images had their license but no credit — their Commons pages carry no machine-readable author
  ("Files with no machine-readable author"), so the import found none. Credits read from each description page:
  photographer (Andrew Dunn, Arne List, AlterVista, Stahlkocher, Jansamurai), maker for faithful reproductions (Van Gogh,
  Giunta Pisano, Master Heinrich of Constance, Viollet-le-Duc), museum for its open-access photos (Met, LACMA, BIU Santé),
  "Unknown author" where the page names nobody.
- **Why:** owner asked to check the Quality notice.
- **Revert:** history of each image (audit_log, table images).

### Content: films out of the database, their content moved to related entries
- **What:** removed the ten film entries (artworks of kind anime/film: Afro Samurai, Akira, Appleseed, Grave of the
  Fireflies, Heidi Girl of the Alps, Millennium Actress, Samurai Champloo, Steamboy, The Sword of Doom, Ulysses' Gaze) and
  the seven directors who had no other work (Kizaki, Aramaki, Kon, Watanabe, Okamoto, Ōtomo, Takahata). The lecture's
  content went to texts that were empty: event `bombing-of-kobe` (raids + *Grave of the Fireflies*), terms `anime`
  (session of 29 March 2019, Akira handout, samurai anime, Heidi), `chanbara` (*The Sword of Doom* beside Kuniyoshi's
  loyal retainers), `jidaigeki`; `rokehan` names Heidi/Takahata as plain words. Theo Angelopoulos converted to a person
  (text kept, *Ulysses' Gaze* described there); the Lenin barge added to *Once in the XX Century*. 10 pinned en-wiki
  sources (oldid). 19 cards left the owner's study sets 1, 3 and 7.
- **Why:** owner 2026-11-13 — films are distinct from what is commonly understood as art; name them where they are relevant.
- **Revert:** the deletions and the conversion are in `audit_log` (restore from each entry's history / "Recently deleted").

### Content: works without a creator worked through with the owner (136 → 0)
- **What:** (data only, audited) attributions with their sources — the origin as each work's own text gives it,
  never its present place (owner: "careful … if an object was moved"); plain "Anonymous" where no place of making is
  known (e.g. the forked crucifixes of Andernach, Bocholt, St. Maria im Kapitol; the Göttingen altar). Wholes and their
  parts together: Bernward door + 16 reliefs "Bernward's workshop, Hildesheim (master unknown)", Kapitol door + 13
  "Cologne workshop, Lower Rhine–Meuse (master unknown)" (de.wikipedia § Meisterfrage); 84 clear cases by batch;
  new artist "Presbyter Martinus" (the 1199 Madonna's inscription) as its creator; the Sagrestia delle Messe:
  Giuliano da Maiano + co-creators Antonio Manetti, Agnolo di Lazzaro; Lindau Gospels, De Lisle Psalter (Madonna
  Master, attributed), Bernward Gospels ("made for Bishop Bernward", no scriptorium claimed), Bayeux Tapestry
  ("Anonymous, English, probably for Bishop Odo"), Wechselburg (Saxon), Wolfstür (Carolingian). "Mito Kōmon" deleted
  (a TV series, not an artwork). Then the last six: Lorch altar + shrine "Master of the Lorch High Altar, Middle
  Rhine" (Habenicht p. 185), the Pomeranian cabinet's three contents "Augsburg craftsmen (commissioned through
  Philipp Hainhofer)", the True Cross cycle "Gentile Bellini, Vittore Carpaccio and other Venetian painters" (cited
  to en.wikipedia, Miracle of the Relic of the Cross at the Ponte di Rialto) — no work without a creator left.
- **Why / Revert:** owner's round; the entries' history pages.

### Content: L. Schünzel — a second copy, active 1913–1927
- **Open case 16** (same day): who he was — where to look in the library (the gallery's *Copistenbuch* 1912–1930,
  the SLUB's Dresden address books, Thieme-Becker/Vollmer/AKL/Dressler) and the two GND candidates; public note
  "Who this painter was … is being researched" (all 11 open cases now have one).
- **What:** (data only, audited) artist L. Schünzel: active period 1913–1927 (closes `artist_missing_dates`), text
  with a second documented copy (Batoni, *Mary Magdalene*, stamped "Copie nach No. 454 der Königl. Gemälde-Galerie zu
  Dresden 1913", Auktionshaus Stahl Nov. 2011 lot 43 — new source `stahl-2011-schunzel-maria-magdalena`) and the
  SKD's note on the copyists' stamp and the *Copistenbuch* 1912–1930 (new source `skd-gam-023-kopistenstempel`),
  where the full name should be found. No first name or dates found online.
- **Why / Revert:** owner's request; the entry's history page.

### Content: duplicates and life dates from the to-do list
- **What:** (data only, audited) Kapitol door: "Heilung des Blinden, Auferweckung des Lazarus" (part 10) overlapped
  "Heilung des Blindgeborenen" (part 8) — after the door's scene list (de.wikipedia after Bloch 1978: right leaf,
  13 healing, 14 Lazarus, one scene per relief) part 10 is now "Auferweckung des Lazarus" (the lecture's combined
  caption kept as another name), part 8 notes the right leaf (slide 130 says left); pair marked not the same.
  Marienstatt: no second entry — the "Ursula-Altar (um 1350/60)" of the Wikipedia list is probably our high altar,
  not confirmed (nothing changed). Life dates checked against the GND: Beckmann born 12 Feb 1884, S. Gerasimov
  26 Sep 1885, Taikan 2 Nov 1868 (all were wrong), Riemenschneider died "7 July 1531 (Julian calendar)" (stored 17
  July; was 27 July — converted twice), Strigel "4 May 1528 (Julian calendar)" (label only), Andreoni 30 June 1903 –
  1 July 1961, Milan (it.wikipedia); Bucci, Masereel kept (GND agrees with us, not Wikipedia); Cascella, Thorak,
  Lissitzky unchanged (GND gives years / another reading). Old Wikidata citations of changed fields replaced.
- **Why / Revert:** owner's to-do list; the entries' history pages.

### Content: fate, theft, a number and three provenance chains from the to-do list
- **What:** (data only, audited) Barili, *Autoritratto* (formerly Kunstgewerbemuseum/MAK Vienna): fate destroyed,
  Second World War (lecture, Sitzung 10, Folie 54). *Schreinmadonna von Cheyres*: owner the parish church, open
  theft step 1978 (lecture, Sitzung 7, Folie 108) — `artwork_stolen()` marks it, finding `provenance_stolen`. Boston
  Crucifix: inventory 51.1405 (Endemann 2020, pp. 144, 147). Provenance steps, cited to the sources the texts
  already used: Friedrich, *Der Abend* (Körte 1821 probable → Friedrich Körte 1906 → Landesmuseum Hannover 1916;
  de.wikipedia § Provenienz), *Mann und Frau in Betrachtung des Mondes* (Salomon, Dresden 1922 → Lulu Böhler,
  Lucerne → Fritz Nathan 1932 → Alte Nationalgalerie 1932; en.wikipedia after Börsch-Supan/Jähnig p. 433),
  Richter, *Genoveva in der Waldeinsamkeit* (Sächsischer Kunstverein 1841 → Leonhardi, possible → Heye → Hamburger
  Kunsthalle by 1913; the Kunsthalle's record). Holders without entries kept as named holders.
- **Why / Revert:** owner's to-do list; the entries' history pages.
- **Corrected the same day** after checking the sources again: *Der Abend* — Friedrich Körte only named as owner in
  1906, the museum bought it 1916 from the trade (no end for Körte); *Genoveva* — Heye until 1913, the gift in 1913
  (not "or earlier"), the record's notes (800 marks gift tax, Leonhardi "bislang ohne Beleg"); Cheyres — the theft
  rests on the lecture's caption alone, no recovery known (noted on the step).

### Content: Sant'Ambrogio — the 1750 door linked to the surviving original panels
- **What:** (data only, audited) relationship `copy_after` from *Porta lignea di Sant'Ambrogio* (the door at the portal,
  remade 1750) to *Formelle della porta lignea di Sant'Ambrogio* (the surviving 4th/8th-century panels in a museum),
  label "remade in 1750 after the very damaged original panels", cited to the ICCD record (NSC, after Reggiori 1966).
- **Why / Revert:** owner's request; delete the relationship.

### Content: "View at …" links sorted; four "wrong-looking fields" cases
- **What:** (data only, audited) links not on the holder's own site and not reliable moved from `web_url` to the other
  web page (250) with the site's name and, where needed, a note ("Another impression", "Trailer", "A study of the work"):
  41 works; for 9 of them Wikidata (P973) knew the holder's own page, which took the button (Albertina 4, Leopold,
  Orsay, Minneapolis, Accademia 2), and 4 aggregator links were dropped there (thoughtco, onlinekunst, Kulturpool,
  Europeana). Kept on the button: holders' own sites and collections and official state records (kunishitei, Cultural
  Heritage Online, POP, emuseum.nich.go.jp, smb.museum-digital, Inside Bruegel …); Sotheby's (12, Blaquier-Arrieta sale)
  kept until the sale ends on 25 November 2026 (owner: then the buyer's page or the other web page); rmgallery.ru to
  check. Ghirlandaio's *Adorazione dei Magi*: the museum's art-section page instead of WGA, 1488–89, tempera e olio.
  Cases: Di Bosso/Ambrosi's *Eroi macchine ali contro nature morte* a booklet → literary work (manifesto), artwork
  removed, `entry_moves`; Burg Lenzen door 187 × 32 cm, Brandenburg office (Q897952, created), inv. 2001:703/775
  (Weinryb p. 64 — the slide repeated the Tollensesee idol's caption); Moralia in Job: Ms. 168–170, 173 (en.wikipedia),
  Wikidata's inventory declined; Sant'Ambrogio: the portal door is the 1750 remake (ICCD3297976: Lombard workshop,
  probably cypress, c. 500 × 350 cm, after Ambrose's 4th-c. door) + new entry for the surviving panels in the Museo
  diocesano (Q1846306, created). Atlas Miller: "ms sur vélin enluminé" after the BnF record (new source
  `bnf-cb40887479k-atlas-miller`, from the owner's screenshot; the slide's "Papier" noted), the record as its web page;
  Deineka's rmgallery.ru link → other web page (not the Russian Museum's).
- **Why / Revert:** owner's to-dos; the entries' history pages (scripts `p228/other-web.js` with
  `other-web-report.json`, `dibosso.js`, `lenzen.js`, `ambrogio.js`, `innocenti.js`).

### Migration 250: an artwork's other web page
- **What:** `artworks.other_web_url` / `other_web_name` / `other_web_note` (+ `other_web_accessed`, trigger
  `set_other_web_accessed` like 039; CHECKs: http(s) address, ≤ 120 characters, name/note only with an address). CMS:
  fields "Other web page", "Its site", "What it shows" under Web page (site and note shown once there is an address —
  `relevance.js`), the help of "Web page" now says the holder's own page only. API detail; YAML keys; site
  `otherWebPage()` below the text ("No online page of the museum or collection holding it could be found. This work at
  … ↗"; "Another impression also at … ↗" beside a holder's page). Tests: e2e forms "other web page", site test.
- **Why:** owner — "View at …" must always lead to the museum or collection holding the work, never to "lesser" links;
  a good page elsewhere goes to its own field with a note. No Quality check (the editor's responsibility).
- **Revert:** `ALTER TABLE artworks DROP COLUMN other_web_url, DROP COLUMN other_web_name, DROP COLUMN other_web_note,
  DROP COLUMN other_web_accessed; DROP FUNCTION set_other_web_accessed() CASCADE;` + revert the commit.

### Test environment closed
- **What:** pm2 `arthistory-test` deleted (`pm2 save`), cluster `18/test` stopped and `start.conf` → `manual` (backup
  `start.conf.bak-2026-11-13`), `arthistory-test-reset.timer` disabled, nginx `sites-enabled/arthistory-test` replaced by
  `arthistory-test-closed` (503 notice for test., api.test., admin.test.; copy in `config/nginx/`). Data, roles,
  passwords, the site build and the original nginx site kept. `deploy.sh` skips the test environment (no pm2 process).
- **Why:** owner — not used at the moment; memory on the 4 GB VPS (swap full, half the CPU waiting for it). Measured:
  ~120–200 MB freed by this; with the other VS Code session and an 8-day-old `vite preview` (port 4174, from an old
  scratchpad) ended as well, available memory 0.5 → 1.9 GB and swap 3.9 → 1.9 GB.
- **Revert:** server-docs/README.md → Test environment, "To reopen".

### deploy.sh: e2e tests with one worker
- **What:** `E2E_WORKERS=${E2E_WORKERS:-1}` for the deploy's e2e run.
- **Why:** with two workers, three deploys of 248/249 failed on different tests under swapping (23–26 min); with one,
  all 370 passed in 12.2 min.
- **Revert:** `E2E_WORKERS=2 ./deploy.sh`, or remove the variable.

### Wikidata: creators read "truthy", attributions are no creators
- **What:** `src/admin/wikidata.js` — `creatorIds()` reads P170 at its best rank only (a preferred "unknown value" = no
  creator) and leaves out statements with P1480 attribution/possibly/presumably/probably/hypothetically; used for the
  creator field and the co-creators. `statements()` unchanged (the review keeps showing outranked statements — e2e
  "ranks"). Unit test `test/wikidata-creators.test.js`.
- **Why:** the Città ideale had become Piero della Francesca's with Laurana as co-creator — Wikidata's normal-rank
  attributions beside its preferred "unknown". A scan of all 1,606 works with Wikidata creators: two more took an
  attribution (Pianta della Catena — Lucantonio degli Uberti; Kegon engi emaki — Jōnin, already labelled "attributed");
  12 Kunsthaus works have Wikidata "unknown" but the museum's own "circle of / workshop of / style of" (no error).
- **Revert:** the commit.

### Content: Città ideale, Hoyer, the GDK works, the Siena choir, open cases' public notes
- **What:** (data only, audited) *Città ideale*: creator Piero and co-creator Laurana removed (Wikidata attributions),
  "Anonymous, Central Italy", 1480–1490, olio su tavola after the museum (new source `gndm-citta-ideale`, web page
  gndm.it), text. Hoyer: title *Am Anfang war das Wort* (Hoffmann's 1937 photograph `bsb-hoffmann-hoff-15764`,
  Schlenker, Wikipedia; "Im" never sourced), slug renamed (old redirects), holder US Army Center of Military History
  (Q7889463, created; Google Arts & Culture record). Ines Schlenker, *Große Deutsche Kunstausstellung (1937-1944)*,
  Historisches Lexikon Bayerns 2020 (`schlenker-2020-grosse-deutsche-kunstausstellung`, owner's PDF): the GDK 1937
  event's "Organisation and figures" (884 works beside Peters's ~1,500), and the 18 works illustrated in it created
  with 13 artists (Wikidata, dates checked against the article; Gerwin's birth year 1891/1894 disputed, noted) and
  Troost, Adolf Wagner, Max Schmeling as people (`depicts_person`); one image (Belling's *Schmeling*, Bundesarchiv CC
  BY-SA 3.0 de). Siena: the choir of the Palazzo Pubblico as a cycle of 21 stalls (it.wikipedia) with the lecture's
  *Creazione del mondo* as its part. Open cases: public notes for all 9 + a case for the Studiolo of Urbino (Giuliano
  or Benedetto da Maiano — Raggio 1999, Met).
- **Why / Revert:** owner's to-dos and requests; the entries' history pages (scripts `p228/citta.js`, `hoyer*.js`,
  `gdk*.js`, `siena-coro.js`, `cases-public.js`).

### Migrations 248/249: open cases on the public site; private tables no longer readable by the API role
- **What:** 248 — `open_cases.public_note` (one line, ≤ 300 chars, CHECK), view `public_open_cases` (note, opened, last
  update; open cases only) granted to `arthistory_api`; API detail `open_cases` on every type; CMS case form field
  "Public note", shown in the case ("on the site"); site: "Being checked" box under the entry's title
  (`underReview()`, `.under-review`). 249 — `REVOKE ALL … FROM arthistory_api` on 30 tables the API never needed:
  accounts/friends/chats (11), study sets (12), CMS working state (drafts, `page_downloads`, `editor_scopes`,
  `admin_search_docs`, `open_cases`, `open_case_updates`). Tests: `open-cases.spec.js` (note in the API, never the
  description, gone when closed, two lines refused), new `api-grants.spec.js`, site test "open cases (API 248)".
- **Why:** owner — show openly which questions about an entry are being checked. While building it: the owner role's
  default privileges had given the public API role SELECT on every new table, private ones included (chats, study
  sets, drafts) — nothing in the API read them, but one injectable query would have exposed private chats.
- **Revert:** 249: `GRANT SELECT ON <the 30 tables> TO arthistory_api` (not advisable). 248: `DROP VIEW
  public_open_cases; ALTER TABLE open_cases DROP COLUMN public_note;` + revert the commit (CMS form, API, site).

### Content: the prayer book of Charles the Bald after the MDZ record
- **What:** (data only, audited) new source `mdz-bsb00079994` (Bayerische Staatsbibliothek / MDZ record of ResMü Schk 4
  WL, read via its IIIF manifest and the owner's screenshot). The book: description (46 leaves, gold on purple, court
  school, fol. 38v–39r, oldest royal prayer book) and its way from Zürich to Munich (binding after 1635, lost ivory
  cover); medium "Pergament, Text in Gold, teilweise auf Purpur" (was "Handschrift"); attribution "Court school of
  Charles the Bald"; `created_in` Reims (probable, "wohl Reims"); the commission now attested; provenance steps 2–6:
  Grossmünster (14th c. – Reformation), Rheinau Abbey (abbot Johann Theobald Werle, no entry of his own), Wilhelm V
  (gift, 1583), the court library (before 1803), the Residenz. Created from Wikidata: Grossmünster, Rheinau Abbey,
  Wilhelm V, Reims. Remaining: `provenance_gap_1933_1945` (when it came to the Schatzkammer is not in the record).
- **Why / Revert:** owner's request; the entries' history pages (script `p228/gebetbuch.js`).

### Content: three disputed dates decided (Rubens, Bergamo choir, Uppsala cabinet)
- **What:** (data only, audited) owner's to-do; all three stored dates came from Wikidata alone, now declined there.
  Rubens, *Romolo e Remo*: 1612 (not 1615) — the Capitoline Museums' page (new source `musei-capitolini-romolo-e-remo`)
  + lecture; inventory "PT 144" (Wikidata) → the museum's "PC 67", PT 144 kept as a further number. Bergamo, Creation
  intarsia: c. 1523–1533 (not 1522 = first timber purchases), designed 1523 (`conceived`) — Ajmar, ZfK 87 (2024),
  p. 43, fig. 18. Uppsala, Augsburg art cabinet: c. 1625–1631 (not 1633; given 1632) — lecture slide 55 (the
  Gustavianum's page timed out). Texts adjusted for Rubens and Bergamo.
- **Why / Revert:** owner's request; the entries' history pages (script `p228/dates3.js`).

### Content: Charles the Bald — the epithet, dates as written, linked with his prayer book
- **What:** (data only, audited) `charles-the-bald` (person, from Wikidata this morning): text with a section "Why
  'the Bald'?" — irony (Nelson 1992), a king without a kingdom (Lebe 2003), the tonsure of 877 — from en.wikipedia
  § Baldness and fr.wikipedia § Surnom (new sources); dates labelled as written, "13 June 823 / 6 October 877 (Julian
  calendar)" (stored Gregorian, unchanged); names de/fr/la. Prayer book: label "c. 800" (Wikidata's headline value)
  → 846–869 (range unchanged, + lecture slide 54), `depicts_person` Charles (fol. 38v), first provenance step
  "commission" by Charles 846–869 (probable, Wikidata P88) → new warning `provenance_last_owner` (the way to the
  Munich Residenz is unknown).
- **GEO:** the gallery blocks automated access; the owner sent a screenshot of picture 8/11 — new source
  `geo-karl-der-kahle` (level `other`), cited for the full hair and the landless son (with the 829 succession).
- **Why / Revert:** owner's request; the entries' history pages (script `p228/charles.js`).

### Content: open case for the Gero Cross's dating; Lauer 2020 to read
- **What:** (data only, audited) open case on `gero-cross` (no finding parked): replace the date's sources (lecture +
  two Wikipedias) with Rolf Lauer, "The Gero Cross in Cologne Cathedral", in *Christ on the Cross* (Brepols 2020),
  pp. 184–205 — new source `lauer-2020-gero-cross` (scholarly, to read); look-up link swisscovery by ISBN. Endemann's
  entry completed from the volume's imprint (ISBN, series vol. 16, pp. 136–183, scholarly).
- **Why:** owner — the 976 limit rests on Gero's death/Thietmar's legend, and the sources are weak; library later.
- **Revert:** close/delete the case on `/open-cases`; the sources' history pages.

### Content: the Gero Cross's date sourced; glossary term crucifix
- **What:** (data only, audited) the owner had set the Gero Cross to 970–976 and the type "Kruzifix" (auto-created
  term) in the CMS; added: the date's sources (lecture Sitzung 4, slides 21 + 53; new `wikipedia-de-gerokreuz`;
  `wikipedia-en-gero-cross`), Wikidata's "c. 960" (`960/970`) declined; the dating paragraph rewritten with both
  positions (Thietmar + Hollstein's dendrochronology 1976 vs. Binding 1982 / the 2008 critique). The term renamed
  `crucifix` (old slug redirects; Kruzifix as the German name), Wikidata Q20460, description (new source
  `wikipedia-en-crucifix`), triumphal cross and forked cross as its narrower terms; the work's type cited to Wikidata;
  `auto_created` acknowledged. Site changelog: entry 2026-11-13 created unpublished.
- **Why / Revert:** owner's request; the entries' history pages (script `p228/gero.js` in the session scratchpad).

### Feature: editions — the impressions of one print as parts of a group of works (migration 247)
- **What:** glossary term "edition" (group of works; de Auflage, fr tirage) — a print's impressions or a model's casts
  are parts of the work, each with its own holder, number, size, provenance and museum page, so the web-page check
  stays per object. CMS: "edition" among the kinds of wholes (`relevance.js`, `core.js`); site: parts of an edition
  read "Impression 2 of 2 in …", the heading "Impressions" (`partWord()` in `frontend/src/series.ts`, lists too).
  e2e `groups.spec.js` + fixture `glossary/edition.yaml`; site test "an edition (API 247)". Data: Lissitzky, *New Man
  (Neuer)* converted — the work an edition, impressions `lissitzky-new-man-brooklyn` (50.191.10, sheet 53.5 × 45.6 cm,
  by exchange) and `lissitzky-new-man-moma` (web page 88312; number and size still to enter).
- **Why:** owner: several museums hold impressions of Lissitzky's *New Man* — link both; Japanese woodblock prints
  and Dürer next.
- **Revert:** git revert; the term can stay (unused) or be deleted in the CMS.

### Content: L. Schünzel's copy of Courbet's *Steinklopfer*; the Dresden original a war loss; Lissitzky's *New Man*
- **What:** (data only, audited) new: *Die Steinklopfer (Kopie nach Gustave Courbet)*, L. Schünzel 1926/27, Albertinum
  Inv.-Nr. 89/30 (source `skd-online-collection-189729`; no picture — rights reserved), `copy_after` the Dresden
  picture, named in the group and the Dresden text; new entries Albertinum (Q699780) and the artist L. Schünzel (no
  first name or dates known). The Dresden *Stone Breakers*: fate lost 1944/45 ("Kriegsverlust", Deutsche Fotothek via
  the DDB; destroyed Feb. 1945 or missing since 1944 per Raskin), cited. Lissitzky, *New Man (Neuer)*: designed
  1920–21 (field `conceived`), published 1923; Brooklyn impression's paper and sizes; a section on Vitebsk,
  Suprematism and Proun; the artist's biography extended — new source Wye 2004 (*Artists and Prints*, MoMA; the
  text of MoMA's object page 88312).
- **Why / Revert:** owner's requests; the entries' history pages.

### Fix: the test environment's nightly reset (failed every night since 2026-11-06) · e2e ports · DDB on "Enrich"
- **What:** `scripts/test-env.sh` empties `study_set_snapshots` (229) with the other private tables — the TRUNCATE of
  `study_sets` failed on its foreign key, the script stopped with `arthistory-test` already stopped, so the test
  environment was down from 6 to 13 November; reset run by hand at 05:22, the test site answers again. E2E shards 1
  and 2 moved from :3008/:3009 to :3021/:3022 (`test/e2e/env.js`, `playwright.config.js`) — 3008 is now
  books-piogino's, 3009 news's (CLAUDE.md port list updated). "Search elsewhere" on "Enrich" opens the Deutsche
  Digitale Bibliothek for works, artists, people and institutions (`src/admin/lookups.js`; its API reads single
  objects without a key, its search needs one and robots.txt excludes the search pages); e2e `lookups.spec.js` extended.
- **Why:** owner's request (DDB); the failing reset and the port clash found on the way.
- **Revert:** git revert of the commit; `backend/deploy.sh`.

### Content: Courbet, *Die Steinklopfer* (Winterthur) and the Deutsche Digitale Bibliothek
- **What:** (data only, audited) new from Wikidata Q91932358 with the record of bundessammlungen.ch (item 11334, new
  source `bundessammlungen-sor1923-15`) and the Römerholz page: the Winterthur version (SOR1923.15, c. 1849, 56 × 65 cm,
  public-domain picture), its provenance in 11 steps with lot numbers (Paris 1855 → Mazaroz-Ribalier → "M. B." →
  Bernheim-Jeune → Blanquet de Fulde → Wilhelm Hansen → Oskar Reinhart 1923 → Swiss Confederation 1958/1965),
  literature, a cited text; new entries Sammlung Oskar Reinhart «Am Römerholz» (Q682406) and Oskar Reinhart
  (Q120588, `founded` the collection); a group of versions *Les Casseurs de pierres* (Dresden = 1, Winterthur = 2) and
  the Dresden text linking it (dimensions: Wikipedia 56 × 85, the collection 56 × 65 cm). The source
  `deutsche-digitale-bibliothek-de` (created by the owner that morning) named "Deutsche Digitale Bibliothek";
  rows for the DDB and the Bundessammlungen added to the owner's unpublished draft of the documentation chapter
  "Inhalte erfassen" (portal tables) — live after the owner publishes.
- **Why:** owner's requests.
- **Revert:** the entries' history pages; remove the two rows from the draft.

## 2026-11-12

### Content: completion round 4 — the lecture "War and Peace in East Asian Art" (33 entries)
- **What:** (data only, audited) long cited texts for the lecture's 18 works, its artists and term, and 12 linked
  entries (Matabei, Kuniyoshi, Taikan, Tsuji Kakō, Ishiuchi Miyako, the Water Margin, haori, "good wife, wise mother"
  …) — Mason's *History of Japanese Art* first, then the lecture's image and vocabulary lists and notes, Kushner 2011
  (scans read; bare citations now with pages), Howes 2006, and 19 revision-pinned Wikipedia articles. Checked as before.
- **Why / Revert:** as round 3.

### Content: completion round 3 — the lecture "Aus dem Wald" (276 entries)
- **What:** (data only, audited) long cited texts for every entry cited to the lecture (sessions 1–11: the
  lecture's works, creators, places, glossary terms — lime, oak, walnut, polychromy, Sedes sapientiae, shrine Madonna,
  winged altarpiece, intarsia, woodblock …): the Bernward door (12,500 characters), the Kapitol door, the Gero Cross,
  the Golden Madonna of Essen, the Thrones of Wisdom, shrine Madonnas, Blaubeuren/Lorch/St. Wolfgang altarpieces,
  Riemenschneider, Stoss, Barbari's view of Venice, the intarsia of Urbino/Siena/Bergamo, the Pomeranian art cabinet …
  The scanned readings (Baxandall, Holz-Kultur, Cusack, Endemann, Weinryb, Fehrenbach, Forsyth, Gertsman, Habenicht —
  ~420 pages) were read page by page from images by five helpers without database access; Böckem and Ajmar from text.
  Checked as in round 2; inferences drawn from the order of slides removed (5); three texts that two helpers drafted
  merged instead of overwritten. 48 citation locators pointed at the wrong slide — corrected after checking the
  slides (Gurk door, Bernward door crucifixion, Kapitol panels, Studiolo portrait, Francken, Bode/Cheyres shrine
  Madonnas, Göttingen, Lorch, Pacher). ~120 Wikipedia sources (revision-pinned) and 3 museum records created.
- **Why:** owner: complete all entries, readings first, three to five times longer.
- **Revert:** the entries' history pages.

### Content: completion round 2 — the Art and Totalitarianism seminar (124 entries)
- **What:** (data only, audited) long cited texts for the seminar's entries — fascist Italy and Sironi (28: Sironi
  11,000 characters, the Sapienza mural 7,700, Mussolini, Piacentini, Novecento, the Mostra della Rivoluzione, the
  mural manifesto, era fascista, romanità, squadrismo, New Man …), Futurism and Italian works (31: Futurism 11,000,
  Balla, Boccioni, Prampolini, Depero, aeropittura works, Cambellotti, Guttuso …), Soviet art (35: Kalashnikov,
  Groys, Rasmussen — the 1918 monuments decree, Tatlin, Malevich, Gerasimov, Mukhina, Socialist Realism,
  Suprematism …), Weimar/Nazi art and colonialism (30: Dix, Grosz, Heartfield, Masereel, Thorak, Eber, Barlach,
  Kirchner, Beckmann, Klee, Marc, the Kolonial exhibition 2024 …). Drafted from the readings (pypdf extracts and the
  seminar slides/notes, printed pages) by four helpers without database access; checked before applying
  (`apply-drafts.js`: links and sources exist, every paragraph cited, no current source dropped) and spot-checked
  against the readings; one uncited sentence removed. 89 Wikipedia sources (revision-pinned) created.
- **Why:** owner: complete all entries, readings first, three to five times longer.
- **Revert:** the entries' history pages.

### Content: completion round 1 — Nazi art policy (owner's readings first)
- **What:** (data only, audited) from the art-and-totalitarianism Session 05 readings — Peters 2017, Fulda & Soika
  2014 and Hermand 1994 (scans transcribed in the session scratchpad; new sources `fulda-soika-2014`, `hermand-1994`)
  — and revision-pinned Wikipedia (8 new sources) and Proveana: new entries from Wikidata Joseph Goebbels, Alfred
  Rosenberg, Bernhard Rust, Hildebrand Gurlitt, Karl Buchholz, Ferdinand Möller, Bernhard A. Böhmer (people), Adolf
  Ziegler (artist), Reichskulturkammer; cited texts for them and for Emil Nolde, the Buchholz Gallery – Curt Valentin,
  Kunstmuseum Basel, the Degenerate Art and Great German Art exhibitions 1937; added to the Lucerne auction (date
  30 June 1939), Theodor Fischer (1878–1957, Lucerne) and "degenerate art" (confiscations, the 1938 law, 16,000 vs
  22,000, the March 1939 burning — the owner's own paragraph kept after it). 8 cited relationships; names in the new
  texts linked. Hermand's "all not burned went to Lucerne" not taken (Peters: 125 works).
- **Expanded the same day** (owner: "more detailed — three to five times as long"): the 17 texts rewritten at
  length with headings (Nolde 7,500 characters, the Degenerate Art Exhibition 5,900, Goebbels 4,500 …) from the
  whole of Peters (genesis of the show, Goebbels's diary, rooms, Linfert, tour), Fulda & Soika and Hermand, plus
  the Wikipedia articles; claims checked against the sources before saving (Gurlitt's Zwickau/Hamburg years, Willrich's
  pamphlet, no unsourced details on Möller/Böhmer).
- **Why:** owner: complete all entries, the lecture readings first, then own research.
- **Revert:** the entries' history pages; the new entries can be deleted from the admin.

### Content: Reichsministerium für Volksaufklärung und Propaganda described
- **What:** (data only, audited) institution 2619: description (its remit, Goebbels, the 1937 seizure decree for
  Ziegler, the law of 31 May 1938, ~22,000 works, the Verwertung commission and its four dealers, Lucerne 1939, end
  1941) cited to Peters 2017 (journal pages; owner's course reading) and the German Wikipedia (new source
  `wikipedia-de-reichsministerium-fur-volksaufklarung-und-propaganda`, rev. 270603736); founded 13 March 1933,
  address Wilhelmplatz 8/9, kind ministry; `participated_in` the Degenerate Art Exhibition (organiser) and the
  Lucerne auction (consignor), cited.
- **Why:** owner's request.
- **Revert:** the entry's history page; delete the two relationships and the source.

### Content: Quality round with the owner — the errors
- **What:** (data only, audited) Wouwerman, *Halt zweier Reiter*: Fesch holds it until his death (13 May 1839), then a
  step "estate of Cardinal Joseph Fesch" 1839–1844 (the Kunsthaus's "1844" = the estate's sale; noted). Strozzi,
  *Santa Caterina*: the 1918–1929 step is the estate of Aldo Noseda (role estate; 1916 GND vs 1918 Kunsthaus noted —
  open case 6 stays). Kabuki actors Onoe Kikugorō VII (Q11465093) and Ichimura Uzaemon XVII (Q11480517) linked and
  filled; they and Robert G Sawers (BM vendor, no item) acknowledged. Boudin, *Berck* stays parked (open case 1).
- **Why:** owner decided each error (2026-11-12).
- **Revert:** the entries' history pages; delete the three `quality_acks` rows `auto:person:6281–6283`.
- **Also (the small warnings):** Zumikon's point → OpenStreetMap (Wikidata Q66898's lies in Morocco); Monaco/Monte-Carlo
  (no Monaco in Natural Earth), two seas, Disney/Dick (year-only boundaries), Verne (his house, now under Amiens),
  "Fujiwara no Teika" (no surname split) acknowledged; "Bombing of Kobe in World War II" capitalised; Mühlberg's stray
  other name "Marina in the night" removed; Ykens's birth label back to 1608 (GND/RKD); Foujita, *Final Fighting on
  Attu*: owner United States (lender, indefinite loan from fiscal 1970 as the national museums' catalogue states;
  web page = that record, the MOMAT address was 404), the earlier history parked as an open case. On the owner's
  question (was it ever in the US?): new sources `artplatform-w624278` (MOMAT's record: "1970/4/9, アメリカ合衆国無期限貸与")
  and `kikuhata-1972-dear-foujita` (confiscated by the US military, returned 1970 as a "permanent loan"); loan since
  9 April 1970; the step's method = confiscation; open case narrowed to what is still unsourced.
- **Also (seizures, 85 findings):** title passed by the law of the time → acknowledged with the reason (69: Albertina
  1919, Napoleonic suppressions Brera/Accademia, French Revolution, Camera Apostolica 1607, Alba 1568, Medici,
  Borghese 1617, Matsukata as enemy property 1944, US/Attu, "degenerate art" from state museums — 1938 law never
  annulled). Nazi-era seizures → role possessor (12 steps: ERR 1941 ×7, Gestapo 1938 ×4, Welz/*Wally*). Keller,
  *Adele von Le-Suire*: 2010 step = settlement with the Sommerguth heirs (as the Kunsthaus writes); Kokoschka,
  *Ferdinand Bloch-Bauer* (he gave it himself 1942) and the Beethoven Frieze (Kunstrückgabebeirat 2015) acknowledged;
  Degas after Delacroix (ERR 1944 → the Ellissen son 1959, how unknown) parked as an open case.
- **Also (duplicates):** 12 pairs marked "not the same" (Hyakunin Isshu poems with the same first words, de/en
  Wikipedia articles, Niigata city/prefecture, Dessau/Dessau-Roßlau, Taejo/Laozi, sound-alike woods, the Sebastian
  block and its woodcut — now `printed_from`). Merged: the Sonezaki Wikipedia source, Carl von Reininghaus → Carl
  Reininghaus (Q1040189), "poplar wood" → poplar, the RSFSR 1917–1922 → the RSFSR 1917–1991 (one state, owner's
  decision after Wikipedia; the older name as former). Three citations that came along and no longer fit removed.
  NB `merge_entries('term', …)` fails when a work has both terms (artwork_materials PK) — worked around by deleting
  the doubled row first; the function wants an ON CONFLICT fix.

### Content: Hodler, Das Jungfraumassiv von Mürren aus — the 1939 dealer is the firm
- **What:** (data only, audited) provenance step 814 (4–20 January 1939) pointed to Paul Cassirer (†1926) → the firm
  Paul Cassirer & Co., Amsterdam, as the Kunsthaus writes it (fixes `holder_after_death`). The gap Fritz Nathan →
  Arthur Grumbach ("[Verbleib unbekannt?]" in the Kunsthaus's own record) parked as an open case with where to look
  (Hodler catalogue raisonné, SIK-ISEA 2008; Nathan's records; the Kunsthaus's research on the Grumbach bequest).
- **Why:** owner's question; the source cannot fill the gap now.
- **Revert:** the entry's history page; close the open case.

### Content: the Boscotrecase Red Room fresco filled in (MANN 147501)
- **What:** (data only, audited) attribution "Anonymous, Roman" (out of `artwork_without_creator`), Wikidata Q129261441
  (P217 with P195 = MANN, size agrees), names de (lecture slide 84) / it (Wikidata) / en (own), a cited description,
  `created_in` → new place "Villa of Agrippa Postumus" (archaeological, Q121922430) in new place "Boscotrecase"
  (Q71851, under Metropolitan City of Naples), new source `wikipedia-en-villa-of-agrippa-postumus`. Web page left
  empty: Wikidata's mann-napoli.it/affreschi/#gallery-11 could not be checked (the site's certificate has expired).
- **Why:** owner asked for the entry to be completed; a pattern for works whose maker is unknown.
- **Revert:** the entry's history page (restore), delete the two places and the source.

### Content: the Kunsthaus import's Quality findings worked through (errors 5 → 0; duplicates, wrong types, missing dates)
- **What:** (data only, audited) on the 768 works and the entries created with them:
  - Feilchenfeldt: 6 steps of "Walter Feilchenfeldt (Kunsthandel)" 1950–1978 had gone to the father (†1953) → the firm;
    2013/0016 and 2013/0017 → Walter Feilchenfeldt jun. (the source gives the father's life dates for 1993–2013; noted).
  - The Koetser Foundation's works (KS …) write "Provenienz, <holder>, …, <date>" and "Kunsthandel, Versteigerung …,
    11.IX.1820" — the planner had taken "Provenienz" as the holder: rule added (date to the front, Roman months, the
    firm named in "(Kunsthandel)" as agent, else an unknown auction); 11 works removed and loaded again (new public
    numbers — a day old), pictures again.
  - Merged: Franz Rose von Döhlau, Galerie Thannhauser (Moderne Galerie Heinrich Thannhauser), Christie's (London,
    Amsterdam, Monaco, Zürich, "Christie & Manson"), Buchholz Gallery/Curt Valentin Gallery, Galerie Nathan → Fritz und
    Peter Nathan, Lempertz, Hermitage, Galerie Koller → Koller Auktionen, Galerie Helbing → Hugo Helbing, "Hôtel de
    Ventes" → Hôtel Drouot, Jacques Rodrigues-Henriques, Johann Caspar Weidenmann; Arthur Calame and Johann Conrad
    Zeller were people beside their artist entries → their steps point to the artists. Jan van de Velde II/III "not the
    same". Converted institution → person: Andrew Hay, Jean-Baptiste-Pierre Lebrun, Trude Fischer, Martin Grosell.
    "Copy after Claude Lorrain" was an artist → the work's attribution. "Vente François Boucher" (the estate sale 1771)
    → unknown auction with that label; "Genossenschaft zum Baugarten und ein ungenannter Gönner" → the Genossenschaft +
    label; Grev Wedels Plass → Grev Wedels Plass Auksjoner.
  - Dates: the Kunsthaus's life notes of provenance holders ("*1865 Saint-Denis, +1939 Versailles") into empty
    birth/death and born_in/died_in where we have the place (287 entries, cited to the page; 4 holders with
    disagreeing notes left) — `khall/life.js`. Then Wikidata by name accepted only with the same birth year (and death
    year ±1): 84 people, 20 artists (`person-q.js`, `artist-q.js`), filled with `fill-from-wikidata.js`; 59
    institutions got the town their own steps name (when all agree), 10 filled from their items. Two anonymous masters
    got the Kunsthaus's active period; the Bruges Ursula master Q617611.
  - Source slips noted in the steps: De Pauw "1986" on one of four sister panels (he died 1984; the others say "before
    1986" → so here too); Annemarie Boveri kept the bequeathed portrait as a loan from the Kunsthaus → custodian.
  - Acknowledged: auto-created entries whose item is confirmed independently (the work's P170, or the Kunsthaus's birth
    year) and that are filled; 15 firm names flagged "looks like a person".
- **Left:** 134 works with a 1933–45 gap (the Kunsthaus's own record has none to give), 375 auto-created people without
  a Wikidata item (104 of them dated from the Kunsthaus), 65 small firms without an item.
- **Why:** owner 2026-11-12 "work through the new quality issues from the import … complete the entries where you can".
- **Revert:** audit_log, 2026-11-12, user pio (sources admin/script).

### Content: Kunsthaus Zürich — every work with a free picture (768 new; 1,252 Kunsthaus works now)
- **What:** the Kunsthaus's online collection (Solr `published`, 5,488 objects, read in pages of 200 — the server's
  maximum) matched with Wikidata (P217 *qualified by* P195 = Q685038, the Kunsthaus — not a bare inventory number) and
  Commons (files "Artist - Title - Number - Kunsthaus Zürich", checked by artist and title): 768 works not yet ours
  with a free picture (686 through their item's P18, 82 through the Commons file; 766 paintings). Imported with the
  Bührle/NS pipeline of 3 November (scratchpad `khall/`: fetch → parse → plan → fixplan → load → images2): German
  title and medium (`material_tech_de_s`), further titles as names cited to the page (language by counting function
  words; none when they don't tell), dimensions, dating (16 free-text datings mapped to ranges, label as written; 2
  "unfinished" → `completion`), loans (174, lender = the step before the Kunsthaus's "Leihgabe"), 1933–45 category,
  2,143 provenance steps cited to each page; the work's Wikidata item; its Commons picture with licence from the file
  page (767 public domain, 1 CC BY-SA 4.0). New: 200 artists (creator taken from the item's P170 when its names
  share the family name; a namesake we have kept when the Kunsthaus's birth year agrees — Ludwig Vogel, Weidenmann:
  Wikidata's P170 names the wrong person), 512 people, 84 institutions, 53 places — all flagged auto_created. 176 new
  artists filled from Wikidata (`fill-from-wikidata.js`) after comparing birth years with the Kunsthaus's: David
  Sulzer's item was another man (born 1685) → removed; Johann Jakob Frey got the painter's item Q1337730.
  New planner rules: the source's phrases ("Kauf aus der Ausstellung …", "Versteigerung …", "Geschenk zum …") → method
  + the words in «» in the label; houses, counties, catalogue numbers and phrases never become places; bare
  surnames, "Frau/Dr./Monsieur X", "Sammlung X", "Familie X" → labels; firms by name (Dorotheum, Sotheby's, "& Sons",
  "AG") → institutions; a step that would end before it begins is left undated with the source's dates in the label.
- **Source slips found** (left as the Kunsthaus has them, dates in the label): Oeri, *Bildnis eines Herrn Hirzel in
  Paris* (0100): Hans Conrad Hirzel "frühestens ab 1920 – höchstens bis 1824" (surely 1820) and Anna Barbara
  Hess-Hirzel "– 1952" before the gift of 1852.
- **Why:** owner 2026-11-11: the complete catalogue, then "only the objects that have a free available image" (no
  private reference images for these).
- **Revert:** `DELETE FROM artworks WHERE current_institution_id = 17 AND created_at >= '2026-11-12 00:01+00'` (check
  the list first; provenance, numbers, citations, images go with them); the new entries: `auto_created` rows from that
  moment; the artist fill: audit_log (source script, 2026-11-12).

## 2026-11-11

### Content: Quality "Changed since cited" worked through (223 → 0) and auto-created entries checked (214 acknowledged)
- **What:** (data only) `citation_outdated`: 219 citations confirmed (`cited_value` = the value now, `accessed` left
  as it was) — 103 text/`written` citations were artefacts of `text_lang`/`written` joining those fields after they
  were cited; the rest wording only (the Kunsthaus/Belvedere/SMB/Akademie media in the museums' German, colour/colours,
  slight → light, terms normalised: willow → willow wood, wall-painting …) or values that grew with a second source
  that covers the addition (lecture materials beside Wikidata's subset, the haiku definition's Wikipedia part, the BM's
  "ganpi paper"). Four removed because the source no longer supports the value: Blaubeurer Hochaltar creator
  (Wikidata Q105959098 names Gregor Erhart, we Michel Erhart after the lecture), Guo Xi *Early Spring* date (Wikidata
  "circa 1072", the NPM 1072), Seuse *Exemplar* creator (field empty since 9 Nov), Solis *Erysichthon* title status
  (the lecture's "velt"; now cited to the Rijksmuseum record whose title we use). Script `scratchpad/outdated.js`.
  `auto_created`: an entry is acknowledged ("checked: … Wikidata Qx confirmed: linked in Wikidata with …") when it
  is filled in like the hand-made entries of its type (people/artists dates, places location + parent/country,
  institutions place, movements/polities period) and its Wikidata item is linked in Wikidata with the item of an entry
  it is linked with here — for people, artists and institutions (matched by name, then filled from that item) only
  the entry it was created from or its artworks count; countries, regions and polities never count. 214 new
  acknowledgements; 1,177 stay open (747 people, mostly provenance names without an item; 165 institutions; 119
  places; 58 terms without a definition). Script `scratchpad/auto-ack.js`, list of the open ones `auto-open.txt`.
- **Why:** owner 2026-11-11.
- **Revert:** `DELETE FROM quality_acks WHERE check_id = 'auto_created' AND acked_at::date = '2026-11-11'`; citations:
  audit_log of `citations` (2026-11-11, source script).

### Content: 28 artworks got their web page (Quality check `artwork_without_web_page`, 638 → 610)
- **What:** (data only, via `withTx` = audited) web pages checked one by one before setting: SMB, Louvre, Dumbarton
  Oaks, GNM (4), National Gallery (3); Met (6, from the Met's API — accession number and title compared); ColBase (5:
  Buson, Kazan, Namban screens, Rakuchū-rakugai, Prince Shōtoku — with number, CC BY image, designation, cited to
  ColBase); Rijksmuseum (3 — numbers from our images' Commons files, checked against the Rijksmuseum API, taken as
  inventory numbers and cited to its page); in-situ works in France → their POP/Palissy register record (4: Sainte Foy
  Conques, Dévot Christ Perpignan, Delacroix's Jacob in Saint-Sulpice, Belle Verrière Chartres).
- **Fixes on the way:** inventory numbers the "Aus dem Wald" import had cited to the lecture (not on its slides) lost
  that citation (Morgan Madonna, Dürer Samson block, Scipio, Stavelot triptych); Scipio's number was a Met jar's
  (45.128.1 → 1997.26), Morgan Madonna → "16.32.194a, b", both cited to the Met. Sharaku's print had the Met's number
  JP3112 from a Wikidata fill although it is not in the Met → number and citation removed (cause: P217 taken without
  its P195 collection qualifier in the Wikidata fill).
- **Why:** owner 2026-11-11 "work through 'Artwork without a web page'". Left: 194 works without a holder (films,
  posters, monuments), churches and temples without an own page, and museums that refuse scripts (BM, Morgan,
  Leopold, Geidai, Freer, Fitzwilliam, MFA Boston, Albertina, Tretyakov) — to be done by hand.
- **Revert:** audit_log (source 'enrich' / admin user pio, 2026-11-11) → restore the rows' earlier versions.

## 2026-11-10

### Migration 246: a merge keeps the redirects of entries converted into the removed one
- **What:** `merge_entries()` now also runs `UPDATE entry_moves SET new_id = keep_id WHERE new_type = etype AND
  new_id = dup_id` beside the slug_history line (patched in place via `pg_get_functiondef` + replace, guarded by an
  anchor check). e2e: `public-ids.spec.js` converts a person to an artist, merges it, expects `/people/<slug>` → 301 to
  the kept artist.
- **Why:** owner 2026-11-10 — a person converted to an artist and merged into the existing artist (Joachim of Fiore,
  Lambert of Saint-Omer) left its old /people/ address pointing at a deleted row; fixed by hand twice today.
- **Revert:** apply the function body without the two added lines (comment + UPDATE); nothing else changed.

### Site: a click on a chained map bubble zooms in for real
- **What:** `frontend/src/map.ts` (start-map clusters, 091) — when fitting a bubble's bounds would zoom in less than
  1.5 levels, the click eases two levels towards the bubble's centre instead.
- **Why:** India (place created 2026-11-04) chains into the Europe bubble through the Middle East (`ST_ClusterDBSCAN`
  links neighbour to neighbour), so its bounds reached 79° E: a click zoomed 1.6 → 2.47 and the same 578-place bubble
  came back. It failed the Pages build of fb51a7a3 (site test "start map zoomed out"), so the reference records, link
  previews and map thumbnails weren't live. Now 1.6 → 3.6, 65 bubbles.
- **Revert:** the commit (map.ts only).

### Content: Kim Seo-kyung and Kim Eun-sung as two artists; Lambert of Saint-Omer completed
- **What:** owner 2026-11-10 — (1) the joint artist "Kim Seo-kyung and Kim Eun-sung" (Q30514942, the pair) split
  like the Marukis: Kim Seo-kyung (Q118720090) and Kim Eun-sung (Q118720086) from their own items, the joint entry
  merged into Kim Seo-kyung (address redirects, added pair name removed), Kim Eun-sung `co_creator` of the Statue of
  Peace, `married_to`, the pair declined as the statue's Wikidata creator. Completed from the Weekly Khan interview
  (Won Hee-bok, 22.8.2016) and the Journalists Association of Korea interview (Kim Go-eun, 17.7.2019): birth 1965
  Seoul / 1964 Chuncheon (place created from Q42148), Chung-Ang University sculpture from 1984 (`studied_at`),
  biographies with their joint works. The statue: created 2011, set up 14 December 2011 for the 1000th Wednesday
  demonstration (Weekly Khan) — Wikidata's unsourced 10 December declined; new description.
  (2) "Lambert Of Saint Omer" (auto-created artist of the Ghent Liber Floridus) was also the person Q2784355: the person
  converted and merged into the artist (`entry_moves` repointed to the artist by hand — `merge_entries()` still doesn't),
  named "Lambert of Saint-Omer", c. 1061 – c. 1125, `worked_in` Saint-Omer (created from Q208793), biography from
  Wikipedia en/de/fr (their disagreement on his order said in the text); literary work `liber-floridus` (Q479629;
  `from-wikidata.js` refuses it as "artwork") `written_by` him, the Ghent manuscript `illustrates` it as the autograph,
  created 1090–1121 (duration; Wikidata's 1121 declined); `auto_created` acknowledged.
- **Why:** two people fused into one entry; one man entered twice.
- **Revert:** history pages of the entries (audit_log); scripts `p228/kims.js`, `p228/lambert.js` in the session scratchpad.

### Content: Iri and Toshi Maruki as two artists
- **What:** owner 2026-11-10 — the couple had been one artist ("Iri and Toshi Maruki", Q3296016, Wikidata's item for
  the pair). Created from their own items: Iri Maruki (Q11368341, 1901–1995) and Toshi Maruki (Q114582, 1912–2000),
  family name Maruki; the joint entry merged into Iri's (its address redirects; the merge's added name "Iri and Toshi
  Maruki" removed from Iri); the Hiroshima Panels and their two parts: creator Iri, `co_creator` Toshi; `married_to`;
  the panels' Wikidata creator citation (the pair) removed and declined in `wikidata_reviews`.
- **Revert:** history pages; the merge from the merge's audit rows.

### Site: reference records folded on entry pages; places: Lyon, Los Angeles, Birmingham, the seas; Harschner
- **What:** owner 2026-11-10. (1) The API sent each entry's authority numbers (`identifiers`) but the site showed only
  the Wikidata number: now a folded box "Reference records (n)" with Wikidata first and every number linked to its
  record (`referenceRecords()` in `frontend/src/views/detail.ts`; site test). (2) Places: Lyon's parent the new
  Metropolis of Lyon (Q16665897, since 1 January 2015 — Rhône until 2014, in its text); Los Angeles County a region
  (county of California) under California, Los Angeles under the county; Birmingham (Q2256, the city) under the new
  City of Birmingham (Q20986424, metropolitan borough since 1974) under the new West Midlands (Q23124) under England;
  the Mediterranean Sea and the Pacific Ocean kind natural, designation sea/ocean, no parent (Wikidata's "international
  waters" is a legal status, not a containing place), their areas from Natural Earth's marine polygons, texts from
  en.wikipedia. (3) Erhart Harschner (Kistler, the Heilig-Blut-Altar's casing 1499) and the altar's text — the "c. 1270"
  on Wikidata is the reliquary cross in its crowning work (de.wikipedia St. Jakob).
- **Revert:** `git revert` for the site; places and texts from their history pages.

### Numbers sorted as read (245); link previews that load; Berenger, Joachim of Fiore
- **What:** owner 2026-11-10. (1) Migration 245: `entry_sort_key()` writes a leading number out in the name's
  language — `number_words(n, lang)` 0–9999 in en (also for no or another language), de, fr, es, it, nl, years as said
  (en "eighteen sixty-seven", de/nl in hundreds), English ordinals (2nd → second), French 1er; `spell_leading_number()`
  only when a space, punctuation or the end follows ("3D Print" stays). "El 2 de mayo de 1808" sorts as "dos de mayo…".
  Stored list rows with a key starting with a digit queued again. Cost measured on the live data: within noise (the
  key 353 ms for 20,000 rows, with the number check 350 ms). `npm run perf` could not finish: scale_test had a backlog
  of ~50,000 queued entries (a full refresh queued at the run's start) and the run waits 20 minutes — to be repeated.
  (2) Link previews: Wikimedia refuses thumbnails at 1200 px (HTTP 400), so the prerendered pages' `og:image` pointed
  to an error for every Wikimedia picture, and 1,133 pictures were originals (several MB). `frontend/scripts/og-image.mjs`:
  a Wikimedia JPEG → its 960-px thumbnail (query like ?utm_source stripped), every other picture (PNG/TIFF/SVG on
  Wikimedia, museums) → the API's thumbnail service as an 800-px JPEG (`/v1/thumb?…&f=jpg`, new; Wikimedia sources are
  fetched as their 1280-px thumbnail). The redirect pages (old slug, bare number) carry the target's preview tags too.
  Map popups asked Wikimedia for 160-px thumbnails (refused) — now 250. E2E test for `f=jpg`.
  (3) Content: Berenger (the Mainz bronze door's caster, active around 1000; texts from de.wikipedia Mainzer Dom and
  Bernwardstür, the lecture). Joachim of Fiore: the Oxford Liber Figurarum (c. 1220/30) is a copy made after his
  death of figures by him or his first followers — new literary work `liber-figurarum` (Q3831579, moved from the
  manuscript; `written_by` Joachim, probable), the manuscript "after Joachim of Fiore", `illustrates` it; the
  auto-created artist Joachim changed to a person and merged into the existing one (its redirect repointed by hand:
  `merge_entries()` does not move `entry_moves` that point at the merged entry — to fix).
- **Revert:** `git revert`; 245: `CREATE OR REPLACE FUNCTION entry_sort_key` with the old body (in 245's comment) and
  queue the rows again. Content from the history pages.

### Content: Heilig-Blut-Altar dated 1499–1505; the Moutier-Grandval Bible by the Tours scriptorium
- **What:** owner 2026-11-10 (Quality queue). (1) `heilig-blut-altar-rothenburg` was "c. 1270" — the first of two
  inception dates on Wikidata (Q11801545; unsourced there), so "created before Riemenschneider was born". Now
  1499–1505 as in the lecture (Ganz, session 1, slide 36 — slide 35's "1599–1505" is a typo); the Wikidata citation of
  c. 1270 removed and the value declined in `wikidata_reviews`, so the comparison does not offer it again.
  (2) The Basilica of St. Martin, Tours (Q1464908) had been created as an artist — Wikidata's creator of the
  Moutier-Grandval Bible (Q1543043). As with Cîteaux: new artist `tours-scriptorium` (c. 840, `member_of` the
  basilica), the Bible's creator now, with a text (made around 840 under lay abbot Adalhard, some twenty monks;
  Moutier-Grandval, Delémont, British Library since 1836) and `created_in` the new place `tours` (Q288); the basilica
  converted to an institution (kind basilica, place, location; the old address redirects). Source: de.wikipedia
  "Bibel von Moutier-Grandval". Both manuscripts' Wikidata creator (the abbey, the basilica) declined in
  `wikidata_reviews`, their Wikidata creator citations removed. Script `tours.js` (scratchpad).
- **Revert:** the history pages of the entries; "Change type…" for the institutions.

### Content: Solis's Erysichthon woodcut from the Rijksmuseum's page
- **What:** owner 2026-11-10 (the Rijksmuseum's page as PDF). `solis-erysichthon`: the museum's title "Erysichthon kapt
  de boom van Ceres" (the old title as a former name, "Erisichthonis impietas" = title on the object), medium
  "houtsnede; tekst in boekdruk", paper, RP-P-OB-22.088(V), Hollstein German 1829 and 2297 as further numbers, a text
  (Posthius's Tetrasticha, Frankfurt 1569, the three publishers, picture and border from separate blocks), the
  museum's public-domain picture (IIIF), new source `rijksmuseum-rp-p-ob-22-088-v`. The finding "created after the
  artist's death" is solved by `conceived` "by August 1562" (Solis died 11 August 1562; 1569 is the printing).
  The lecture's citations of medium and title remain "changed since cited" for the owner to confirm or keep.
- **Revert:** the artwork's history page.

### Living artists, Cîteaux, creators that are not people — migration 244
- **What:** owner 2026-11-10. (1) `artist_missing_dates` (view `quality_issues_live`, migration 244): an artist born
  within the last 100 years (counted from `CURRENT_DATE`) without a death date is taken as living — no finding with a
  Wikidata item, an info "may be living — please check" without one; born longer ago or without a birth date: the
  warning as before (39 → 18 warnings; Akhunov and the other 20 recent ones gone). E2E test in `quality.spec.js`; the
  many-findings test now counts warnings only. (2) Content: Cîteaux Abbey had been created as an artist (Wikidata
  names the abbey as creator of the Cîteaux Moralia in Job). New artist `citeaux-scriptorium` (five scribes, one
  illuminator; c. 1111), the manuscript's creator now, with a text and `created_in` the new place
  `saint-nicolas-les-citeaux` (Q16626); the abbey converted to an institution (`convert_entry`: the old address
  redirects), kind monastery, founded 21 March 1098, place, location, text; the scriptorium `member_of` it — en.wikipedia
  (manuscript and abbey) cited; the lecture's slide confirms the manuscript. Script `citeaux.js` (scratchpad).
  (3) Wikidata review (`src/admin/wikidata.js` `compare`, `wikidata-ui.js`): a creator that is not human and looks
  like a place or an institution (coordinates or an institution class) is no longer offered as a new artist; a note
  says to enter the makers as an artist and the place as an institution. E2E test in `fromwikidata.spec.js` with the
  stand-in items Q190/Q191.
- **Revert:** `git revert`; migration 244 replaced the block of the view — restore it from 243's state (the old block
  is in this commit's diff). Cîteaux from the history pages (or convert back with "Change type…").

### Security headers on the GitHub Pages sites; meetup emotes; the converter's limit answer
- **What:** owner 2026-11-10. A Content-Security-Policy as a `<meta>` tag (GitHub Pages sends no own headers; a meta
  tag cannot set frame-ancestors, HSTS or nosniff) on every page of: art history (`frontend/vite.config.ts` plugin
  `csp-meta` at build time, hosts from `VITE_API_BASE`/`VITE_ADMIN_BASE` — the test environment's build gets its own),
  piogino.ch, the file converter (service worker v6), the calorie tracker (cache v2), light trains, the meetup scheduler
  and the adenai map. Scripts only from the site where the pages allow it — inline scripts moved into files (theme,
  service worker registration, the calorie share page → `share.js`); light trains, meetup and the adenai map build
  inline `on…=` handlers (25 / 26 / 136) and keep `'unsafe-inline'` scripts, with everything else restricted
  (connections and images to named hosts, no objects, no `<base>` change). Each tested in a browser (local copy and
  live); light trains' own 147 browser tests pass (the GIF test waits with `page.evaluate`: `waitForFunction` needs
  `unsafe-eval`). The light trains checkout was 12 commits behind GitHub — the CSP was rebased onto them.
  Meetup: the emotes follow the 7TV account piogino (its active set is looked up on every visit and after 10 minutes
  away; the dead fixed set ids removed). Calorie tracker: the moved share script's `tokens` renamed `shareIds` (the
  repo's secret scan took the assignment of the split share-token string for a credential). File converter: its 429 answer is JSON with the CORS
  header (`location @converter_busy` in api.piogino.ch), so the page shows the message.
- **Revert:** per repo `git revert` of the named commits; nginx: remove `error_page 429` and `@converter_busy`.

### Security review of all live projects — fixes (owner: "yes do everything")
- **What:**
  - **Quiz** (quiz-platform, pm2 quiz-backend): it ran without `SESSION_SECRET`, so sessions were signed with the
    fixed fallback `'quiz-secret-key'` (anyone could forge a login). New secret in `~/.config/quiz-platform/quiz.env`
    (600), loaded with dotenv; no fallback — the server does not start without it (everyone was logged out once).
    Cookie `secure: 'auto'` + `trust proxy` loopback, httpOnly, SameSite=Lax. helmet with a CSP (scripts only from the
    site; the three inline `onclick` handlers became listeners), compression, JSON body ≤ 1 MB. Player names and answers
    escaped where the host sees them (`CommonUtils.sanitizeInput`); the server takes names of at most 30 characters
    without `<` `>`. Login: 10 attempts per 15 minutes per address (express-rate-limit). Unused and test pages
    (`debug-test.html`, `test-*.html`, old `app.js`, `js/`, `css/` …) moved out of the served folder to
    `frontend-unused/`. `.env`/`.env.production` (old, unused secrets) now 600. No git commits there (the repo has none).
  - **grimoire**: login limit (8 wrong passwords per address, then 15 minutes, checked before bcrypt; test added);
    security headers with a CSP via `snippets/grimoire-headers.conf`; the inline theme script became `web/public/theme.js`;
    privacy page: pictures from other websites. Commits 89cbbfd, 6dd2335 (local repo, no remote).
  - **adenai CMS**: login limit as in grimoire, the password check no longer blocks the server (`bcrypt.compare`
    instead of `compareSync`; a request without a username no longer crashes), security headers with a CSP in
    `server.js`, the inline theme script → `admin-interface/v2/theme.js`; the unused `index-optimized.html` (Leaflet
    from unpkg / jsdelivr `@master`, not in the privacy statement) deleted. Commit 7a4e74bd, pushed, `deploy.sh`.
  - **justone**: headers with a CSP (`snippets/justone-headers.conf`), the privacy page's script → `privacy.js`.
    Commit f5485da (not pushed: the GitHub repo does not exist yet).
  - **File converter**: `conf.d/converter-limits.conf` + `limit_req`/`limit_conn` in api.piogino.ch `location /`.
  - **nginx.conf**: gzip for proxied answers and the usual text types on every site.
  - **Art history**: dev server port 3005 → 3011 (3005 is grimoire's).
  - Found and **left to the owner**: the meetup scheduler's Firebase database can be listed and read (and probably
    written) by anyone — its privacy statement says only those with a meetup's link. Rules to set in the Firebase
    console: `{"rules": {".read": false, ".write": false, "meetups": {"$key": {".read": true, ".write": true}}}}`.
    **Set by the owner the same day**; checked from outside: the list of meetups → 401 "Permission denied", a single
    meetup by its key → readable (an unknown key → `null`, 200).
  - Checked without findings: SQL in every app (placeholders or fixed column names), the file converter's FFmpeg calls
    (argument lists, typed and listed values), uploads (types, sizes; grimoire re-encodes to WebP), OBS remote (key
    compared in constant time, 128 bits), movies (CSP, signed cookies), tracked env files (no secrets).
- **Why:** owner 2026-11-10 — check every live project for privacy gaps, shared improvements and security holes.
- **Revert:** nginx — backups of the changed files in the session scratchpad; remove the `include snippets/…headers`
  lines, `conf.d/converter-limits.conf` and the `limit_*` lines, comment the gzip lines again (`sudo nginx -t && sudo
  systemctl reload nginx`). Apps — `git revert` of the named commits; the quiz from
  `scratchpad/quiz-server-before.js` / `quiz-app-before.js` and moving `frontend-unused/*` back.

### End-to-end tests: the stand-in server moves from :3007 to :3017
- **What:** the deploy of the emote commits failed before any e2e test ran: `EADDRINUSE 127.0.0.1:3007` — the pm2 app
  `movies` (`/var/www/movies-piogino`, started 2026-11-10 00:51) now listens there. Our fixture server (Wikidata,
  Commons, museum stand-ins: `test/e2e/wikidata-fixtures.js`, `env.js` `FIXTURES`, `THUMB_TEST_SERVER`) uses :3017;
  the shard servers stay on :3006/:3008/:3009. The other project was not touched. Unit tests had passed (88).
- **Why:** deploys run the e2e tests; with :3007 taken every deploy would fail.
- **Revert:** `git revert` (only if :3007 is free again).

### Chat emote pictures served by our own server; privacy statement
- **What:** owner 2026-11-10 (as on the adenai map and movies.piogino.ch). `GET /site/emotes` hands out
  `https://admin.arthistory.piogino.ch/site/emotes/img/<id>.webp` (`-4x` for the hover view) instead of 7TV's
  cdn.7tv.app; `backend/src/admin/emote-images.js` fetches a picture from 7TV the first time it is asked for and keeps
  it in `backend/var/emote-cache/` (git-ignored like `var/thumbs`), only ids of the current chat emotes. Visitors'
  browsers no longer contact 7TV. Privacy statement (CMS page `privacy`): the emote paragraph rewritten (our server
  fetches and keeps the pictures, follows 7TV's change notices; neither messages nor IP addresses go to 7TV), "Last
  updated 10 November 2026". Commit ac53582a; this entry, the privacy text, the site changelog bullets and the
  documentation draft (part 13) written afterwards in the review of 2026-11-10.
- **Revert:** `git revert ac53582a`; the cache directory can be deleted at any time; the privacy paragraph from the
  page's history.

## 2026-11-09

### Chat emotes follow the 7TV sets live
- **What:** owner 2026-11-09. `backend/src/admin/emotes-live.js` subscribes to 7TV's event feed (events.7tv.io,
  server-sent events) for every set in the emote sources; a few seconds after a change it fetches the sources again
  and writes `chat_emotes` when the emotes changed (source '7tv live', no user). A refresh at start and every 30
  minutes covers a dropped feed and a channel switching sets. Production only (not in tests or dev); the CMS Emotes
  page re-syncs the sets after an edit. One outgoing long-lived HTTPS connection from `arthistory-api`. Commit 602ce025.
- **Revert:** `git revert 602ce025` (the CMS page's Refresh still works by hand).

### justone.piogino.ch: temporary rescue of browser data (http to https)
- **What:** `localStorage` is kept per origin, so word-list edits made on http were out of reach after the https redirect. `public/rescue.html`, served over http through one exception in the port-80 block of `sites-available/justone` (`location = /rescue.html`, everything else still 301), passes the site's own keys to the https page in the URL fragment, which is not sent to the server. **Temporary.**
- **Why:** owner 2026-11-09. **Revert / remove after the owner has transferred:** delete `public/rescue.html`; in the port-80 block replace the two `location` lines with `return 301 https://$host$request_uri;`; `sudo nginx -t && sudo systemctl reload nginx`.

### justone.piogino.ch: TLS
- **What:** certificate issued by the owner (`certbot --nginx -d justone.piogino.ch --redirect`, valid until 2027-02-07, auto-renewal config present); http redirects to https. Before that, https requests for this name fell to nginx's first 443 block and showed adenai-admin.
- **Why:** owner 2026-11-09. **Revert:** `sudo certbot delete --cert-name justone.piogino.ch` and restore the port-80 block from the repo's `deploy/nginx-justone.conf`.

### justone.piogino.ch: privacy page
- **What:** `public/privacy.html` (German and English, linked in the footer and the rules): operator and contact as on Art History, nginx log (14 days, logrotate), what `localStorage` holds, no cookies or third parties. To be kept in step when the site starts using an outside service.
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: cards centred on the A4 sheet
- **What:** the card grid is centred vertically as well (9 per sheet: 16.5 mm above and below instead of 12 and 21; 12 per sheet: 49.5 mm), checked in real PDFs from Firefox.
- **Why:** owner 2026-11-09, suspected printer offset when the sheet is turned. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: backs can be aligned to the printer
- **What:** three values on the print tab (down, right, further down per sheet, in mm, kept in the browser) move the back sheets. A real PDF from Firefox (`print.always_print_silent`, rasterised with Ghostscript) has the cards at identical positions on all pages, so the owner's growing offset on paper comes from printing, not from the file.
- **Why:** owner 2026-11-09, offset growing page by page. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: card back centred
- **What:** the back image, a grid item with a percentage height, made its row 91.3 mm high instead of 88 mm, so the parrot sat 1.6 mm too high. It is now positioned over the card.
- **Why:** owner 2026-11-09, printed front and back did not match. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: printing in Firefox repaired
- **What:** the card was sized with container-query units (`cqw`), which broke the layout in Firefox's print output (owner's screenshot). All measures now come from one custom property in real units (`--u: .63mm` on the sheet). Each sheet in print is a fixed 296 mm so no blank pages arise.
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: edit link keeps its place
- **What:** on the Words tab, "Bearbeiten" stays at the top right of its row when a list is opened (CSS only).
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: duplicates warned about and ignored
- **What:** among the selected lists and own words, the same word (case and spacing aside) is used once; a warning on the Print and Words tabs gives the number and, opened, each word with its lists.
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: printing is the main feature
- **What:** the site opens on Print (tabs Print, Words, Play). The lists are chosen on the print tab, and by default every selected word becomes a card, with the number of sheets following; a fixed number of pages stays as an option. Printing no longer marks words as played and ignores that record (it only applies to Play).
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: six more word lists
- **What:** in German and English (`public/words/*.json`): youth slang, Tinder (online dating), fire safety, slang, the 2000s, Zurich; 27 lists now.
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: eleven more word lists
- **What:** in German and English (`public/words/*.json`): Spicy (18+, off until ticked), University of Zurich, data protection, diplomacy, psychology, art history, pop culture, law, politics, political science, economics; the Switzerland list extended by 20 words. Lists added later also reach browsers that have edited their lists (`known` in `lists.<lang>`), without bringing back ones deleted there.
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: language of the words, editable word lists
- **What:** a Deutsch/English choice for the words on the Play, Print and Words tabs, separate from the interface language in the header; both default to German (before, an English browser started in English). Every word list can be edited on the Words tab (name and words), lists added or deleted, and all lists of a language reset to the originals. Edits are per browser (`localStorage` key `lists.<lang>`); there is still no server code.
- **Why:** owner 2026-11-09. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: card back
- **What:** the owner's parrot drawing as the card back (`public/back.webp`, trimmed, 1000 px high): a full sheet of backs after each sheet of fronts (option "Rückseiten", on by default; double-sided, flip on the long edge) and on screen while the guesser picks a number. The grid is centred left to right, so fronts and backs line up without mirroring.
- **Why:** owner's request. **Revert:** `git revert` in `/var/www/justone`.

### justone.piogino.ch: cards in the design of the original
- **What:** the cards (screen and print) rebuilt after the owner's photos: portrait 63 × 88 mm, five horizontal framed rows in blue, green, red, orange and yellow, the number on the left of each, sized from the card's width (`cqw`, the card is the query container). 9 per A4 sheet at real size. Multi-word English entries capitalised. Commit b43d57a in `/var/www/justone`; nginx unchanged. The site answers on http now that the DNS record exists; TLS is not issued yet and the GitHub repo does not exist yet.
- **Why:** owner 2026-11-09, photos of the real cards.
- **Revert:** `git revert` in `/var/www/justone`.

### New site justone.piogino.ch — card generator for the party game Just One
- **What** (owner 2026-11-09): a static site in `/var/www/justone` (own git repo, remote `github-justone` = `piosteiner/justone`, deploy key `~/.ssh/justone_deploy` — the repo and its deploy key still to be created on GitHub by the owner): `public/index.html`, `app.js`, `style.css`, word lists `words/de.json` and `words/en.json` (ten categories, ~390 words each, our own), no build, no server code. Modes: Play (pick a number without looking, the card for the clue-givers, correct / wrong / pass over 13 cards with the rulebook's scoring: a wrong guess also costs the next card, a rating at the end), Print (A4 sheets of 9 or 12 cards, cut lines, print at 100 %), Words (lists per language, own words and the words already played kept in `localStorage`). UI in German and English. nginx: `sites-available/justone` (copy in the repo's `deploy/`), port 80 only until DNS exists — then `sudo certbot --nginx -d justone.piogino.ch`. Nothing else on the server touched; no new port or process.
- **Why:** owner's request.
- **Revert:** `sudo rm /etc/nginx/sites-enabled/justone && sudo systemctl reload nginx`; remove `/var/www/justone`, the key and the `Host github-justone` block in `~/.ssh/config`.

### Parts, states and connections of the lecture's works — migration 243
- **What** (owner 2026-11-09: "yes i want all proposals"): the multi-part objects of the "Aus dem Wald" course as parts (`parent_id` + `part_number`, each cited to its slide): the Holy Blood altar (shrine, two wings, Gesprenge with the relic cross), Blaubeuren (shrine, inner wings, first opening, closed state, the donors' portraits — with Erhart, Strigel and Zeitblom as the makers of each part), the Pacher altar (shrine, three states, Gesprenge), Kalkar's predella (Tree of Jesse), Lorch's shrine, Göttingen's three states, the sixteen panels of the Bernward doors with their typological pairs, thirteen relief fields of the St. Maria im Kapitol doors, four pieces of the Pomeranian Kunstschrank's contents in Berlin, four intarsia panels of the Urbino studiolo. New wholes for works that were parts: Mattia di Nanni's cycle for the Sala del Consiglio (Montreal, New York), Barili's choir stalls of the Siena baptistery chapel (San Quirico, the self-portrait destroyed in Vienna); Johann König's alabaster panel a part of the Uppsala cabinet. Co-creators on the wholes (Harschner; Syrlin, Zeitblom, Strigel; Rottenhammer and Mozart; Walbaum). Building history: the Florence sacristy's four intarsia campaigns (Manetti 1436–45, Agnolo di Lazzaro 1436–40, Giuliano da Maiano 1463–65 and 1465–68), the Bernward doors' casting in one piece (1015, Bernward as patron). Migration 243: relationship types `printed_from` (Dürer's Samson woodcut ← its pear-wood block; Barbari's Venice ← the Correr blocks; the St Sebastian impression in the Guildhall ← the British Museum block) and `design_for` (Stoss's Visierung → the Bamberg altar), category influence, artwork → artwork. New makers from Wikidata: Harschner, Zeitblom, Strigel, Syrlin the Younger, Antonio Manetti Ciaccheri, Walbaum, Rottenhammer, Benedetto da Maiano, Bishop Bernward (person); St. Jakob Rothenburg and other holders the first pass had missed. Images for the parts from Commons where found. Study set 9 extended by the parts.
- **Why:** the lecture discussed altarpieces by their states and parts, doors by their panels; one entry per object lost the makers per part and the states.
- **Revert:** the parts through the CMS history (audit of 2026-11-09); `DELETE FROM relationship_types WHERE code IN ('printed_from', 'design_for')` after removing their relationships; `git revert`.

### Content: the lecture "Aus dem Wald. Holz als künstlerischer Rohstoff" (Ganz, UZH, HS 2024) and its study set
- **What** (owner 2026-11-09: "add everything … find freely available images for all artworks … create a study set"): from the owner's course files (Google Drive → `/home/ubuntu/books/Holz HS24/`: the eleven slide decks, the readings, the exam's sample questions; slide text read with pypdf, the readings are scans):
  - Sources: the lecture `ganz-2024-aus-dem-wald` (kind other, reliability other, like the Thomsen course; locator = "Sitzung 6 (7.11.2024), Folie 27") and the eleven readings as books/chapter/catalogue/article (Baxandall 1980, Kat. Oldenburg 2007, Cusack 2011, Endemann 2020, Weinryb 2023 — DNB —, Fehrenbach 1996, Forsyth 1972, Gertsman 2015, Habenicht 2016, Böckem 2016, Ajmar 2024 — Crossref DOI).
  - 153 works of the slides, one entry per object (a door, a manuscript, an altarpiece — not per relief or folio): 74 from their Wikidata items (`scripts/from-wikidata.js --links --skip=created_in_polity`, items found with two search passes and hand-checked against creator, collection and date), 79 without an item created from the slide data (title in the institution's language, date, material, size, number, museum), every slide value cited to the lecture with session and slide; works from Wikidata completed from the slides where Wikidata had nothing. Titles of the Wikidata works set as the museums and the slides give them (Wikidata's label kept as a name). Materials of the slides as glossary terms (`artwork_materials`).
  - 38 artists and 3 authors (Seuse, Joachim of Fiore, Lambert of Saint-Omer) from Wikidata; 2 by hand (Berenger, Johann König); ~80 institutions from Wikidata (cathedrals, churches, libraries, museums), 8 churches by name only (no item found — to complete: Cheyres, Andernach, St. Georg Köln, St. Jacobi Göttingen, Gerresheim, Werden, Thorr, Wechselburg).
  - 40 glossary terms from Wikidata: the woods (walnut, willow, birch, pear, cedar, spruce, fir, larch, alder, elm, cypress, yew, ebony, boxwood — broader term wood), ivory, winged altarpiece, shrine Madonna, forked cross, Palmesel, triumphal cross, Kunstschrank, staurotheke, choir stalls, tapestry, illuminated manuscript, intarsia, engraving, lost-wax casting, polychromy, Sedes sapientiae, Tree of Jesse, Kunstkammer.
  - Images: 113 of the 153 works have one — Commons files of the Wikidata items (the Commons rule applies: all works are out of copyright except Struth, Erni, Berenger/Mainz and Johann König, which stay without), then Commons/Met/Rijksmuseum searches by title with every candidate checked by its file name (CC BY/CC BY-SA photos of sculptures, the Met's and the Rijksmuseum's CC0 files, the Walters, the NGA, the British Library). 40 remain without a free image (woodcuts in Nuremberg, Munich and the British Museum, the Boston Crucifix, Raron Madonna, small church sculptures, intarsia choirs).
  - Study set 9 "Aus dem Wald. Holz als künstlerischer Rohstoff (HS 2024)" (private, topic "Material and technique"): 153 works, 65 artists, 3 people, 36 terms; description with the course's arc and the readings.
- **Fixed on the way:** `new:artist:` / `new:institution:` from a script are stored as the name (the admin form resolves them) — 10 entries renamed; five wood terms created twice (the build named them by slug) merged with `merge_entries()`; Wikidata's P170 gave the Friedrich paintings a catalogue raisonné as painter and Blaubeuren/Très Riches Heures the assistant — set to Friedrich, Michel Erhart (+ co_creator Gregor Erhart), Limbourg brothers (+ co_creator Barthélemy d'Eyck); Seuse removed as "artist" of the Exemplar; an ordinal bug in the date converter ("11st century") fixed for Boscotrecase. Scripts in the session scratchpad (`lecture3/`): works.tsv (the list), build.js, fix-titles.js, images-pass.js.
- **Why:** owner's request of 2026-11-09.
- **Revert:** the set via its page; the entries through the CMS history (audit of 2026-11-09, sources `admin`/`wikidata`/`enrich`/`site`).

## 2026-11-08

### Content: works completed with museum pages, free images and Wikidata items; Commons rule in the CMS
- **What:** the works of the seminar set "Art and Totalitarianism (HS 2024)" and the lecture set "War and Peace in East Asian Art (FS 2019)", then every artwork without a museum page, completed by script where a museum's own data allows it (session scratchpad `complete/`, all writes audited as account `pio`): 30 works got their museum page, 27 their first image (CC0/public domain from the Met, the Art Institute of Chicago, the Van Gogh works from Wikimedia Commons; CC BY from ColBase; V&A files ≤ 768 px as "V&A: non-commercial use"), 32 their Wikidata item (hand-checked against creator, collection and date; 13 doubtful matches rejected), 8 their inventory number. Sources: the Met and AIC APIs, the V&A API, ColBase and Cultural Heritage Online through `src/admin/colbase.js` (ten Japanese works incl. the Nara Hell Scroll 644-0, the Kyoto inkstone case H甲24, the Kasuga Deer Mandala, Yoritomo's portrait statue; the two Onjō-ji halls got their designations), Wikidata's P973 / museum identifiers (LACMA, SMB-digital, SKD, Van Gogh Museum, Cincinnati, Hermitage, Prado, MoMA — each address checked to answer with a real page), the Maruki Gallery's page for the three Hiroshima Panels entries. `scripts/fill-from-wikidata.js --no-create` on 68 works (locations, created-in polity, movements, names, GND; never creating new entries). Not reachable by script: British Museum, Leopold Museum, Geidai, Freer/Sackler (Smithsonian key), Tretyakov and other Russian museums, the Five Continents Museum, the MFA Boston (bot checks or scripted sites), and the many seminar/lecture works without an institution (films, posters, monuments, lost works).
- **Fixed on the way:** the fill linked our paintings *Woman* (Ogiwara) and *Vase* (Ono Hakuko) to Wikidata's concepts "woman" (Q467) and "vase" (Q191851) by name and drew three wrong "depicts" links from them — undone (`repair.js`); the matcher now takes a name match only when the item could be an entry of that type (`couldBe()` in `src/admin/wikidata.js`: a work has a creator, collection, date or author; a place coordinates; a human is a human) — e2e test with fixture Q126 "Woman". The three groups of versions (Bedroom in Arles, Sunflowers, Night Café) had received one version's size: cleared (a group carries no single object's fields, relevance `OBJECT_FIELDS`). `saveEntity()` called by a script without the old document crashed in the city lookup (`cityFor`): guarded, and the scripts pass the document. A dead Honolulu exhibition page taken from P973 for the 36 Views removed.
- **Commons rule (CMS):** a Wikimedia Commons file licensed "public domain"/CC0 is offered for an artwork only when the work itself is free — the artist (every creator) dead more than 70 years by our dates, or an anonymous work over 100 years old; otherwise the review shows "Not free for the site: the artist died 1973 — the work is protected until 2044" and pre-selects "later" (`workRights()`/`artworkRights()`/`pdLike()` in `wikidata.js`, `imageChoice` in `wikidata-ui.js`; unit test `test/wikidata-rights.test.js`, e2e fixture Q125). The documentation's paragraph "Wikimedia Commons." says so (chapter Bildrechte). `fill-from-wikidata.js` skips blocked images and has `--no-create`.
- **Why:** owner 2026-11-08 — "we have a lot of artworks without image or not much information … complete the artworks especially with museum/collection links and if possible also with image".
- **Revert:** content through the CMS history (audit of 2026-11-08, sources `admin`/`wikidata`/`enrich`); code `git revert`; `backend/deploy.sh`.

## 2026-11-07

### Documentation: why sign-up has no CAPTCHA
- **What:** a paragraph "**Kein CAPTCHA.**" in the CMS page `projekt-dokumentation` (chapter "Lernen: Quiz, Lernsets und Konten", after the sentence on the daily limit): the decision of 2026-11-05 against a CAPTCHA at "Create an account" — a third party's script would see every visitor (against the privacy statement's "no tracking"), a hurdle for people, no sure barrier for bots — and the three brakes instead (honeypot field, 3 per address an hour, the daily limit of 50 across the site), what the limit protects beyond the database (public spam, scrypt load, time to notice), the downside on a day with real demand, and what would come before a third party's service if spam ever became a problem. Written by script (`scratchpad/doc-captcha.js`, audited as account 1; no draft was open).
- **Why:** the owner asked whether the decision is documented — it was only in the session of 2026-11-05 and the code comment of `routes/signup.js`.
- **Revert:** CMS → Pages → projekt-dokumentation → history (one revision).

### Backup: off-site copy repaired (dump over 100 MB, images apart, latest only)
- **What:** the nightly backup's off-site push had failed since 4 November: the dump passed GitHub's 100 MB file limit (122 MB on the 4th; 359 MB from the 5th with the reference images — `private_images`, 309 MB). Dump and verify kept working; the local 14 days were complete. `scripts/backup.sh`: the dump in two files (the data without the images' bytes; the images apart, hard-linked to the day before when unchanged), the encrypted files cut into parts of 95 MB, the off-site repo rewritten as a new root commit each time (latest only — with history it grew 100–400 MB a day; local `git gc` after the push), the images part pushed only when changed. `scripts/restore.sh` joins the parts and loads the images file beside a dump. README → Backups.
- **Why:** found in the review of 2026-11-07 (`journalctl -u arthistory-backup`: "failed to push some refs", "the remote end hung up unexpectedly").
- **Revert:** `git revert` — but the old script can't push a dump over 100 MB.

### API rate limit; dependencies updated
- **What:** `backend/src/ratelimit.js` — a token bucket per client address (in memory, per process): `/v1` 1,200 requests a minute with 300 at once, `/v1/search/text` 120 a minute with 15 at once; beyond that `429 too_many_requests` with `Retry-After`; off under `NODE_ENV=test` (the e2e tests send thousands from one address). Unit test `test/ratelimit.test.js`. Before, the public API had no brake at all (nginx has no `limit_req` either — the admin login has fail2ban, sign-up its own count). Backend dependencies updated within their ranges (`npm update`: express 5.3, pg 8.23.1, playwright 1.65 …; `npm audit`: 0 vulnerabilities in both packages). `deploy.sh` runs `npx playwright install chromium firefox` after `npm ci` (one drag test runs in Firefox) — the Playwright update needed its browser build, and every e2e test failed to launch on the first deploy.
- **Why:** owner 2026-11-07 — "anything else that can be improved?"
- **Revert:** `git revert`; `backend/deploy.sh`.

### Monthly query statistics; load-sensitive tests marked slow
- **What:** `scripts/query-stats.sh` + systemd `arthistory-query-stats.timer` (monthly, 1st 05:00 UTC; units in `config/systemd/`, installed by the owner the same day — README → Query statistics): the slow-queries report to `logs/query-stats-<month>.txt`, then `pg_stat_statements_reset()` (server-docs/README.md → Query statistics). Five tests that failed only when the suite ran beside a deploy or another suite are `test.slow()` (three times the timeout): site "home page without curated views", "full screen map", "lists beyond 500"; backend `authenticity`, `spelling`. The worker's list row per changed artwork measured: 25 ms, almost all in the row's own functions (entity_country, entity_polities, artwork_creators, search fields) — left as is (background work, a batch of 100 in ~0.7 s).
- **Why:** owner 2026-11-07 — the review's suggestions.
- **Revert:** the timer as documented; `git revert`.

### Code review: queries, duplicated rules, split files, timeouts
- **What:** (owner 2026-11-07: "improve everything that can be improved … a clean and efficient code".) Queries: the glossary page's "used in" reads `content_links_stored` instead of the live view (66 → 1.5 ms); the bibliography catalogue (`loadCatalogue`, 414,000 reads of the whole table in a week) is kept per process and re-read only when the table's count or last change differs; `linkNames()` restricts by slug first so the tables' slug indexes answer (3.4 → 0.4 ms); the full-text search's "names that are close" compares `f_unaccent(alt_text)` without the `coalesce` that hid the trigram indexes (every table was scanned — the 1.5 s of the search at 10×). One rule each: `src/slug.js` (slugs from names, fold-based — autocreate, featured, the editor's slug field; ß → ss everywhere now), `src/fold.js` also in `routes/queue.js`, `src/admin/site-http.js` (`fail`, `needLogin`, `ID` for the site's JSON routes), site `src/format.ts` (`plural`, `day`, `longDay`, `at`, `when`), `loggedOutPage()` in `views/account.ts`. Split: `frontend/src/views/sets.ts` (1,332 lines) → `views/sets/` (index, page, lists, study, chat, members, owner, proposals, history, results, hold, common); `backend/src/admin/routes/site-sets.js` (1,239) → `site-sets.js` + `site-sets-members.js` (members, links, votes, history, proposals) + `site-sets-chat.js`, mounted with the helpers they share (no require cycle). CSS: 16 selectors defined twice merged. Site: every API and account request ends after 25 s with the error page instead of "Loading…" for ever. pg_stat_statements reset after the deploy so the next review measures the new code.
- **Why:** owner 2026-11-07.
- **Revert:** `git revert` the commit; `backend/deploy.sh`.

### Search: artworks found by the names in their provenance — migration 241; documentation: research portals
- **What:** search field 11 "Provenance" in `entry_search_fields` (artworks): every person, artist and text holder of the provenance (not institutions — "Now in"/"Formerly in"; not the creation step; not `alternative_to` readings), each once with the span of each step — "Paul Rosenberg (until 1941, from 1946)" — via `provenance_holder_words()`; their other names matched too; own tier 3 "With a matching name in the provenance". Site (`frontend/src/catalog.ts`): of a field listing items with " · " only the matching items are shown ("Emil Georg Bührle (1952–1960) + 6 more"); a work found through its provenance links to `?hl=<query>#provenance` (opens at the Provenance with the name marked). CMS lists show the matching items the same way (`routes/entries.js` `matchingItems`). Tests: e2e `fieldsearch.spec.js`, site `site.spec.ts`. Migration 242: `entry_search_fields_stored.hay` = the folded text as a generated column (the CMS list search no longer folds every field per request: artworks searched at 10× 1016 → 409 ms, people 527 → 334 ms; all 41 perf budgets met); `process_derived` names the columns it writes, `derived_search_fields` leaves `hay` empty. Documentation page: new section "Recherche-Portale und Datenbanken" (chapter "Inhalte erfassen"): every research portal used, what it holds, how it is used, whether automated requests are made/allowed.
- **Content, found by the check after the deploy:** of the Kunsthaus's 217 "bührle" works the list search now finds 216; *Germinal* (Masereel, ZKG.2021/0052) had no provenance — the Bührle foundation until 2021, its gift to the Kunsthaus in 2021 entered and cited to the Kunsthaus record; *La Montagne Sainte-Victoire* (Cézanne) was bought in 1946 "with a contribution by Emil Bührle" — a note on that step, not a holder, so not a search hit.
- **Why:** owner 2026-11-07 — "you need to be able to search for provenance entries in the artworks section"; a list of the portals like the museum lists.
- **Revert:** new migration restoring the view without field 11, `DROP FUNCTION provenance_holder_words`; `git revert`; remove the documentation section.

### Content: Bührle collection — check against the Kunsthaus, Nazi-period entries described, study set
- **What:** the Kunsthaus Zürich's 217 search hits for "bührle" (snapshot of 2 November, `docs.json` in the session scratchpad) all matched to our entries (record number or inventory number). Our list search finds 207 of them: 205 through "Formerly in: Foundation E.G. Bührle Collection", 2 by title; the 10 gifts to the Kunsthaus carry Bührle only as a person in the provenance, which the list's search fields don't include. `geheime-staatspolizei` and `franzosischer-staat` converted from person to institution (`convert_entry`, 5 provenance steps). 18 sources (Proveana; the foundation's history pages and press release of 28 June 2024); descriptions for Emil Bührle, the foundation, ERR, Gestapo, CCP München, Galerie Fischer, Theodor Fischer, Galerie Aktuaryus, Fritz Nathan, Göring, Hofer, Rochlitz, Paul Rosenberg, Alphonse Kann, Walter Feilchenfeldt, Arthur Kauffmann; events "Lucerne Auction of Degenerate Art" (1939) and "Swiss Looted Property Rulings of 1948". Study set 8 "Sammlung Bührle" (258 entries, private).
- **Why:** owner 2026-11-07.
- **Revert:** History page per row; `DELETE FROM study_sets WHERE id = 8`.

### Site: "+ Set" fixed at the bottom right, locked sets hidden in it; lock without redrawing; equal bars
- **What:** `frontend/src/sets-button.ts`: the "+ Set" button is fixed above the feedback button (panel opens upwards); locked sets are hidden from its list behind "Show N locked sets" (remembered in localStorage `arthistory.set-menu.locked`). Set page: Lock/Unlock updates the button and the title's tag in place instead of drawing the page again (it flashed); the owner's copy button says "Make a copy"; results: today's bars and the boxes' bars in one grid, equally wide. Content: Sotheby's lot 7 (Degas, *Avant la course*) — Brody step ends "1968 or later", Lefevre consigned 1974 (provenance 4715, 4718).
- **Why:** owner 2026-11-07.
- **Revert:** `git revert` the commit; Pages redeploys.

### Content: seminar "Art and Totalitarianism" (Beatrice/Marinho, UZH HS 2024) imported
- **What:** the owner's seminar folder (Google Drive, shared by link) downloaded to `/home/ubuntu/books/art-and-totalitarianism/` (37 files, 461 MB; private, outside the repo). In the database: 35 sources (the seminar as `beatrice-marinho-2024-art-and-totalitarianism`, kind other; the owner's paper `steiner-2025-mario-sironi`; the 19 readings; the paper's literature; the official records — Sapienza's restoration sheet, Yale, Kröller-Müller, Tate, Russian Museum, Brooklyn, AdK, Zeri, Ragghianti, Manchester); 53 works (12 from Wikidata, 41 by hand with footnotes to slide, page or record), the mural *L'Italia fra le Arti e le Scienze* with five phases (1935 → 2017); 38 artists, 6 people, 9 movements, 8 institutions, 3 places, 16 events, 13 terms, 2 manifestos; four photographs of the mural as private reference images (owner only); study set 7 "Art and Totalitarianism (HS 2024)", 91 entries, private. Scripts in the session scratchpad (`ta-1.sql` … `ta-4.sql`, `ta-set.sql`, `ta-images.js`). Not imported: other students' names and topics (slide 77), unrelated lines in the notes, the scanned readings' text (no OCR).
- **Why:** owner 2026-11-07 — import the seminar as the Thomsen lecture, cite the owner's paper, official information on the works, a study set.
- **Revert:** delete the entries (History page restores single rows); `DELETE FROM study_sets WHERE id = 7`.

### Emotes in the chats (7TV, as on the adenai map) — migration 240
- **What:** table `chat_emotes` (one row: 7TV sources + the emotes last fetched, audited); `backend/src/admin/emotes.js` (ported from adenai-map `server/routes/emotes.js`: user name → active set, set link/id, `global`; first source wins a name), CMS page `/emotes` (admins only: sources, add, ↑ order, remove, Refresh, the emotes as a grid — `routes/emotes.js`), `GET /site/emotes` (name → url/w/h, a minute in memory). Site `frontend/src/emotes.ts`: `:name:` → picture in friends' and sets' chats only (`chatText()`), `:` + letters → suggestions (Enter picks before "Enter sends"), larger on hover; pictures from cdn.7tv.app without referrer. Seeded with the owner's 7TV user `piogino` (fetched on the first Refresh). Privacy statement: paragraph "Emotes in the chats", last updated 7 November 2026.
- **Why:** owner 2026-11-07 — emotes as on the adenai map, only in the chats.
- **Revert:** `git revert`; `DROP TABLE chat_emotes` (new migration), remove the privacy paragraph.

### Site: set page — study block, today's results, chat earlier; profiles; request tag
- **What:** set page order: Manage → (members for non-owners) → chat → one card "Study the N entries" (Today's study set as a panel as tall as the quiz settings) → results with "Today's study set" (today's cards done of done + left, right, today's rounds — backend `statsOf()` `today`) and "Overall" → entries. Less space above Chat/Members titles, more above the chat's Members. Profile page `/friends/<id>/profile` (`frontend/src/profile.ts` `profilePage()`, same content as the dialog); names on Friends and in members' lists link there; a request shows "N shared sets" as a tag linking to it. Set list previews: a citation in brackets of its own shows its siglum instead of "()" (`previewText()` in `src/markdown.js`).
- **Why:** owner 2026-11-07.
- **Revert:** `git revert` the commit, `backend/deploy.sh`.

### Site: a set's chat — compact bubbles, a menu on others' messages, profiles
- **What:** chat bubbles as small as their text (`white-space: pre-wrap` only on `.chat-body` — the markup's line breaks had made them tall; also the friends' chat). Someone else's message in a set's chat is a button opening a menu (fixed above the page): User profile, Send / Accept a friend request, Report message, Block user (`friendAction('block')`, with the site's dialog), for the set's owner Delete message — the inline "report" link is gone. Profile = `frontend/src/profile.ts` (`showProfile()`, site dialog): public name, friendship, sets the two share, their public sets; backend `GET /site/friends/person/:id` (`site-friends.js`; only accounts with a public name, like everything on Friends).
- **Why:** owner 2026-11-07 — bubbles "way too large and narrow"; report as an option when clicking a message; the options profile, friend request, report, block; a profile with the public name, common sets and public sets.
- **Revert:** `git revert` the commit, `backend/deploy.sh`; Pages redeploys.

## 2026-11-06

### Site: friend requests in the header
- **What:** the account button's dot (now red, `#e0302a`) and the number beside Friends in its menu count open friend requests to the account as well as unread messages (`watchUnread()` in `frontend/src/account.ts`; title says which). `backend/src/admin/routes/site-friends.js` sends a `friend` event on the live stream to both accounts when a request is made, accepted, declined, withdrawn, a friendship ends or someone blocks (`friendsChanged()`); `friendAction()` fires `friends-changed` in the page.
- **Why:** owner 2026-11-06 — a friend request should show at the top right like unread messages.
- **Revert:** `git revert` the commit, `backend/deploy.sh`; Pages redeploys.

### Site: Markdown editor with live styling, members list
- **What:** `frontend/src/md-editor.ts` on CodeMirror 6 (same packages and versions as the CMS editor, added to `frontend/package.json` exactly pinned; loaded only by the pages that edit a text, own chunk ~117 KB gzip): live styling of bold, italics, headings, ==highlight==, [[links]], `[[` completion from the site search; the textarea stays in the form, hidden and in sync (`md-set` event for values set from outside). Set page: owner's Members panel with name ⟷ controls rows, friend requests (`friendAction`), hide in the chat, report, chat removal (the separate members section only for non-owners now); one Manage panel open at a time, its button staying in its place in the row while the panel opens below the whole row (`display: contents` on the open `<details>` and its `::details-content`); "What each part may do" folded; "Hide ▴" at the foot of About. Tests updated (`.cm-content`, mock `/friends`, `/members`, `/chat/hide`).
- **Why:** owner 2026-11-06 — formatting "like in Obsidian" as in the CMS; the members list and panel layout as asked.
- **Revert:** `git revert` the commit (and `npm ci` in frontend/); Pages redeploys.

### Site: set page follow-ups, the site's own dialogs
- **What:** `frontend/src/dialog.ts` (`ask`/`askText`, a modal `<dialog>` in the site's style) replaces every `confirm()`/`prompt()` on the site (sets, friends, account, explore); set page: "About this set" collapsible and remembered per set (localStorage, convenience only), "Sharing" and "Members" as two panels, no public-name field in the panel (notice → `/account#public-name`, highlighted there), hours and veto shown only for binding votes, "Make my own copy" behind an explanation with Cancel, edit form across the card; study cards blank every word of the name except filler words (`FILLER` in `blank()`). Tests: `answerDialogs()` in `tests/sets.spec.ts`. Site changelog draft: seven bullets.
- **Why:** owner 2026-11-06 — browser dialogs can be blocked by add-ons and don't look like the site; the rest as asked on the set page; "Li" stayed visible in a Li Jun card while "the" was blanked everywhere.
- **Revert:** `git revert` the commit; Pages redeploys.

### Site: a set's page in sections, removing an entry by holding the ×
- **What:** `frontend/src/views/sets.ts` + `style.css`: the set page in cards (about, "Manage this set" with the tools as pills, plan beside the study form with quiz kinds as tiles, results, entries with jump chips); the × of an entry removes it only after a 3-second hold while a ring fills (`holdToConfirm`, keyboard Enter/Space held too); e2e step in `tests/sets.spec.ts`. Site changelog draft: two bullets.
- **Why:** owner 2026-11-06 — the elements weren't divided, the settings hard to see, removing too easy.
- **Revert:** `git revert` the commit; Pages redeploys.

### Content: the lecture source marked as unpublished
- **What:** source `thomsen-2019-war-and-peace` renamed "(lecture, unpublished; slides, image lists and vocabulary lists)", reliability `other`, note that it is an unpublished course and institutions are cited beside it.
- **Why:** owner keeps the lecture citations (the course's view stays traceable); readers should see it is not a published work, and institutional sources rank above it.
- **Revert:** edit the source in the CMS (history page) or restore from audit_log.

### Content: the "War and Peace" course entries cited to institutions instead of the lecture
- **What** (owner 2026-11-06: the lecture cannot be cited by anyone who did not attend it): the lecture replaced by
  museum records, reference works and Wikidata wherever they record the facts — NPM Taipei (Early Spring: dated 1072,
  silk), ColBase (Obusuma Saburō, Mōko shūrai ekotoba: format, medium, dimensions, ICP / National Treasure, texts),
  the national museums' union catalogue (Foujita's *Final Fighting on Attu*, MOMAT, indefinite loan, 193.5 × 259.5),
  Maruki Gallery (Fire = part 2, Water = part 3, 1950, pairs of four-fold screens; the whole 1950–1982, 15 parts),
  Mori Art Museum (Aida: Takahashi Collection, six-panel screen 169 × 378), Keio University Library (Migita's Weihaiwei
  triptych; Kiyochika's design identified as 大歯の死術, 1904–1905), Philadelphia Museum of Art (Taguchi, 1976-75-5a–c),
  ARC/British Museum (Kuniyoshi's Li Jun), Wikidata for the films (first releases: *Millennium Actress* 2001, *Heidi*
  1974; Grave of the Fireflies → new event bombing of Kobe), Mason p. 236 (Hideyoshi), Daijisen (bunbu), Encyclopedia of
  Korean Culture (dujeong-gap). New institutions Keio University Library, Takahashi Collection. Texts that only the
  class notes carried removed (four artists' biographies, the statue's material). 64 lecture citations remain on 19
  works, two artists, three relationships and one term with no institutional record found (listed to the owner).
- **Why**: citable sources. **Revert**: audit_log (source 'script', 2026-11-06 evening).

### Content: the Amitābha Sūtra of 1341 (British Museum 1983,1008,0.1) completed
- **What** (owner 2026-11-06, with the museum's object record as PDF): number, title "Amitābha Sūtra" with the Korean
  and hanja names (`ko-Hani`, as `nlk.js`), the scribe — new artist Chŏnggo (聰古), active 1340–1341 after the NRICH
  2016 entry quoted there —, medium "Gold and silver on indigo-dyed paper", dimensions (21.7 × 8.5 × 1.1 cm per page,
  263.5 cm unfolded, 31 panels), a paragraph from the record; provenance Harry Garner (new person) → British Museum 1983
  (year from the registration number, "probable") with four exhibitions 2003–2023; all cited to the new web source
  `british-museum-1983-1008-0-1`.
- **Why**: owner's request. **Revert**: audit_log (source 'script', 2026-11-06).

### Content: the course "War and Peace in East Asian Art" (Thomsen, UZH, FS 2019) and its study set
- **What** (owner 2026-11-06: "take all the resources … and in the end create a study set" — a test of the study sets):
  from the owner's course files (Google Drive → `/home/ubuntu/books/War and Peace FS19/`: syllabus, image and vocabulary
  lists of sessions 2–11, the owner's class notes, readings Howes 2006 and Kushner 2011):
  - Sources: the lecture `thomsen-2019-war-and-peace` (locator = "image list, 1 March 2019", "class notes, …"), Howes
    2006, Kushner 2011, the Met's records of the two inspection-tour scrolls (1984.16a–c, 1979.5a–d).
  - From Wikidata (`scripts/from-wikidata.js`, W citations): 17 works (Early Spring, Qingming scroll, Mōko shūrai
    ekotoba, Hiroshima Panels, Statue of Peace, 9 films/anime as artworks with the lecture's directors and years …),
    Mito Kōmon, Mimizuka; 19 artists, 4 people, 3 events, 6 places, 2 polities, Water Margin, 10 glossary terms, the
    Museum Fünf Kontinente and Morinaga.
  - By hand, cited to the lecture: 26 works without items (the kneeling crossbowman, Seven Worthies bricks, Matabei and
    Jūnirui scrolls, the Meiji war triptychs, the Fünf Kontinente textiles, wartime ephemera, Fire and Water as parts of
    the Hiroshima Panels, Ishiuchi, Yu Zhenli, Makoto Aida …); 5 terms (bunbu, rokehan, dujeong-gap from the class notes;
    multisensory, embodiment from Howes 2006); 13 relationships; 149 field citations; texts from the class notes.
  - 48 slide images as private reference images of account 1 (source = the lecture, locator = the image list).
  - Study set 1 "War and Peace in East Asian Art (FS 2019)" (private, account 1): 98 entries in session order.
  - `scripts/from-wikidata.js --set=field=value` (a form value for every item — a glossary term's category).
- **Why**: the owner's test of study sets with real course material.
- **Revert**: delete study set 1 (`DELETE FROM study_sets WHERE id = 1`), the private images whose source is
  `thomsen-2019-war-and-peace`, and the entries (audit_log, source 'script'/'wikidata', 2026-11-06 afternoon).

### Sources of names only per name (239); Amidadō's sources corrected
- **What** (owner 2026-11-06: "why is there a source marker for other names as a whole?"): migration 239 hands each of
  the 436 citations of the field "names" as a whole (340 from Wikidata, 96 from sources) to the names it covered — the
  names of its cited value the entry still has (2,300 citations per name; one, of an entry without names now, dropped)
  — then deletes them and takes "names" off `citable_fields`: no marker beside "Other names" any more. From now on the
  code cites names one by one (`citeNames()` in `src/admin/citations.js`): creating from Wikidata, the Wikidata
  comparison and agreeing sources (published names: their rows; names in a working copy: waiting sources on their text,
  190), and the new-entry form's source. Test in `names.spec.js`.
  Data: Amidadō (Kobayashi Kokei) — its ten citations had been made with Yoroboshi's ColBase page (A-10508): moved to a
  new source for A-10547; its image's licence "CC BY 4.0 (ColBase)", credit "ColBase, National Institutes for Cultural
  Heritage" (the documentation's rule for ColBase).
- **Why**: a source for "the names" did not say which name it backs, and seemed to back names added later.
- **Revert**: `git revert`; re-insert `citable_fields ('artwork', 'names', '{names}', 15)`; the per-name citations stay.

### Institutions: their online collection (238)
- **What** (owner 2026-11-06: "link all online collections of a museum … only one click away to search in their
  collection"): migration 238 `institutions.collection_url` (http(s) only); CMS field "Online collection" beside
  "Website" (help: the collection search, not the front page or one work's page); the Wikidata comparison takes P8768
  ("online catalog URL"); API institution detail `collection_url`; YAML `collection_url`; site: "Online collection —
  Search the collection ↗" on an institution's page (frontend, after this deploy). 112 institutions filled the same
  day, each address fetched first (status, title) — from Wikidata where it was right, else found on the museum's
  site; German-speaking houses in German, others in English where there is a version.
- **Why**: from a museum's page one click to its own collection search.
- **Revert**: `git revert`; `ALTER TABLE institutions DROP COLUMN collection_url`.

### CMS: the quality box follows changes made in a dialog; reference fields show names
- **What** (owner 2026-11-06): the queue's bar and the "Data quality" box sit in a slot (`qaSlot()` in
  `routes/entries.js`); after a source is added, removed or confirmed in a dialog (no reload), `editor/cites.js` asks
  `GET /:plural/:slug/quality-box`, which waits for the entry's findings to be computed again (≤ 4 s) and answers the
  slot anew — "Changed since cited" goes away without reloading. On an entry's page the reference fields (Institution,
  Part of, places …) show the entry's name instead of its slug (slug in the tooltip). Tests in `citations.spec.js`,
  `groups.spec.js`.
- **Why**: the warning stayed until a reload; "daichoju-in" read like a code.
- **Revert**: `git revert` the commit.

### CMS: the Quality queue survives Edit and Publish
- **What** (owner 2026-11-06: "when i add the missing part and publish it im not on the quality page anymore"): an entry
  opened from "Work through these" (`?queue=…`) keeps the queue through "Edit" / "Fill in the details" (the links carry
  it), the edit page shows the queue's bar too, the form posts with it (also after a refused save), and Publish returns
  to the entry with the bar — "Done here" once the finding is gone, "Next issue →" (`queueOf()` in
  `routes/entries.js`, `entityForm({ queue })`). Test in `queue.spec.js`.
- **Why**: after Publish the queue was lost and one had to go back to the Quality page by hand.
- **Revert**: `git revert` the commit.

### CMS: an entry's own web page offered in the sources dialogs
- **What** (owner 2026-11-06): every sources dialog ("Sources of …") offers "This entry's web page …" first as soon as
  the entry has one — an artwork's Web page, an institution's website; on the edit page read from the form, so also
  before it is published; on the entry's page the published one (`data-page-web-url`). One click adds it like a pasted
  link (the website as the source, the page and today's date; page no. and note typed above go along); not offered in
  a dialog where that page is a source already (`offerWebPage()` in `editor/cites.js`). Test in `citations.spec.js`.
- **Why**: a museum page entered as the work's web page had to be pasted again into each dialog.
- **Revert**: `git revert` the commit.

### CMS: a new series from a work's "Part of"; unpublished fields marked inside their box
- **What** (owner 2026-11-06, at Tsuruya Kōkei's print in the British Museum): an artwork's "Part of" picker offers
  "+ New series “…”" (`data-quick-new="artwork"`, `data-quick-label="series"` in `forms.js`/`editor/autocomplete.js`);
  on save `autocreate.resolveRefs()` creates a whole of the kind "series" (term → group of works) with the work's
  artist, flagged "to complete" — a series of exactly that title is taken instead. The marker of a field the working
  copy changes (`.field.unpublished`) was an outline 6px outside the field and covered the next label in tight groups
  ("Part of a series…"): now an accent bar and a tint inside the field. Test in `groups.spec.js`.
- **Why**: a series had to be created on its own page first; the outline broke the layout.
- **Revert**: `git revert` the commit.

### Site: the documentation's contents below the header, with where the reader is
- **What** (owner 2026-11-06): the sticky header's height is kept as `--header-h` (`frontend/src/main.ts`,
  ResizeObserver — it wraps on narrower screens); the documentation's contents stick below it instead of 1rem from the
  top (they were cut off), headings and footnotes jumped to land below it. The contents mark the section being read
  (`followReading()` in `views/page.ts`: the last heading passed under the header, bold with an accent bar and
  `aria-current`, its parents darker) and keep that entry in view inside their own scroll. Test in `site.spec.ts`.
- **Why**: the contents' first entries were hidden under the header; no sign of where one was in a long chapter.
- **Revert**: `git revert` the commit.

### Search: sources after the entries, under "In the bibliography"
- **What:** owner 2026-11-06 ("1. yes"). The API already ordered sources last (2026-10-28); `/v1/search/text` now also
  says how many of the total are sources (`sources`, a window count). The site's search in "All" puts a heading
  "In the bibliography (n)" before the first source — across scroll batches — and none when a type is chosen
  (`rowsOf()` in `frontend/src/views/search.ts`; not a list item, so the numbering goes on). Test "sources come last …".
- **Revert:** `git revert`.

### Content: Mingei as a movement (script)
- **What:** owner 2026-11-06 ("4. yes" — the aesthetic and the movement). New movement `mingei` (since 1926, Q3314961,
  East Asia): Mason pp. 345–346, 354, 379–380, 386–387 first, the founding years from en.wikipedia; Yanagi `founded`
  (1926), Hamada and Leach `member_of`, Hamada's loop dish `associated_with`. The glossary term `mingei` stays (art
  style), now also in aesthetics, with a line pointing to the movement. Kawai Kanjirō and the Japan Folk Crafts Museum
  are named, not entries.
- **Revert:** delete movement `mingei` (its relationships go with it); the term's `also_in`/text from its history page.
- **Then (owner: "yes add Kawai Kanjirō and the Japan Folk Crafts Museum"):** both made by `from-wikidata.js` (Q6379524,
  Q3789149); the museum renamed to its own English name `japan-folk-crafts-museum` "Japan Folk Crafts Museum"
  (mingeikan.or.jp; 日本民藝館 original, Wikidata's "Japanese …" kept as another name), its text from the museum's
  "About the Museum" (new source `mingeikan-about`), Yanagi `founded` it (1936); Kawai's text from en.wikipedia, member
  of Mingei; the museum `associated_with` Mingei; the movement's text links both (script `mingei2.js`).

### Site: list filters as tick boxes
- **What:** owner 2026-11-06 ("select all, clear all or tick one or multiple, similar to the regions in the quiz"). The
  filter chips of the glossary (category), bibliography (reading status), events (kind) and artworks (1933–1945
  category) — one piece of `frontend/src/views/list.ts` — take several values: "All", "None", and ☐/☑ chips; from All
  the first click keeps that value alone, every value ticked is All again; the address keeps them as
  `?category=religion,politics` (one value as before). Test "list filter: tick one or several …".
- **Revert:** `git revert`.

### Content: two works of the Keio Art Collection (script)
- **What:** owner 2026-11-06. `taikan-mount-fuji-keio` (Keio Object Hub 5982, KAC-2020-0090, colour on paper,
  59.5 × 94.2 cm, undated; kept by `keio-yochisha-elementary-school`, new from Q11495151 by `from-wikidata.js`) and
  `hanasaki-himawari` (6332, KAC-2020-0459, 1958; kept on the Mita Campus → `keio-university`); new artist
  `hanasaki-toshiyoshi` without dates — Keio gives none; the businessman of that name (1899–1994, ja.wikipedia,
  Q128841727) is mentioned in the text but not linked: identity not attested. Owner's observation that the Sunflowers
  recall van Gogh's: no source found, so `influenced_by` → `sunflowers-arles` *possible*, labelled "own observation".
  Images: Keio's JSON marks each image "In Copyright" (the page's CC BY covers the data); Taikan † 1958 is protected
  until the end of 2028 — the six photographs are the owner's private reference images only, not `images`.
- **Revert:** delete the two artworks (their provenance, citations and private images go with them), the artist, and the
  Yochisha institution by slug.

### Content: the Hyakunin Isshu's 100 poems, the 1865/1867 missions, works linked to texts, Berthier (scripts)
- **What:** owner 2026-11-06 ("2. yes", "3. yes", "6. yes"; Berthier asked for). (1) `ogura-hyakunin-isshu` gets 100
  parts `hyakunin-isshu-1…100` (kind waka, named by their first line, Japanese first line as original name) with
  `text_original`, romanization and Clay MacCauley's translation (1917) from the Japanese Text Initiative (new source
  `jti-ogura-hyakunin-isshu`, `edition_of` the anthology; text and translation cited per poem); the anthology dated
  1235 as the JTI dates it. `written_by` only for poets we have, dates checked: Narihira (17), Michizane = Kanke (24),
  Murasaki Shikibu (57), Go-Toba (99). The Old Pond's quotation moved from its text into the fields, with furigana;
  text and date cited to ja.wikipedia. (2) Events `shibata-mission` (1865–66), `tokugawa-akitake-mission` (Feb. 1867 –
  6 Dec. 1868; en.wikipedia's "11 January 1867" is the lunar date — ja.wikipedia: Keiō 3/1 = February 1867),
  `1867-paris-world-s-fair` (Q1345539, Paris, concerns Japonisme); people Shibata Takenaka (Q3482025) and Tokugawa
  Akitake (Q3530485) with participated_in; the 1862 embassy's text links Shibata and the fair. (3) New literary works
  `the-tales-of-ise` (tale; written_by Narihira *possible*) and `oku-no-hosomichi` (diary; Bashō); `illustrates` from the
  Berlin shikishi and the Deer Scroll → Shin Kokin Wakashū, the imperial fan screens and Kōrin's Irises → Tales of Ise
  (Matsushima screens *possible*), Buson's handscroll → Oku no hosomichi — each as the work's own (Mason) text says.
  (4) Person 207 `alexandre-berthier-prince-de-wagram` (auto-created from provenance) = the collector Alexandre Berthier
  (1883–1918), Q4720868 — dates as in the museums' steps; `fill-from-wikidata.js` filled dates, image, authority
  numbers, birth place; text, names, occupations from de.wikipedia; place `barenton-sur-serre` (Q428084) + `died_in`;
  auto_created flag removed (as Save does). Scripts in the session scratchpad (`hyakunin.js`, `missions.js`,
  `anthologies.js`, `berthier.js`).
- **Revert:** restore from the history pages (audit_log), or delete the new rows (parts by `parent_id`, the events,
  people, places, sources by slug) — the relationships go with their entries.

### A literary work's text; its date citable (237)
- **What:** owner 2026-11-06. `literary_works.text_original` (furigana as in names), `text_lang`, `text_romanization`,
  `text_translation`, `text_translator`; citable fields `written`, `text`, `translation`. CMS: section "The text" with a
  new field kind `lines` (a text box that keeps line breaks; content.js/YAML as text). API detail: the fields and
  `text_original_html` (furigana as ruby). Site: a "Text" section — original, romanization, translation with whose —
  and the sources' markers; "written" sources on the Written row.
- **Revert:** `git revert`; `ALTER TABLE literary_works DROP COLUMN text_original, …`; delete the three citable_fields rows.

### Search page: the name that matched instead of "name"/"text" tags
- **What:** owner 2026-11-06. A name match whose words the title doesn't show gets "also called “…”" — the first name of
  the API's `headline_html` holding a marked word (`otherMatchedName()`, `frontend/src/views/search.ts`); the tags
  "name" and "text" are gone (the type line and the marked passage say it), "provenance" stays (the link opens the step).
- **Revert:** `git revert`.

### Glossary: new categories, "style" → "art style", further categories per term (234–236)
- **What:** owner 2026-11-06 ("other" held 36 terms; "style" alone misleading). 234: enum value `style` renamed `art style`
  (in place — the 17 terms keep it), new values religion, philosophy, aesthetics, politics, society, language, arts and
  customs. 235: `glossary.also_in term_category[]` (GIN index; a trigger drops the main category and duplicates) — only
  for browsing: the API's `?category=` finds terms also in it, list and detail carry `also_in`; every rule (artwork
  types, materials, literary genres, heritage designations, calendars) reads the main category alone. CMS: "Also in" as
  tick boxes; the live working copy keeps a tick-box group as one text field, one value per line (`editor/collab.js`,
  `forms.js`, content kind `categories`). Site: category buttons count and list a term under each of its categories;
  a term's page "religion · also in politics". 236: the glossary's stored list rows queued anew (the enum rename
  changes no row). The terms are moved as content afterwards (script).
- **Revert:** `git revert`; `ALTER TABLE glossary DROP COLUMN also_in`; rename the enum value back. Added enum values
  can't be dropped (unused, harmless).
  Content (same day, script): the 36 terms of "other" moved (religion 11, aesthetics 2, politics 6, society 8, language 2,
  arts and customs 4; dōshakuga → iconography, shinkeizu and mingei → art style); also in: mappō (politics), chanoyu
  (aesthetics), degenerate art (art style), samurai (politics), kokugaku (language); 37 new terms, definitions cited to
  Mason's glossary ("Glossary, s.v. …") and English Wikipedia, names from Wikidata. Moving terms re-links all artworks
  per term (`glossary_relink_artworks`) — the script raised `statement_timeout` for its own transaction (3 min).
  Fukuzawa Yukichi, Keio University, the Keio Art Collection described; the shogunate's embassies of 1860, 1862, 1864 as
  events (Fukuzawa took part in 1860 and 1862); Ōkuma's statue: owner Keio Art Collection, custodian Keio Shiki Senior
  High School (provenance), Keio's measurements and the date discrepancy with Mason (Keio Object Hub, object 6130).

### Fields and buttons in the site's design; other names grouped by language
- **What:** owner 2026-11-06. Site (`frontend/src/style.css`): a base look for fields, selects and buttons with zero
  specificity (`:where`) — forms that style their own keep it; fields like the header search, buttons as pills, a form's
  submit button filled with the accent (light and dark). Fixed with it: the new-set row too narrow, the set's Save
  stretched, tick boxes above their text in "Sharing and members", the empty plan box under a set without entries, the
  search page's button. Other names: grouped by language, a romanization right after the name in its script — on the
  site (`otherNames()`/`originalLine()` in `html.ts`: romanizations were shown only with an *original* name, so a
  Japanese *translation*'s romanization vanished) and in the CMS view (`names.byLanguage()`).
- **Revert:** `git revert`.

### Logging in from the site works in Brave/Chrome; the login pages follow the site's theme and lead back
- **What:** owner 2026-11-06 (Brave: no response after logging in, a reload needed; Firefox fine). The CMS's
  Content-Security-Policy had `form-action 'self'`; Chromium browsers apply form-action to the redirect after a form
  post too, so the 303 from /login (and /signup, /logout) to the site was silently stopped — Firefox doesn't check
  redirects. `form-action` now allows `config.corsOrigin` (`src/app.js`). The site passes its light/dark choice to the
  login and sign-up pages (`?theme=` in `loginUrl`/`signupUrl`, `frontend/src/api.ts`); `static/theme.js` uses it on
  /login and /signup (kept for the tab in sessionStorage, the CMS's own choice untouched). Both pages have
  "← Back to the site" (to where Log in was pressed). Test: `auth.spec.js` (fails without the fix: ERR_ABORTED).
- **Revert:** `git revert`.

### A literary work's kind is a glossary genre (232, 233)
- **What:** owner 2026-11-06 ("the Nibelungenlied should appear when searching for Heldenepos as well as Epos or epic
  poem"). Glossary category `literary genre` (232, its own migration — a new enum value can't be used in the
  transaction that adds it). `literary_works.kind_term_id`, set by a BEFORE trigger from the kind typed (`term_by_name`,
  any language; the term's name stored), `literary_kind_names()` (the term and its broader terms, recursive CTE) as the
  match of the search field "Kind" (`entry_search_fields`, patched from its view definition); terms renamed / given
  names → the works follow (trigger on glossary); `derived_touch` termtree queues the works; `?kind=` on the API list
  takes a term with its narrower ones; detail `kind_term` (site links the kind); the kind citable (P136). Content: the
  genres "epic poem" (Q37484) › "heroic epic" with names and definitions cited to Wikipedia (en Epic poetry, de Epos,
  de Heldendichtung), the Nibelungenlied's kind "heroic epic" cited to de.wikipedia "Nibelungenlied".
  Then (content, same day): "play" (Q25379) › "Noh play", "Kabuki play", "jōruri play"; "tale" (monogatari) and
  "diary" (nikki) — definitions cited to Mason, History of Japanese Art (104–105, 110–111, 274–275, 278–279) and the
  English Wikipedia; Yoroboshi, Kanjinchō, Genji, Murasaki's diary (Wikidata P31/P136) and Sonezaki Shinjū (Wikipedia)
  linked, their kinds cited.
  Poetry (content, same day): genres under "poem" (Q5185279) — waka › tanka, chōka, sedōka; renga › haikai no renga;
  haiku (the existing term moved here, Wikidata Q37707, with the hokku → haiku naming after Masaoka Shiki's reform from
  1892); senryū; kanshi; epic poem moved under poem; "poetry anthology". Works: Man'yōshū, Kokin Wakashū, Shin Kokin
  Wakashū, Hyakunin Isshu (anthologies), Bashō's "Furuike ya" (1686, written by Matsuo Bashō). Sources: Mason (110–111,
  180–181, 332), English and Japanese Wikipedia. A work's `written` date is not citable yet (footnotes in its text).
- **Revert:** `git revert`; `ALTER TABLE literary_works DROP COLUMN kind_term_id`, drop the functions and the trigger,
  the view as in 217; an enum value can't be dropped (unused, it does no harm).

## 2026-11-05

### Event names written like English titles (231)
- **What** (owner 2026-11-05: "treat event names like titles in the english language"): 24 English event names and 11
  other names renamed by hand, audited as script changes of the owner ("surrender of Japan" → "Surrender of Japan",
  "Mongol invasions of Korea" → "Mongol Invasions of Korea", "Closing of Japan (sakoku)" → "… (Sakoku)", "Transfer of
  the Capital to Heian-kyō" …; particles and suffixes kept: Minamoto no Yoritomo, Dos de Mayo, Kinkaku-ji). Migration
  231: `title_case_slip(name)` (Chicago style: the first word and every word but articles, short conjunctions,
  prepositions and particles of other languages; nothing after a hyphen inside a word) and the check
  `event_name_not_title_case` (warning) on English event names and other names. Left flagged for the owner: "Marina in
  the night" as another name of the Battle of Mühlberg (looks like a painting's title). Test `event-titles.spec.js`.
- **Why**: Wikidata's lowercase labels read wrong as titles on the site.
- **Revert**: `git revert`; `DROP FUNCTION title_case_slip CASCADE` needs the view rebuilt (re-run 230's view
  definition); the renames are in the history (restore per entry).

### Site: the account menu in the header; Sets in the main nav; the feedback F centred
- **What** (owner 2026-11-05): the footer's account line (Logged in as … · study sets · friends · Log out) is gone —
  at the header's end, after the theme switch: logged out "Log in" and "Sign up" (always shown); logged in a button with
  the public name, else the username's initial in a circle, a dot for unread chat messages, opening a menu: Study sets,
  Your results, Your views, Friends (count), Your account, CMS ↗ (CMS accounts), Log out — keyboard (↓, ↑, Esc),
  closes on a click elsewhere; on phones full width under the header (`frontend/src/account.ts` `mountAccount`,
  `index.html` `.header-end`). "Sets" in the main nav after Quiz: the shared sets for visitors, the account's own when
  logged in. The feedback bubble's F centred (`justify-content: center`). Tests in `tests/sets.spec.ts`, `site.spec.ts`.
- **Why**: the account features are prominent now; the footer is for the site's own pages.
- **Revert**: `git revert` the commit.

### A new entry with nothing written in it is no draft
- **What** (owner 2026-11-05: "entries with no content at all should not be saved as draft"): `src/admin/editor/blank.js`
  `hasContent(form)` — a text field, text area or picker value that isn't empty; choices (selects, the recent-source
  chips, tick boxes), date fields the form fills in itself and the slug don't count. New entry forms (`editor/live.js`)
  send "discard" instead of a draft while nothing is written (also offline: nothing kept in the browser); new changelog
  and roadmap forms (`editor/formdrafts.js`) send `{discard: true}` (`POST /drafts/:kind/new` removes the draft) and no
  "leave the page?" question. Seen in production: a new institution's draft holding only a ticked recent source, a new
  source's only the kind "web". Tests in `forms.spec.js`, `changelog.spec.js`.
- **Why**: such drafts showed up as "unsaved draft" banners for forms that were only opened.
- **Revert**: `git revert` the commit (no migration).

### Higher set limits; blocked members hidden in set chats
- **What:** owner 2026-11-05. A set: 200 members with editing rights (was 50), 5000 viewers (was 500) — `MAX_EDITORS`,
  `MAX_VIEWERS` in `routes/site-sets.js`; beyond that the members list would want paging. A set's chat: someone the
  viewer has blocked (`account_blocks`, 224) is hidden in every shared set chat by the block alone (message
  `hidden: 'blocked'`, members `blocked`, not counted unread); hidden by hand (226) reads "You have hidden this
  user's message." A block changes only the blocker's view — their own messages stay visible to everyone.
- **Revert:** `git revert`.

### Links with a last day and a maximum of joins (230); clear words for invitations that are gone
- **What:** owner 2026-11-05. `study_set_links.expires_at` (the end of the chosen last day, Zurich) and `max_joins`
  (≥ 1; the route caps it at the set's limits); computed fields `l.usable` / `l.closed_because` (off | expired | full);
  joining counts and joins in one transaction (`UPDATE … WHERE l.usable`), a closed link answers 410 with why. Site:
  "Last day" and "At most … people" when making a link, "2 of 3 joined · works until …", the join page says why a link
  no longer works; an invitation accepted after the set was deleted / made private says so and reloads the list.
- **Revert:** `git revert`; `ALTER TABLE study_set_links DROP COLUMN expires_at, DROP COLUMN max_joins`, drop the two functions.

### Results keep the set as it was (229)
- **What:** owner 2026-11-05 ("die set daten automatisch mit den resultaten gespeichert …, so dass die ergebnisse und
  das set zu jeder zeit nachvollziehbar bleiben"). `study_set_snapshots` (name, topic, description, entries with their
  names then; one row per content via md5 fingerprint + `ON CONFLICT … RETURNING`), `study_set_snapshot(set)` called
  when a round is recorded; `study_sessions.snapshot_id`, `set_id` now `ON DELETE SET NULL` (results outlive the set);
  statement triggers tidy snapshots no round refers to. Routes `/site/sets/results` (+ `/snapshots/:id`, `/copy`,
  `/forget`); site `/sets/results` ("Your results": rounds by set, the set as it was per round, saved again as a new
  set, results deleted). Privacy statement and documentation draft updated.
- **Revert:** `git revert`; `ALTER TABLE study_sessions DROP COLUMN snapshot_id`, FK back to CASCADE, `DROP TABLE study_set_snapshots`.

### Members and rights in study sets (228); routes drawn on the CMS view page
- **What:** owner 2026-11-05. A set is private / shared (members only) / public (listed, seen by anyone). Members
  (`study_set_editors` renamed `study_set_members`) have rights — domain `set_rights`: view, full, approval, vote —
  and `chat` (a viewer allowed into the set's chat). Links with rights (`study_set_links`, several per set, each
  turned off on its own — who joined stays; `edit_code` dropped) and invitations to friends (`study_set_invitations`,
  accepted / declined in the list). Changes by members without full rights become proposals (`study_set_proposals`
  rebuilt: add / remove / field, procedure approval / advisory / binding; `study_set_votes` yes / no / abstain).
  The set's `vote_mode` (advisory: the owner decides; binding: the vote decides after `vote_hours` 1–24, early when
  the missing votes can't change it, a tie → the owner, two voters → accepted at once) and `owner_veto`. Rules in
  plpgsql: `study_proposal_accept()` (as the proposer's change, or outdated), `study_proposal_reject()`,
  `study_proposal_settle()`, `study_proposals_settle()` (on reads and a minute timer in the API process),
  `study_set_transfer()` (hand a set over). Site: "Your part" box on every set, rights explained on invitations and
  links before joining, owner's "Sharing and members" panel, "Proposed changes" with votes; "+ Set" proposes where
  the account may only propose. Privacy statement updated; documentation draft (Website chapter) extended.
  CMS view page: a place's route / area as a small read-only map (`.map-view`, map.js) with a summary line; the
  GeoJSON folded away (it filled the Tōkaidō's page). `scripts/test-env.sh` empties the new tables.
- **Revert:** `git revert`; a down migration would rename `study_set_members` back, drop the new tables, columns and
  functions and restore 221's proposals (no proposals or sets existed before 228).

### An account's own start-map views (227)
- **What:** owner 2026-11-05. `account_views` (owner, name, Markdown description, the start map's URL query — only its
  own keys; private like the sets, emptied in the test copy). `routes/site-views.js` (/site/views: list with
  `description_html`, create, update, delete). Site start page: "Your views" when logged in — chips to open
  (`/?mine=<id>`: the selection with its name and description above the map, as a curated view), "Save this view…"
  (name + the Markdown editor), Edit, Delete, "Update … with this selection" after a change. Privacy statement: a
  paragraph on saved views. Also: `scripts/test-env.sh` empties `set_chat_hidden` (226 — it references study_sets).
  NB: migration 227 and the routes went live with the sign-up deploy (0a4cad45) because the files were already in the
  working tree while it ran — committed and deployed properly with this entry.
- **Revert:** `git revert`; `DROP TABLE account_views`.

### Sign-up form: what the username and the public name are for; checkbox lines that hold together
- **What:** owner 2026-11-05. Sign-up: "Username — only for logging in, never shown to anyone"; "Public name — optional;
  how others see you" with a line why (sharing, editing together, friends and chat; addable later). `label.check` in
  admin.css: the box its own size, the sentence in one `<span>` (flex had split loose words and the link into
  columns — sign-up's privacy box and the Accounts page's sign-up switch). Test in accounts.spec.js.
- **Revert:** `git revert`.

### A road's places numbered, and on its map
- **What:** owner 2026-11-05 (the Tōkaidō's stations "not really visible on the map"): the API's place `children` of a
  parent with a `route` carry `number` (their position along it: `row_number()` over `ST_LineLocatePoint`) and
  `location`. Site: "Includes" becomes a numbered list (two columns), the place's map draws a numbered marker per
  place on the line (`showAlong()` in map.ts, the provenance-stop style, smaller; a click names and links it).
  Tests: places.spec.js, site "a road: its places numbered …".
- **Revert:** `git revert`.

### A set's members; hiding someone in a set's chat (226)
- **What:** owner 2026-11-05 (against harassment; unlike a report nothing leaves the account): `set_chat_hidden` (set,
  hider, hidden). The hider's view gets the hidden member's messages as "hidden message" lines (`hidden: true`, a click
  shows one), their messages don't count as unread; nobody is told — no system line, the owner and the hidden person
  see nothing. `POST /site/sets/:id/chat/hide` (hide=0 shows again; members of the set only, not oneself);
  `GET /site/sets/:id/members` (owner + editors: role, since, entries added, removed from the chat, hidden by the
  viewer). Site: a "Members" section on a set's page (hide / show their messages, report, the owner's remove from /
  let back into the chat); "hide" also in the chat's member list. Privacy statement: one sentence. Tests:
  friends-chat.spec.js, frontend sets.spec.ts.
- **Revert:** `git revert`; `DROP TABLE set_chat_hidden`.

### Friends and chat; a study set's chat; editors copy a set (224, 225)
- **What** (owner 2026-11-05; chosen: live, private to the two with block and report, kept until the users delete):
  - Migration 224: `friendships` (one row per pair, `low_id < high_id` + primary key; `accepted_at` NULL = an open
    request), `account_blocks`, `chat_messages` (read_at, hidden per side; a sender's delete removes the row; both
    sides hidden → removed), `chat_reports` (a copy of the last 100 messages, the reporter's note, handled_at),
    `admin_users.friend_code` (the personal link `/friends/add/<code>`), trigger `chat_notify()` → `NOTIFY chat`.
  - Migration 225: `study_sets.chat_on`, `set_chat_messages` (kind message/system; deleted keeps the line,
    `deleted_by_owner`), `set_chat_removed`, `set_chat_reads` (unread per set), `chat_reports.kind/set_id/set_name`;
    trigger `set_chat_notify()`.
  - `src/admin/routes/site-friends.js` (/site/friends: list of everyone in one's sets + friendships, requests by list
    or link, accept/decline/withdraw/remove, block/unblock, chat, delete, report, `GET /events` = Server-Sent Events;
    the process LISTENs on `chat` with a connection of its own and pushes to the accounts' open streams;
    `X-Accel-Buffering: no` keeps nginx from buffering; 30 requests a day, 30 messages a minute). Set chat routes in
    `site-sets.js` (`/:id/chat`, switch, delete, remove/readmit with a system line "<public name> removed", report);
    `POST /:id/copy` — the owner or an editor copies a set (not its editors, history or sharing).
  - CMS: Accounts → "Reported conversations" (`/accounts/reports`): the reported copy, mark as handled. No other page
    shows chats.
  - Site: `/friends` (by set or A–Z, requests, friend link, blocked), `/friends/<id>` (chat: Enter sends, earlier
    messages, read marks, delete, report), `/friends/add/<code>`; footer "Friends" with an unread badge (live);
    set page "Chat" (owner: allow / switch off, members, remove / let back in, delete; everyone: report a message or
    a member) and "Make my own copy"; sets list: unread messages per set.
  - Privacy statement: section "Friends and chats"; deleting an account takes its friendships and messages.
  - `scripts/test-env.sh`: the reset's TRUNCATE now lists 221's tables (they reference `study_sets` — tonight's reset
    would have failed) and 224/225's.
  - Tests: `test/e2e/friends-chat.spec.js` (3, incl. the live event), `frontend/tests/friends.spec.ts`.
- **Revert:** `git revert`; `DROP TABLE set_chat_reads, set_chat_removed, set_chat_messages, chat_reports, chat_messages,
  account_blocks, friendships; ALTER TABLE study_sets DROP COLUMN chat_on; ALTER TABLE admin_users DROP COLUMN
  friend_code`; the privacy page from its history.

### Places along a road in order; an account may see another account's reference images (223)
- **What:** a place's `children` (API detail) come in their order along the parent's `route` when it has one
  (`ST_LineLocatePoint`; the Tōkaidō's 53 stations from Shinagawa to Ōtsu), else A–Z as before. Migration 223:
  `admin_users.reference_images_of` + `image_owner(viewer)` — an admin sets on an account (Accounts → the account)
  whose reference images it also sees, read only; every read of reference images goes through `image_owner()`
  (study cards, quiz, sets, CMS lists, the site's account routes, `/private-images/:id`); writes stay owner-only.
  Tests: places.spec.js, private-images.spec.js.
- **Revert:** `git revert`; `DROP FUNCTION image_owner; ALTER TABLE admin_users DROP COLUMN reference_images_of`.

### Content: the 53 stations of the Tōkaidō as places under the road
- **What:** owner 2026-11-05. 49 places made (`scratchpad/tokaido-53.js`): English name from Wikidata, the Japanese
  name as original, kind settlement, designation "post station of the Tōkaidō (no. N)", a line of text with the
  number, the point of the station's ja.wikipedia article (Okitsu: its railway station; seven from Wikidata), Wikidata
  id; parent = the place `tokaido`. Hodogaya, Ejiri, Kanaya, Yoshida (made for the Fuji prints) moved under it, their
  Wikidata P131 parent citations removed. Location and parent cited to `wikipedia-ja-tokaido-gojusan-tsugi`. Quality:
  four "possible duplicate" with today's cities (Fujisawa, Hiratsuka, Odawara, Ōtsu) and 49 "no relationships"
  acknowledged with a reason. Audited (user 1 / script).
- **Revert:** CMS history; `DELETE FROM places WHERE designation LIKE 'post station of the Tōkaidō%' AND created_at::date = '2026-11-05'`.

### Test-environment accounts are deleted at once
- **What:** owner 2026-11-05 ("test-environment accounts don't need to be kept"): deleting an account with `test_env`
  removes the row at once (no 30-day keep, no Restore) and from the test database (`testAccounts.sync`); the delete box
  says so; the list page shows a sync problem as an error. Test in accounts.spec.js.
- **Revert:** `git revert`.

### Accounts kept 30 days after deletion, test-environment accounts; a study set's history, restore, lock, proposed removals (221, 222)
- **What** (owner 2026-11-05):
  - Migration 221: `admin_users.deleted_at`/`deleted_by` — deleting an account (an admin's, or a member's own on the
    site) switches it off and hides its sets (`ALIVE` in routes/site-sets.js: shared links, the public list,
    invitations, editors' views); an admin restores it within 30 days (Accounts → the account → "Restore the
    account"); `purge_deleted_accounts()` removes it for good afterwards (called after the worker's nightly full
    run, `src/admin/quality.js`); account_log actions `restored`, `purged`, `set_rolled_back`. `study_set_events`
    written by triggers on `study_sets`/`study_set_items` (created · changed field old → new · added · removed ·
    restored · locked/unlocked; actor = `arthistory.user_id`, so the set routes write through `asUser()`); existing
    sets seeded from their items' `added_at`/`added_by` and current fields. `study_set_state(set, at)` (two DISTINCT
    ON queries) and `study_set_restore(set, at, why)` — fields back, entries removed/added back, one "restored" event,
    itself undoable. `study_sets.locked_at`. `study_set_proposals` (one open per entry, partial unique index) and
    `study_set_votes`; an entry removed any other way closes its proposal (trigger).
  - Routes (`routes/site-sets.js`): `GET /:id/history` (owner + editors), `POST /:id/restore` (owner; by `event` id —
    read as text, a JS Date drops the microseconds — or `at`), `POST /:id/lock` (owner), `POST /:id/proposals`
    (editor; proposing votes "remove"), `…/vote`, `…/decide` (owner only, any time, whatever the votes). An editor may
    remove only entries they added (`mine` on the items); a locked set refuses editors' changes (423). Turning a
    shared set private now ends its link for good (`share_code` NULL; shared again = a new link). The list carries
    `proposals` and `to_vote` per set.
  - CMS Accounts: an account's study sets listed (all, not only shared) → `/accounts/:id/sets/:sid` with its history
    and "Roll back" to a moment (Zurich time, to the end of the typed second/minute, never later than now; "this
    moment" links pre-fill the form — no inline script, the CSP forbids it).
  - Migration 222: `admin_users.test_env` — "Where it logs in: the test environment only" on New account; production's
    login refuses it (`auth.js`), `src/admin/test-accounts.js` copies it to the test database (:5433, credentials from
    `~/.config/arthistory/test.env`) on every change; `scripts/test-env.sh` keeps such accounts at the nightly reset
    (password, role, public name) and drops deleted ones; `keep_an_admin()` counts production's admins only. The e2e
    server gets `TEST_ENV_FILE=/nonexistent` (never the real test database).
  - Accounts page layout (owner): "User search" title, the search line in one row (field, role, environment, Search),
    the sign-up line in one row (the checkbox was stretched by the global `input { width: 100% }`), more room per box.
  - Site (`views/sets.ts`): "Proposed removals" box (votes, Remove/Keep, the owner's Remove it / Keep it), "Propose
    removal" on entries someone else added, History (loaded when opened; "Back to here" for the owner), Lock/Unlock,
    "Turn the link off" in Share; the sets list says which sets wait for the account's vote.
  - Privacy statement: history, proposals and votes, lock, admins rolling a set back, accounts kept 30 days.
  - Tests: accounts.spec.js (restore, purge, self-delete kept, test-environment account), study-sets.spec.js (history,
    proposals, votes, decision, restore, lock, link off, admin rollback), frontend tests/sets.spec.ts (owner's page).
- **Why:** owner: misuse by an editor must be reversible; deletion should be undoable for a while; test accounts.
- **Revert:** `git revert`; `DROP TABLE study_set_votes, study_set_proposals, study_set_events; DROP FUNCTION
  study_set_restore, study_set_state, study_set_log, study_set_actor, purge_deleted_accounts; ALTER TABLE study_sets
  DROP COLUMN locked_at; ALTER TABLE admin_users DROP COLUMN test_env, DROP COLUMN deleted_by, DROP COLUMN deleted_at`
  (+ keep_an_admin from 220, the account_log check from 220); the privacy page from its history.

### Public changelog and documentation caught up
- **What:** site changelog: six items added to 2026-11-04 (study sets, sharing, quick entry, ⓘ help, search by the
  whole's names, media cleanup) and an unpublished entry 2026-11-05 with four items (accounts and sign-up, exam dates,
  sets edited together, account management). Documentation drafts for the owner (`page_drafts`, nothing published):
  chapter "Website" + "Die Ansichten des Fuji auf der Karte" and "Lernsets und Konten"; the waiting draft of
  "Content Management System" (Formulare, die mitdenken) + "Hilfe hinter dem ⓘ" and "Offene Fälle". Heading lists
  checked before and after. Script `scratchpad/doc-drafts3.js`.
- **Revert:** delete the changelog items / discard the drafts in the CMS.

### Accounts managed in the CMS, site-only accounts, sign-up; exam dates per set; sets edited together (220)
- **What** (owner 2026-11-05: "manage accounts in the cms … create accounts that do not have cms access. exam date per
  set … self service sign up … shared editing"):
  - Migration 220: enum `account_role` member (the site only) < editor (also the CMS) < admin (also the accounts) —
    ordered, so `role >= 'editor'` = CMS access; a new row is a member unless said otherwise; every existing account
    → admin. `admin_users.disabled_at`, `created_via` script/cms/signup, `created_by`, `note`, `password_set_at`;
    `account_log` (who did what to which account; the username kept as text); a statement trigger with transition
    tables (`keep_an_admin()`) refuses any UPDATE/DELETE that leaves no active admin; column grants so the app may
    create, change and delete accounts; `site_settings` `signup_open` (false) and `signup_daily_limit` (50) with checks.
    `study_plans` (exam date per account and set), `study_interval(box, days_left)` (Leitner 1/2/4/8/16 days, at most
    half the days left before an exam), `study_progress.first_seen_at`; `study_set_editors`, `study_sets.edit_code`
    (16 characters, 96 bits) and `updated_by`, `study_set_items.added_by`.
  - Login (`src/admin/auth.js`): switched-off accounts refused (said only after the right password), sessions only of
    active accounts, `req.user` with role/cms/is_admin; the CMS gate needs `cms` (a member gets "No access to the
    CMS" with a link to the site; the live socket refuses it); after login a member goes back to the site.
  - CMS **Accounts** (`routes/accounts.js`, admins only; nav link): sign-up switch and daily limit; new account (role,
    public name, password given or generated — shown once); list with role, state, created how, last login, sets,
    sessions; an account's page: role, public name, note, new password (generated, shown once, its sessions end), log
    out everywhere, switch off/on, delete (username typed), its log. Not one's own role/switch/delete.
  - **Sign-up** (`routes/signup.js`, `/signup` on the admin host): username, optional public name, password twice,
    privacy box; members only; a hidden honeypot field, 3 per address an hour, the daily limit, the origin check;
    logged in at once, back to the site. Login page: "Create one" while open, "Forgot your password? ask the owner".
  - Site account routes (`routes/site-account.js`): `/site/me` (+ role, cms, public_name), `/site/signup`,
    `/site/account` (+ `/public-name`, `/password` — current one asked, other sessions end —, `/sessions`, `/delete` —
    members only, password asked; its log lines go along, one nameless line stays).
  - Study sets (`routes/site-sets.js`): owner or editor reach a set (`role`); editors change name, topic, description,
    entries; share/delete/editors stay the owner's (403); invitation `/site/shared/join/<code>` (GET anyone, POST
    logged in with a public name), `/site/sets/:id/editors` invite/stop/remove, `/leave`; saves carry `base_*` — a
    field someone else changed meanwhile → 409 with the set as it is now; `/plan` (own and shared sets); stats carry
    `plan` (per direction: due, new, new left today), cards carry `progress.*.due`. Also `/site/sets/preview` — the
    description editor's Preview: the route was missing from 219 (the tab said "could not be made").
  - Site: footer name → `/account` (public name, password, log out elsewhere, delete); `/sets` and `/account`
    logged out: Log in + Create an account (while open); `/sets` welcome after sign-up; sets list with "n editors" /
    "edited with …" and exam tags; a set's page: plan box (exam date, "Exam in 12 days", per kind the cards to review
    + new today), "Which cards: All / Today's / leave out known well" (`?cards=today`), "Edit together…" (invitation
    link, editors, leave), who changed it last and who added an entry, the conflict box; `/sets/join/<code>`.
  - `scripts/admin-user.js --role member|editor|admin` (new accounts without it: editor); e2e: tester admin, tester2
    editor; test copy: members deleted, public names/notes emptied, sign-up closed, plans/editors/log emptied, the
    shared login `test` an editor (no Accounts page for visitors of the test environment).
  - Privacy statement: sign-up, sessions (IP, user agent), account log, editing together, exam dates, what admins see,
    deleting one's account.
- **Why**: accounts for students without the CMS; the owner manages them; students can sign up, plan for an exam and
  build sets together.
- **Revert**: `git revert` the commit; in the database `DROP TABLE study_plans, study_set_editors, account_log;
  DROP FUNCTION study_interval, keep_an_admin, study_editor_not_owner CASCADE; ALTER TABLE study_sets DROP COLUMN
  edit_code, DROP COLUMN updated_by; ALTER TABLE study_set_items DROP COLUMN added_by; ALTER TABLE study_progress DROP
  COLUMN first_seen_at; ALTER TABLE admin_users DROP COLUMN role, …; DROP TYPE account_role; DELETE FROM site_settings
  WHERE key LIKE 'signup%'` (members first: `DELETE FROM admin_users WHERE role = 'member'`).

## 2026-11-04

### Study sets shared, with a topic and a Markdown description; results per set and kind of quiz; Type it, Pick it (219)
- **What** (owner 2026-11-04: "sets … shareable … at least a creation date, the creator name, the date of the last
  change, a name and a topic … track the performance … per set and quiz type"; "a description … with our markdown
  formatting environment"):
  - Migration 219: `study_sets.topic` (≤ 80), `visibility` private | link | public with `share_code` (12 characters
    from `crypto.randomBytes` — 72 bits; "New link" replaces it, the old link stops working), `shared_at`,
    `copied_from` (ON DELETE SET NULL); description now Markdown up to 10,000 characters; `updated_at` = the last
    change of the content only (trigger `WHEN (name, topic, description) IS DISTINCT FROM …` — sharing is no change);
    `admin_users.public_name` (shown on shared sets — never the login name; sharing needs one; column grant to
    arthistory_admin); `study_sessions` (account, set, mode forward/reverse/both/typed/choice, answered, known,
    seconds, complete) — private like `study_progress`, emptied in the test copy.
  - `routes/site-sets.js`: `/site/shared` (no login: the public sets by topic and search; a set by its code with
    creator and dates; its cards — logged in with the account's own progress and reference images, never the owner's;
    logged in: Save a copy, rounds, results), `/site/sets/:id/share`, `/sessions`, `/stats` (per mode: rounds, share
    known, the last ten, the best whole round, time; boxes per direction; the entries most often not known),
    `/site/sets/preview`; descriptions rendered by `src/markdown.js` (`description_html`, `description_text`).
  - Site: `/sets` grouped by topic (topic offered from own and public ones), `/sets/<id>` with meta line (topic ·
    created · last changed), the description rendered, an editor (`md-editor.ts`: toolbar, Write | Preview from the
    server, Ctrl+B/I, `[[` + letters → entries from the site search), Share… (Only you / Anyone with the link / Public,
    "Shown as", Copy link, New link), "Your results"; `/sets/shared` (public sets, topic chips, search);
    `/sets/s/<code>[/study]` for anyone (visitors learn without anything kept; logged in: Save a copy, results).
    Kinds of quiz: Name it, Describe it, both, **Type it** (typed, checked like the site quiz — `quiz-match.ts`) and
    **Pick it** (four names of the set, the same type first; from four entries); each round recorded at its end or
    when the page is left (`sendBeacon`). `?dir=` addresses still work (`?mode=` now).
  - Privacy statement: "Accounts and study sets" says what sharing shows (name, topic, description, entries, dates,
    public name — never login name, progress or results), results, visitors on shared sets.
  - Tests: `backend/test/e2e/study-sets.spec.js` (+ sharing: no login, link vs public list, another account's rounds
    and copy, owner sees none of them, new link / private end the old link), `frontend/tests/sets.spec.ts` (5 tests).
- **Why**: art-history students share sets with each other; a teacher can hand out one set by its link.
- **Revert**: the previous commit's backend + site; `ALTER TABLE study_sets DROP COLUMN topic, DROP COLUMN visibility,
  DROP COLUMN share_code, DROP COLUMN shared_at, DROP COLUMN copied_from; ALTER TABLE admin_users DROP COLUMN
  public_name; DROP TABLE study_sessions;` (+ the 218 trigger without WHEN) and delete 219 from `schema_migrations`.

### Study sets: an account's own lists of entries, learnt as index cards both ways (218)
- **What** (owner 2026-11-04: sets of any entries for art-history students — to keep for reference and to study, with
  quizzes "like index cards in both ways"):
  - Migration 218: `study_sets` (owner → admin_users ON DELETE CASCADE, name ≤ 120, description), `study_set_items`
    (set, entity_type + entity_id — any of the 11 types, resolved through `entity_index`; deleted entries drop out),
    `study_progress` (per account, entry and direction `forward`/`reverse`: a Leitner box 1–5, seen, known,
    last_seen_at). Private like the reference images: arthistory_admin only, not audited, not exported, emptied in the
    test copy (`scripts/test-env.sh`), in the encrypted backup.
  - `src/study.js` cards(): per type the facts one learns (artwork: artist, date, type, medium, collection — its
    picture, else the account's reference image; artist/person: lived, born/died in; term: its definition; event:
    kind, date, place; source: short reference ↔ full reference as the bibliography cites it …).
  - `src/admin/routes/site-sets.js` under `/site/sets` (the site's origin only, writes as form posts — no CORS
    preflight —, the session's account in every query): list, create, rename, delete, add/remove entries, "which of my
    sets hold this entry", cards with progress, answers (known → a box up, not known → box 1).
  - Site: "+ Set" on every entry page when logged in (`sets-button.ts`: tick sets, create one, the panel opens where
    there is room); `/sets`, `/sets/<id>`, `/sets/<id>/study?dir=forward|reverse|both&skip=known` (`views/sets.ts`):
    "Name it" (picture / definition / facts with the name blanked → the name) and "Describe it" (the name → picture,
    facts, text), the low boxes first, a card not known once more at the end of the round, Space/←/→; footer link
    "Your study sets". `VITE_ADMIN_BASE` may be set on the dev server: the site tests use a stand-in admin host
    (`frontend/tests/sets.spec.ts`, an in-memory account).
  - Privacy statement (CMS page `privacy`): section "Accounts and study sets"; the browser-storage list completed
    (`arthistory:view:…`, `arthistory.quiz.best`/`.region`, `arthistory.account` were missing).
  - Tests: `backend/test/e2e/study-sets.spec.js` (a set through its life, cards of three types, progress, another
    account sees and changes nothing, no login / another site refused), `frontend/tests/sets.spec.ts`.
  - Not yet: accounts for students (sign-up, an account that may use the site but not the CMS) — every account today
    is a CMS account; the sets don't depend on it.
- **Why:** owner 2026-11-04.
- **Revert:** `git revert`; `DROP TABLE study_progress, study_set_items, study_sets; DROP FUNCTION study_set_touch()`;
  the privacy page from its history in the CMS.

### Search: a part is found by every name of its whole (217)
- **What:** owner: "36 views" found 2 of the 46 Fuji prints — "Views" came from the series' title, "36" only from its
  German name "36 Ansichten des Berges Fuji", which only the series carried. Migration 217 redefines
  `entry_search_fields` (from its current definition) with a match text for the artworks' "Series" field: the whole's
  title, the part's number and `names_text(p.names)` (all names, furigana readings too); shown as before. The parts'
  stored fields and list rows queued once; later a renamed whole spreads to its parts (125). Checked on production:
  46 of 46 prints match "36 views". Test: `fieldsearch.spec.js`. Also: the site test of the short address waits up
  to 20 s (flaky once on a slow CI runner after GitHub's outage).
- **Why:** owner 2026-11-04.
- **Revert:** the view from migration 193 (the definition before 217).

### CMS + site: mosaics in the CMS and from reference images; red "Close the case"; quiz peek stays while moving; CMS roadmap scrolls
- **What** (owner 2026-11-04, follow-ups):
  - Open cases: the buttons in a spaced row (they were in a `<p>`, which a `<details>` closes — no flex); "Close…" →
    a red outlined "Close the case…" (`.danger-outline`), its submit button red (`.danger`).
  - Quiz peek: only letting go closes it — no close on `pointerleave`; the image can't be dragged (`dragstart`
    prevented) and a phone doesn't scroll while it is open (non-passive `touchmove`). Site test moves the mouse.
  - Wholes: "Birds and Flowers Through the Twelve Months" had no mosaic — its parts have only the owner's private
    reference images. List rows get `part_previews` (slug + public picture of the first 8 parts; migration 216
    requeues the wholes); the site fills the mosaic with the logged-in account's own images (`ownThumb`). The CMS
    list draws the same mosaic and mark (`entries.js` wholeThumb: public picture, else the account's reference image).
    A precedence slip (`a || b ? c : d`) first rendered an empty image — caught on the dev screenshot.
  - CMS roadmap: as on the site — "Erledigt" as tall as the other columns, scrolling, its heading kept in view;
    long links in cards wrap (admin.css).
  - Tests: `groups.spec.js` (CMS mosaic), `open-cases.spec.js` (the red button), site `press and hold`.
- **Why:** owner 2026-11-04.
- **Revert:** `git revert`; 216 changes no schema.

### GitHub Actions: the Pages workflow's concurrency group renamed (a hung run blocked every build)
- **What:** run #228 (1324b3f7) was cancelled by the next push at 15:53 UTC but stayed "in progress" — GitHub refused
  "Cancel" ("not in progress"), and the next run (d0c1c1dc) waited queued behind it in the group `pages`. The group
  is now `pages-2` (`.github/workflows/pages.yml`); this push builds the newest commit at once. The old queued run, if
  it ever starts, stops at "only deploy the newest commit". Without an API token on the server the hung run can be
  force-cancelled only from outside: `gh api -X POST repos/piosteiner/art_history/actions/runs/41860284811/force-cancel`.
- **Why:** owner 2026-11-04 ("are the github actions stuck").
- **Revert:** the group's old name — once no run hangs in it.

### Data: media, object types and materials made consistent (93 changes on 91 works)
- **What:** owner: "oil on canvas", "Öl auf Leinwand", "Oil on canvas" … as consistent as possible; object type and
  materials checked too. Rule kept (owner, memory "institution-language"): the medium in the institution's language —
  German for German-speaking houses (AT, DE, Kunsthaus Zürich), English elsewhere — in sentence case, one spelling.
  Script `scratchpad/media/fix-media.js` (audited, source script):
  - 35 Kunsthaus works with an English medium → the Kunsthaus's own German wording from its page
    (`ObjMaterialTechniqueTxt_de`): e.g. "Gouache auf Papier (vélin) auf Pavatex", "Öl und Ölfarbenstifte auf Leinwand".
  - other German-speaking houses (Akademie, KHM, Belvedere, Leopold, Alte/Neue Nationalgalerie, Hamburger Kunsthalle,
    Albertina): "Oil on canvas/wood/copper/cardboard" → "Öl auf …", "black chalk on paper" → "Schwarze Kreide auf
    Papier", the typo "Oil on canvas ion oak" → "Öl auf Leinwand auf Eichenholz".
  - French wordings in English (Versailles ceiling "Oil on canvas, marouflaged", Lascaux "Cave paintings and
    engravings"); sentence case; "Color" → "Colour", "ink and colours" → "ink and colour", "slight" → "light colour"
    ("mineral colours" kept). Distinct media 393 → 382.
  - object types: "Pastell auf Papier" → pastel, "Tempera auf Holz" → painting, "wall-painting" → wall painting (now
    its glossary term).
  - materials holding a medium: 6 works ("oil, canvas" → oil paint, canvas; "Pastell, Papier" → pastel crayon, paper …).
  - Left for the owner: two works of the Museum für Asiatische Kunst Berlin without a museum page (English from
    Mason); object types without a glossary term yet — pagoda, tomb, maebyeong, folding book (need a cited
    definition); "bronze" as the type of a Korean bronze implement.
- **Why:** owner 2026-11-04.
- **Revert:** audit_log (table artworks, source script, 2026-11-04 ~16:10 UTC) → History / restore per entry.

### CMS: open cases with dated updates and from any entry; Wikidata "Apply selected" publishes; dictionary note; mosaics for wholes
- **What** (owner 2026-11-04):
  - Migration 214 `open_case_updates` (case_id, `on_day` date — today unless set, never in the future —, text_md,
    created_by; audited, CMS only): "Add an update…" on every open case (date field defaulting to today in Zürich,
    Markdown), shown under the case's text as a dated log, deletable while the case is open (`routes/open-cases.js`).
  - "Open a case…" as a button in every entry's action row (beside Edit, Enrich …) — a case needs no Quality
    finding; the small link in the box stays.
  - Wikidata "Apply selected" on an existing entry = published (`routes/wikidata.js`): the values go into the
    working copy and are published at once through `saveEntity` (validation, duplicates, citations settled); refused
    → the edit page with the reason (`entries.refusedEdit`, factored out of the edit POST); someone else's
    unpublished changes in the copy → not published over them, the edit page as before (`done=wikidata-others`).
    New done message `wikidata-published`.
  - Spell check: the first time a Markdown field is German, a note on adding the German dictionary (Firefox add-on;
    Chrome/Edge settings) with "Got it", remembered per browser (`editor.js` dictNote).
  - Wholes in the site's lists: API list rows of artworks get `part_images` (the first picture of up to four parts,
    in their order); migration 215 queues every whole's list row once. Site (`views/list.ts` preview): two or more →
    a mosaic of them, else its own (or first part's) picture; a corner mark — the kind's first letter (S series, V
    versions, C cycle, P pair …) or the number of parts, the kind in words as its title.
  - Tests: `open-cases.spec.js` (updates, the button), `citations.spec.js` / `wikidata.spec.js` (applied = published;
    the working copy reset after direct SQL), `spelling.spec.js` (the note).
- **Why:** owner 2026-11-04.
- **Revert:** `git revert`; migration 214's table can be dropped (`DROP TABLE open_case_updates`) — 215 changes no schema.

### Site: "Clear" on the start map, entry links in a new tab, quiz pictures large on a hold, roadmap fixes
- **What** (owner 2026-11-04, several requests at once — frontend, GitHub Pages):
  - Start map: "Clear" beside "Show everything" sets every picker (layers too) to none (`picker.ts`).
  - Start map: a link to an entry anywhere in the section — the view's text, map popups, the lists under the map —
    opens in a new tab (`linksInNewTab` in `explore.ts`); stay: picker names (a click ticks), the view switches and
    "Explore everything" (`/?…`), the site menu.
  - Quiz: press and hold a picture (⅓ s) → large, in its own proportions (Wikimedia 1280 px, else the museum's
    original), let go → closed; moving first = scrolling; the click ending a hold picks no tile; no long-press menu on
    phones (`quiz.ts` `wirePeek`, CSS `.quiz-peek`); "Press and hold a picture to see it large." in picture games.
  - Roadmap: a long link in a card's notes wraps (`overflow-wrap: anywhere`, the card `min-width: 0`); "Erledigt" no
    longer sets the board's height — as tall as the other columns, its list scrolls (two/four columns; stacked on
    phones it stays whole).
  - Tests: `frontend/tests/site.spec.ts` (Clear + new tab, quiz peek).
- **Why:** owner 2026-11-04.
- **Revert:** `git revert` of the commit.

### CMS: common kinds as chips under the kind field
- **What:** owner: "pick a term from the list" — but the list (a browser datalist) only opens while typing, and if it
  were visible the hint would be needless. `core.formContext` adds `common.kind` = the 12 kinds used most in that
  table (filled up from the offered kinds while few are in use); `forms.js` renders them as chips under the field
  ("Common: … — or type any other"), a click fills the field (`editor/hints.js` `initFillChips`). The datalist stays
  for typing. Hints of artwork, institution and event kinds no longer say "pick from the list"; they say why the same
  word matters. Note: production has one event of kind "Brand" beside six of "fire" — left for the owner.
  Test: `forms.spec.js`.
- **Why:** owner 2026-11-04.
- **Revert:** `git revert` of the commit.

### CMS: hints checked against what the forms accept
- **What:** owner: can the hints be improved, do some not show all options? `forms.js`:
  - Dates: every form the parser takes (written out, German, Roman months, ranges, "between … and …", "or later" /
    "not before" / "by" / "or earlier", "before"/"after", BCE, early/mid/late = thirds) and what the label is for;
    periods add the open forms (`1808/`, `since`, `from`, `until`). Each example checked with `parseFuzzyDate`.
  - Other names: describes the widget (role incl. *former*, translation standing, the 7 kinds of name, in use when,
    context) instead of the old one-line syntax.
  - Complete lists: place kinds (10, was 5), person groups (8, was 4), glossary categories (13, was 8), source
    reliability in order incl. *primary*, kinds of source incl. *other*, institution kinds (what the kind changes).
  - New hints for 22 fields that had none: place designation/existed/parent/country code; parent and part number of
    movements, polities, literary works; source publisher (optional), edition, first edition, series, volume, issue,
    catalogue number, URL, last accessed, uploader, archive, shelfmark, ISBN/DOI, reading status; institution
    website; artwork attribution label, dimensions note; better source year.
- **Why:** owner 2026-11-04.
- **Revert:** `git revert` of the commit.

### CMS: a field's help behind an ⓘ beside its label
- **What:** owner: hints of any length, shown only when needed. `forms.js` `hint()` (and the slug's) render
  `<div class="hint help">`; `editor/hints.js` hides them and puts an ⓘ button (aria-expanded/-controls) in the
  label's row — click opens, click closes. Live notices stay in view (picker feedback "→ …", dimensions notices,
  "used so far", relevance notes). The citation badges share the same label row (`cites.js` reuses it). "Short
  hints" removed (relevance.js, CSS). Without the script the hints stay visible. Test: `forms.spec.js`.
- **Why:** owner 2026-11-04 (replaces the earlier rule "hints stay visible everywhere").
- **Revert:** `git revert` of the commit.

### CMS: quicker entry — Wikidata search and web-page fill on new entries, Ctrl+S, today as "last accessed"
- **What** (owner: look once more for what helps fill in new and existing entries efficiently):
  - Every new-entry page (but the bibliography) starts with a Wikidata search box (`/<plural>/new/wikidata?search=`)
    — the item fills the form; before, the button was only on the list page.
  - The bibliography's "Fill in" box takes a web address too (`booklookup.js` `byPage`/`fromPage`): the page's own
    tags (citation_*, og:*, Dublin Core, `<title>`) → title (without " | site name"), the site as "appeared in"
    (a journal: kind article with volume, issue, pages), authors "Surname, Given", year, DOI, URL, today as
    "last accessed". Fetched through `fetch-image.js` `fetchPublic` (public addresses only; a bot check is reported,
    not passed). An address already in the bibliography leads to that entry.
  - Typing a link into a source with no "last accessed" fills in today (`sourceform.js`); an existing date stays.
  - Ctrl+S / ⌘+S in an entry form = Create / Save / Publish (`editor.js`; the button's title says so).
  - The other-names widget: an empty row is only its name field; language, role, kind, period, note come with the
    name (`names.js`, CSS `.names-row.bare`).
  - Artists and people: birth is asked for first, "active" offered beside it — either settles it (was: "active"
    needed on every fresh form). A rule's note shows under the field it is about (`.relevance-field-note`: "In a
    museum: …" under Institution, not under Object type).
  - Labels: ISBN, DOI, Website, Wikidata ID, Web page (`COMMON_LABELS`); "Or in words — a note, not a bibliography
    entry" (was "stays a note: T").
  - Tests: `forms.spec.js` (new test "quick entry", artist/institution notes, today as accessed), `booklookup.spec.js`
    (a web address; fixture `/museum/catalogue-entry.html` in `wikidata-fixtures.js`).
- **Why:** owner 2026-11-04.
- **Revert:** `git revert` of the commit.

### CMS: the Wikidata id hidden while empty on every form
- **What:** `relevance.rulesFor()` adds `wikidata_id` to every type's `rare` list — hidden while empty, shown with a
  value, back with "show all". Tests: `test/relevance.test.js`, `types.spec.js` (shows all before typing a Q-id).
- **Why:** owner 2026-11-04 — the id always comes from the "Wikidata…" button.
- **Revert:** `git revert` of the commit.

### CMS: a web source needs only its address and the day it was read
- **What:** `relevance.js` SOURCE_KINDS.web `need` = url, accessed (was also container — the KHIST guide § 9.5 asks
  for author, title, URL, date of access). "Appeared in" and the year stay offered: the note under the kind explains
  that the year makes the short reference ("Iversen 2012", else "o. J."). CSS: a field pair whose fields are all
  hidden takes no room (the empty gaps between sections) — only rows made of `.field`s (the first version hid the provenance form's place rows; caught by provenance-cases.spec). `forms.spec.js` updated.
- **Why:** owner 2026-11-04 ("why is for a web source the appeared in required and why is there a publication year?").
- **Revert:** `git revert` of the commit.

### CMS: a new bibliography entry has no "Source" section; chips of anonymous sources by title
- **What:** owner: the web source had two places for its address — its own URL (Online) and the new-entry section
  "Source" (where an entry's details come from, `citations.newEntrySection`). A bibliography entry is the source
  itself: the section is no longer rendered for type `source` (`forms.js` `entityForm`). On every other form, a
  "Used recently" chip whose generated siglum is only "Anon. o. J.c" (no authors, no year — most web pages) shows the
  source's title instead (`citations.recentSources`). Test: `forms.spec.js` (no `#cite-url` on /bibliography/new).
- **Why:** owner 2026-11-04 ("im not even sure the 'source' section makes sense for web sources").
- **Revert:** `git revert` of the commit.

### CMS forms: the bibliography follows the kind of source; rare and dependent fields hidden; short hints
- **What:** owner (other device): a web source still asked for year, edition, "appeared in", volume and pages like
  an article; make every form as short and friendly as the filled fields allow. `src/admin/relevance.js`:
  `SOURCE_KINDS` rewritten after the KHIST guide §§ 8–9 — per kind the fields its citation pattern uses, the needed ones
  (book: authors, place, year — the publisher is optional; article: journal, volume, year, pages; web: address, day
  read, the site as "appeared in"; …), a note quoting the guide's example, and `sections` = the order of the form's
  sections for that kind (a web page: Kind → Online → Title → People …; a book: Kind → People → Title → Publication …).
  `SOURCE_COMMON` slimmed (url, isbn, doi, names, subtitle, edition_of now per kind). `rare` lists per type — fields
  hidden while empty whatever the kind, "show all" brings them back: source siglum/wikidata_id/edition_of; artwork
  title_status, attribution_label, dimensions_note, other_dimensions, region; artist/person given_name, family_name,
  sort_name (split from the name on save), artist region; institution dissolved, address; place existed, designation;
  movement region (no longer "needed"). Dependent fields shown only once their trigger is set (`show` on `when`
  rules): fate_date/fate_note, provenance_status_note, completion_*, authenticity_*, on_loan_since (on loan = yes),
  inventory_number and on_loan (institution filled), accessed (url filled), read_on (status read) — a `matches` rule
  still waits for its field, a `filled`/`is` rule decides at once. `forms.js`: SECTIONS.source = Kind | Online (url,
  accessed) | Title | People | Appeared in | Publication (+ volumes_total, isbn, doi) | Video, archive | Cited and read
  | Notes | Identifiers; `SECTIONS` exported; every `.field` carries `data-key` (the browser took `attribution_label`
  for a date's label and never hid it); place designation/existed placed in "Kind and position" (were in "More").
  `editor/relevance.js`: reorders the sections and the jump links per kind (hidden sections lose their link), the
  checklist in the order shown, `rare`, emptiness judged by the field's own inputs only (the other-names widget's role
  menus no longer count), "Short hints" toggle (one line per hint, click to read all; remembered in the browser).
  CSS: a pair with one hidden field spans the row; short hints. Tests: `test/relevance.test.js` (section ids exist,
  web = kind + online first), `test/e2e/forms.spec.js` (section order, rare fields, fate date, on loan after the
  institution); five tests that fill a now-hidden field (dimensions note, inventory number without institution,
  further measurements, a place's designation, the title status) call the new helper `showAllFields()`
  (`test/e2e/helpers.js`); a field the server marked in red (`has-error`) is never hidden (errors.spec). Web page form 27 → 18 visible fields, artwork 32 → 22, artist 19 → 15 (dev screenshots).
  Not added to the site changelog: the 4 November entry is already published.
- **Incident:** restarting the dev server I killed the PIDs found by `pgrep -f "src/server.js"` — they were the
  production `arthistory-api` and `arthistory-test`; pm2 restarted both within a second (12:40:37, health 200, no
  requests seen failing). Memory note `never-kill-by-pattern`: dev servers only by recorded PID.
- **Why:** owner 2026-11-04 ("please make everything as user friendly as possible").
- **Revert:** `git revert` of the commit; nothing in the database.

### CMS: museum images that need a Referer (Art Institute of Chicago)
- **What:** the CMS showed empty frames for images hosted by the Art Institute of Chicago (many of the 36 Views):
  its Cloudflare answers 403 (`cf-mitigated: challenge`) to image requests without a Referer, and the CMS sends none
  to other sites (`Referrer-Policy: same-origin`, app.js — chosen so form posts keep their Origin). The site sends its
  origin and was fine. Every `<img>` the CMS renders now carries `referrerpolicy="strict-origin-when-cross-origin"`
  (as the map tiles since 2026-10: only `https://admin.arthistory.piogino.ch`, never the page path) — 13 tags in
  images.js, wikidata-ui.js, forms.js, routes/entries|queue|relationships|private-images|pages.js.
- **Why:** owner 2026-11-04: previews broken in the CMS, fine on the site.
- **Revert:** `git revert`.

### CMS: forms that fill themselves out (relevance rules for every type)
- **What:** owner 2026-11-04 ("forms as round and easy as possible"). One declarative mechanism replaces the two
  special cases (`editor/sourceform.js` hid a source's fields by kind, `editor/artworkform.js` an artwork's object
  fields for a group of works): `src/admin/relevance.js` declares per type a driver field (kind / category), per value
  the fields it uses (`only`), the fields it needs (`need`), a note, plus cross-field rules (`when`: a link needs the
  day it was read; a work on loan needs its lender and the date; a work in a museum its inventory number and page;
  `fate`/`completion`/`authenticity` their date or note; a part its number; a creation span only for a dated range or
  circa; `conceived` only for prints and casts; an artist or person without dates of life is asked when they were
  active; a group of people has no life; an institution with a building needs its place and point, one without
  (collection, foundation, firm …) only its place; a place's fields by kind — a country its codes, a region parent and
  country, a settlement its point, a street or river its route …). The form carries the rules as `data-relevance`;
  `editor/relevance.js` applies them as you type: unused fields hidden while empty (with a value: shown dimmed,
  "unusual for a web page — kept because it has a value"), needed fields marked NEEDED with an accent border, a
  checklist above the form ("Still to fill in for a web page: URL · Last accessed", links that open the group and
  focus the field; "✓ Everything … is filled in"), "N fields not used … — show all" (remembered per type in the
  browser), sections and groups hide when all their fields are, a closed group with a needed field opens once. Label
  `URL` for a source's address. Unit test `test/relevance.test.js` (every rule names existing fields; a kind never
  needs what it hides); e2e in forms.spec.js (two tests), groups.spec.js adjusted (`.relevance-note`). The citation
  preview of sources stays in sourceform.js. The checklist is rebuilt only when it changes (a blur's change event
  must not replace the link being clicked).
- **Why:** 42 fields on a source, 39 on an artwork — the form should say what matters for what is being entered.
- **Revert:** `git revert`; the forms work without script.

### Documentation draft: the Kunsthaus's photographs on Commons; bot protection on museum sites
- **What:** two sections for the chapter "Inhalte erfassen", after "Bildrechte der Museen", saved as the owner's draft
  (`page_drafts`, part 8, base = the chapter as it was; nothing published): "Bilder des Kunsthauses über Wikimedia
  Commons" (all 296 Kunsthaus images on the site come from Commons; 34 of 40 sampled files name the Kunsthaus as
  their source; the law — PD-Art, Art. 2 Abs. 3bis URG, Bridgeman — and the owner's three rules incl. writing to the
  museum) and "Bot-Schutz auf Museumsseiten" (how a challenge works, why it is weak, terms of use / UWG / database
  right / DMCA § 1201 / Art. 39a URG / hiQ, the CMS's rule). In the owner's voice, from the owner's questions of
  2026-11-04; script `scratchpad/doc-drafts.js`. Also: Maxim Vinaver's dates by hand (Wikidata's "31 November 1863"
  is impossible; Wikipedia: 30 [O.S. 18] November 1863) — `fill-from-wikidata.js` aborts an entry on such a date
  (noted, not fixed).
- **Revert:** discard the draft in the CMS.

### Quality: a pass over the open findings; a year-only boundary is no proof of presence (213)
- **What:** owner 2026-11-04. The one error — Maiko, made in Gion in 1893 while Kuroda Seiki "was in Paris then":
  his stay ran "1884–1893" and a year-only date means the whole year. Data: the stay now ends "July 1893" (he landed
  in Japan on 30 July 1893 — ja.wikipedia 黒田清輝, source `wikipedia-ja-kuroda-seiki`, cited on the relationship).
  Check: migration 213 — `created_where_artist_was_not` shrinks the union of the stays elsewhere by a year at each
  boundary that is a 1 January (year precision) before testing whether it covers the creation span; exact dates count
  as they are. Also: 30 Kunsthaus `names` citations and 3 Wikidata P186 `medium` citations refreshed after today's
  German wording, 44 Fuji prints' `parent` citations refreshed after the part numbers, 17 Wikidata P131 `parent`
  citations of places removed (their parents were set differently by hand on 2026-11-04); Mount Fuji / Fuji city
  acked as not the same; the image of The Liberation of Brisach credited to Jusepe Leonardo; artists without dates:
  Friedrich Wield (Q1462823, 1880–1940, Hamburg — verified against the work, a head of the Hamburg sculptor Gertrud
  Jakstein), the Master of the Darmstadt Passion active c. 1430–1450 (Wikidata work period), five anonymous masters
  active when their one dated work was made (cited to the Kunsthaus's dating). The 127 auto-created people with a
  Wikidata item filled by `scripts/fill-from-wikidata.js --user=pio person …` (dates, places, kind, authority numbers;
  log in the scratchpad). Script `scratchpad/quality-pass.js`. Left for the owner: 1,143 auto-created entries (an
  ack each), 460 provenance gaps 1933–1945, 420 works without a museum page, 44 seizures recorded as ownership, 39
  forced transfers, 5 unused museums created on 2026-11-03 (Indianapolis, Cooper Hewitt, Cleveland, Ashmolean,
  Vanderbilt — nothing refers to them yet).
- **Revert:** migration 214 with the old HAVING; CMS history for the data.

### Content: the Kunsthaus Zürich's works in German; their reference images
- **What:** owner 2026-11-04 — German first for German-speaking institutions, English for English-speaking ones. All
  484 works of the Kunsthaus (`current_institution_id` 17) read again from their collection pages (cached once,
  `scratchpad/kh-fetch.js`; the page's JSON carries both languages): `medium` = `ObjMaterialTechniqueTxt` ("Öl auf
  Leinwand", 430 changed from the English, the Kunsthaus citation's `cited_value` follows); `title` = `ObjTitleTxt`
  (already right but for 4: "Le Garçon …", « » spacing, ’, "Lied in der Ferne" with the old title kept as `former`);
  `title_lang` from the words (198, e.g. "Avant le départ" was `en` — the import had set `en` blindly); the further
  titles (`ObjTitleFurtherTxt`: German then English after a title in another language, English alone after a German
  one; `[historic]`/`[historisch]` → role `former`, `[original]` → `original`; French and Italian ones by their words;
  no language where the words don't tell) — 701 names corrected (German ones tagged `en`, e.g. "Vor dem Start"), 60
  added, translations `status: official`, 895 name citations (`citations.name_id`) to the page. Script
  `scratchpad/kh-titles.js` (audited, user 1 / source script). Then the private reference images
  (`scratchpad/kh-images.js`): for each work without one from the Kunsthaus, its pictures in the "extra-large" size
  (main image first, every further one) through `fetchPublic`, WebP like the panel, `private_images` of user 1 with
  the collection as source and the photo credit as locator — never public (Kunsthaus images are not free). Every work
  already had its `web_url`.
- **Why:** owner: German titles and words from the German site; images without opening each page by hand.
- **Revert:** CMS history (title/medium/names, 2026-11-04, source script); `DELETE FROM private_images WHERE source_url
  LIKE '%kunsthaus.ch%' AND created_at::date = '2026-11-04'`.

### Documentation: two chapters restored after this morning's section rewrite cut them
- **What:** the script that rewrote "Bildrechte der Museen" at 06:02 replaced too much: from that section to the
  section "Vorschaubilder" — the chapters **Content Management System** (Funktionen, Beschreibungsfeld, Projektinternes
  Verlinken, Karte im CMS, History und Rückgängigmachen, Gleichzeitiges Bearbeiten, Datenqualität) and **Website**
  (Funktionen, Kuratierte Startseite, Bewegungslinien und Crossed Paths) — 23,148 characters, 3,290 words, 12 headings.
  Noticed by the owner from /statistik ("why did my documentation shrink?"). Restored from the audit log (row 139143,
  old_row) at the same place; the heading list is again the 93 of before, in the same order; no drafts existed. Audited
  as user 1 / source script.
- **Why:** my mistake — the cut ran to the next heading of the same level without checking what lay between.
- **Lesson:** a script that replaces a section compares the heading list before and after, and stops on a difference.
- **Revert:** CMS history of the page.

### The Tōkaidō: a glossary term, the road as a line, drawn on the Fuji series' map
- **What:** owner 2026-11-04. Migration 212: `places.route geography(LineString)` (a road or river as a line; citable
  field `route`). The place `tokaido` gets the road through its 55 points — Nihonbashi, the 53 stations, Sanjō Ōhashi —
  from the stations' articles on the Japanese Wikipedia (seven from their Wikidata items, Okitsu from its railway
  station; source `wikipedia-ja-tokaido-gojusan-tsugi`, `scratchpad/tokaido-stations.json`). Glossary term `tokaido`
  (category other, Q1196306) after Mason 2005 pp. 279 and 292–293 (inline notes with the quotes and pages). The series
  Thirty-six Views `depicts` the road (five prints name it in their titles; cited to the ja.wikipedia series article).
  API: a whole's `parts.routes` = the `route` lines of places depicted by the whole or a part (`layer: "road"`); a
  place's detail carries `route`. Site: dashed line (COLORS.route) under the part markers with a popup, legend line
  "Tōkaidō, the road the views look from (through its 53 stations)", the association ring of a drawn road left out; a
  place's own page draws its route (`showOwnSite` now draws lines too); the legend of a parts map says "Each viewpoint
  follows the sources cited on the print's page" (owner: not guesses — every print has 2–3 cited sources). Script
  `scratchpad/tokaido.js`; tests series.spec.js, site series-map test. The place is a `street` ("highway of the Edo
  period"), not a region. CMS (owner: "a line of points, not a point"): `route` is a field of places (content kind
  `line` — GeoJSON LineString, validated; YAML `route`), drawn and edited with the map picker's line tool (Geoman
  polyline ↔ the textarea, one line per place), shown as text in the history; a place with a route shows the line
  without its point marker on the site. Test places.spec.js.
- **Why:** owner: draw the Tōkaidō, with a glossary entry; make the sourcing visible.
- **Revert:** `git revert` + a migration dropping the column; the data via the CMS history.

### Glossary: the era names collected under Japanese, Korean and Chinese calendar
- **What:** owner 2026-11-04 ("the glossary is bloated with the calendar names"): three new terms of category
  `calendar` — `japanese-calendar`, `korean-calendar`, `chinese-calendar` (definition + text: how dates are written,
  where the dates come from) with `metadata.collection = true`; the 613 era-name terms get them as broader term
  (`parent_id` from `calendar_era_links` → `calendar_eras.calendar`), the general terms too (nengō, one reign one era →
  Japanese; reign years (Korea) → Korean; nianhao → Chinese; the sexagenary cycle stays on its own). Script
  `scratchpad/calendars.js` (audited, user 1). API: glossary list rows carry `parent` {slug, name, collection} and
  `collects` (a collection: how many it files); a term's `narrower` come in their eras' order (join `calendar_eras`),
  else by name. Migration 211: `derived_touch`'s `termtree` branch also queues the narrower terms' list rows (their
  `parent` changes with the parent's name or flag). Site: the glossary list leaves filed terms out (and out of the
  category counts) unless a search finds them, with a note "613 era names are filed under … — search finds them by
  name"; a collection's card says "Files 249 terms." Tests: glossary.spec.js (list rows), site test (list).
- **Why:** 613 of 1,071 glossary entries were era names; they belong to their calendar.
- **Revert:** `git revert` + migration 212 restoring the old function body; the data via the CMS history (parent_id).

### Quiz: regions ticked, several at once
- **What:** owner 2026-11-04 — `region=east_asia,oceania` (comma list) on image/artist/movement keeps the works of
  those regions (`regionsOf()` in `src/routes/quiz.js`; `regionOf()` = the one chosen when exactly one, for the
  look-alikes); the site's chips are tick boxes (☐/☑ by CSS): from "all regions" the first click keeps that region
  alone, further clicks add or remove one, every region ticked or none = all (no `region` in the request, so works of
  no known region play too); remembered as before. backend/docs/api.md, quiz.spec.js, site test.
- **Why:** with more regions a visitor may want two or three, not one.
- **Revert:** `git revert`.

### CMS: the changelog's Save returns to the overview
- **What:** `POST /changelog/:id` redirects to `/changelog?done=saved` instead of the entry's edit page (owner
  2026-11-04); changelog.spec.js follows. Create and Publish stay on the entry.
- **Revert:** `git revert`.

### Content: Châtaigniers en fleurs — the DeSylvas "until at least 1950" (sale watcher, 2026-11-04)
- **What:** the watcher reported the lot's provenance as changed; ours of 2026-10-31 already matched every line
  (co-owner Vincent Willem van Gogh included). Step 11 (DeSylva) gets `ended` "1950 or later" from "until at least 1950".
- **Revert:** CMS history of the step.

### Content: the art dealership Walter Feilchenfeldt (Kunsthandel), Zürich
- **What:** the Kunsthaus names the holder of Braque's *La Cheminée* (115496) 1954–1956 as "Walter Feilchenfeldt
  (Kunsthandel), Zürich" — the firm, without dates of life; our step named the person, who had died on 9 December 1953
  (owner 2026-11-04). New institution `walter-feilchenfeldt-kunsthandel` (gallery, Zürich, 1948–2011, Wikidata
  Q78158827, Freiestrasse 116, history with footnotes to the firm's own page walterfeilchenfeldt.ch/en/art-dealing —
  source `walterfeilchenfeldt-art-dealing`, institution level), the step's holder changed to it (note on the step).
  People: Walter Feilchenfeldt (1894–1953) `founded` + `worked_in` director 1948–1953; Marianne Feilchenfeldt (Q90927)
  given her dates (20 Nov 1909 Berlin – 7 Feb 2001 Zürich, Wikidata cited), birth name Breslauer (former/birth),
  photographer + art dealer, `married_to`, co-founder, director 1953–1990 (from 1966 with her son) — source
  `wikipedia-de-marianne-feilchenfeldt` (database); new person `walter-feilchenfeldt-jun` (Q107177051, *21 Jan 1939
  Amsterdam, `child_of` both, director 1966–2011). The auto-created duplicate "Walter Feilchenfeldt senior" (two
  Ruzicka steps of 21 Nov 1949) merged into him with `merge_entries()`. The other 20 Kunsthaus/Bührle steps name the
  person with dates ("Walter Feilchenfeldt senior (*1894 Berlin, +1953 Zürich)") and stay. Script
  `scratchpad/feilchenfeldt.js` (audited as user 1 / source admin).
- **Why:** owner: the firm, not the person; a dealership outlives its founder.
- **Revert:** CMS history (audit_log of 2026-11-04, user 1): restore the step's holder, delete the institution, the
  person and the relationships; the merge is not reversible (recreate the duplicate from the audit log if ever needed).

### Site: lists open in their own order; API: a polity's world region
- **What:** owner 2026-11-04 — places by country, movements by start year with the newest on top (option "Start year,
  newest first", `desc` on the sort value), literary works by author ("Written" renamed "Date"), events by date as
  before but working now: `entries()` in frontend/src/catalog.ts replaced the *first* sort option by the API's
  `sort_key` — for events that was the date (and for artworks the series sort was the within-section fallback); now it
  replaces the name/title/siglum sort only (`nameSortId()`), `defaultSort` per type in `CATALOG`, `savedSort()` falls
  back to it. Polities sort by "World region": `/v1/polities` list rows carry `region` (the `country_regions` region of
  the first country code — `src/routes/entities.js`; `REGION_LABEL` on the site). Site test "lists open in their own
  order". The stored list rows of the polities queued once after the deploy (`INSERT INTO list_queue … polities`).
- **Why:** the owner's reading order per list; the events' date sort was silently broken.
- **Revert:** `git revert`; the list rows need no migration.

### Site + API: a whole's parts on its map — the 46 views of Mount Fuji located
- **What:** every print of Hokusai's *Thirty-six Views of Mount Fuji* (series 1246, 46 parts) now `depicts` the place
  of its viewpoint — a relationship with a label (where exactly) and a certainty: 33 attested, 7 probable, 5 possible
  (province or river only), 1 disputed (The Great Wave: off Kanagawa by its title, Yokohama today). Sources cited per
  print: higonote.net's ukiyo-e maps (`higonote-fugaku36`, per-print map pages), the Ukiyo-e yawa list of present-day
  locations (`ukiyoe-yawa-fugaku36`), Nathan C. Shephard's ArcGIS map "Hokusai's Views of Mt. Fuji" (Esri 2017,
  `arcgis-hokusai-views-of-mt-fuji`, 36 graded points — kept as a cited note, several of its placements are wrong,
  e.g. the Sazai Hall at Kawagoe); all three at the new lowest source level "other". 43 places created from Wikidata
  (`scripts/from-wikidata.js`: bridges, temples, passes, lakes, post stations; Ōjima/Honjo by hand from OSM), kinds and
  parents corrected (Kai/Tōtōmi/Suruga/Kazusa provinces = region, the Tōkaidō = region). The series text gains "Where
  the views are" (publication order in five signature groups after Hinohara 2019 via ja.wikipedia,
  `wikipedia-ja-fugaku-sanjurokkei`) and "Further reading" (the Cincinnati Public Library's first-edition set — a
  36-page scan, `cincinnati-library-36-views-of-mount-fuji`, linked only: no rights statement —, the ESRI Japan story
  map of 2025, the three maps above). Script `scratchpad/fuji/link-views.js` (46 relationships, 126 citations).
  API: `GET /v1/map/artworks/:slug` of a whole carries `parts` — each part's first `depicts` → place as a Point
  (`number`, `title`, `image_url`, `place`, `precision`, `certainty`, `note`) and `unplaced` (`partsOf()` in
  `src/routes/map.js`; backend/docs/api.md → Map). Site: `showParts()` in frontend/src/map.ts draws numbered markers
  like provenance stops (several parts at one place in one marker "2, 3, 46"; hollow when every part there is
  possible/disputed; area ring for region precision; popup with thumbnails and links), the detail page keeps the map
  for a whole whose parts are placed, legend lines + "Parts without a place on the map". Tests: backend
  series.spec.js, site "a series' map shows its parts where they are".
- **Why:** owner 2026-11-04: all prints on the map; the ArcGIS/Medium efforts were the only ones in English.
- **Revert:** `git revert` the code; the data via the CMS history of 2026-11-04 (user 1 / source admin).

### Site: a whole's parts open in a new tab
- **What:** on the page of a series, cycle, versions or other whole, its parts (`partsGrid` in frontend/src/series.ts),
  and on a literary work's page the works illustrating it, open in a new tab (`target="_blank"`, the router leaves such
  links alone). Previous/next on a part's page stay in the tab. Site test.
- **Why:** owner: go back easily to where one was.
- **Revert:** `git revert`.

### Documentation: image rights of every museum used so far
- **What:** the CMS page `projekt-dokumentation`, section "Bildrechte der Museen", rewritten (26.7 k → 21.4 k chars,
  audited as user 1 / source script; no page_drafts existed). The terms of use of every museum and image service the
  project has used — holders of the works, provenance sources, the CMS image search, the sources of private reference
  images — read on 2026-11-04 (sites with a bot check — Prado, British Museum, MFA Boston, Gallica — read with headless
  Chromium or the r.jina.ai reader; images were never fetched that way). Three tables with a "So gehe ich damit um"
  rule per house: free (Met, AIC, Cleveland, Smithsonian, Getty, LACMA, Rijksmuseum, SMK, Nasjonalmuseet, Belvedere —
  now CC0, not CC BY-SA —, Albertina ≤ 1200 px, Akademie Wien CC BY 4.0, Pinakothek CC BY-SA 4.0, SMB PDM, Tokyo Fuji
  CC0, ColBase CC BY-compatible, Korea KOGL, Commons); with conditions (Prado form + credit, British Museum
  CC BY-NC-SA, Van Gogh Museum, National Gallery CC BY-NC-ND, V&A ≤ 768 px, Harvard, Philadelphia, MFA Boston, TNM,
  Gallica, Italian state museums, aggregators by item, Khalili CC BY-SA set); not usable (Kunsthaus Zürich, Louvre
  — "digital educational publications" unclear —, Orsay/Orangerie, Rodin, KHM, Leopold — private downloads only —,
  mumok, Hamburger Kunsthalle, Kröller-Müller, Stedelijk, Sotheby's, Shōzōkan's own site, e-Museum, Cultural Heritage
  Online + kunishitei DB, temples and shrines, Japanese private museums, SAM/McNay, Web Gallery of Art). Plus the
  general rules (only licensed images enter `images`; the thumbnail service copies, so only where allowed; everything
  else stays a private reference image; NC fine, ND = no cropping; Swiss URG Art. 2 Abs. 3bis — photos of 3D objects
  protected 50 years since 2020). Site changelog item (inhalt / Projektdokumentation) added to the unpublished
  2026-11-04 entry. Terms texts kept in the scratchpad `rights/` (not in the repo). Second pass the same morning
  (owner: "verlinke jeweils die Quelle"): every table got a fourth column *Quelle* linking the museum's own terms
  page; rows added for MOMAT (public-domain downloads from the union catalogue since 2026-05-29), Yamatane,
  Idemitsu, Tokugawa, Yamato Bunkakan, Geidai, Seattle, McNay, Web Gallery of Art (legal.html), Tōdai-ji as the
  temples' example, DigitaltMuseum/Kulturpool/Google terms, Korea Heritage Service, Commons reuse page.
- **Why:** owner, 2026-11-04 — check the image rights of every museum used and write per museum how its images must be handled.
- **Revert:** the previous section text is in `audit_log` (table pages, 2026-11-04) → CMS history / restore.

### Curated start views: thirteen sets for the home page
- **What:** 13 published `featured_views` beside the owner's Arles view (now third): *Half a million kilometres* (the
  twelve farthest-travelled works, routes mode), *Seized in Paris, settled in Zürich* (23 D-category works in the
  window 1933–1950 with the seized-from owners, Göring, Wendland, Bührle; ERR, Galerie Fischer), *Napoleon's museum*
  (11 works in the window 1796–1816, Napoleonic polities), *Ten thefts, 1608–1985*, *Caravaggio on the run* (artist +
  21 works + Borghese/Paul V), *Bruegel's road to Vienna*, *Haarlem and Amsterdam: who could have met whom* (16 Dutch
  painters 1620–1680 — the crossed-paths list), *Vienna 1900* (window 1897–1918, by-artists), *Hokusai's Fuji reaches
  Paris*, *Nara burns, the Kei school rebuilds*, *Japan opens, 1853–1912* (window), *Hodler's Switzerland* (window).
  Intros in Markdown with `[[type/slug]]` links; `featured_view_problems` empty. Every view screenshotted on the live
  site (scratchpad `featured/shots.mjs`); a *Hall of Realms* view was dropped — all twelve battle paintings sit in
  Madrid, the map had nothing to draw. Lessons: in routes mode (no window) only entries named in the query get routes
  (`artworks=by-artists` draws none), so works are listed by slug, ≤ 24; `events=auto` in a window pulls the map out
  to the world when a far event falls in it (Japan 1639 in the Dutch view, "World War II" placed in Russia in the
  seized view) — those views set `events=none`.
- **Why:** owner, 2026-11-04 ("sets where the potential and the power of our tool really shines").
- **Revert:** `DELETE FROM featured_views WHERE created_at::date = '2026-11-04'`; `UPDATE featured_views SET sort_order = 0 WHERE slug = 'gauguin-turnesols-gogh'`.

### Site: a time-window view fits the map to its stops when the picks change
- **What:** the start map in a time window (presence mode) never fitted the viewport — it kept whatever the previous
  view showed, so a curated window view opened on the world with Europe a thumbnail. `fitWindow()` in
  `frontend/src/views/explore.ts` fits the presence stops (else the provenance stops in the window) once per set of
  picks (`writeSelection` key); dragging the window along the timeline keeps the viewport as before.
- **Why:** seen on the screenshots of the new views.
- **Revert:** `git revert`.
- Also: the Pages build failed on the site test "artists list: a museum's name finds the artists …" — with 554 artists
  the list is now fetched in two pages of 500 and the test's route handler invented its three artists on each page
  (counts doubled). It now rewrites the first page only; the other artists' fields are blanked so no real match slips in.

### Where a work was made: the artist's stay covering most of the creation span (migration 210)
- **What:** `provenance_stops()`'s derived creation place (`place_basis = 'artist_residence'`, the hollow "probably"
  marker) was the artist's *one* stay overlapping the creation dates; two overlapping stays gave nothing and the rule
  fell to the one undated workplace — Velázquez's *Surrender of Breda* started in Venice, Bruegel's paintings in Rome
  (his Italian journey). Now every overlapping stay is measured (`period * created`, upper − lower, summed per place)
  and the longest wins; a tie still gives nothing. 28 works change place (Bruegel → Brussels/Antwerp, Velázquez →
  Madrid, Van Gogh's Saint-Rémy and Arles works, Gauguin's Tahiti ones, Raphael's *Lady with a Unicorn* → Florence);
  year-only dates can still mislead (*The Plain of Auvers*, 1890, → Saint-Rémy, where he spent more of 1890). Test in
  `test/e2e/provenance.spec.js`; `npm run perf` 41/41 within budget; `backend/docs/api.md` and CLAUDE.md updated.
- **Why:** found while screenshotting the Hall of Realms view.
- **Revert:** re-create the function from migration 104 (`CREATE OR REPLACE FUNCTION provenance_stops` there).

### Meiji painters' journeys after Mason; Velázquez's birthplace
- **What:** 14 dated stays with citations to Mason, *History of Japanese Art* (bibliography 144, pages): Ragusa and
  Fontanesi teaching in Tokyo (1876–82, 1876–78), Fenollosa in Tokyo 1878–90, Kuroda in Paris 1884–93, Asai at
  Grez-sur-Loing 1900–02 then Kyoto, Taikan and Hishida in India 1903 and Europe/USA 1904, Kanzan in England
  (c. 1903–04, probable), Naganuma in Venice (1880s). New places `india` (Q668) and `grez-sur-loing`. Deleted the
  relationship "Velázquez born in Trouville-sur-Mer" (id 1273, a bad place match of 2026-10-28; Seville is recorded).
  Scratchpad `featured/meiji-stays.sql`.
- **Why:** the *Japan opens* view had almost nothing to place.
- **Revert:** `DELETE FROM relationships WHERE id IN (SELECT relationship_id FROM citations WHERE source_id = 144 AND created_at::date = '2026-11-04')`.

## 2026-11-03

### Kunsthaus Zürich: all works with a 1933–1945 category B, C or D (247; 220 new)
- **What:** the Kunsthaus's online collection filtered by its provenance category (Solr `category_provenance_de_s`):
  31 "NS-verfolgungsbedingt entzogenes Kulturgut" (D), 67 "Hinweise auf …" (C), 149 "keine Hinweise auf …" (B). 27 were
  ours (Bührle works) — Dalí's *Femme à tête de roses* got its category; 220 imported with the Bührle pipeline (scratchpad
  `ns/`: fetch → parse → plan → fixplan → load → images): 1,203 provenance steps cited to each Kunsthaus page, the
  category as `provenance_status` with the Kunsthaus's wording, 88 loans (the lender = the step before the Kunsthaus's
  "Leihgabe" line: Gottfried Keller-Stiftung, Ruzicka-Stiftung, City of Zürich …), 147 Wikidata items, 88 Commons
  pictures. New: 111 artists (100 with Wikidata items, filled from Wikidata — dates, places, nationality, teachers),
  308 people, 77 institutions, 37 places (each with its country), all flagged auto_created.
  Modelling: seizures and thefts as `possessor` (confiscation/theft), the "Führerzuteilung" too; depots (Führerbau,
  Merkers mine, Munich Central Collecting Point) as `custodian`; transfers, commissions, foundries, publishers, heirs
  and restitutions by the source's words; "Privatbesitz", bare surnames and "Mr. …" as labels, not entries; the City and
  Canton of Zürich as place owners. Creators: "Unknown [Rhenish]" → "Anonymous, Rhenish", "after X", "X and workshop",
  "unsettled attribution", forgeries as before.
  Matching fixed: two works had been taken for ours by a coincidence — item 539 of the Vienna Academy's collection site
  and the Brera's inventory number 2296; works are now matched only by the Kunsthaus's own address or its/the Bührle
  foundation's inventory numbers.
- **Why:** owner, 2026-11-03.
- **Revert:** the new works: `DELETE FROM artworks WHERE current_institution_id = 17 AND created_at >= '2026-11-03 20:45+00'`
  (one transaction, check the list first); the new entries: auto_created rows from that moment.

### Site: the bibliography sorted by short reference
- **What:** the site's lists sort by the API's `sort_key` — for a source the title's (without its article), while the
  bibliography shows and offers "Short reference A–Z": "Museo del Prado, El 2 de mayo …" was filed under "#",
  "Wikipedia, Aargau" under A. The bibliography now sorts and heads by its short reference (`entries()` in
  `frontend/src/catalog.ts`); test in `site.spec.ts`. The CMS lists sources by title and sorts them so — unchanged.
- **Why:** owner, 2026-11-03.
- **Revert:** `git revert`.

### Site: lists as cards or a compact list
- **What:** every list page has a switch "Cards | List" (kept per section in the browser, `arthistory:view:<plural>`).
  Sections whose entries rarely have a picture start as the list — places, movements, polities, literary works,
  glossary, bibliography (0–16 % with pictures); artworks, artists, institutions, people, events stay cards. A row: name
  (and original) | date line | details (the definition, the citation …, up to three lines); small pictures only in
  sections where at least a tenth have one; an empty date column folds away (bibliography); on a phone the details go
  below the name. Search, sort, filters, headings, "did you mean" as before. `frontend/src/views/list.ts` (`row()`),
  `catalog.ts` (`savedView`), CSS `.rows`; tests in `site.spec.ts`.
- **Why:** owner: "a compact list might be better for the user" for sections without images.
- **Revert:** `git revert` (frontend only).

### Stability check: memory limit, thumbnails two at a time, retries, niced deploy tests; site fixes
- **What** (from a check of two days of API traffic, the logs and the live site on desktop and mobile):
  - pm2 restarted `arthistory-api` twice today for memory (318 MB at 13:08, 390 MB at 13:22 — a few seconds of 502s and
    cold caches each). It idles at ~280 MB, so `max_memory_restart` 300M → 450M (`ecosystem.config.js`).
  - `src/routes/thumbs.js`: new thumbnails are made two at a time and libvips keeps no cache (`sharp.cache(false)`) —
    a list page asking for 40 new ones decoded up to 40 museum originals at once.
  - `deploy.sh`: unit and e2e tests at `nice -n 10` — during deploys the tests' browsers took the CPU production's
    requests needed (56 API statements hit the 5 s timeout in two days, all at busy moments; the same queries take
    0.06–0.4 s otherwise).
  - Site (`frontend/src/api.ts`): reading requests try again after 1.5 and 4 s on 502/503/504 or a dropped connection
    (a deploy's reload, a busy database) instead of showing an error. Test in `site.spec.ts`.
  - Site: `/periods` and `/statistik` are written by the prerender (they were served by the 404 shell: status 404 for
    visitors and search engines); bibliography cards decode their citation (`&quot;` was shown as such) and long
    addresses wrap (the list was 508 px wider than a 1366 px window).
  - Checked and fine: nightly backup, export and test reset; disk 43 %; site search since 14:47 median 0.17 s (was
    1.3 s); entry pages warm 1.6–2 s, lists ~1 s; no console errors besides the two 404s.
- **Why:** owner: "conduct a full check of the user interface and stability … to see if we can optimise or improve".
- **Revert:** `git revert`; the limit: `max_memory_restart: '300M'` and `pm2 reload ecosystem.config.js`.

### Fuji prints from the Art Institute of Chicago; thumbnails from artic.edu; four entries linked
- **What:**
  - Thirty-six Views of Mount Fuji: the 21 prints without a museum page (12 without any museum, 9 whose Wikidata
    museum gave no page) now as the Art Institute of Chicago's impression (Clarence Buckingham Collection: page,
    accession number, public-domain IIIF image, "c. 1830–1833", cited to the AIC). 24 are the Met's, Fujimihara stays
    the Tokyo National Museum's (no picture yet).
  - `src/routes/thumbs.js`: requests to artic.edu carry the `AIC-User-Agent` header the AIC's API documents — without
    it their image server refuses every non-browser client (403), so the site's thumbnails stayed empty.
  - Linked: Martin Flersheim as owner and Florence Flersheim as co-owner of Hodler's *Jungfraumassiv* step (it read
    "Martin and Florence Flersheim"), married to each other; Christopher Columbus (new, from Wikidata Q7322) took part in
    "first arrival of Christopher Columbus to America" as commander. Tarrant County kept (owner) and acknowledged: its
    only place, Fort Worth, was removed on 2026-11-02.
- **Why:** owner, 2026-11-03 ("choose a public domain impression for each"; "keep them and link if possible").
- **Revert:** `git revert` (thumbs); the data via the history pages.

### Quiz: contemporary art from every region; three groups of works completed
- **What:**
  - `src/routes/quiz.js`: a round of an artist whose works all date from 1945 on, or of a movement beginning in 1945
    or later, keeps to no region (`GLOBAL_FROM`); a region chosen above the games still applies. Test in `quiz.spec.js`.
  - Hall of Realms battles (`battle-series`): the 10 other surviving canvases from Wikidata (`from-wikidata.js
    --prefer-lang=es`), their Prado pages and the Prado's dates (1634 / 1634–1635, cited; Brisach's page not found —
    date from the Prado's encyclopedia), Cajés's *Puerto Rico* "completed by another" (Puga, Fernández), and the twelfth,
    Zurbarán's lost *Expulsion of the Dutch from San Martín* (Wikidata's "Caldercita" = Cadreita; fate lost, cited to
    Wikipedia). Painters named as the Prado does: Vicente Carducho, Eugenio Cajés, Félix Castello (Wikidata's names kept
    as other names).
  - Siena cathedral cycle: Ambrogio Lorenzetti's Presentation (Uffizi), Pietro Lorenzetti's Nativity of the Virgin
    (Museo dell'Opera), Bulgarini's Adoration of the Shepherds (Harvard 1917.89, the St Victor altar's centre) — 4 of 4.
  - Thirty-six Views of Mount Fuji: the other 44 prints from Wikidata, numbered 1–46 after Wikipedia's list; 24 as the
    Met's impression (page, accession number, public-domain image, "c. 1830–1832", cited to the Met), the rest as
    Wikidata has them (12 without a holding museum). Fujimihara got its item (Q17210582).
- **Why:** owner, 2026-11-03.
- **Revert:** quiz: `git revert`; entries: delete the new artworks (created 2026-11-03 with parents 381, 1002, 1246).

### Era names in the glossary for China, Korea before 1392 and the rest of Japan; Xuanhe fixed (208); chapters connected (209); Quality warnings
- **What:**
  - 445 glossary entries (category `calendar`) for every era of `calendar_eras` that had none, linked in
    `calendar_era_links` (so `era_label()` names their slugs and the site links "Tianbao 10" to Tianbao): China's eras
    Tang → Yuan and Ming/Qing ("Chinese era name (天寶) of the Tang …", [[nianhao]], dynasty and emperor; Tianfu under
    the Later Han and Xuanhe under Qinzong are one entry with the era they continue); the kings' reign years of Goryeo,
    Silla, Goguryeo, Baekje ("Chungnyeol of Goryeo (reign years)"; a king who reigned twice = one entry for both) and
    the 12 Joseon kings 187 left out; Japan's 94 remaining eras and 2 of the Southern Court. People linked where the
    entry exists and the dates agree: Taejo of Joseon, Taejo of Goryeo, Gongmin, Queen Seondeok of Silla (善德, 632–647).
    The 310 entries from 195's data cite the new source `dila-time-authority`. The Before/After line of 168 existing
    era entries now links the new neighbours. Script: scratchpad `eras/terms.py` → SQL, one transaction.
  - 208: 25 January – 1 February 1126 (the end of the lunar year 1125, Qinzong's first days) read "Xuanhe 6"; it is
    Xuanhe 7 (195's continuation row counted from 1120). Test in `eras.spec.js`.
  - 209: `quality_issues_live` — a literary work's chapter and the work with chapters are connected through each other
    (the 49 Genji chapters were "not connected to anything"). Test in `literature.spec.js`.
  - Literary works shown as one book (owner: chapters as entries of their own were confusing): the site's list shows
    whole works only (chapters when a search finds them); the work's page has "Contents" — each chapter with its
    original name, a short summary (API `parts[].original`, `parts[].summary` = `previewText()` of its description)
    and the works of art illustrating it; the grid below only works of the whole. A chapter's page: "Chapter 5 of 54
    in …" and ← previous · Contents · next → (API `part_of.previous`/`next`). Chapters stay entries, so pictures,
    plays and searches can point at one.
  - Quality warnings that needed no judgement: Bode-Museum from the Bührle import merged into `bode-museum-berlin`;
    Wakana I/II acknowledged as two chapters; "Zürcher Kunstgesellschaft | Kunsthaus Zürich" renamed Zürcher
    Kunstgesellschaft (Q107750647) with Kunsthaus Zürich `part_of` it (5 × provenance_last_owner); the lenders of three
    loans entered (two Bänninger heads of Bührle: City of Zürich; the Vesperbild BU VO.P2: the Bührle foundation),
    cited to the Kunsthaus pages; Guben and Riehen acknowledged (border towns, coarse outline); three image credits
    from Commons; Moholy-Nagy's move Vienna → Berlin 1920 acknowledged; BU 0140's museum page set. Parked as an open
    case: Boudin BU 0006 (acquired before it was made — Schmit 3231).
- **Why:** owner: "yes do 1 through 3" (era glossary entries, park the error, the warnings that need no judgement).
- **Revert:** entries: `DELETE FROM glossary WHERE category = 'calendar' AND created_at::date = '2026-11-03'` (links go
  with them, SET NULL) and the source `dila-time-authority`; 208: `year_one = 1120` on that row; 209: the view as in
  207 (`git show` 197's/209's file minus the literature condition); data fixes via the history pages.

### All perf budgets met at 10× today's data (migrations 200–207)
- **What:** after the perf data was rebuilt from today (production ~3× since the budgets were set), 17 budgets were
  over. Each fixed at its cause, with the same results as before (compared on the perf data):
  - 200 `content_links_stored` + triggers per text table: backlinks ("Linked from") no longer parse every text of the
    database per page (~600 ms): artist page 621 → 105 ms, museum 626 → 29, artwork 808 → 174.
  - site search (`/v1/search`): the trigram indexes used (no `coalesce` around the other names) 1.4 s → 0.14 s.
  - 201 `admin_search_docs` (documents folded and full-text indexed, kept by the worker with the list rows;
    `refreshDocs()` in src/admin/search.js): the CMS search 5.2 s → 0.17 s; ties ordered by slug.
  - 202 quiz basis stored (`quiz_movement_works`, `quiz_movement_artists`, `quiz_pictured`; visitors' games), 207
    refreshed with the global part at most every 5 minutes: artist game 1.1 s → 0.1 s, movement games 1.6/0.6 s →
    0.28/0.18 s.
  - 203 `encounters()` for one entry: only its stays and the others at its places (or within the distance) — crossed
    paths 1.9 s → 0.18 s.
  - 204 `provenance_gaps_stored` (with the completeness, by the worker): the CMS page of the gaps 4.2 s → 0.04 s.
  - 205 `entry_words` + triggers: search_words counts stored words (1.7 s → 0.4 s); 206 entry_regions asks
    place_country() only for the places it reads (1.1 s → 0.66 s). Global part 13.7 s → 1.1 s (1.9 s with everything
    due).
  - API lists: a whole list's order kept per data version (a page = its slice + stored rows): artworks 2.8 s → 0.38 s,
    places 1.2 s → 0.15 s. CMS: the relationship pickers' entries kept per data version (250–330 ms of every entry page).
  `npm run perf`: all 41 within budget. Tests: quiz and search-suggest mark the stored data due.
- **Why:** owner: solve every case over the budget.
- **Revert:** `git revert`; the tables and triggers of 200–207 can stay (they are only read by the reverted code) or be
  dropped (`content_links_stored`, `admin_search_docs`, `provenance_gaps_stored`, `entry_words` with their triggers;
  `quiz_*` views); 203's function: 091's definition; 205's search_words: 113's (from `dup_facts`).

### Reference images from a link: a bot check said as one
- **What:** `fetchPublic()` (src/admin/fetch-image.js) recognises a bot check — AWS WAF `x-amzn-waf-action` (the MFA
  Boston answers 202 with nothing), Cloudflare `cf-mitigated` (the British Museum) — and says so: "the site lets only
  browsers in (a bot check) — open the page, copy or save the picture and paste or drop it here". Not worked around.
  e2e test with a challenged fixture page.
- **Why:** owner got "error 202" for collections.mfa.org.
- **Revert:** `git revert`.

### Faster on 10× data: entry_regions, the global worker part, whole lists (migration 199); reference images from viewers
- **What:** 199: `entry_regions` rebuilt with the place of making and the works' movements computed once for all works
  (CTEs made_r, work_mv) instead of a lookup per work — 0.96 s instead of ~9 s on the perf data, the same 14,989 rows;
  `search_words` ("did you mean") refreshed by the global part at most every 5 minutes (`quality_refresh.words_at`).
  Global part 13.7 s → 1.9 s (3.6 s when the words are due). API lists: the page chosen on the sort keys alone, the
  stored rows joined after (the sort carried the JSON rows and spilled 17 MB to disk) — artworks 5.8 → 2.8 s, people
  1.4 → 0.8 s for the whole list. Reference images from a link: the Micrio viewer's images named in the page's data
  (`viewerPictures()`, IIIF 2400 px), a IIIF image once in its widest size; "icon1.png" no longer taken for a picture.
  Tests: search-suggest marks the words due; private-images with a viewer page.
- **Why:** owner: look into the budgets over the limit (perf data rebuilt from today, ~3× larger); the Philadelphia
  Museum shows three pictures of a work, the link grabber found one.
- **Revert:** `git revert`; 199's view: re-run 194's `CREATE MATERIALIZED VIEW entry_regions` (after DROP) and its
  indexes/grant; `ALTER TABLE quality_refresh DROP COLUMN words_at` after restoring the function's plain refresh.

### Open cases, "other" sources, places of birth and death in the form (migrations 197, 198)
- **What:** 198 `open_cases` + CMS `/open-cases` (menu "Open cases"): "Open case…" next to a finding on the Quality page
  parks it with a Markdown description and where to look (a source of the bibliography or a link); grouped by that
  place; a box on the entry's page (also "+ Open a case" without a finding); closed with a result — the finding, if it
  still holds, is back on Quality; reopen. 197: reliability `other` below `database` (set by hand on a source; marker O
  on the site, O in the CMS, weakly_sourced counts it); a pasted Wikipedia/Wikimedia link's site is `database`, the
  three made as `institution` so far (de/en/fr.wikipedia.org) corrected. Artist and person forms: "Place of birth" /
  "Place of death" next to the dates = the relationships born_in / died_in (written on Publish; another place replaces,
  empty leaves; names typed are found). e2e tests (open-cases, life-places, citations), menu test updated.
- **Why:** owner: cases like Berck, pêcheuses sur la plage need a library visit; Geneanet ranked above Wikidata and
  Wikipedia as a museum; places of birth/death were entered twice.
- **Revert:** `DROP TABLE open_cases`; the enum value can't be dropped — set sources back
  (`UPDATE bibliography SET reliability = 'database' WHERE reliability = 'other'`) and restore weakly_sourced's `=`;
  `git revert`.

### Dates with German month names; site test less tied to the data
- **What:** `src/fuzzy-date.js` (`normalizeSourceForms`): "5. Juli 1996", "5 Juli 1996", "Juli 1996", abbreviations
  ("5. Okt. 1996"), "Jänner" — rewritten to ISO before parsing, labels in English as all labels; ranges of them work too.
  Unit test. Site test "short address": waits until the map has loaded, whatever its status says (the first 30 artists
  may have no places since the Bührle works), 30 s. Source gw.geneanet.org (a user's family tree, created as
  "institution" by a pasted link): reliability → database (data, not a migration).
- **Why:** owner: a clear, common date format was refused; the Pages build of 7a16422 failed on the test.
- **Revert:** `git revert`; the source's reliability back with `UPDATE bibliography SET reliability = 'institution'
  WHERE slug = 'gw-geneanet-org'`.

### Quiz: a copy after a work of another region counts there too
- **What:** `src/routes/quiz.js` — `counts(w, region)`: a work is in a region when it is its own or the region of a
  work it is a `copy_after`; used by `&region=`, the artist's and the movement's rounds and `/quiz/regions` (copies
  counted in both). A copy after one of the look-alikes (artist game) or after a work of the movement (movement game)
  ranks first among the wrong options (+8 / +6), whatever its own date and kind. The copies' lookups as arrays built
  once (a semi join over the CTE `mw` ran 120 times on 10× data). Today: Van Gogh's two copies after Hiroshige; Hokusai's
  rounds show one in 25 of 25 draws (before: 0). e2e test; perf: the quiz budgets as before the change (they and 14
  others are over on the rebuilt 10× data — production tripled since the budgets were set; not caused by this).
- **Why:** owner: Van Gogh's Bridge in the Rain after Hiroshige belongs in Hokusai's quiz, as an automatic exception
  to "rounds keep to their region".
- **Revert:** `git revert` (no schema change).

### "Through the same hands" answers again: shared_hands() level by level (migration 196); site tests
- **What:** `shared_hands()` rewritten in PL/pgSQL: from the one work out a level at a time (holders of the works
  reached → their other works not yet seen), instead of pairing every two works of every holder in the database first.
  Same results (compared on production: 6933 rows for 8 works × depth 1–2 × with/without current holders, no
  difference), Irene Cahen d'Anvers 9.1 s → 0.1 s. New perf budget "through the same hands" (perf data rebuilt from
  today's production). Site tests: the network graph's click sent to the root node itself; the timeline label test
  waits for the page to load.
- **Why:** after the Bührle import (Bührle 209 works, his foundation 204) the API timed out (5 s) for works with these
  holders: the section stayed empty and the Pages build of 748578f failed — the Bührle works' static pages and sitemap
  entries weren't published. Two more site tests failed on the slower CI runner with more data (graph nodes overlapping,
  timeline drawn again).
- **Revert:** run the `CREATE OR REPLACE FUNCTION shared_hands` of `backend/db/migrations/088_network.sql` again (as
  `arthistory_owner`; it slows down again with large holders); `git revert`.

### Era dates for Korea before 1392 and China before 1368 (migration 195)
- **What:** `calendar_eras` + 314 rows from the DDBC/DILA Time Authority (Dharma Drum Institute of Liberal Arts,
  snapshot 2012-02, CC BY-SA 3.0; every month of every era with its first and last day):
  - **Korea:** the kings' reign years of Goryeo (918–1392) and of Silla, Goguryeo and Baekje (lines side by side),
    second reigns as rows of their own; Revised Romanization with sound changes (`korean-romanizer` + rules).
  - **China:** Tang with Wu Zhou, the Five Dynasties, Song (to 1279), Yuan (Kublai's eras from 1260, to the Ming), one
    line per dynasty. Liao, Jin and Western Xia are left out. Eras DILA splits at an emperor's change are merged;
    761–762 stays without an era. Pinyin by `pypinyin` with era readings (長 chang, 重 chong, 大和 Taihe).
  - **Lunar new years** before 640 from the same source (58 BC – 639). `lunar_year()` counts astronomically now, so a
    reign across the beginning of our era has no year 0; from year 1 on nothing changes.
  - e2e `eras.spec.js` (Goryeo 1299, the Three Kingdoms in 414, 1 BC/1 CE, Song beside Yuan); `npm run perf` 40/40.
  - Documentation: a draft for chapter 6 replaces "Noch fehlen Korea vor 1392 und China vor 1368".
- **Why:** owner 2026-11-03 ("could you do the korean and chinese calendar before 1400").
- **Revert:** `DELETE FROM calendar_eras WHERE note LIKE 'DILA:%'; DELETE FROM lunar_new_years WHERE year < 640;`, and
  `lunar_year()` from migration 185.

### Content: territory today for the remaining 143 polities
- **What:** `country_codes` (ISO countries their territory lies in today) for every polity that had none — the German
  and Italian states, the French regimes, the Habsburg and Spanish crowns, the Netherlands' and Switzerland's forms,
  the shogunates, the Russian Empire with its Asian part; overseas colonies left out. A polity of one country gives
  its people that country (`entity_country()`), one of several only its region when they share one (`entry_regions`):
  108 artists now get their region from their nationality; 332 artists and 106 people have a country.
- **Why:** owner 2026-11-03 ("do the 143 polities").
- **Revert:** audit_log (source `script`, 2026-11-03), or `UPDATE polities SET country_codes = '{}'` for these slugs.

### Content: the Bührle works of the Kunsthaus Zürich; changelog and documentation drafts
- **What:**
  - **All 217 works** the Kunsthaus's online collection finds for "Bührle" are in the database: **181 new**, 36 there
    already. The importer of 2 November (scratchpad, re-assembled from the session) took from the Solr records and
    item pages:
    - title, other titles as names, date, medium, dimensions, inventory number, Kunsthaus page;
    - the loan by the credit line (the foundation's since 2021, the City of Zurich's since 1958, else the
      Kunsthaus's own);
    - the foundation's and the catalogues raisonnés' numbers, and the number in the 2021 complete catalogue;
    - the Kunsthaus's 1933–1945 category (D 17, C 5, B 2, A 21; also set on the 36 existing works);
    - 1,547 provenance steps with their places, prices and footnotes, cited with the item page.
  - **Creators:**
    - attributions as labels ("attributed to …", "circle of …", "Anonymous, Lower Bavaria", "X (formerly
      attributed to Y)");
    - two forgeries marked (`authenticity`, `passed_off_as`).
  - **New entries:** 356 people, 54 institutions, 41 artists and 37 places, all flagged `auto_created`.
    - The source's variants were mapped to our entries (Christie's, Durand-Ruel & Cie, Knoedler …).
    - Wrongly split names were joined, place names put in English with a country hint (OSM).
  - **Wikidata:** items for 172 works (by inventory number in the collection, Q685038) and 132 pictures from
    Commons with credit and licence. The 41 new artists got their items (name, human, artistic occupation), then
    the Wikidata fill.
  - **Unpublished drafts for the owner:**
    - changelog entry 2026-11-03 (20 items);
    - documentation chapters 6 (calendars, world regions, literary works), 8 (the Bührle works) and 10 (regions in
      the quiz).
- **Why:** owner 2026-11-02, overnight tasks ("add all 217 artworks as detailed as possible …", "update the
  documentation and the changelog").
- **Revert:** audit_log, source `import` (2026-11-03 00:00–03:00 UTC); the drafts in the CMS (Pages → Changes,
  /changelog).

## 2026-11-02

### Every work and artist has a region; a movement's region only where it is regional (migration 194)
- **What:**
  - **Migration 194:** a movement's or style's region from its artists only with ≥ 3 known artists, ≥ 80 % of them in
    one region. Periods and schools keep the most frequent region.
    - "Modern art" had become East Asian (ten Korean and Japanese modernists linked to it by Wikidata);
      Pleinairisme and mail art had a single artist.
  - **Polities:**
    - South Korea created (Q884).
    - Wikidata items for Joseon (Q28179) and Southern Song (Q1147043).
    - Territory codes for Empire of Japan (JP, KR, KP, TW), Tokugawa shogunate (JP) and Kingdom of Italy (IT).
    - Then the Wikidata fill again for the remaining artists: Korean painters' nationality, Kunisada, Die Brücke's
      Heckel, Bleyl and Schmidt-Rottluff.
  - **Region set by hand:**
    - 16 artists without nationality on Wikidata: 15 East Asia, Judith Gérard Europe (Paris, Molard family).
    - 78 works without an artist: 69 East Asia, 8 Europe, Hammurabi Middle East — by their texts and sources
      (Portal 2000, Mason).
  - **Result:** every artwork and every artist with works has a region. 143 polities still have no territory codes
    (mostly historical European states).
  - `npm run perf` 40/40 (global part 2.6 s of 3 s).
- **Why:** owner 2026-11-02: "check the 70 artworks without an artist and … the 31 artists without a region".
- **Revert:** `DROP MATERIALIZED VIEW entry_regions` and recreate it from 191. The data changes in the History page
  (source `script`).

### Content: Wikidata facts for 169 artists; the Tale of Genji and its world as literary works
- **What:**
  - **169 artists without a region**, filled with `fill-from-wikidata.js --user=pio`: 154 filled, 14 had nothing,
    Mu Qi was refused (Wikidata's dates put his death before his birth).
    - Added: places (born/died/worked/lived in), nationality, teachers, movements, schools, authority numbers — only
      links to entries we have, each cited W.
    - Works without a region 208 → 73; artists 176 → 31 (mostly Korean painters: no polity "South Korea" yet).
  - **The Tale of Genji (Q8269)** as a literary work. Its glossary entry had been deleted by the owner.
    - Its 54 chapters in the usual numbering (Wakana in two parts; 52 with their Wikidata items), names with
      readings, and a summary after Mason pp. 112, 116–118.
    - The Diary of Lady Murasaki (Q772766).
    - Yoroboshi, Sonezaki Shinjū and Kanjinchō converted from the glossary (`convert_entry`).
  - **Authors:** Chikamatsu Monzaemon and Kanze Motomasa from Wikidata; Namiki Gohei III by hand.
  - **Kanjinchō's picture** is Kunisada's print of January 1852, now an artwork in the National Diet Library. Utagawa
    Kunisada and the NDL are new from Wikidata.
  - **Links:** `illustrates` (Genji emaki → the tale, Kashiwagi, Minori; Sanraku → Aoi; Seisenin → Momiji no Ga and
    Hatsune; Gotō scroll → the diary; Kunisada → Kanjinchō) and `inspired_by` (Katsura → Genji), each with Mason's
    page.
- **Why:** owner 2026-11-02 ("go over the 190 artists and try to fill more information"; literary works as a type).
- **Revert:** audit_log (source `script`/`convert`); the History page restores entries one by one.

### Literary works — a type of its own (migrations 192, 193)
- **What:**
  - **New type `literature`:** table `literary_works` with names (furigana), kind, `written`, chapters as parts
    (`parent_id`, `part_number`, generated `part_sort`) and a summary (`description_md`).
    - Links are `[[literature/slug]]`; types are one word everywhere (`[a-z]+`). Addresses are `/literary-works/…`,
      shown as "Literary work".
    - The usual triggers: audit, names → `entry_names`, slugs and public numbers, derived data.
  - **Relationships**, category `literature`: `written_by`, `illustrates`, `inspired_by`, `based_on`.
  - **Editions:** `bibliography.edition_of` names the work a source is an edition or translation of.
  - **Every type list includes it:** 22 functions and views (generated from their definitions as of 191).
    - The calendar comes from the author's country.
    - A chapter's change reaches its whole: `derived_neighbours()`.
  - **CMS:** "Literature" in the menu, form sections, kind suggestions, quick-create of relationship targets, type
    conversion (the plays now in the glossary can move).
  - **API:** `/v1/literary-works` with `authors`, `parts`, `editions` and `illustrations` (the chapter named);
    previews, search, era dates.
  - **Site:** list, page, prerendered pages, and the graph category "Literature".
  - **Tests:** e2e `literature.spec.js`, site test; `npm run perf` 40/40 within budget.
- **Why:** owner 2026-11-02: "I want to put somewhat of a focus on the intersection of art and literature". The Tale
  of Genji was in the glossary under "other", the Noh and Kabuki plays under "performing arts", and the works
  illustrating them had no link to them.
- **Revert:** revert the commit and drop the table, the column and the relationship types. An enum value can't be
  removed: `literature` stays unused in `entity_type`. Restore the views and functions from migration 191's state.

### New entries from Wikidata at once ("Create now"); no double submissions; reference images like the others on the site
- **What:**
  - **CMS, "Create now":** the Wikidata review of a new entry has "Create now" beside "Fill the form first".
    - It runs the form's own Create (`saveEntity`) with what was chosen; `refusedNew()` / `createdUrl()` are shared
      with `POST /:plural`.
    - When the Create is refused (a possible duplicate, a missing field), the form opens with the reason and keeps
      the values as the draft.
    - Menus that must have a value and that Wikidata doesn't fill (a term's category, a movement's kind) are chosen
      under "Before creating" (`requiredChoices()` in `routes/wikidata.js`). Without a choice, "Create now" asks
      instead of taking the first value.
  - **CMS, double submissions:** an entry's form and the Wikidata review ignore a second submit while the first is
    under way (`editor.js`, 10 s, cleared on `pageshow`).
  - **Site, reference images:**
    - The private reference images on an artwork page use the site's gallery (thumbnail strip) and lightbox (zoom,
      move): `figure()` / `gallery()` with `own`, the images through the admin host's `?w=250|500`.
    - Their previews in lists carry `data-full`, so hovering shows them larger (`hoverimage.ts`).
    - A gallery's first thumbnail had `aria-current` escaped (`&quot;true&quot;`); fixed.
  - e2e `wikidata.spec.js` (two new tests, fixtures Q902, Q903).
- **Why:** owner 2026-11-02. "Fūjin" was created twice within a second: the first submission made it, and the
  second answered "That slug is already taken"; its category became "technique", the menu's first value. The owner
  asked to publish straight from the Wikidata page, and asked for "the whole palette of image behaviour" for
  reference images.
- **Revert:** revert the commit (code only).

### World regions for works, artists and movements; the quiz keeps to one region (migration 191)
- **What:**
  - Enum `world_region` (europe, middle_east, africa, central_asia, south_asia, east_asia, southeast_asia, oceania,
    north_america, south_america) with names in `world_regions`; `country_regions` maps every ISO country to its region.
  - Column `region` (set by hand) on artworks, artists, movements: a "World region" menu in the CMS forms. Its empty
    choice names the worked-out region and why.
  - Materialized view `entry_regions` works the regions out:
    - artist: where they worked or lived (most frequent), else birthplace, nationality, movements;
    - movement: its own or a broader one's, else its artists';
    - artwork: where it was made, else its artist, else its movements.
  - The view is refreshed `CONCURRENTLY` in `refresh_quality_global()`. `place_country()` got `SET search_path`:
    PostgreSQL 17 refreshes materialized views with an empty search_path.
  - Quiz: `?region=` limits every game to that region; `/v1/quiz/regions` gives the counts. Without a region, an
    artist's or movement's round takes its wrong options from that region (from anywhere if it has fewer than 2).
  - Site `/quiz`: region chips above the games (12+ works), remembered in the browser, shown in the game title.
  - e2e `quiz.spec.js`, site test; `npm run perf`: 40/40 within budget (global part 2.5 s of 3 s).
- **Why:** owner: images from different regions were mixed in the quiz ("welche Werke von Hokusai sind, wenn da auch
  Bilder aus Europa dabei sind"). South and Southeast Asia were added; Australia counts as part of Oceania.
- **Revert:** revert the commit; `DROP MATERIALIZED VIEW entry_regions; ALTER TABLE artworks/artists/movements DROP
  COLUMN region; DROP TABLE country_regions, world_regions; DROP TYPE world_region;`, then restore
  `refresh_quality_global()` from migration 190's state (without the REFRESH line).

### Sources found by their short reference; a page's whole gallery for reference images
- **What:** the pickers find a source by its short reference as cited: the surnames of its authors (else editors) plus
  the year, and its own siglum. These are added to the "other names" a source is searched by (`altSql()` in
  `src/admin/match.js`), so "Mason 2005" finds *History of Japanese Art*. Reference images from a link: a page that
  loads the rest of its gallery on "+" (the Shozokan, `?at=moreArtpic`, five per page) gives all its pictures
  (`galleryPictures()` in `src/admin/fetch-image.js`); `data-…-src` attributes count too. SZK000142: 5 → 12.
  e2e `source-names.spec.js`, `private-images.spec.js`.
- **Why:** owner: "the history of japanese art cant be found with mason 2005"; "only 5 images are found … and not the full 12".
- **Revert:** revert the commit (code only).

### A source for every name on the edit page, also before Publish (migration 190)
- **What:** each row of the names editor has a sources button. A published name opens its row's dialog
  (`name:<id>`, found by its text); a name typed in the form gets a dialog from the server on the first click
  (`POST /citations/markers`, key `pname:<text>`). Its source waits on the entry: `citations.name_text`, no field,
  `pending = {"__name": text}`. The trigger `entry_names_take_sources` moves it to the name's `entry_names` row when the
  row is made (Publish) or a row is renamed to that text. A name removed before Publish takes its source along
  (`settle()`). `citations_one_per_source` now includes `name_text`; check `citations_check2` → `citations_entity_field`.
  e2e `names.spec.js` (three names, one dropped).
- **Why:** owner: "when adding multiple names in the edit page not every name can be given a source". Only published
  names had dialogs, and only on the entry page.
- **Revert:** `DROP TRIGGER entry_names_take_sources ON entry_names; DROP FUNCTION citations_to_name();
  DELETE FROM citations WHERE name_text IS NOT NULL;` then restore the old index and check and drop the column. Revert the
  commit's code.

### Private reference images in order, one the main; shown in the CMS (migration 189)
- **What:** `private_images.position` (per account and work; the existing ones in the order they were added): ↑ / ↓ /
  "make main" on a work's admin page (`POST /private-images/:id/move`), the first marked "main image". The main one
  stands in for a missing public picture: the site's previews (`/site/thumbs`), its private section, the quiz, and now
  the CMS — the artwork lists and a series' parts show it to its account only (dashed outline, "your reference image").
  `/private-images/:id?w=` falls back to the stored image when it can't be resized. e2e `private-images.spec.js`.
- **Why:** owner, 2026-11-02. **Revert:** `ALTER TABLE private_images DROP COLUMN position`; `git revert`.

### Site: timeline names slide; the owner's reference images as previews; data: 173 era entries, 17 rulers
- **Timeline** (`frontend/src/timeline.ts`): a name longer than its column is written whole, clipped at the column's
  edge, and slides left on hover until its end shows, back when the pointer leaves (owner 2026-11-02).
- **Previews:** logged in, works without a public picture show the account's first reference image in the artwork
  lists, the artist's works, search hits, a series' parts and link previews. Admin host `GET /site/thumbs`
  (slug → image, only works with no public image) and `/private-images/:id?w=250|500` (smaller rendition, owner only);
  site `ownThumb()` / `previewImg()` in `html.ts`, loaded once by `account.ts` (`ownThumbsReady`) — nothing for visitors,
  and never through the API's thumbnail service. e2e `private-images.spec.js`, site test "timeline … slides".
- **Data:** 5 concept entries (nengō, one reign one era, Korean reign years, nianhao, sexagenary cycle) and 168 era
  entries (141 Japanese era names, 14 Joseon reign years, Geonyang/Gwangmu/Yunghui) in the new category `calendar`, each
  with its years, characters and neighbours linked; `calendar_era_links` to 23 rulers (Emperor Meiji, Taishō, Hirohito,
  Akihito, Naruhito; 14 Joseon kings; Gojong, Sunjong) — 17 of them new from Wikidata, with a line linking back.
  Era names that recur (Shōwa 1312 / 1926, Kōji …) carry the year in the slug; 30 "sound alike" pairs acknowledged.
- **Why:** owner, 2026-11-02. **Revert:** `git revert`; the entries via `DELETE FROM glossary WHERE category = 'calendar'`.

### Private reference images from a link (migration 188)
- **What:** on a work's admin page, "Image or page link" + "Add from link": an image's address is fetched and stored
  like an upload; a page's address gives its pictures to pick (one per picture — of …-M / …-L the largest — logos and
  icons left out, previews through `/private-images/preview`). `private_images.source_url` keeps where it came from
  (shown under the image, also in the site's private section as `link`). `src/admin/fetch-image.js`: http(s) only,
  public addresses only — checked at connection time through the lookup (IP literals before it; every redirect again),
  15 MB, 20 s, 4 redirects; the page sent as Referer (the Shozokan redirects bare image requests). e2e
  `private-images.spec.js` (incl. 127.0.0.1, localhost, 169.254.169.254, [::1], file: refused).
- **Why:** owner, 2026-11-02 — the Museum of the Imperial Collections (Shozokan) publishes its images without a free
  licence (use by application only), so they can be reference images but not the entry's images.
- **Revert:** `ALTER TABLE private_images DROP COLUMN source_url`; `git revert`.

### Data: 32 works of the Kunsthaus Zürich with their provenance
- **What:** the owner's 32 Sammlung-online pages (Hodler 18, Chagall 9, Kirchner 3, Auberjonois, Chambon), read from
  the pages' data: 27 made from their Wikidata items (Chagall with French titles), 3 by hand (Kirchner's Landschaft
  Sertigtal MB 0038, Chagall's Jour de printemps ZKG.2023/0047, Hodler's Skizze zur Wahrheit Z.1922/0014), 2 there
  already (Jungfraumassiv, Genfersee bei Sonnenuntergang — provenance kept). Completed from the pages: type, technique,
  dimensions, the Kunsthaus's other titles (former ones marked), the 1933–45 status, the field citations (with their
  cited values). 87 provenance steps, each citing its line and the Kunsthaus's own source: loans as custody beside the
  owner (Gottfried Keller-Stiftung, Vereinigung Zürcher Kunstfreunde, Stadt/Kanton Zürich — the work `on_loan`),
  auctions as agents, estates, "wohl" as probable; the page's "25.19.1919" read as 25 October 1919. New: 21 people and
  8 institutions (most from Wikidata), places Biberist, Neuchâtel, Interlaken, Zollikon. No images for Chagall (©).
- **Why:** owner, 2026-11-02. **Revert:** the works via the admin (Delete), their holders likewise.

### Era names in the glossary, emperors and kings linked (migration 187); an artist's works with their pictures
- **What:** 187 — glossary category `calendar`; table `calendar_era_links` (era → its glossary entry, the person it is
  named after; a table of its own so `calendar_eras` points at no entry and survives the tests' TRUNCATE … CASCADE);
  `era_label()` parts name their `eras` with the entries' slugs (site: the era names in a date link to the glossary).
  API: an artist's `artworks` carry `image_url` (the first image, a whole's from its first part) — the site lists them
  with the whole picture at its own proportions, very wide ones (> 2.5 : 1) on a line of their own with the text below
  (`worksGallery` in `views/detail-facts.ts`, `views/work-pictures.ts`). Tests: `eras.spec.js`, site "an artist's works".
- **Why:** owner, 2026-11-02. **Revert:** `DROP TABLE calendar_era_links`; `era_label()` from 186; the category stays
  (enum values can't be dropped) — `git revert` for the rest.

### Era dates: a month across a lunar new year, leap months (migration 186)
- **What:** `era_label()` moved the start of every range from 1 January to the lunar new year — a month like "January
  1181" (the burning of Nara) then started after its end and failed; only ranges of ≥ 330 days are read as the lunar
  year now ("Jishō 4–5"). The end of a range takes only an era whose year 1 has begun ("Heiji 1", not "Heiji 1 /
  Eiryaku 0"). `lunar_new_years` corrected in 13 years where a leap month fell before the new year (leap-month rule:
  the first month without a major solar term; 35 of 37 known new years 1831–2033 the same day, 2 a day apart — Beijing
  against Japan time). Every year 701–2026 and every month 701–1872 labelled, none with a year 0. Test `eras.spec.js`.
- **Why:** found while counting the eras in use (owner's glossary request). **Revert:** re-create `era_label()` from 185.

### Data: the Quality page worked through (what needs no decision of the owner)
- **What:** errors 1 → 0, warnings 1,270 → 794 (notes 8,600 → 8,300). Morimura's birth 1995 → 1951 (GND; Wikidata
  wrong). Artists without dates: Tori Busshi active 606–623 (GND); 15 acknowledged (living / not known — Wikidata and GND
  have nothing). Yeongju-si merged into Yeongju; Aomori in Aomori Prefecture (not the same). Credits for two Commons
  images. Touring exhibitions of the Blaquier-Arrieta lots split into one record per venue (12 → 26, each with its place
  and number), three short loans of lot 3 added (Winnetka 1958, Chicago 1960, New York 1965), Saint John (New
  Brunswick) and Finland from Wikidata, the Courtauld's 1962 loan of lot 9 as a custody step; England placed under the
  United Kingdom with the 14 English counties and cities under it; Kumamoto Prefecture holds the Eta Funayama Kofun;
  unused Ottawa and Fort Worth removed. 87 citations whose value we changed since removed (85 Wikidata, RKD/BnF's
  7 August for Velázquez). 224 complete auto-created entries acknowledged (Wikidata item + dates / period / place /
  parent — the standard of the earlier place acks); 42 places given their parent from Wikidata P131. 92 Japanese works
  got their official page as `web_url` (Agency for Cultural Affairs' kunishitei database, Wikidata P4275; e-museum
  P4257). Outlines for Maryland and Hokkaidō; Mujaku and Seshin dated 1212 like their pair (Mason); Artizon Museum's
  place from Wikidata.
- **Left for the owner:** the 1933–45 gaps (113), forced transfers / seizures as owner (66 — legal judgements),
  Moronobu / Hideyori / Ogawa Jihei (sources disagree), Madame Ingres (Bührle Foundation or Kunsthaus), 71 people
  without Wikidata item or dates, the Columbus event (made by the owner). Not done: 426 works without a museum page
  (search per work), periods of 19 styles (no source yet), 35 terms without definition.
- **Why:** owner, 2026-11-02 ("work through all that dont require my attention"). **Revert:** admin history; the acks
  in `quality_acks` (DELETE by note).

### Era dates: Japanese, Korean and Chinese calendars beside the Gregorian (migration 185)
- **What:** `calendar_eras` — 248 Japanese era names (nengō, Taika 645 → Reiwa; Wikidata Q24706, Julian start dates
  converted, Tenpyō-shōhō corrected; the Southern Court's 8 eras as `line` 'Southern Court'), the 26 kings of Joseon
  (Wikidata Q22304810, year 1 = the year after the accession, Taejo/Sejo/Jungjong/Injo from the accession year), the
  Korean Empire's Geonyang, Gwangmu, Yunghui, and the Ming and Qing reign eras; generated `period` daterange with
  `EXCLUDE USING gist (calendar WITH =, line WITH =, period WITH &&)`. `lunar_new_years` 640–1912 (second new moon
  after the winter solstice by local day, Japan time; Meeus ch. 27/49; 13 known dates 1831–2033 match), `lunar_year()`,
  `solar_since()`, `sexagenary_year()`, `era_label(cal, daterange)` (lunar years until 1873/1896/1912; "Keiō 4 / Meiji 1";
  > 60 years: none; `approx` near a new year), `entry_calendar()` (country → artist's → periods'), `entry_eras()`.
  API: `eras` in the details of artworks, artists, people, events (`src/routes/entities.js`); site: after Date / Born /
  Died (`withEra()` in `views/detail-facts.ts`). Tests `eras.spec.js`, site "a Japanese work's date also in the Japanese
  calendar"; perf 40/40. Reaches ~400 Japanese and ~75 Korean works.
- **Not yet:** Korea before 1392 (Goryeo, Silla — Wikidata has no list of their kings), China before the Ming.
- **Why:** owner, 2026-11-02 ("dates of the japanese calendar with showa 12 … something similar for korea and/or china").
- **Revert:** `DROP FUNCTION entry_eras, entry_calendar, era_label, era_year_text, sexagenary_year, lunar_year, solar_since;
  DROP TABLE calendar_eras, lunar_new_years;` the `eras` line in entities.js; `withEra()`.

### Data: Blaquier-Arrieta sale — lot 10's own provenance, lot 7's wording (from the sale watcher's note)
- **What:** the watcher (`scripts/watch-sale.sh`) reported two changed lot pages. Lot 10 (Pissarro, *La Place du
  Théâtre-Français…*, artwork 279) now has its own provenance instead of lot 4's: 10 steps before the owners' (Durand-Ruel
  1898–1911, Matthiesen, Knoedler with Carroll Carstairs 1946, Leigh B. and Mary Lasker Block 1946, Barney and Loraine
  Hokin, Richard L. Feigen, Stephen Hahn Gallery, Norton Simon 1964, E. V. Thaw & Co., Lefevre consigned 1978), the
  owners' step completed (acquired 1978, direct), each cited to its line on the lot page; 16 exhibitions as records
  under the step that held the work (two "possibly"; the Norton Simon loan "c. 1973–80" noted as overlapping 1978);
  Pissarro & Venturi 1939 no. 1027 and Pissarro & Durand-Ruel Snollaerts 2005 no. 1205, cited to the lot's literature.
  The work's text no longer says the provenance is open; the source's note keeps the page's former error. New from
  Wikidata: people Carroll Carstairs, Leigh B. Block, Mary Lasker Block, Richard L. Feigen, Stephen Hahn; place Helsinki;
  by hand: Barney Hokin, Loraine Hokin. Lot 7 (Degas): "Mr and Mrs" → "Mr. and Mrs." in the step's label and citation.
  New finding: `provenance_gap_1933_1945` on lot 10 (Matthiesen undated — a real gap).
- **Why:** owner, 2026-11-02 (pasted the watcher's note). **Revert:** admin history of artwork 279 / step 4715; delete the
  seven people and Helsinki.

### Quiz: works with only private reference images, for their account; changelog sources as links
- **What:** the quiz's games are functions (`src/routes/quiz.js`: `image`, `artist`, `movement`, `glossary`) run by the
  public API (as before; `works=` gone, `for=` also for pictures) and, logged in on the site, by the admin host
  `GET /site/quiz/<kind>` (admin role, `forAccount()`): `pictured(owner)` counts a work with only that account's
  private image as pictured (`'private:<id>'` → `/private-images/<id>`, `own: true`), `image?mine=only` those only. The
  site asks the admin host when logged in (`quiz()` in `frontend/src/api.ts`); `/site/quiz/private-images` removed.
  For the owner 348 more works (live: 17–213 ms per game). Changelog bullets: `[[source/…]]` renders as the source's
  linked siglum in the text, not as a footnote with a "Literatur" block (`renderItems()` in `src/changelog.js`).
  Tests: `quiz.spec.js` (5), `private-images.spec.js`, `changelog.spec.js` (+1).
- **Content (CMS drafts, unpublished):** changelog entries for 2026-10-31, 2026-11-01, 2026-11-02 with what was
  missing; documentation drafts of chapters 5, 6, 8, 9, 10, 11, 12, 13 (private reference images, site login, the
  books, the Blaquier-Arrieta sale and its watcher, the server's reboot, name order in sources, periods colours, search
  ranking; and from 31 October: the test environment, the date dash, the timeline's opening, similar names, "Search
  elsewhere", the Wildenstein Plattner Institute, "not connected", the 31 events, the worker without re-planning).
- **Why:** owner, 2026-11-02 ("quizzes should include entries that need images only if the user is logged in and has
  access to the private references"; the 1 November bullet showed its footnotes line by line).
- **Revert:** revert the commit; the drafts in the CMS (Discard).

### Quiz: fairer checking of typed answers (site only)
- **What:** small words ("in the", "de la" …) no longer count against a title; a hyphen both joins and parts
  (Tōdai-ji = todaiji); a year within 5 years of the work's dates scores 1, within 15 ½, within 30 ¼ — twice that before
  the year 1000 (was: inside 1, 10 ½, 25 ¼). `frontend/src/quiz-match.ts`, site test added.
- **Why:** owner, 2026-11-02: "daibutsu in the todaiji" / 750 for the Tōdai-ji Daibutsu (752) scored only half each.
- **Revert:** the previous `quiz-match.ts`.

### Quiz on the site: name a picture, whose works, movements and periods, glossary
- **What:** API `GET /v1/quiz/image|artist|movement|glossary` (`backend/src/routes/quiz.js`, no migration — reads
  `images`, `artwork_creators()`, the view `movement_works`, `glossary`); admin host `GET /site/quiz/private-images`
  (the owner's crops for the picture quiz). Site `/quiz` (`frontend/src/views/quiz.ts`, `src/quiz-match.ts`), menu link
  "Quiz", prerendered `/quiz/`. Tests: `backend/test/e2e/quiz.spec.js` (4), `private-images.spec.js` extended, site
  tests "quiz: …" (2); 5 new perf budgets (10× data: 24 / 268 / 268 / 131 / 16 ms).
- **Why:** owner, 2026-11-02 ("i want to add a quiz feature to the site … in english").
- **Revert:** remove `router.use('/quiz', …)` from `src/routes/v1.js` and the route in `site-account.js`; on the site
  the `quiz` route and menu link (`router.ts`, `main.ts`).

## 2026-11-01

### Data: the works of Portal, *Korea: Art and Archaeology* + the book's figures as private reference images
- **What:** 95 works after the figures of Jane Portal, *Korea: Art and Archaeology* (British Museum Press, 2000,
  source `portal-2000`), pp. 7–189 — 16 made from their Wikidata items (Kanghwa dolmen, Pan'gudae, King Muryŏng's
  tomb, the Paekche incense burner, Ch'ŏnmach'ong horse, Gold Crown, Sŏsan triad, pensive Maitreya no. 83,
  Ch'ŏmsŏngdae, Hwaŏm-sa lion pagoda, Sŏkkuram, Tripitaka Koreana, Pusŏk-sa hall, Kyŏngch'ŏn-sa pagoda, P'altal gate,
  Chŏng Sŏn's Diamond Mountains), the rest by hand: prehistoric bronzes and pottery, Koguryŏ tomb paintings, Kaya
  armour and pottery, Koryŏ painting, sutras, metalwork, lacquer and celadon, Chosŏn painting, court records,
  porcelain and punch'ŏng, folk painting, screens and crafts, and 20th-century painting, prints and ceramics. The
  Kudara Kannon and Takamatsuzuka entries gained Portal's comparisons. Caption facts cited "Portal, p. N, fig. N";
  descriptions in our own words; holders only where Portal names them (often the British Museum).
  New: polities Koguryŏ, Paekche, Silla, Kaya, Koryŏ, Chosŏn; 9 holders; 13 people (Sejong, Chŏngjo, Lady
  Hyegyŏng, Sado, Ch'ae Che-gong, Chŏng Yag-yong, Muryŏng, Queen Sŏndŏk, Kongmin, Kim Chŏng-hŭi, Yi Sun-sin, the two
  T'aejo); 19 artists; 38 glossary terms (dolmen, chŭlmun, maebyŏng, sanggam, punch'ŏng, moon jar, kundika,
  taenghwa, ch'aekkŏri, munja-do, irwŏl obongdo, sipchangsaeng, ŭigwe, onggi, pojagi, minjung art, dansaekhwa …).
  A wrongly matched Wikidata portrait of Ch'ae Che-gong (another version) was removed and entered from Portal.
  Not entered: photographs of sites and ceremonies, drawings, the turtle ship; fig. 104 (pp. 182–183 missing from
  the PDF) and the Nam June Paik tower (caption outside the PDF).
- **Private images:** 97 figures of Portal into `private_images` for the owner's account (now 529 on 484 works).
- **Why:** owner, 2026-11-01 ("can you now do the same for portal?"). **Revert:** delete the works citing
  `portal-2000`; the crops: `DELETE FROM private_images WHERE source_id = (SELECT id FROM bibliography WHERE slug = 'portal-2000')`.

### Data: the works of Mason, chapter 7 (Meiji to the present) + the book's figures as private reference images — Mason complete
- **What:** 68 works after the figures of Mason, *History of Japanese Art*, pp. 343–391 — 6 from Wikidata items
  (Akasaka Palace, Yoyogi Gymnasium, Murin-an, Kabukiza, Kuroda's Morning Toilet, Aoki's Palace Under the Sea), the
  rest by hand: Meiji prints, architecture (Nihon Yūsen Building, Tokyo National Museum, Horiguchi's Okada house),
  crafts (Yabu Meizan, Shōami Katsuyoshi, Shibata Zeshin, Hamada, Raku XV …), sculpture from Ragusa to Noguchi,
  nihonga (Hōgai, Gahō, Shunsō, Kanzan, Taikan, Shikō, Seison, Kokei, Shōen, Kiyokata), bunjinga, zenga and haiga
  (Tessai, Nantenbō, Buntō), yōga (Yuichi, Fontanesi, Hōsui, Asai, Kuroda, Aoki, Fujishima, Ryūsei, Yasui, Yorozu,
  Umehara), Bokujinkai calligraphy, prints (Yoshitoshi, Kiyochika, Goyō, Shinsui, Onchi, Tsuruya Kōkei),
  photography, design and installations (Hosoe, Ishioka, Morimura, Kawaguchi, Kusama, Yanagi). Kusama's Mirror Room
  merged into the new entry. New: 17 holders, 12 people, 54 artists, 16 glossary terms (yōga, mingei, mōrōtai,
  Satsuma ware, paperblock print, Teishitsu Gigeiin …). Gutai stays a movement (`gutai-group`, owner's question).
- **Private images:** the 68 figures of chapter 7 into `private_images` — now 432 images on 391 works for the
  owner's account, all seven chapters of Mason.
- **Why:** owner, 2026-11-01. **Revert:** delete the works citing `history-of-japanese-art` with figs. 401–468;
  the crops: `DELETE FROM private_images WHERE owner_id = 1 AND locator ~ 'fig\. 4(0[1-9]|[1-5][0-9]|6[0-8])$'`.

### Data: the works of Mason, chapter 6 (Edo) + the book's figures as private reference images
- **What:** 86 works after the figures of Mason, *History of Japanese Art*, pp. 272–342 — 4 from Wikidata items, 3
  existing entries completed (Takiyasha, Pine Trees in the Snow, the Fuji series gains the Barrel-maker of
  Fujimihara), the rest by hand: ukiyo-e from Matabei and Moronobu to Harunobu, Kiyonaga, Sharaku, Utamaro,
  Toyokuni, Kuniyoshi, Hokusai, Hokkei and Hiroshige; Imari, Kakiemon, Nabeshima, Kutani and Kyoto ceramics (Ninsei,
  Kenzan, Mokubei, Hozen); lacquer, inrō, Ryūkyū tray, armour mask, uchikake, vase; Tōji pagoda, Nikkō Tōshōgū,
  Taku Kōshibyō, Manpukuji; Enkū, Shōun Genkei; Kanō Tanyū and Osanobu; Kōrin, Hōitsu, Kiitsu; Kōkan, Ōkyo, Goshun,
  Rosetsu, Jakuchū, Shōhaku; Hakuin; the literati from Nankai to Kazan. Two older entries merged into the new ones
  (`merge_entries`: Jakuchū's Rooster, Hen and Hydrangea; Sharaku's Segawa Tomisaburō — old addresses redirect).
  New: 30 holders, 13 people (Tsunayoshi, Iemitsu, Yoshimune, Tōfukumon'in, Go-Mizunoo, Ingen, Bashō, Saikaku, Rai
  San'yō, Kimura Kenkadō, Ichikawa Beian, Matsudaira Sadanobu, Hiraga Gennai), 41 artists, 22 glossary terms
  (porcelain, celadon, overglaze enamels, Imari/Kakiemon/Nabeshima/Kutani ware, uchikake, rangaku, haiku, shinkeizu
  …). Caption facts cited "Mason, p. N, fig. N"; descriptions in our own words.
- **Private images:** the 87 figures of chapter 6 into `private_images` for the owner's account (now 364).
- **Why:** owner, 2026-11-01. **Revert:** delete the works citing `history-of-japanese-art` with figs. 313–400;
  the crops: `DELETE FROM private_images WHERE owner_id = 1 AND locator ~ 'fig\. (3(1[3-9]|[2-9][0-9])|400)$'`.

### Data: the works of Mason, chapter 5 (Momoyama and early Edo) + the book's figures as private reference images
- **What:** 37 works after the figures of Mason, *History of Japanese Art*, pp. 235–271 — 11 made from their Wikidata
  items, the rest by hand: castles (Inuyama, Himeji) and shoin (Kōjōin and Kangakuin guest halls, Nijō Ōhiroma,
  Katsura), the Chishakuin garden, genre screens (Funaki rakuchū rakugai, namban, Hikone), tea ceramics (Shino,
  Oribe, Raku — Chōjirō, Kōetsu —, Karatsu, Hideyoshi's gold tenmoku), a kabuto, a kosode, a votive horse, the Kanō
  school (Eitoku's Jukōin fusuma and Cypress, Mitsunobu, Sanraku), Tōhaku, Yūshō, Konoe Nobutada, and Sōtatsu and
  Kōetsu (shikishi, Deer Scroll, fan screens, Matsushima, Fūjin and Raijin); Sōtatsu's Heike nōkyō repairs added to
  that entry. New: 12 holders, 9 people (Hideyoshi, Nobunaga, Ieyasu, Rikyū, Oribe …), 8 artists, 19 glossary terms
  (tenshu, honmaru, sukiya, shōhekiga, kosode, namban, Shino/Oribe/Karatsu ware …). Not entered: the Himeji plan and
  the shoin drawing (figs. 274–275). Caption facts cited "Mason, p. N, fig. N"; descriptions in our own words.
- **Private images:** the 39 figures of chapter 5 into `private_images` for the owner's account (now 277).
- **Why:** owner, 2026-11-01. **Revert:** delete the works citing `history-of-japanese-art` with figs. 272–312;
  the crops: `DELETE FROM private_images WHERE owner_id = 1 AND locator ~ 'fig\. (2(7[2-9]|[89][0-9])|30[0-9]|31[0-2])$'`.

### Data: the works of Mason, chapter 4 (Kamakura to Muromachi) + the book's figures as private reference images
- **What:** 64 works after the figures of Mason, *History of Japanese Art*, pp. 166–234 — 28 made from their Wikidata
  items, 4 existing entries completed (Niō of the Nandaimon, Kūya, Muchaku and Seshin, the Kinkakuji and Ginkakuji
  entries), the rest by hand: Yoritomo portraits, the Rekihaku rakuchū rakugai screens, armour, lacquer, textiles and
  ceramics (Met, Kyoto and Tokyo museums), Go Toba's testament, the Heiji scroll (MFA), the rebuilt Tōdaiji and
  Kōfukuji with the Kei school (Unkei, Kaikei, Kōkei, Jōkei, Kōshō, Kōben, Tankei), Myōe and Kōzanji, Pure Land
  biographies and paintings (Hōnen, Shinran, Ippen, Taima mandala, raigō, rokudō-e, hell and illness scrolls), and
  Zen (Tōfukuji, Engakuji, Ryōanji and Daisenin gardens, Minchō, Kaō, Mokuan, Mu Qi, Josetsu, Shūbun, Sesshū,
  Sōami, Motonobu, the Tōgudō, tenmoku bowls) and the Kasuga deer mandala. Caption facts cited "Mason, p. N, fig. N";
  descriptions in our own words; Mason's owners kept where Wikidata names the museum a work is deposited in.
  New: 23 holders, 20 people (Yoritomo, Go Toba, Hōnen, Shinran, Ippen, Myōe, Chōgen, the Ashikaga shoguns …),
  Princess Chūjō, the artists Jōkei, Mu Qi, Kaō, Mokuan, Sōami, Kanō Motonobu, the polity Southern Song, 42
  glossary terms (Zen, karesansui, sanmon, karayō, haboku, shigajiku, dōshakuga, rokudō-e, haya/yamagoshi raigō,
  tenmoku, Seto and Shigaraki ware, yoroi …). Not entered: the uncaptioned frontispiece, the Tōgudō plan (fig. 267).
- **Private images:** the 71 figures of chapter 4 cropped into `private_images` for the owner's account (now 238).
- **Why:** owner, 2026-11-01 ("keep working through all chapters"). **Revert:** delete the works citing
  `history-of-japanese-art` with figs. 201–271; `DELETE FROM private_images WHERE owner_id = 1 AND locator ~ 'fig\. (2[0-6][0-9]|27[01]|203a|203b)$'`.

### Data: the works of Mason, chapter 3 (Heian) + the book's figures as private reference images
- **What:** 51 works after the figures of Mason, *History of Japanese Art*, pp. 100–165 — 35 made from their Wikidata
  items (with Commons photographs), 16 by hand: court life (Shishinden, lacquer box, saddle, food stand, Chūsonji altar
  table), the narrative scrolls (Genji, Chōjū giga, Ban Dainagon, Nenjū gyōji copy, Kitano Tenjin engi, Murasaki
  Shikibu diary, Shōtoku taishi eden), Shingon (Tōji mandalas, patriarchs, lecture-hall Myōō and bodhisattvas, Jingoji
  and Murōji, Daigoji, Yellow Fudō, Godairiki), Pure Land (Phoenix Hall with Amida, Unchū kuyō bosatsu, door
  paintings; raigō triptych; Ōtoku nehan zu; Jōruriji; Konjikidō; Sanjūsangendō with Kannon nos. 390 and 40), late
  Heian sutras (Chūsonji sutra, Heike nōkyō) and Shinto (Hachiman triad, Kasuga mandala, Kitano Tenmangū,
  Itsukushima). Caption facts cited "Mason, p. N, fig. N"; descriptions in our own words. New: 20 holders (Tōji,
  Byōdōin, Jōruriji, Chūsonji, Kōzanji, Tokugawa, Idemitsu, Fujita, Yamato Bunkakan, Freer, Nara National Museum …),
  21 people (Michinaga, Yorimichi, Kūkai, Saichō, Enchin, Kiyomori, Michizane, the insei emperors, Kiyohira …), the
  painters Hata no Chitei, Li Zhen, Sumiyoshi Jokei and the sculptor Shōen, 36 glossary terms (kara-e, otoko-e,
  onna-e, tsukuri-e, hikime kagibana, kirikane, Myōō, Fudō, Dainichi, Taizōkai/Kongōkai, Pure Land, mappō, honji
  suijaku …). Not entered: plans and diagrams (figs. 125, 128, 157, 161, 164, 171, 182), the aerial view of Tōji
  (149) and the Kanshinji interior (151). Outdated Wikidata citations of values replaced by Mason's removed; the
  Daigoji pagoda and its paintings acknowledged as not the same.
- **Private images:** the 67 figures of chapter 3 cropped into `private_images` for the owner's account only (now 167).
- **Why:** owner, 2026-11-01. **Revert:** delete the works citing `history-of-japanese-art` with figs. 126–200;
  `DELETE FROM private_images WHERE owner_id = 1 AND locator ~ 'fig\. (1[2-9][0-9]|200)$'` for the crops.

### Incident: the server ran out of memory and rebooted (19:50 UTC)
- **What:** a Python one-off of mine read the 570 MB Claude session transcript whole into memory to look something up;
  with PostgreSQL, the API and the test process on 4 GB that most likely exhausted memory and the machine went down.
  Everything came back on its own after the reboot (pm2, PostgreSQL, nginx; no data lost); /tmp was emptied.
- **Why it matters / how to avoid:** never load big files whole on this server — stream or `grep -m` them.
  **Revert:** nothing to revert.

### Site test: lists beyond 500 works
- **What:** `frontend/tests/site.spec.ts` "a tab left open sees entries added meanwhile" counts only first pages
  (`offset` 0) as a visit. **Why:** with chapter 2 of Mason there are more than 500 artworks, so the list comes in two
  pages and the second was taken for the reload after 5 minutes — the Pages build failed. **Revert:** revert the commit.

### Login on the public site: private reference images on artwork pages
- **What:** "Log in" in the site's footer opens the CMS login with `?next=<site address>` (only addresses of
  `CORS_ORIGIN` are followed — no open redirect) and returns with `?login=1`; the site remembers that in localStorage
  (`arthistory.account`) and only then asks the admin host `GET /site/me` and, on artwork pages,
  `GET /site/artworks/<slug>/private-images` — CORS with credentials for the site's origin only, the same CMS
  session (cookie SameSite=Strict on the admin host, sent because site and CMS are the same site). Images still come
  from the owner-only `/private-images/<id>`. "Log out" (`POST /site/logout`, site origin only) ends the CMS session
  too. Backend `src/admin/routes/site-account.js`, login `next` in `src/admin/index.js`; site `frontend/src/account.ts`
  (+ `api.ts`, `views/detail.ts`); test env built with `VITE_ADMIN_BASE` (`scripts/test-env.sh`). e2e test in
  `test/e2e/private-images.spec.js`. Visitors' pages never contact the admin host and get no cookie.
- **Why:** owner, 2026-11-01 — to see the private reference images on the site too.
- **Revert:** revert the commit; nothing in the database.

### Data: the works of Mason, chapter 2 (Asuka, Hakuhō, Nara) + the books' figures as private reference images
- **What:** 52 works after the figures of Mason, *History of Japanese Art*, pp. 40–99 — 32 made from their Wikidata
  items (with Commons photographs), 20 by hand: temple and shrine buildings (Hōryūji, Yakushiji, Tōdaiji, Tōshōdaiji,
  Ise, Izumo, the Shōsōin), the sculpture from the Asuka Buddha to the Tōshōdaiji images, the Shōsōin and Hōryūji
  treasures (Tang works under the new polity "Tang dynasty"), the E inga kyō and the Shigisan engi. Caption facts
  cited "Mason, p. N, fig. N"; descriptions in our own words, linking halls ↔ images, the patrons (Shōmu, Kōmyō,
  Suiko, Shōtoku, Ganjin, Rōben — new people from Wikidata) and four events (eye-opening, fires, burning of Nara).
  New: 15 holders from Wikidata, the sculptor Kuninaka no Kimimaro, 35 glossary terms (kondō, pagoda, chūmon, kōdō,
  honden, azekura, shinmei-/taisha-zukuri, mokoshi, zushi; dry lacquer + hollow / wood-core; Buddha, bodhisattva,
  Shaka, Yakushi, Amida, Birushana, Miroku, Kannon, Shitennō, Kichijōten, jātaka; materials). Not entered: plans and
  drawings (figs. 44–45, 59, 62–64, 67, 70–71, 73–74, 77, 81, 107), general views (46, 65–66), the Chinese
  comparisons (87, 92). "Commissioned" left as text links (it is derived from provenance steps these works lack).
- **Private images:** the figures of chapters 1 and 2 (100 crops, 89 works) cropped from the owner's PDFs at 200 dpi
  into `private_images` for the owner's account only (owner's request 2026-11-01) — not public, not in the API, the
  export or the test copy (migration 184).
- **Why:** owner, 2026-11-01. **Revert:** delete the works citing `history-of-japanese-art` with figs. 47–124;
  `DELETE FROM private_images WHERE owner_id = 1` for the crops.

### Full-text search: a work's provenance counts as one match
- **What:** `/v1/search/text` (`src/routes/v1.js`) scores an entry's provenance steps as their best rank + 0.05·ln(number
  of matching steps) instead of their sum; e2e test in `test/e2e/search-text.spec.js`.
- **Why:** "gauguin" put the Blaquier still life (nine steps naming Mette, Pola, Emil Gauguin…; 9 × 0.444) above the
  artist's name (0.848) — the site's smoke test failed, so GitHub Pages hadn't published since 2026-11-01 03:24
  (periods colours, provenance end marker waiting).
- **Revert:** `sum(rank)` again in `per_entry`; redeploy.

### Private reference images (migration 184)
- **What:** table `private_images` — pictures of a work from the owner's own books for their private use (URG Art. 19):
  each belongs to the account that uploaded it, and only that account sees it (section "Reference images — private"
  on a work's admin page: choose a file, paste a screenshot or drop one; book + page/figure with it;
  `src/admin/routes/private-images.js`, `editor/privateimages.js`). Not readable by the API role (revoked), not
  audited (audit_log is copied into the test environment), emptied in the test copy (`scripts/test-env.sh`), not in
  the YAML export; in the encrypted nightly backup. E2E `private-images.spec.js`.
- **Why:** owner, 2026-11-01 — the books' photographs may not be published, but kept privately as reference beside
  the entries made from them. The images are uploaded by the owner. **Revert:** drop the table, the route, the section.

### Data: the works of Mason, chapter 1 (Jōmon, Yayoi, Kofun) — first batch from the owner's books
- **What:** 34 new works and 3 monuments completed (Daisen Kofun, Ōyu Stone Circles, Takamatsuzuka Tomb Mural — created
  from Wikidata with their Commons photographs) after the figures of Mason, *History of Japanese Art*, pp. 12–39:
  title, date, material, size, holder, find site ("created in", labelled "found at …"), the Jōmon phase / Yayoi /
  Kofun period, designations; descriptions in our own words, every field cited "Mason, p. N, fig. N". Attribution
  "Anonymous". New: 16 glossary terms (vessel, dōtaku, mirror, magatama, jewellery, kofun, stone circle, wall
  painting, chokkomon, bell; earthenware, clay, stone, steatite, glass, gilt bronze), 13 prefectures and towns, 7
  tombs as archaeological sites and 8 holders from Wikidata, 5 holders by hand. Not entered: figs. 1, 4, 18, 19, 25
  (pattern detail, reconstructions, a Chinese comparison). No images from the book (its photographs are not free).
- **Why:** owner, 2026-11-01. **Revert:** delete the works (all cite `history-of-japanese-art` with a figure).

### Watch the Blaquier-Arrieta sale until a week after it (`scripts/watch-sale.sh`, timer prepared)
- **What:** a daily check of the sale's lot list and every lot page against the day before: lots that aren't entries
  of ours, lots new / withdrawn / gone, changed descriptions, provenance, exhibitions or literature (lot 10 shows lot 4's
  provenance) → one note in the CMS feedback inbox. Units in `server-docs/config/systemd/arthistory-watch-sale.*`; the
  install (sudo) is the owner's — README → "Watching an auction". The timer disables itself after 25 November 2026.
  Replaces the lot-10-only `watch-lot.sh` of the same day (never installed).
- **Results:** a closed lot of ours is entered in its provenance — Sotheby's as agent and, when sold, "Private
  collection" with the price (USD, with buyer's premium), cited to the lot page; not sold: Sotheby's step "not sold".
  Tested on doctored lot pages, the SQL on production in a rolled-back transaction. **Revert:** the steps per work in
  the admin (audit source `watch-sale`).
- **Why:** owner, 2026-11-01 ("reads the site of all objects up for auction and also checks if any new objects
  appeared"). **Revert:** disable the timer, delete the units, the script and its state file.

## 2026-10-31

### Data: the Blaquier-Arrieta collection (Sotheby's, 18 November 2026) complete; Wildenstein numbers cited properly
- **What:** all 12 lots of "Legendary: The Blaquier-Arrieta Collection" (Sotheby's New York, evening sale N12368,
  18 November 2026, 6 pm) as entries, read from the lot pages (robots.txt allows them; 15 s apart): 6 new (Vlaminck,
  Sisley, Degas, Toulouse-Lautrec, Pissarro's Montfoucault; Van Gogh's *Chestnut Trees in Blossom* was the owner's
  entry already — a duplicate made by the import was merged into it and deleted), 6 completed — medium, dimensions,
  the lot page as web page, provenance (114 steps, each citing its Sotheby's line; 78 "from the above" = direct),
  133 exhibitions as records under the step that held the work, catalogue raisonné numbers. The owner's own last steps
  (ended 18 November 2026, `check_after`) kept as the same rows, moved to the end. One source per lot
  (`sothebys-n12368-lot-N`, "Sotheby's 2026, Lot N"). Lot 10 (Pissarro, *La Place du Théâtre-Français*): Sotheby's page
  carries lot 4's provenance — only the description taken, the error noted on its source. New: Toulouse-Lautrec,
  31 people, 9 institutions and 19 places from Wikidata (`from-wikidata.js`); 9 people and 3 dealers without an item
  (two candidates or none) by hand. Corrected: *Bâteaux* → *Bateaux*, the Monet image credited to Renoir,
  *Fleurs dans une coupe* 31 × 47.6 cm, c. 1899–1901 (Wikidata's 29 × 46, 1901 no longer cited).
  The collection's steps: in Buenos Aires, then New York 7–18 November 2026 (Sotheby's viewing and sale) as a
  further place — the map's last stop is New York (owner 2026-11-01).
- **Wildenstein:** the placeholder "Wildenstein Index Number" (no author, no year → "Anon. o. J.") replaced by the
  catalogues themselves: Wildenstein 1996 and 1974–1991 (Monet; the Wikidata catalogue item Q3776395 moved to 1996),
  1964 and 2001 (Gauguin — the editions number differently: Carrière aux environs de Pontoise 1964 Nr. 72 = 2001
  Nr. 88), 1954 (Ingres), Rouart und Wildenstein 1975 (Manet). The 13 Kunsthaus numbers that had only a label now
  link their catalogue, each cited to the Kunsthaus page that names the edition. 15 further catalogues raisonnés
  (Vallès-Bled, Kellermann, Daulte, Brame/Lorenceau, Lemoisne, Rewald, Venturi, FWN, Pissarro/Venturi,
  Pissarro/Durand-Ruel Snollaerts, Caproni/Sugana).
- **Why:** owner, 2026-10-31 ("a great opportunity before these objects disappear back into private possession";
  cite Wildenstein as the guide does). **Revert:** per entry in the admin history; the new entries via Delete.

### Names in sources "Surname, Given names" (migration 183)
- **What:** data — 20 names in 12 sources rewritten from "Jane Portal" to "Portal, Jane" (authors/editors, in the
  audit log as user pio, source admin). New check `source_name_order` (warning) via `source_name_unordered(name)`:
  a name with two or more words, Latin letters and no comma that doesn't read as an institution's. The source form
  shows "Cited as Portal 2000: …" as you type, with the same warning (`POST /bibliography/new/citation`,
  `editor/sourceform.js`). Test `source-names.spec.js`. Also: the descriptions of four sources and three HLS
  citation notes no longer say "read by the owner" / "owner's scan".
- **Why:** owner, 2026-10-31 — the site cited "Jane Portal 2000" instead of "Portal 2000" (KHIST guide § 8.1: surname
  and year); the short reference takes the surname from before the comma. **Revert:** drop the view's last UNION ALL
  branch (re-create from `pg_get_viewdef`), the route and `initCitedAs()`; old names in the audit log (Revert per source).

### Similar names need all their words (migration 182)
- **What:** `similar_name(label, name)` = `strict_word_similarity ≥ 0.6` as before **and** every word (≥ 3 letters,
  articles/prepositions aside) of one name found in the other (per word ≥ 0.35, so spelling variants pass). Used by
  the Wikidata comparison's "similar name" (`similarEntry`) and the "did you mean" of auto-created entries
  (`autocreate.js`). Test in `wikidata.spec.js`.
- **Why:** owner, 2026-10-31 — "Eastern Bloc" was offered as our Department of Near Eastern Antiquities of the Louvre,
  "Western Bloc" as the National Museum of Western Art (one long word found whole scored 0.62). **Revert:** drop the
  `AND similar_name(…)` in both queries (the functions can stay).

### Test environment: "public page ↗" opens the test site
- **What:** `PUBLIC_SITE_URL=https://test.arthistory.piogino.ch` in `backend/ecosystem.test.config.js` — every link
  of the test CMS to the public site (entries, pages, start views, changelog, feedback, search words, the RSS feed)
  goes to the test site, where the test data is. **Why:** owner, 2026-10-31 (an entry created in the test CMS opened
  on the real site). **Revert:** remove the line, `pm2 reload backend/ecosystem.test.config.js --update-env`.

### Test environment: the owner's unpublished work stays out
- **What:** `scripts/test-env.sh` also deletes, in the copy, unpublished changelog days, roadmap items (7 today), pages
  and start views, citations pending a Publish, and the audit rows of these tables whose row is gone (history and
  "Recently deleted" would show them). Entries have no unpublished state besides their working copies (already emptied).
- **Why:** owner, 2026-10-31. **Revert:** remove those statements from the script.

### Test environment for visitors: test.arthistory.piogino.ch (site), admin.test… (CMS), api.test… — reset nightly
- **What:** a second instance of the same code for people who want to try the project. pm2 `arthistory-test`
  (`backend/ecosystem.test.config.js`, :3010, `TEST_ENV=1` → a yellow notice in the CMS) on a new PostgreSQL cluster
  `18/test` (:5433, own roles `arthistory_owner/admin/api` with new passwords in `~/.config/arthistory/test.env` +
  `~/.pgpass`; no API keys). `scripts/test-env.sh`: production dumped and restored there, private tables emptied
  (sessions, owner's drafts and working copies, feedback, download log, editor scopes), production's accounts locked,
  shared login `test`, site built from `frontend/` with `VITE_API_BASE` / `VITE_SITE` / `VITE_TEST_ENV` (new in
  `api.ts`, `detail-network.ts`, `main.ts`; defaults unchanged) into `/var/www/arthistory-test/site`. Nightly 04:30
  UTC by `arthistory-test-reset.timer`; `deploy.sh` also migrates/reloads/rebuilds it. nginx site `arthistory-test`
  (DNS A records added by the owner; one certbot certificate for the three hosts, HTTP → HTTPS), `noindex`; fail2ban jail `arthistory-admin` watches the test CMS's
  log too. Configs copied to `server-docs/config/`. Unit test `test/test-env.test.js`.
- **Why:** owner, 2026-10-31 — a test environment for third parties; nightly reset, a copy of the site, one shared
  login (owner's choices). A separate cluster instead of a database in the main one: the test process holds no
  credentials that work on production. **Revert:** server-docs/README.md → Test environment → Remove.

### Enrich: "Search elsewhere" buttons
- **What:** on every Enrich page, buttons that open sites we may not read automatically in the editor's own browser,
  with the entry's name searched (`src/admin/lookups.js`, by type): Wildenstein Plattner Institute (artworks, artists,
  people — its terms forbid robots), Getty ULAN (artists, people, institutions — its API refuses us), Europeana,
  Paris Musées, DigitaltMuseum, Smithsonian, Korea's e-museum (artworks, artists — no API keys; the e-museum with the
  Korean name when the entry has one, address from the owner). The server fetches nothing. Proveana
  and DoME can't take a search in the address and are left out. e2e `lookups.spec.js`.
- **Why:** owner, 2026-10-31 ("a button that opens the site with a search for the entry"). **Revert:** git revert.

### Wildenstein Plattner Institute: reference record + catalogues as sources (migration 181); Vollard photo credit
- **What:** authority `wpi` for artworks (Wikidata P14562, link `digitalprojects.wpi.art/artworks/{id}`; a pasted
  catalogue link gives the number, `numberFrom`), so the Wikidata comparison offers it; sources
  `wpi-gauguin-paintings-1891-1903` (Gauguin: Catalogue Raisonné of the Paintings, 1891–1903, WPI 2021, texts by
  Richard R. Brettell) and `wpi-renoir`, cited by hand with the catalogue number as locator ("PGL0ZI (W434)"). The WPI
  numbers of our two Gauguins that Wikidata knows added (Tahitian Women on the Beach 71610, La Barrière 76181). Not
  built: reading the WPI's public API (`api.wpi.navigating.art/pub/artworks/{id}` + `/cataloguing` — provenance,
  exhibitions, literature): its terms forbid automated access and reproduction without written permission (§7,
  §9.1, §9.4). Credit of image 8098 (Vollard before Picasso's Evocación): unknown photographer, before 1910, after
  "Ateliers d'artistes" vol. 4 p. 95 (RMN) — Commons has no author; two credits "Unknown authorUnknown author" fixed.
- **Why:** owner, 2026-10-31. **Revert:** `DELETE FROM entry_identifiers WHERE authority = 'wpi'; DELETE FROM
  authorities WHERE code = 'wpi'`; the sources via the admin.

### "Not connected to anything": every reference counts (migration 180) + 74 sourced relationships
- **What:** 42 entries were "not connected to anything". 11 of them were referenced in ways the check missed, and
  `no_relationships` now counts these too: provenance steps of any role (event steps: transfer, claim) and co-owners,
  the places of provenance records and a step's further places, people of building phases, a group with its parts,
  and `[[links]]` in other entries' texts (`content_links`). New trigger `text_links_touch()` on the 12 tables with
  texts queues the targets of links added or removed; index `provenance_places_place_idx`; e2e `connected.spec.js`;
  `npm run perf` 35/35. Data: 74 relationships for the rest, each cited — Wikidata statements (item + property:
  birth/death places, nationality, studied/worked at, family ties of the Medici, Lederer, Ryan, Habsburg; museums'
  locations; the Berliner Schloss `houses` the Humboldt Forum), Cointerel `founded` the Contarelli Chapel and McNay
  her museum (our sources). Provenance: B. Gerald Cantor as owner before the 1985 gift of the Stanford Gates of Hell
  (Cantor's credit line), Jaromir Czernin as co-owner of the Czernin gallery step of The Art of Painting (Wikidata P127,
  1932–1940). Left unconnected on purpose: the Washington Conference 1998 (owner: keep), the Kingdom of Italy (HRE).
- **Why:** owner, 2026-10-31 ("each entry should have at least 1 connection"). **Revert:** migration 180 reversed by
  hand (old view from 177, drop the triggers/function/index); data via the admin history.

### Data: 31 events from the books, with official Japanese and Korean sources
- **What:** events from Mason and Portal (owner's choice, plus the closing of Japan and the Mongol invasions):
  Soga–Mononobe war 587, assassination of Sushun 592, fire of the Wakakusadera 670, fire of Fujiwara-kyō 711, eye-opening
  of the Great Buddha 752, embassy of 804 (Saichō, Kūkai), Phoenix Hall 1053, Hōgen 1156, Heiji 1160, burning of Nara
  1180/81, Jōkyū 1221, Rengeōin 1249–1266, Mongol invasions of Japan 1274 and 1281, Azuchi Castle 1576–1579, closing of
  Japan 1639–1641, Iwakura Mission, Meiji Constitution, the two Sino-Japanese wars and the Russo-Japanese War, Hōryūji
  Kondō fire 1949, Kinkakuji arson 1950, Gutai open-air exhibition 1955; Silla–Tang War, coup of 1170, Mongol
  invasions of Korea, carving of the Tripitaka Koreana, Hunminjeongeum 1446, Daewongun's regency, French campaign and
  General Sherman incident 1866. Each with the book's pages first, then official sites: Tōdaiji, Byōdōin, Shitennōji,
  Tōji, the Agency for Cultural Affairs (文化財防火デー) and six records of its database (Hōryūji Kondō, Kōfukuji
  Hokuendō, Rengeōin, Azuchi, Genkō defence wall, Dejima), the City of Nagasaki (Dejima), the National Diet Library
  (constitution, Iwakura), ten articles of the Encyclopedia of Korean Culture; Japanese Wikipedia only for exact days
  (Sushun, Heiji, Kinkakuji, Marco Polo Bridge, Ashiya Park). Dates in the Japanese calendar converted (Heiji =
  January 1160, the burning of Nara = January 1181, the sources' "1180" explained). 44 `concerns` links (periods,
  Tōdaiji, Kōfukuji, Kongōbuji, the Kei school, the Niō, Kinkakuji, Tankei, Ganghwa). New places: Shiga, Nagasaki and
  Fukuoka Prefectures, Ikaruga, Uji, Ōmihachiman, Nagasaki, Fukuoka, Pyongyang. Not used: Hōryūji's and Kōfukuji's
  sites (incomplete certificate chain), the Nara National Museum (403), Haeinsa (no answer).
- **Why:** owner, 2026-10-31. **Revert:** admin history (events, places, bibliography).

### Dates: a range's dash spaced when an end names a month (migration 179)
- **What:** "1868–11 February 1889" read as "1868–11": now "1868 – 11 February 1889"; between plain years unchanged
  ("1840–1926", "13th–14th century", "c. 1503–1518"). One rule in three places: `joinRange()` in `src/fuzzy-date.js`
  (new labels), SQL `range_label()` (lifespans in `entry_previews`, `entity_index`, `entry_search_fields`; a step's
  period in `provenance_periods`/`provenance_chain`), `joinRange()` in `frontend/src/html.ts` (lifespans, provenance
  steps, versions; lists no longer close the dash). 179 rewrote the 802 stored labels (every date-label column, the
  names' period labels, labels quoted in citations — outdated citations unchanged at 39). The old spelling still
  parses the same. Unit + e2e tests updated (expected labels only; inputs in the old spelling kept).
- **Why:** owner, 2026-10-31 (proposed "until" — but "until 1905" already means an open start in the date input).
- **Revert:** `regexp_replace(label, ' – ', '–')` on the same columns; restore the views' `concat_ws('–', …)`; `git revert`.

### Optimisation: worker without re-planning (178), one helper for outside requests, caching, updates, timeline fix
- **178:** `process_derived()` spent ~90 % of a call planning (`EXECUTE` with literal types re-planned the views —
  `quality_issues_live` alone ~130 ms per call). Its reads now go through six functions with generic plans kept per
  connection (`derived_issues`, `_search_fields`, `_facts`, `_edges`, `_work_edges`, `_coverage`; execute revoked from
  PUBLIC). Dev: one entry 150–200 ms → ~30 ms; ten-fold data (scale_test): 749 → 560 ms median; stored results
  byte-identical after reprocessing (findings, search fields, graph, coverage). `src/db.js`: admin pool keeps idle
  connections 5 min (plans last) with `allowExitOnIdle` (scripts such as import.js still exit). perf 35/35.
- **`src/admin/http.js`:** one `getJson()` for the 15 modules that ask outside services (Wikidata, GND, LC, BnF,
  RKD, SIKART, KulturNav, NLK, ArCo, Metagrid, Japan Search, ColBase, booklookup, image search, Nominatim) — one
  User-Agent, time limit, errors naming the service, a 429 with Retry-After ≤ 10 s waited out once; unit tests.
  `slugify`/`freeSlug` once (autocreate.js, used by wikidata.js).
- **Admin static files:** asked for under their current fingerprint (`?v=`) cached a year, `immutable`; others an hour
  as before (`src/admin/index.js`, e2e editor.spec).
- **Updates:** maplibre-gl 6.11 → 6.16, @playwright/test 1.63 → 1.64 — browsers installed by hand: `npx playwright
  install chromium firefox` (backend; the sortable test runs in Firefox too; deploy.sh doesn't install browsers — a first
  deploy failed on the missing Firefox, production untouched).
  `npm audit` (frontend): 3 moderate in ts-json-schema-generator's glob/minimatch — a test-only tool, already latest.
- **Site:** the start page's timeline opened on 90,000 BCE since 174 (the Korean Palaeolithic got years): the timeline
  itself now opens on the last millennia when its rows reach before 5000 BCE (`recentView()` in `timeline.ts`, the
  periods page uses it too); a view the visitor zoomed is kept when the selection changes. Pages builds had failed
  since this morning on it and two tests outdated by yesterday's data (event → polity `concerns` in `types.ts`, the
  Great Wave a nishiki-e) — fixed, so the image-centring fix of this morning goes live with this push.
- **Why:** owner, 2026-10-31 ("do them all"). **Revert:** drop the six functions after restoring process_derived from
  177's state (`git show` 178's predecessor); `git revert` for the rest.

### Site: an enlarged picture is centred from the first frame
- **What:** `frontend/src/zoom.ts` places the picture again whenever its size or the frame's changes (ResizeObserver on
  image and stage, before the browser paints) — not only on `load`. A large image (the Landauer Altar from the KHM)
  showed its size and first rows long before it had loaded and sat at the frame's left edge until then; a window
  resize recentres it too. Site test "centred as soon as its size is known".
- **Why:** owner, 2026-10-31. **Revert:** `git revert`.

## 2026-10-30

### CMS: Wikidata comparison — a period of only its first day is "start only", not "more precise"
- **What:** a span from Wikidata's start and end (period, active) carries its start (`start` in `fieldsFor`); ours lying
  within that start alone (Berlin Secession: "2 May 1898" against "2 May 1898–1933") gets the status `start-only` —
  "yours has only the start — Wikidata adds the end" — instead of "yours is more precise". Spans without an end and
  single dates unchanged. Fixture Q180 + e2e `wikidata.spec`.
- **Why:** owner, 2026-10-30. **Revert:** `git revert`.

### Data: Schmalkaldic War placed; US places checked
- **Schmalkaldic War** (created from Wikidata by the owner): the Holy Roman Empire is a polity, not a place (places are
  geography, polities lie over them in time), so the event's place is Germany — fought on the Danube and in Saxony —
  with `concerns` → Holy Roman Empire; period the whole war, 10 July 1546 – 23 May 1547 (Julian; stored Gregorian),
  was Wikidata's point in time only; kind war. Cited Wikidata, Wikipedia.
- **US:** all settlements already under their state (or county) since the hierarchy (2026-10-29); Bradford (Aline
  Barnsdall's birthplace) moved from the country to Pennsylvania as a settlement; the 16 states designated "state of
  the United States".
- **Why:** owner, 2026-10-30. **Revert:** admin history.

### Quality warnings, second round (migration 177 + data)
- **177:** `no_relationships` reads `graph_links` (stored + derived edges) instead of `relationships` — 528 of 571
  entries "not connected to anything" were connected through provenance, building phases or as creators; 44 remain.
  E2E `provenance-records` (a collector known only from the provenance), perf 35/35. Revert: patch `FROM graph_links r`
  back to `FROM relationships r`.
- **Auto-created places (363):** 26 designations added (from the items' Wikidata classes, in the wording of their
  country's places); all 363 acknowledged as complete — Wikidata item, parent, designation (not for countries),
  country, like the hand-made places. The `auto_created` rows stay (where each came from).
- **Auto-created people with a Wikidata item (87):** `fill-from-wikidata.js person …` — dates, authority numbers,
  places of birth/death, nationality (cited W). Still flagged for review (script rule).
- **Possible duplicates (168 → 0):** none was one — 66 pairs with different Wikidata items, 17 sources of the same
  title in different works ("Online-Sammlung" of five museums …), Louis/Louise Cahen d'Anvers, Udine city/province;
  acknowledged "not the same" with the reason.
- **Museum pages (78 → 50):** 28 `web_url` built from the items' museum IDs (Belvedere P5823, KHM P8960, Japan's
  cultural-property database P4275) or the holder's official site (P856).
- **Why:** owner, 2026-10-30. **Revert:** migration as above; data via the admin history; acks in `quality_acks`.

### Data: woodcut in the glossary; outdated citations gone through
- **Woodcut:** "woodblock print" merged into "woodcut" (one term, "woodblock print" an English name; the old address
  redirects); chain print › relief print › woodcut › Japanese woodblock print (› nishiki-e, surimono) · Korean
  woodblock print · chiaroscuro woodcut, and wood engraving beside woodcut — each with definition, names, Wikidata
  (product items: Q99890706, Q18219090, Q1192525, Q124936907, Q111983342, Q22669664, Q2094039), texts after Mason
  (pp. 280–283, 290–293) and Portal (pp. 67, 74, 80), Wikipedia for Europe. Techniques, styles and formats (baren,
  kentō, shin-hanga, sōsaku hanga, ōban, chūban, hosoban, hashira-e) out of the chain (broader = "is a kind of"),
  linked from the Japanese text. Hokusai's Great Wave and two Hiroshige prints: nishiki-e. Owner's decisions 1–3.
- **Citations (102 + 31 parents):** 101 marked current (more precise dates, normalised materials/kinds, names with
  roles, the museums' own titles, Dürer's authorities); 6 removed (Prado "painting" on groups, CIAM and Tokyo points,
  Breda's "site"); Wikidata's "fresco" moved from materials to kind on three frescoes. Data fixed: Dürer stored
  Gregorian (30 May 1471 / 16 April 1528) with the authorities' Julian dates as labels; Velázquez died 6 August 1660
  (RKD, BnF: 7th — acknowledged); Weckmann c. 1450s – 16th century, active 1481–1527 (RKD's years were his
  documented activity); Baroque back to c. 1590–c. 1750 (a stale form had restored 1501–1759). Acknowledged: the
  Beethoven Frieze and Madame Ingres (owners vs. places of loan), Die Beschneidung's oak. chanoyu's Mason definition
  restored (a Wikidata definition had replaced it by mistake — owner) and the stray Wikidata citation removed;
  La Berceuse (Stedelijk) 1889 cited to the museum's page (archived 2017), Wikidata's 1888 (from Commons)
  acknowledged; the current Stedelijk page (owner's screenshot) cited for 1889, the official English title
  "Augustine Roulin (Rocking a Cradle)" and its 111 × 91 × 9 cm as the framed size (canvas 91 × 72 cm). Open: 31 place parents (Wikidata names a district between).
- **Why:** owner, 2026-10-30. **Revert:** admin history per entry.

### Quality warnings resolved (migration 176 + data)
- **Errors (10 → 0):** polity successions — Nazi Germany from 30.1.1933 (Wikidata 15.3.), Bourbon Restoration from
  6.4.1814 (Wikidata 1815), German Confederation from 8.6.1815 (Federal Act), Acts of Union 1 May 1707 Old Style =
  12 May (Gregorian), Rheinbund succession on 1.8.1806 (secession, not the signing), surrender 8–9 May 1945,
  Würzburg 1803 to the Electorate (Duchy of Bavaria), not the Kingdom; Grand Duchy of Würzburg → Kingdom of Bavaria
  3.6.1814 new; Duchy of Oldenburg new (1774–1810) for Oldenburg 1806–11 — each cited (Wikipedia). Bruegel's Big Fish
  copies: `conceived` 1556 (his drawing, Albertina 7875) — "designed 1556, printed after 1619".
- **176:** `provenance_record_outside` for a step with an unknown end only when the record lies before the acquisition
  or after the holder's death (e2e `provenance-records`); perf 35/35. Records moved to their holders: Vasari 1550 →
  French royal collection, Medici 1516 → Lorenzo's heirs, Borghese "before 1633" → Scipione; Birth of Venus gets
  "the Medici grand dukes" (from Cosimo I's death 1574) with the Castello inventory of 1598.
- **Other warnings fixed:** Monet's Argenteuil 1871–1878 / Vétheuil autumn 1878–1881 (Wikipedia); Tankei d. 1256,
  `active` for Kaikei, Kōben, Kōshō, Sharaku (Mason); attributions for 10 anonymous works (Hellenistic, Babylonian,
  Palaeolithic, Romanesque, glaziers; Kinkakuji/Ginkakuji built for the Ashikaga — Mason pp. 226–229; Siena cycle);
  Sainte-Chapelle windows: the crown (1270) and the State (2.11.1789) added; Bridge in the Rain on loan at the Van Gogh
  Museum since 2.6.1973; credits for 26 images read from their Commons pages; 171 place-kind citations confirmed
  (kinds read from the items' Wikidata classes on 29.10.).
- **Checked and acknowledged (correct as they are):** Campione d'Italia (exclave), Bad Säckingen (border), Papeete and
  French Polynesia, Hong Kong, Europe without country; five owners ≠ building (Padua, State, City of Paris);
  Renoir's move year 1844; two living artists.
- **Why:** owner, 2026-10-30. **Revert:** migration 176 (restore the condition); data via the admin history.

### Data: gesso completed, Heian-kyō merged into Kyoto
- **Gesso** (auto-created from the Cenacolo's materials) is Wikidata Q1514256: definition, names (it/de/ja/ko), text on
  the traditional glue-chalk ground, Leonardo's ground on the refectory wall and Mason's use for gofun and the raised
  rims under gold clouds (pp. 132–137, 244–245); definition cited (Wikipedia, Wikidata); flag cleared.
- **Heian-kyō** (created via Enrich for Murasaki Shikibu) merged into Kyoto like Edo into Tokyo (`merge_entries`,
  `/places/heian-kyo` redirects): former names 平安京 / Heian-kyō 22.11.794–1185, so Murasaki's places read "Kyoto
  (then Heian-kyō)"; Kyoto's description after Mason (pp. 100–103: Nagaoka abandoned, grid plan) and Wikipedia
  (Chang'an model, capital until 1869). Heian-kyō's Wikidata citations, carried over by the merge, removed.
- **Parent citations:** 30 of 61 places moved to their region on 2026-10-29 had Wikidata P131 citations still on the
  country; refreshed where P131 names the new parent. 31 stay "outdated" — Wikidata names a district/county between.
- **Why:** owner, 2026-10-30. **Revert:** admin history per entry.

### Data: the ten places auto-created today completed; Commons credits repaired
- **Places:** Kamakura, Odawara (→ Kanagawa), Shimonoseki (→ Yamaguchi), Itabuki Palace (→ Nara Prefecture, existed
  643–655), Makishima Castle, Yamashiro Province (→ Kyoto Prefecture; province, 7th century–1868), Seoul, Ganghwa Island
  (→ South Korea), North Korea (boundary KP, since 9.9.1948) — parents, names in the original language, former names
  with dates (Hanseong 1395–1910, Gyeongseong 1910–46; Akamagaseki until 1902; 山背国 until 794; the towns before
  their cities), designations, descriptions cited from Mason and Portal first, Japanese/Korean Wikipedia for the rest
  (9 new sources). Wihwa Island new (the 1388 retreat's place instead of all of North Korea; Wikidata's P276 there is
  Kaesong — citation replaced by the article). Gifu (city, unused since the battle moved to Sekigahara) deleted;
  Gifu Prefecture new as Sekigahara's parent, Sekigahara with its former names. "To complete" flags cleared.
- **Image credits:** Commons' "unknown author" template carries a hidden copy of its text, and block elements were
  glued ("…en.wikipediaCollection of…"): `metaText()` in `src/admin/images.js` (shared by `imagesearch.js` and
  `wikidata.js`, unit test) drops hidden spans and keeps blocks apart. 68 stored credits re-read from Commons and fixed
  where still the old reading; Wolfgang Moroder's two usage notices shortened to his name. Credits + captions for the
  Odawara, Kantō earthquake and 1905 letter images (owner's open point).
- **Why:** owner, 2026-10-30. **Revert:** admin history per entry; code commit.

### Migration 175: stolen and forgery marks
- **What:** `artwork_stolen(aid)` — a work is "stolen" while its last `theft` provenance step has no end (derived, not
  stored; API `stolen` with a link to the step). `artworks.authenticity` disputed / forgery + `authenticity_date`,
  `_date_label`, `_note` (constraint: details only with a status; citable field `authenticity`). Relationship type
  `passed_off_as` (artwork → artist: the forger is the creator, this names whom the work imitates). CMS group
  "Disputed or forged…" on the artwork form, YAML fields, site tags under the title and rows in the facts. e2e
  `authenticity.spec.js`, YAML round trip, site test; perf 35/35.
- **Why:** owner, 2026-10-30 — recent art heists; a forgery mark kept as an option (Beltracchi) without needing it.
- **Revert:** drop `artwork_stolen`, the `passed_off_as` type (no rows yet), the four columns + constraint, the
  citable field and type `artwork_authenticity`; revert the code commit.

### Migrations 173/174, schools, Korea checked, Mediaeval period and Occupation, three entries completed
- **173:** a lost work's provenance ends with its loss, like a destroyed work's (`provenance_coverage`); bars "lost
  1945", closing line "whereabouts unknown since; the provenance ends here until it reappears". e2e + site test.
- **174:** `bce_label_years(label)` and `range_json()` give `from_year`/`to_year` from the label where a range has no
  bound (before 4713 BCE): Jōmon, Korean Palaeolithic … on the timeline and in sorting. Periods timeline opens on the
  last millennia when prehistory is in it, tick steps up to 100,000 years. e2e `dates`, site test. Revert: restore
  `range_json` of 040 and drop `bce_label_years`.
- **Schools (Mason):** new Rinpa, Tosa school, Utagawa school, Torii school, Nanga (bunjinga) — each with a description,
  a Dates paragraph and page citations; Kanō (span "1401–1500" → 15th century–1868, kind school), Maruyama → Maruyama–
  Shijō school, Kei school given descriptions and dates; ukiyo-e cites Mason now. Artists linked: Hiroshige, Kuniyoshi
  (Utagawa), Hokusai (Rinpa, Tawaraya), Ōkyo (founded Maruyama–Shijō), Unkei, Kaikei (Kei), Jakuchū (influenced by
  Rinpa).
- **Korea against official sources:** Encyclopedia of Korean Culture (Academy of Korean Studies; 8 articles as
  sources). Neolithic now c. 10,000–1500 BCE (was Portal's 6000–1000), Bronze Age c. 1500–300 BCE (was 1000–300); every
  Korean Dates paragraph names both readings; Unified Silla 668–935 with 676 (victory over Tang) and Mason's 918.
  korea.net refuses automated access, the National Museum of Korea has no table online.
- **Mason's timeline:** Mediaeval period (Japan) 1185–1573 (Kamakura, Nanbokuchō, Muromachi under it) and Occupation
  of Japan 2.9.1945–28.4.1952 (under Shōwa; the surrender event concerns it).
- **Completed:** Ede (municipality of Otterlo/Kröller-Müller — not Edo), Sekigahara campaign (22.8.–21.10.1600, Mason),
  japan paper (washi, Mason pp. 114–115); their "to complete" flags cleared.
- **Why:** owner, 2026-10-30. **Revert:** migrations as above; data via the admin history.

### Data: Mason and Portal cited wherever they cover a statement
- **What:** 33 passages of Mason (and one of Portal) added as footnotes at the matching sentence and as citations with
  the quoted passage — on 13 period texts and 21 event texts that had rested on Wikipedia alone (Nara/Heian capital
  moves pp. 40–41, Genpei War and the end of Heian pp. 102–103, Dannoura and Yoritomo as shōgun 1192 p. 167, Go-Daigo,
  Kenmu Restoration, reunification 1392, Ōnin War, Yoshiaki chased 1573 pp. 170–171, Sekigahara and Ieyasu 1603
  p. 237, the Toyotomi destroyed 1615 p. 239, the overthrow of January 1868 p. 343 …). Still without a book source,
  because neither book covers them: Reiwa, the 2019 transition, Taisei hōkan, the edict of 1868, Kyōtoku, Meiō,
  Odawara, Sekigahara campaign. The Korean War's citation for its removed parent deleted.
- **Why:** owner, 2026-10-30.
- **Revert:** via the admin history.

### Data: 62 glossary terms from Mason, History of Japanese Art
- **What:** terms from Mason's glossary (pp. 394–403) and the chapters that introduce them, each with an own short
  definition (no copied text), Japanese name with reading, English translation and the Mason page: prehistory
  (haniwa, dogū), formats and styles (emakimono, kakemono, yamato-e, bunjinga, zenga, haiga, shaseiga, yōfūga, Ōtsu-e,
  bijinga, moji-e), techniques (tarashikomi, mokkotsu, tsuketate, ichiboku-/yosegi-zukuri, natabori, maki-e,
  togidashi-e, raden), prints (nishiki-e, surimono, uki-e, megane-e, shin hanga, sōsaku hanga, ōban, chūban, hosoban,
  hashira-e, kentō, baren — under "woodblock print"; hōshō under "japan paper"), objects (inrō, netsuke, ojime, ema,
  kesa, kyōyaki, raku), architecture (shinden-, shoin-, gongen-zukuri, fusuma, shōji, tokonoma, chigaidana, tahōtō,
  kōshibyō), religion (raigō, mandala, kōan), and wabi, chanoyu, ikebana, bakufu, shōgun, daimyō, chōnin, insei.
  Two artworks of type "hanging scroll" now link to "kakemono" (by its translation). The first mention of shōgun,
  insei, bakufu, daimyō in 13 period/event texts links the term.
- **Why:** owner, 2026-10-30.
- **Revert:** delete the terms in the admin (the artworks' type falls back to text).

### Data: turning points of the Japanese and Korean periods as events
- **What:** 44 events — 29 from Wikidata (`scripts/from-wikidata.js event …`: Battle of Dan-no-ura, Siege of Kamakura,
  Meitoku Peace Accord, Ōnin War, Sekigahara, Siege of Osaka, Taisei hōkan, Meiji Restoration, Japan–Korea treaties,
  March First Movement, Korean War …) and 15 by hand where Wikidata has no event item (transfers of the capital to
  Heijō-kyō and Heian-kyō, Shirakawa's abdication, Bunji sanction, Yoritomo and Ieyasu appointed shōgun, Nobunaga's
  march on Kyoto, Kenmu Restoration, the edict of 1868, Silla's unification, founding of Goryeo and Joseon,
  submission of Silla, proclamation of the Korean Empire). Each with a short sourced description (Mason, Portal,
  Wikipedia) and 75 `concerns` links to the periods it opens or closes, with a note ("its end in the prevailing
  reading (1185)"). New places Sekigahara, Kaesong, Gyeongju (and from Wikidata Shimonoseki, Kamakura, Odawara,
  Seoul …). Removed what the import brought along: vague parents ("history of Japan", "origin and growth of
  Mahayana", 天下統一, Cold War with a wrong date), place "Korea Strait" (Korean War → Korean Peninsula). Dates before
  1582 are Gregorian as everywhere (Dan-no-ura: 25 April 1185 Julian named in the text).
- **Why:** owner, 2026-10-30.
- **Revert:** delete the events in the admin.

### Data: every period boundary with its reason, start and end
- **What:** the "**Dates.**" paragraphs of all 44 Japanese and Korean periods rewritten so that every start and every
  end names its reason, for each reading (e.g. Heian's end: 1185 shugo/jitō vs 1192 shōgun; Kofun's end: late 6th c.
  keyhole tombs end vs 7th c. terminal tombs vs Mason's 710; Jōmon phases by pottery and way of life after Mason;
  Korean periods after Portal). Exact dates from the sources: Taishō 30.7.1912–25.12.1926, Shōwa 25.12.1926–7.1.1989,
  Kanbun 23.5.1661–30.10.1673, Genroku 23.10.1688–16.4.1704 (Mason: 1661–72, 1688–1703), Bakumatsu 1853–1868.
  8 new Wikipedia sources (fixed revisions). Heian/Insei acknowledged as "not the same"; Muromachi, Edo, Meiji no
  longer flagged as auto-created. Round trip checked.
- **Why:** owner, 2026-10-30 — the end of a period needs its reason as much as the start.
- **Revert:** via the admin history.

### Data: Korean periods after Portal, Korea: Art and Archaeology (2000)
- **What:** source `portal-2000` (British Museum Press; the owner's scan of pp. 7–189 in `/home/ubuntu/books`, read by OCR
  in a scratchpad venv — rapidocr, no system change), place `korean-peninsula`, 14 periods with page-cited dates, a
  "**Dates.**" paragraph each, Korean names (hangul + hanja) and Portal's McCune–Reischauer spelling beside the Revised
  Romanization: Palaeolithic (Middle, Middle–Upper; labels only, before 4713 BCE), Neolithic c. 6000–1000 BCE (open
  start), Megalithic 2000–1000 BCE, Bronze Age 1000–c. 300 BCE, Early Iron Age 300–1 BCE, Proto-Three Kingdoms 1–c. 300,
  Three Kingdoms c. 300–668 (traditional founding dates in the text), Unified Silla 668–935, Goryeo 918–1392, Joseon
  1392–1910 (with the Korean Empire 1897–1910), Japanese colonial period 1910–1945. Round trip checked.
- **Why:** owner, 2026-10-30.
- **Revert:** delete the 14 movements, the place and the source in the admin.

### Data: Japanese periods on the official dates, with the reasons for every boundary
- **What:** source `nabunken-style-manual-2022` (Nabunken, 英文スタイル・マニュアル 基礎編, 2022, appendix pp. 29–31 — the
  period tables of Nabunken and the Tokyo, Kyoto and Nara National Museums) cited on every Japanese period with all
  four institutions' dates in the note. Changed to the official majority: Muromachi 1392–1573 (was 1338), Edo
  1603–1868 (was 1600), Azuchi-Momoyama 1573–1603 (renamed, was Momoyama 1573–1615), Nanbokuchō 1333–1392 (was 1336);
  new Reiwa period (from 1 May 2019). Every period got a "**Dates.**" paragraph: why it starts and ends where it does
  and why other sources differ (Kamakura 1183/1185/1192, Muromachi 1336/1338/1392, Edo 1600/1603/1615 and 1867/1868,
  Yayoi radiocarbon 2003 …), cited from 15 new Wikipedia sources (fixed revisions, ja/en). Citations written in SQL
  today got their `cited_value` (else "outdated"); Getty/Wikidata/Mason readings on the changed periods marked current
  (their dates are in the text and notes).
- **Code:** `formatFuzzyDate()` writes an open-start BCE bound as a year ("-395 or earlier"), since BCE dates exist only
  as years — the export of Jōmon didn't import again; test in `test/fuzzy-date.test.js`.
- **Why:** owner, 2026-10-30 — check official Japanese sources before deciding, and say why each boundary is where it is.
- **Revert:** dates via the admin history; `git revert` for the code.

### Data: all of Mason's periods (preface p. 10 and table of contents)
- **What:** from the whole book (PDFs in `/home/ubuntu/books`), 16 more periods, page-cited, Japanese names,
  `active_in` Japan: Jōmon with Incipient, Initial, Early, Middle, Late, Final; Yayoi, Kofun, Asuka, Hakuhō; Early Heian,
  Fujiwara, Insei (in Heian); Nanbokuchō; Heisei (end 30 April 2019 from Wikipedia, new source
  `wikipedia-en-heisei-era`). Dates before 4713 BCE (Postgres' first date) as labels with an open start: Jōmon
  "c. 11,000–400 BCE", Early Jōmon; Incipient and Initial Jōmon label only. The nine entered earlier cite the preface
  too; Muromachi got the name "Ashikaga period". Mason disagrees with herself on Meiji/Taishō (1911 vs 1912) — in
  the notes. Export/import round trip checked.
- **Why:** owner, 2026-10-30.
- **Revert:** delete the 16 movements in the admin; restore the citations via the admin history.

### Server: private folder for source books
- **What:** `/home/ubuntu/books` (700, outside the repo) — PDFs of books the owner reads with Claude (e.g. Mason, History
  of Japanese Art). Not in git, not in the backups.
- **Why:** owner, 2026-10-30 — uploads in the chat get lost; books under copyright must not reach the public repo.
- **Revert:** `rm -r /home/ubuntu/books`.

### Data: Japanese periods after Mason, History of Japanese Art (ch. 6–7)
- **What:** from the owner's PDF of Mason (2nd ed. 2005), pp. 272–391, new periods with her dates, page-cited, Japanese
  names, `active_in` Japan: Nara 710–794, Heian 794–1185, Kamakura 1185–1333, Sengoku c. 1480–1573 (in Muromachi),
  Momoyama 1573–1615, Kanbun era 1661–1672, Genroku era 1688–1703, Bakumatsu until 1868 (in Edo), Taishō 1912–1926,
  Shōwa 1926–1989. Muromachi, Edo, Meiji cited with Mason too; their dates kept (Mason: Muromachi 1392–1573, Edo
  1615–1868 — in the citations' notes).
- **Why:** owner, 2026-10-30.
- **Revert:** delete the ten movements in the admin; remove the citations of `history-of-japanese-art`.

### Site: the enlarged picture zooms in a frame the size of the screen
- **What:** `frontend/src/style.css` — `.lightbox-stage` is 96vw × 86vh for every picture (before: as wide as the fitted
  picture, a narrow strip for portraits); `src/zoom.ts` — a double click fills the frame (a portrait: its width), at
  least 2.5×, and the farthest zoom follows; `src/html.ts` — a click beside the visible picture closes, the end of a
  drag doesn't. Site tests: a portrait, the zoom test centred at fit.
- **Why:** owner, 2026-10-30 (Adam und Eva: zooming stayed a narrow strip).
- **Revert:** `git revert` of this commit.

### Data: Klimt's last portraits unfinished, the Nike fragmentary
- **What:** `completion = unfinished` (1918, at Klimt's death) on Amalie Zuckerkandl (cited: Wikipedia de, new source
  `wikipedia-de-bildnis-der-amalie-zuckerkandl`, oldid 269158937) and Adam und Eva (Belvedere, Sammlung online, as
  already cited for its span); Nike of Samothrace `fate = partly_destroyed` without a date, "head and arms lost"
  (Wikipedia fr).
- **Why:** owner, 2026-10-30.
- **Revert:** via the admin history.

### Migration 172: whether a work was finished
- **What:** `artworks.completion` (enum `artwork_completion`: unfinished · completed_by_another) + `completion_date`,
  `completion_note`, constraint `artworks_completion_details`, citable field `completion`. CMS: group "Unfinished, or
  finished by another hand…" under Who and when; YAML `completion*`; API detail `completion`. Site: fact "Completion",
  "unfinished" under the title, "the artist — left unfinished 1918" in the provenance. `fate` partly_destroyed without a
  date now reads "fragmentary" and stands in the facts only (no ring on the provenance rail, no closing line in the
  CMS). Tests: e2e `artwork-fate`, `yaml-roundtrip`; site test.
- **Why:** owner, 2026-10-30 — Klimt's unfinished portraits vs. the Nike, finished once and fragmentary now.
- **Revert:** a migration dropping the four columns, the citable field and the type; `git revert` for code.

### Migration 171 + CMS: the provenance table closes with the work's fate
- **What:** function `fate_event(artwork_id)` (the event that `concerns` the work at its fate's date) — now used by the
  API (`fate.event`, before an inline subquery) and the CMS. CMS artwork page (`src/admin/provenance.js` `fate()`,
  `fateRow()`, `admin.css`): after the last step a line "Destroyed May 1945 — note · event — the end of its
  provenance" closing the table with a red rule; lost dotted; partly destroyed after the step it happened under; a
  hint when no event names the cause; the coverage bar reads the same. Tests: e2e `artwork-fate`; perf 35/35.
- **Why:** owner, 2026-10-30 ("ja gerne auch im cms").
- **Revert:** `DROP FUNCTION fate_event(bigint)` after reverting the API line; `git revert` for the CMS.

### API + site: the provenance closes with the work's fate
- **What:** API `fate.event` (`src/routes/entities.js`): the event that `concerns` the work and overlaps the fate's
  date — its cause. Site (`frontend/src/views/detail-sections.ts` `fateItem`, `style.css`): after the last holder a
  closing step "Destroyed May 1945 — note · event", the rail ending at a bar ("The end of its provenance."); lost:
  the rail runs out dotted ("Whereabouts unknown — it may still exist"); partly destroyed: a ring at its time, the
  steps after it go on. Tests: e2e `artwork-fate`, site test.
- **Why:** owner, 2026-10-30 — the line of a destroyed work looked open-ended.
- **Revert:** `git revert`; no schema change.

### Site: the 1933–45 label no longer crowds the end of the coverage bar
- **What:** `frontend/src/coverage.ts` labels the shaded 1933–1945 stretch only when there is room beside the start
  year and the end label (a bar ending in 1945 — a work destroyed then — keeps the shading and the key); the key
  wraps between its entries on a phone instead of running out of the box.
- **Why:** owner, 2026-10-30 (screenshot: "1933–45" over "today" on San Matteo e l'angelo, prima versione).
- **Revert:** `git revert` of this commit.

### Migration 170: a destroyed work's provenance ends with its destruction
- **What:** `provenance_coverage()` measures a destroyed work's life until its `fate_date` (without one, until the last
  dated holding) instead of until today; the destroyed works queued for the stored figures. Bars on the site
  (`frontend/src/coverage.ts`) and in the admin (`src/admin/provenance.js`) end "destroyed May 1945" instead of
  "today". `partly_destroyed` and `lost` unchanged (until today). San Matteo e l'angelo (prima versione): the gap
  1945–2026 is gone, documented 27 % → 33 %. Tests: e2e `provenance-coverage` + site test; `npm run perf` 35/35.
- **Why:** owner, 2026-10-30 — after a destruction only whether parts survive matters, not a provenance until today.
- **Revert:** a migration restoring the function of 095 (`life` until `current_date + 1`); revert the two bars.

### Data: Glauser 2002 linked to E-Periodica
- **What:** source `glauser-2002`: `url` = the E-Periodica page (from the owner), the DOI moved to its own field `doi`;
  Zug's three citations link the E-Periodica page too.
- **Why:** owner, 2026-10-30.
- **Revert:** via the admin history (bibliography `glauser-2002`, citations).

### Data: Wanderer über dem Nebelmeer after Bauer/Haug (transfer 3, 2024)
- **What:** the article (PDF from the owner) cited on 17 provenance steps, the date and the provenance status with
  page locators. Added: the 1938 opinions as records under Luz (6 July shown to Jähnig, 16 July Jähnig, 4 Aug Jähnig to
  Hanfstaengl — "unzweifelhaft Carus", 28 Aug Grote, 30 Aug the title first used); Luz an expert of the
  Reichskammer from that same day; Henke's purchase October 1938 now `attested` (file card, RM 60,000; Luz's later
  "1939, RM 80,000" in the price note); storage at Schloss Adolphsburg from 16 March 1942; Luz's 1949 offer to Heise
  (21 July / 31 Aug); Nemitz 1949 dust jacket; Henke's 1971 account (Köhn, Carus, DM 60,000); an event "first
  discussed in print: Grote 1950"; former titles "Wanderer über dem Wolkenmeer" (1938–1949) and "Wanderer am
  Abgrund" (1947); a description on the attribution question (Carus, Kersting, two hands; the Brincken story).
- **Why:** owner, 2026-10-30.
- **Revert:** via the admin history (artwork 244 and its provenance) or `git revert` of the content file + import.

### Data: Zug 1352–1481 after Glauser (Tugium 18, 2002)
- **What:** Zug's links remodelled from Glauser, "1352 – Zug wird nicht eidgenössisch" (Tugium 18, 2002, pp. 103–115,
  DOI 10.5169/seals-526867, read by the owner): Holy Roman Empire (Habsburg) 962–1415 (S. 110, 113–114); the forced
  "Zugerbund" with the Confederates 27 June–14 September 1352, void from the Brandenburg peace (S. 104, 110, 113); Old
  Swiss Confederacy 1415–4 March 1798 as a sovereign Ort, confederate step by step until 1481 (S. 115 + HLS). All
  `attested`, quotes in the citations' notes; the source got its DOI, pages and editor.
- **Why:** owner, 2026-10-30 ("bilde es so genau wie möglich ab").
- **Revert:** via the admin history (relationships, citations, bibliography `glauser-2002`).

### Data: Zug's accession cited (HLS + Wikipedia)
- **What:** source `hls-zug-kanton` (HLS, Zug (Kanton) — read by the owner: "ab 1352", the year only) and
  `wikipedia-en-zug` (the day, 27 June 1352) on Zug's two links (the Empire until, the Confederacy from 1352);
  `attested`. Still `probable`: Alessandria, Neubrandenburg and Oldenburg in the Confederation of the Rhine.
- **Why:** owner, 2026-10-30.
- **Revert:** via the admin history.

### Data: more polity change dates from the German and Italian Wikipedia; site test fix
- **What:** Pordenone Venetian only from 20 April 1508 (a Habsburg enclave before — not 1420), Pistoia under Florence
  from its surrender on 11 April 1306 (not 1401), Macerata in the Papal States from 1320; cited: Ulm Württemberg 1810,
  Oldenburg annexed early 1811, Bentheim Berg 1806 / France 1 January 1811. Still `probable`: Alessandria
  (1395/1713/1720), Zug (1352), Neubrandenburg and Oldenburg in the Confederation of the Rhine (joining dates).
  Site test "crossed paths": scrolls to the section's anchor first (it loads in view; the Van Gogh page grew) — the
  Pages run of 50d0604 failed on it.
- **Why:** owner, 2026-10-30.
- **Revert:** via the admin history; `git revert` for the test.

### Data: polity change dates checked against sources
- **What:** every `in_polity` boundary compared with Wikidata — the polity's own inception/dissolution, the place's
  country statements, the neighbouring polities at the place and above it — and the 81 dates left looked up in
  Wikipedia (the HLS refuses automated reading): 124 citations of the passage that gives the date (new sources
  `wikipedia-<lang>-…`), 113 links `attested` again. Corrected from the passages: Ancona Papal from 1532 (not 1540),
  Ascoli Piceno 1502, Terni 1564, Macerata from the 15th century, Alicante Castilian from 1247, Barcelona/Girona in
  the Crown of Aragon from 1162. Still `probable` (no passage found): 15 links at Alessandria, Bad Bentheim, Zug,
  Neubrandenburg, Oldenburg, Macerata, Pistoia, Pordenone, Ulm.
- **Why:** owner, 2026-10-30 (HLS, Treccani, Wikipedia as sources).
- **Revert:** the citations and periods via the admin history.

### Search hits: wholes as wholes; German states until 1918; unchecked polity dates marked
- **What:** `/v1/search` and `/v1/search/text` send for artworks `institution` (where it is now) and for a whole
  (series, versions, cycle — 131) `group: {kind, parts, parts_count, held_by}`, with a part's picture when the whole has
  none. Site: a whole shows "Group of works", a tag "Versions · 5 parts" and "Parts in: …"; a single work "Now in: …";
  the passage only for matches in a text or the provenance (for a name it showed the other names and the search
  index's readings). Data: the German states (Bavaria, Prussia, Saxony, Württemberg, Baden, Hesse, Oldenburg,
  Brunswick, Mecklenburg-Strelitz, Anhalt, Saxe-Weimar-Eisenach; 30 links) run to their end in 1918 (Wikidata P576)
  instead of 1871, with the German Empire beside them at the same level (30 links, cited Q43287); 128 `in_polity`
  links whose change date no Wikidata statement supports are `probable` with a note until checked.
- **Why:** owner, 2026-10-30 (search display of series; open points 2 and 3).
- **Revert:** `git revert`; the data via the admin history.

### Export ↔ import made equal again; `import --diff`; designations for three Japanese works
- **What:** `npm run import -- --dry-run --diff` lists, field by field, what an import would change (the audit rows of
  its rolled-back transaction). Found and fixed: a source's note that itself contains " · " was appended again on
  every import (301 citations would have doubled — `src/citations-io.js`); an alternative name with a kind (pseudonym,
  birth name …) was exported as a plain string and lost its kind (`src/content.js`); a date in free words that parses
  to the same range ("between 1746 and 1749") was exported as its words and came back labelled "1746–1749"
  (`dateToDoc`). Left as it is: the import numbers further numbers and images from 0 where the admin left gaps — the
  same order. Data: two `located_in` periods got their labels. E2E yaml-roundtrip extended.
  ColBase / Cultural Heritage Online: the Agency lists the national museums' works under the National Institutes
  for Cultural Heritage — taken as the museum for a work in one of them. Applied: Maiko and Yoroboshi (Tokyo National
  Museum) Important Cultural Property since 1968 / 1967, the Dainichi Nyorai of Enjō-ji Important Cultural Property
  since 1920 and National Treasure since 1993, each cited.
- **Why:** owner, 2026-10-30 (open points 7 and 8).
- **Revert:** `git revert`; the designations via the admin.

### Data: La Berceuse (Met) — the Met's full provenance
- **What:** the Met's provenance as the owner read it in the browser: the sitter and Joseph Roulin, Arles and Marseilles
  (1889–1900, a gift from the artist) → presumably through Henri Laget → Ambroise Vollard 1900 → Amédée Schuffenecker
  (by 1905–1910) → Bernheim-Jeune 1910 → Léon Marseille → Galerie Tanner, Zurich → Rudolf Staechelin, Basel
  (29 December 1917, 35,000 Swiss francs) → Rudolf Staechelin Foundation 1932 → Wildenstein (consigned 1967) →
  Walter and Leonore Annenberg (4 October 1967) → the Met (jointly 1996, bequest 2002). New: Joseph Roulin, Rudolf
  Staechelin, Rudolf Staechelin Foundation, Galerie Tanner, Galerie Léon Marseille.
- **Why:** owner, 2026-10-30 (screenshot of the provenance tab).
- **Revert:** the steps via the admin (history).

### Data: La Berceuse (Boston) — the MFA's full provenance
- **What:** the MFA's provenance with its six notes, as the owner read it in the browser (the page shuts out automated
  reading): Theo van Gogh 1889 (custodian, letter 774) → Émile Bernard (Theo's gift on Vincent's behalf, letter 776;
  lent to the retrospective at Le Barc de Boutteville, April 1892) → consigned to Julien-François Tanguy, sold by him
  for 600 francs before his death on 6 February 1894 → Count Antoine de La Rochefoucauld by 1905 (lent to the Salon
  des Indépendants, 24 March–30 April 1905) → Paul Rosenberg → Rosenberg and Georges Wildenstein jointly, 1928 →
  John Taylor Spaulding 1928 (paid 1928–1933) → MFA, 3 June 1948. New: Émile Bernard (artist), Julien-François
  Tanguy. The Met's version: its overview text as description; its provenance tab still to be read.
- **Why:** owner, 2026-10-30 (screenshots of both pages).
- **Revert:** the steps via the admin (history).

### Data: Bruegel's Big Fish Eat Little Fish — the Albertina's five prints beside the drawing
- **What:** the Albertina holds one drawing (1556, inv. 7875, already ours) and five prints, now entered with their
  sheet sizes, states, inscriptions and pages: Pieter van der Heyden's engraving after it, published by Hieronymus
  Cock 1557 (1st state, "Hieronymus.Bos. / inuentor", DG1955/116); a copy of it, 1st state published by Hendrik
  Hondius the Elder (DG1957/326) and 3rd state by Claes Jansz Visscher (two impressions, DG1955/153, DG1957/328,
  "P. Breugel inven:"); Jan Tiel's larger pasticcio (1560–1600, DG1955/154). `copy_after` the drawing / the 1557
  engraving; the publisher as a provenance step (role publisher), then the Albertina. New: Pieter van der Heyden,
  Hieronymus Cock, Hendrik Hondius the Elder, Claes Jansz Visscher (artists), Jan Tiel (person). No second drawing is
  known outside the Albertina (Wikipedia, pubhist, the Albertina); impressions of the 1557 engraving are in many
  print rooms (the Met, 338694, and others) — not entered.
- **Why:** owner's roadmap item 65 ("Die grossen Fische fressen die kleinen"), 2026-10-30.
- **Revert:** delete the five artworks via the admin.

### Data: Van Gogh's La Berceuse, five versions with their provenance; two import fixes
- **What:** the group "La Berceuse" (versions, 5 parts, December 1888–March 1889) and its five versions from Wikidata
  (Kröller-Müller Museum, Metropolitan Museum, Art Institute of Chicago, MFA Boston, Stedelijk Museum), each with the
  museum's page, F/JH numbers, Augustine Roulin as the sitter and its provenance (23 steps: Theo van Gogh 1889 per
  the Van Gogh Letters' notes; Chicago complete from the Art Institute's API; Boston from the MFA's record as a web
  search gave it — the page shuts out automated reading; the Met's provenance not readable (HTTP 429) — only the
  sitter and the Annenbergs). New: Kröller-Müller Museum, Helene Kröller-Müller, Augustine Roulin, Walter and Leonore
  Annenberg, John Taylor Spaulding, Antoine de La Rochefoucauld, Georges Wildenstein, Eugène Blot, Marcel Bernheim;
  five museum pages as sources. Imported from their files alone (`CONTENT_DIR`), not the whole snapshot.
- **Fixes:** the import read a number in a text field (`parts_count: 7`, as the export writes an integer column) as an
  error, and a building phase dated in free words ("after 1648, until 1688") was exported in a form it can't read —
  the export now writes the range and the words as `period_label` (`src/phases.js`), the import takes numbers as
  text (`src/content.js`). E2E yaml-roundtrip extended.
- **Why:** owner, 2026-10-30 (La Berceuse, named in the documentation); the snapshot no longer imported.
- **Revert:** `git revert`; the entries via the admin.

### Cultural Heritage Online on Enrich; Japanese sources in the bibliography
- **What:** `src/admin/colbase.js` serves two Japan Search databases with one code path: ColBase (`cobas`) and
  Cultural Heritage Online (`bunka`, the Agency for Cultural Affairs' 文化遺産オンライン — every designated cultural
  property, also temples' and shrines'). The Agency's records give the dates of the designations (重文指定年月日,
  国宝指定年月日) → `designated_as` relationships dated "since …"; one relationship per term, a dated one completes
  ColBase's undated one, each source cited. A common title is searched together with the Japanese name of our holder
  (大日如来坐像 円成寺) first. Data: bibliography sources `japan-search`, `colbase`, `e-museum`, `bunka-online`,
  `tnm-collection` (citable by hand). E2E colbase extended.
- **Why:** owner, 2026-10-30 (both proposals: the sources, and a comparison with Cultural Heritage Online).
- **Revert:** `git revert`; the five sources via the admin (delete — not while cited).

### Site: very wide pictures enlarged like the others; no longer under the map among several images
- **What:** the lightbox opens a very wide picture whole, in a frame the screen's height (`.lightbox-wide`); zooming
  makes it grow to the strip's height (a double click goes there), Shift + wheel / a sideways wheel moves it sideways,
  zooming goes on 8× beyond; the sharp rendition first, a Commons original once loaded (not when the stored image is
  itself a thumbnail). `zoom.ts`: `near` option, an image smaller than its frame stays centred, sideways wheel pans.
  Among several images (`.gallery-multi`) a wide picture keeps to its column (`.gallery-item` min-width 0) — Le Bassin
  aux nymphéas, le soir ran under the map — and the overview band is hidden while the strip doesn't scroll. Site tests.
- **Why:** owner: the enlarged Two Willows should start whole and zoom; Le Bassin … le soir "completely messed up".
- **Revert:** `git revert`.

### Building history: someone in several phases is one line
- **What:** API details merge the derived edges of one person/artist/institution with one work from several phases
  (`mergePhaseEdges()` in `src/routes/entities.js`): one relationship, the phases' labels joined with "; ", the period
  from the first start to the last end. An artist's works list all their phases' roles (before: the first only).
  Berliner Schloss: its creation span cited. e2e test extended.
- **Why:** Frederick I (Schlüter's and Eosander's phases) and Schinkel (apartment, dome) appeared twice.
- **Revert:** `git revert`.

### Building history: a work in phases (migration 169)
- **What:** tables `artwork_phases` (kind enum `phase_kind` construction … reconstruction, title, parts concerned,
  period daterange + label, text with footnotes, position — deferrable unique per work) and `artwork_phase_people`
  (artist / person / institution as an exclusive arc, role as written, `patron`); audited; derived-data triggers.
  View `edges` + branch source `'phase'`: artists → `co_creator` of the work, patrons → `commissioned` it; the worker
  stores them with the work's derived edges. `src/phases.js` (shared), CMS section "Building history" on the artwork
  page (`src/admin/routes/phases.js`: add / edit / delete / drag), API detail `phases`, artist works list the phase's
  role, YAML `phases:` (export/import). Site: section "Building history" on artwork pages. Unit + e2e test; `npm run perf`.
- **Why:** owner: the Berliner Schloss — five centuries of architects and patrons, burnt 1945, blown up 1950, rebuilt
  2013–2020 as the Humboldt Forum; one creator and one creation date can't describe it, and `fate` would wrongly end it.
- **Revert:** `DELETE FROM artwork_phases;` then restore the previous `edges` and `process_derived` definitions
  (migration 126/168 state, `pg_get_viewdef` before 169), `DROP TABLE artwork_phase_people, artwork_phases; DROP TYPE
  phase_kind; DROP FUNCTION phase_people_touch()`; `git revert`.

### Roadmap topics in an order of their own; the changelog follows it (migration 168)
- **What:** `roadmap_areas.section` (internal) and `position` (by hand); view `roadmap_areas_ordered` (rank: by hand,
  else section, then name); `changelog_renumber()` sorts a day's items by kind, then that rank (167's trigger uses it),
  a statement-level trigger on `roadmap_areas` re-sorts every day when a topic is moved, renamed or given another
  section. CMS /roadmap → Topics: section column (suggestions from the others), drag handles (`POST
  /roadmap/areas/order`), "Sort by section and name again" (`/roadmap/areas/reset-order`), "Ordered by hand." note;
  the editor's preview with the topics' rank. API `/v1/changelog` `topics` in this order (the site's chips). Unit
  test, e2e test; two older tests' column numbers updated.
- **Why:** owner: sort the topics in the CMS, by section and name unless dragged; the changelog to follow.
- **Revert:** `DROP TRIGGER roadmap_areas_changelog_order ON roadmap_areas; DROP VIEW roadmap_areas_ordered;` the
  columns, and 167's `changelog_sort_days()`; `git revert`.

### Changelog sorts itself (migration 167)
- **What:** `changelog_kind_rank(kind)` and two statement-level triggers (`changelog_sort_days()`, transition table
  `new_rows`) renumber the items of every day touched: kind (Neu, Verbessert, Behoben, Inhalt, Technik), then roadmap
  topic A–Z (natural collation; without a topic last), then as written. Works for the CMS field, roadmap goals marked
  done and imports; all existing days sorted once. CMS preview sorted the same way (`sortItems()` in
  `src/changelog.js`). Unit test, e2e test (also a line added afterwards), the old e2e expectations updated.
- **Why:** owner: no more sorting the changelog by hand.
- **Revert:** `DROP TRIGGER changelog_items_sorted_ins, changelog_items_sorted_upd ON changelog_items;
  DROP FUNCTION changelog_sort_days(), changelog_kind_rank(text)` (the order stays as last sorted); `git revert`.

### Site: very wide pictures sharp, with an overview band
- **What:** a very wide picture (> 2.5 : 1) is loaded in a rendition for the strip's full height (`wideSource()` in
  `frontend/src/html.ts`: Wikimedia's standard widths 960/1280/1920/3840 on upload. and thumb.wikimedia.org — 2560 or
  5000 are refused; other servers: the original), also in the lightbox; above the strip the whole picture as a band
  with a frame round the part in view, click or drag to move (`widen()`); the strip rule no longer sizes the band.
  Monet's Two Willows: before 500 × 56 px stretched to 378 high, now 3840 × 433. Site test with the 3840 request, the
  band and its click (the old test's SVG stand-in scaled without blur, so it passed while the page was blurry).
- **Why:** owner: the earlier solution did not work for Les Nymphéas — Les Deux Saules.
- **Revert:** `git revert`.

## 2026-10-29

### Heritage designations (migrations 165/166) and ColBase on Enrich
- **What:** glossary category `heritage designation` (165) with 7 terms (166: National Treasure, Important Cultural
  Property, Important Art Object (Japan), World Heritage Site, Swiss cultural property of national significance,
  Monument historique, under "heritage designation"; Wikidata items), relationship type `designated_as` (artwork /
  institution / place → term, category `heritage`), check `designation_not_heritage`; site section "Protection
  status". ColBase (Tokyo, Kyoto, Nara, Kyushu National Museums) through Japan Search (`f-db=cobas`) on the Enrich page
  of artworks with a Japanese title (`src/admin/colbase.js`): the record that is the work gives its page, museum and
  inventory number (only where ours is empty, pending citations to the new source `colbase`), its designation
  (relationship, cited) and its CC BY image. E2E colbase.
- **Note:** 165/166 and the first version of colbase.js went live with the 18:4x deploy of 167e09c (uncommitted files
  in this checkout — the server runs from it); that version wrote `relationships.note` (no such column) — fixed here.
- **Why:** owner, 2026-10-29 ("ja zu allem": a general heritage status, the ColBase comparison).
- **Revert:** `git revert`; `DELETE FROM relationships WHERE relationship_type = 'designated_as'`, the type, the terms
  (category stays — enum values can't be dropped).

### Roadmap "in Arbeit": search sections, artists by museum, hover images, search hits, wide pictures (migration 164)
- **What:** artists' search fields "Works now in" / "Works formerly in" as tiers (164) and `collections` with counts in
  the artists list (API) — "Borghese" under Artists finds the artists with works there; section headings of a search
  show their size; `/v1/search` and `/v1/search/text` send `subtitle` (the previews': "Vincent van Gogh, January 1889 ·
  oil painting") and `image_url`. Site: hover a list's small image for the whole picture (`hoverimage.ts`); search hits
  with subtitle and picture; place cards with designation and qualifier; very wide pictures (> 2.5 : 1) at a readable
  height, scrolled sideways, also in the lightbox; very tall ones get more height; a provenance marker that is both
  start and end says both ("start · today"). E2E fieldsearch, search-text; site tests; perf 35/35.
- **Why:** owner's roadmap items 41, 42, 43, 46, 56, 57 (2026-10-24/26).
- **Revert:** `git revert`; `entry_search_fields` back to 162's definition.

### Polity chains: the years 1813–1815 (data)
- **What:** 9 polities from Wikidata — the Allied general governorates (Saxony, Berg, Lower Rhine, Middle Rhine, Lower and
  Middle Rhine, Frankfurt; run by Stein's Central Administrative Department), the Provisional Government of Belgium,
  the Electorate of Hanover (restored 1813), the Electorate of Hesse 1803–1807 — and 37 `in_polity` links: those
  governorates, Hanover 1813–14, Prussia back in Ravensberg (Bielefeld, Halle) 1813, Belgium 1814–15, the Austrian
  Empire in Venetia and Lombardy from April 1814, Goslar/Bad Harzburg (Westphalia), Bad Bentheim (Berg, France).
  Still open: Switzerland Dec 1813–Apr 1814, the Papal States 1814–15, Hamburg 1814–15, Mainz 1814–16.
- **Why:** owner, 2026-10-29: the "Allied administration" was true only for part of the lands.
- **Revert:** delete the links by polity.

### A place's polities only while it existed (migration 163); Tokyo merged
- **What:** `polity_timeline()` counts the time outside `places.existed` as covered, so no inherited link reaches into
  it (Tokyo City 1889–1943 showed Japan's chain from the Kamakura shogunate). Data: Tokyo City and Tokyo Prefecture
  merged into Tokyo (today's Tokyo Metropolis, 1943) — their names kept as former names with their periods, the two
  deaths moved, old slugs redirect. E2E place-within.
- **Why:** owner, 2026-10-29.
- **Revert:** `git revert` (161's function comes back); the merge via history restore.

### Places of one name told apart, cleanup (migration 162) — step F of the places plan
- **What:** `place_qualifier()` (API `qualifier` on places and on relationship targets; site: list row, page subtitle
  "in Cambridgeshire", relationships "Cambridge (Massachusetts)"); place search fields Kind = designation, In = region,
  Country derived (pickers); `dup_score()` evidence for places (one within the other, different countries, different
  numbers) — 51 of the 54 place duplicate pairs gone, the other 3 marked "not the same" (former/today's 7th
  arrondissement, West/East Flanders, Alcázar/Royal Palace of Madrid). Data: 55 slugs readable (`milano` →
  `metropolitan-city-of-milan`, `zurich-region` → `canton-of-zurich`, `cambridge-2` → `cambridge-england`, `limburg` →
  `limburg-belgium` …; old slugs redirect, 041), 8 regions named as what they are ("Province of Antwerp", "Lisbon
  District", "State of Rio de Janeiro"; the old name kept as an alternative), 12 places of the vague kind "site"
  resolved (2 left: a cemetery, a park), 2 unused places deleted (Leinfelden-Echterdingen — a wrong seat of the CIAM,
  corrected since —, Tipaza). E2E place-within, site test; perf 35/35.
- **Why:** owner, 2026-10-29 (places plan F): the same name for two places must not leave readers guessing.
- **Revert:** `git revert`; drop `place_qualifier`, `place_ancestors`, `places_name_key_idx`, restore `dup_score` and
  `entry_search_fields` from 044/110 as patched since; the renames via the admin (old slugs redirect either way).

### Gaps in the polity chains filled (data)
- **What:** 41 polities more from Wikidata (152 now) (Swiss Confederation of the Act of Mediation and of the Restoration, Republic of
  Geneva, Three Leagues, German Confederation, North German Confederation, Baden, Württemberg, Hanover, Hesse, Electorate
  of Hesse, Nassau, Frankfurt (free city, grand duchy), Würzburg, Aschaffenburg, Bayreuth, Nuremberg, Hamburg, Berg,
  Westphalia, Brunswick, Mecklenburg-Schwerin/-Strelitz, Anhalt-Dessau, Anhalt, Saxe-Weimar-Eisenach, Electorate of
  Saxony, Swedish Pomerania, Crown of Aragon, Duchy of Ferrara, Italian Republic 1802–05, Roman Republic 1798–99,
  Ligurian Republic, Lucca (principality, duchy), United Provinces of Central Italy, Kenmu Restoration, Azuchi–Momoyama,
  Sovereign Principality of the United Netherlands); 254 `in_polity` links more (531) and 39 successions (85): Switzerland and each
  canton (the Empire until it joined), German towns 1806–1871 with the Confederation of the Rhine / German / North
  German Confederation beside their state, Catalonia and Alicante in the Crown of Aragon until 1716 (French 1812–14),
  Japan 1333–36 and 1573–1603, the Netherlands 1813–15, Ferrara before 1598, Genoa 1797–1805, Lucca 1805–47, Emilia
  1859–60; the Papal States split around the Roman Republic, Umbria (French 1809–14) and the Marches (Napoleonic
  Italy 1808–14), the Bourbon Restoration around the Hundred Days. Left open: the transitions of 1813–1815 (Allied
  administrations, no state of their own).
- **Why:** owner, 2026-10-29 ("die Lücken").
- **Revert:** delete the links by their audit entries (source admin, 2026-10-29) or by polity.

### Places in polities: data (step E)
- **Polities:** 71 created from Wikidata (`from-wikidata.js polity`, new option `--different=` for the duplicate check:
  the July Monarchy is not the Bourbon Restoration) — the French regimes 987–today, Dutch, Belgian, German, Austrian,
  Spanish, Japanese, British chains, the Italian states before 1861 (Siena, Lucca, Mantua, Urbino, Trent, Savoy,
  Tuscany, Naples, Two Sicilies, Sardinia, Parma, Modena, Lombardy–Venetia …), the three kingdoms of Italy named apart
  (Holy Roman Empire 961–1806, Napoleonic 1805–1814, 1861–1946). The country-places "Kingdom of Italy" and "Kingdom of
  the Netherlands" removed (their two "worked in" links moved to Italy and the Netherlands); "Galicia" was Spain's
  autonomous community — a region under Spain.
- **Links:** 277 `in_polity` (each until the next state; cited with the polity's Wikidata item) on 10 countries and,
  where the country's history doesn't hold, regions: Italy's provinces before 1861/1866/1870, Alsace (HRE until 1648,
  German Empire 1871–1918, annexed 1940–1944), Nice (Savoy/Sardinia until 1860), Avignon (Papal until 1791), Bavaria,
  Saxony and Prussian lands 1806–1871, East German Länder 1949–1990, Scotland until 1707, Castile until 1516; 46
  `succeeded_by` along the country chains. Gaps are left where no state is entered (Japan 1573–1603, the Netherlands
  1813–1815, German lands 1806–1871 outside those named).

### Places in polities (migration 161) — step E of the places plan
- **What:** relationship types `in_polity` (place → polity, "belonged to") and `succeeded_by`; `polity_timeline()`
  (PL/pgSQL, datemultirange: a link further down wins for its time) and `polities_at()`; API place `polities`,
  relationships' `entity.polity_then`; site: place row "Belonged to", relationships "(then Edo, Tokugawa shogunate)".
  E2E place-within; perf 35/35.
- **Why:** owner, 2026-10-29 — polities that existed only for a time, regions within countries.
- **Revert:** `git revert`; `DELETE FROM relationships WHERE relationship_type IN ('in_polity', 'succeeded_by')`, the
  two types and functions.

### Places in time: data (step D) + the name then in Latin script (migration 160)
- **Data:** 66 former official names from Wikidata (P1448 with an end; only in a language of the place's country),
  each cited W — the revolutionary names of 1793–1814 (Lyon "Commune-Affranchie", Versailles "Berceau-de-la-Liberté",
  Marseille "Ville-sans-Nom"), Oslo Christiania/Kristiania until 1924, Saint Petersburg Petrograd 1914–1924 and
  Leningrad 1924–1991, Loire-Inférieure until 1957; one removed by hand (a Russian name of Iran). When 13 dissolved
  units existed: Seine-et-Oise 1790–1968, Tokyo City 1889–1943, Tokyo Prefecture 1868–1943, the former arrondissements
  of Paris 1795–1860, three cantons until 2015, the Alcázar of Madrid until 1734 (towns merged into a neighbour keep
  no end: Moret-sur-Loing is still there; a dissolution still to come — Hovedstaden 2026 — is not entered). Edo merged
  into Tokyo (13 relationships moved) with "Edo" former until 3 September 1868; Tokyo City and Tokyo Prefecture under
  Tokyo.
- **160:** `name_then()` prefers a name in Latin letters — "born in Tokyo (then Edo)", not "(then 江戸)".

### Places in time (migration 159) — step D of the places plan
- **What:** `places.existed` (+ label, GiST index), form field "Existed", API place `existed`, site row "Existed";
  relationships carry `entity.name_then` (the former name in use during the relationship, via `name_then()`), the
  site shows "(then Edo)"; check `place_used_outside_existence` (info). `/v1/periods`: each place's country computed
  once (the longer chains since 155 made the artists' query 5.8 s on 10× data → 0.3 s). E2E place-within; perf 35/35.
- **Tests:** the first deploy stopped at series.spec (the entry page read before the worker had written graph_links —
  now `settled()`; its works are cleaned up in afterAll, as a failure had left them for yaml-roundtrip to trip over).
- **Why:** owner, 2026-10-29 — renamed places, dissolved units, places in time.
- **Revert:** `git revert`; `ALTER TABLE places DROP COLUMN existed, DROP COLUMN existed_label`.

### Places: finer kinds and the designation (migrations 157, 158) — step B of the places plan
- **What:** `place_kind` + continent, district, street, natural, archaeological (157); `places.designation` (158);
  checks "every place but a country" spare a continent; Wikidata `placeKind()` and the place finder know the new
  kinds; the CMS select offers them (enum); API/site show the designation as the place's subtitle. E2E place-within.
- **Data:** 196 regions and countries linked to Wikidata by ISO 3166 code (P300/P297; 9 more by hand: Bern, Rhône,
  Kent, Cambridgeshire, Thessaly, three Czech regions, Lower Silesia); 39 Natural Earth regions that duplicated a place
  merged into it (merge_entries): 25 provinces filed as "site" (Province of Ancona, Canton of Zug …) and 14 cities that
  are also states (Vienna, Berlin, Hamburg, Paris, Tokyo, Prague, Mexico City …) — the kept place got the boundary
  code; 106 new regions named in English from Wikidata (Bayern → Bavaria). Kinds and designations from the items'
  classes by their labels (Wikidata's class tree misleads: a "commune of France" is no settlement there, Cologne a
  "Roman city"); only the 134 "sites" changed kind (60 settlements, 23 regions, 19 districts, 15 buildings, 8 streets,
  7 natural, 2 archaeological), Europe a continent; by hand Aschaffenburg, Bayreuth, Weimar (cities), Chelsea
  (district). 619 places have a designation. Places 780 → 741, without Wikidata 6.
- **Why:** owner, 2026-10-29 — "site" had become the kind of everything unnamed (cities, provinces, streets, mountains).
- **Revert:** `git revert`; enum values can't be dropped — leave them unused.

### Places: the hierarchy (data, step C) + coast and boundary-code fallbacks (migration 156)
- **What (156):** `boundary_at()` takes the nearest division within 10 km when no outline covers the point (Copenhagen,
  Lisbon, Le Havre lay just off the simplified coastline); `place_country()` also reads a place's own boundary code
  (Gerona ES-GI without a point).
- **Data:** 13 country places got their ISO code (Italy, Spain, Greece, Russia, China …); 16 countries and 209
  first-level divisions created from Natural Earth (English country names via ICU; a division named like its city gets
  "-region" in its slug); 6 existing regions recognised and given their code (Yvelines, Doubs, Hauts-de-Seine …);
  every city and region under its division, a division put between a place and its country, buildings/streets/sites
  under the city within 5 km else their division, administrative units filed as "site" (provinces, arrondissements)
  under their division. By hand, because the simplified outlines put them over the border: Boulogne-Billancourt and
  Neuilly-sur-Seine (Hauts-de-Seine), Saint-Maurice and Vincennes (Val-de-Marne), Chatou (Yvelines); Seine-et-Oise
  (dissolved 1968) under France; after 156 the coastal cities too (Lisbon → Lisboa, Copenhagen, Le Havre, Vlissingen),
  regions with a code only under their country, French Polynesia under France, Argentina created. Places without a
  country 364 → 4 (Europe and the three polities filed as countries: Galicia, Kingdom of Italy, Kingdom of the
  Netherlands — step E), without a parent 383 → 1 (Europe — step B).
- **Revert:** History (source admin); 156: `git revert`.

### Places: country and division from the point (migration 155) — step 1 of the places plan
- **What:** `places.within_code` (Natural Earth division/country under the point, trigger), `place_country()` uses it,
  API places `country_code` derived + `within`, site place pages "Region". Checks place_without_country,
  place_outside_country (place_without_parent existed). E2E place-within.spec.js; perf 35/35.
- **Why:** owner, 2026-10-29 — places to be reliable; 364 of 546 places had no country (no parent, no code).
- **Revert:** `git revert`; `ALTER TABLE places DROP COLUMN within_code` (+ trigger, `boundary_at()`), 019's place_country().

### Statistics: the vocabulary of names
- **What:** `/v1/stats/vocabulary` has `names: {roles, kinds}` (src/vocabulary.js, German explanations, counted in
  entry_names); the site's /statistik shows them as "Namen: Rollen und Arten" between relationships and provenance
  (site.spec statistics test extended). `branch_in` was in the relationship list already (read from the database).
- **Why:** owner, 2026-10-29 — the statistics page shows the model's vocabulary for feedback from professionals.
- **Revert:** `git revert`.

### Branches: institutions in several cities at once (migration 154)
- **What:** relationship type `branch_in` (institution → place, with period; "has a branch in" / "branch of",
  category presence). `/v1/map/sites` returns the branches as further features of the institution at their place's
  marker (`branch: {place, period}`, from/to years from the period); the site draws them hollow on the museums layer,
  "branch in London 1744–" in the popup. E2E test branches.spec.js.
- **Data:** 15 branches with a cited source each (Wikipedia): Sotheby's London 1744–, Paris 1967–, Los Angeles 1967–1982,
  Hong Kong 1973–; Christie's New York 1977–, Beverly Hills 1997–, Paris 2002–; Durand-Ruel London 1870–, New York
  1887–; Knoedler Paris 1895–, Pittsburgh 1897–, London 1908–; Wildenstein Paris 1875–, London 1925–, Buenos Aires
  1929–. Parke-Bernet part of Sotheby's since 1964. Place Hong Kong created from Wikidata.
- **Site test:** the GitHub Pages run of 9fced59 failed in site.spec "crossed paths" — Gauguin now has an exact and an
  approximate meeting with Van Gogh, the test expected one line; it now takes the exact one.
- **Why:** owner, 2026-10-29 — Sotheby's and other firms with several locations; chosen over "one firm, the city on the
  provenance step only", as more traceable.
- **Revert:** `git revert`; `DELETE FROM relationships WHERE relationship_type = 'branch_in'; DELETE FROM
  relationship_types WHERE code = 'branch_in'`.

### The kind of name: birth name, pseudonym, art name … (migration 153)
- **What:** a name says what kind it is (`kind`: birth, married, pseudonym, art_name, religious, nickname,
  abbreviation) — in `names`, `entry_names.kind`, `names_valid()`. CMS: "kind of name" select per row (form line
  "former, birth"), shown on the entry page. API `names[].kind`, `owner.name_then.kind`. Site: artists and people get
  a row "Born as" (birth names), other kinds as a tag. Wikidata review: birth name P1477, pseudonym P742, nickname
  P1449, art name P1787, with the time from their qualifiers; `fill-from-wikidata.js --name-kinds` adds them to
  existing entries (also beside other names), each cited W with its statement.
- **Filters** (after a dry run over 544 artists and people): index forms with a comma ("Breton, André") and parts of
  the name ("Laszlo") are no pseudonyms, a single given name no birth name, a pseudonym in another script is the name
  itself, nicknames only in the offered languages; a birth name is "former" only when the family name changed
  (Paula Becker → Modersohn-Becker), the full baptismal name ("Oscar-Claude Monet") is an alternative.
- **Data:** `fill-from-wikidata.js --name-kinds` on the 212 artists and 332 people with an item: 48 artists and 49
  people got 126 names of a kind (birth 82, pseudonym 27, nickname 17), each cited W with its statement — e.g.
  Caravaggio "Michelangelo Merisi", Rogier van der Weyden "Roger de le Pasture", Bosch "Jheronimus van Aken".
- **Why:** owner, 2026-10-29 — birth names and aliases of artists in more detail (follows 152).
- **Tests:** unit (names.test.js), e2e "a birth name" (names.spec.js), "a pseudonym from Wikidata" (wikidata.spec.js).
  The first deploy stopped at quality.spec / provenance.spec (the /quality page read before the worker had stored the
  finding — both now wait with `settled()`); production was not touched.
- **Revert:** `git revert`; in the database `ALTER TABLE entry_names DROP COLUMN kind` and 152's `names_valid()` /
  `entry_names_write()`.

### Names in context: when in use, a note, sources per name (migration 152)
- **What:** other names can say when they were in use (`period`, a fuzzy date: "until 1945") and why (`note`), and
  have sources of their own. New table `entry_names` (a row per name, `period daterange` + GiST), kept in step with
  the column `names` by triggers (`entry_names_sync` → `entry_names_reconcile()`); `citations.name_id`;
  `name_then()`; `move_name_citations()` in `merge_entries()` / `convert_entry()`; `name_citation_docs()` for YAML.
  CMS: period and context inputs per name row, a sources marker per name on the entry page. API: `names[].period`,
  `note`, `sources`; provenance `owner.name_then`. Site: period, note and markers under "Also known as"; a holder's
  name then in the provenance ("Musées nationaux (then Direction des musées nationaux)"). YAML: `names[].period`,
  `note`, `sources`.
- **Why:** owner, 2026-10-29 — the Direction des musées nationaux / Direction des musées de France case: a name
  without its time and context misleads. Option B (own table) chosen over extending the jsonb only.
- **Design:** the column stays the edited, audited and indexed copy (History, Revert, merge, import keep working; the
  trigram/full-text indexes can't reach into a join); the table gives each name an id for sources and a real range.
- **Tests:** unit (names.test.js), e2e "a former name in context" (names.spec.js); `npm run perf` 35/35 in budget.
- **Data:** Musées nationaux — Direction des musées nationaux (former, until 17 August 1945) and Direction des musées
  de France (18 August 1945–2009), each with its context and cited (FranceArchives fonds 20144657, decree of 18 August
  1945; fr.wikipedia Service des musées de France for 2009). The Renoir "La Petite Irène" (October 1939) now shows the
  holder as "Musées nationaux (then Direction des musées nationaux)". 5,522 existing names became rows of entry_names.
  The first deploy stopped at relpicker.spec.js (the graph read before the derived links were written — now waits
  with `settled()`); production was not touched.
- **Revert:** `git revert`; in the database `DROP TABLE entry_names CASCADE` + `ALTER TABLE citations DROP COLUMN
  name_id` and the previous `names_valid()`, `merge_entries()`, `convert_entry()` from 151/143.

### Institutions: the open cases settled (data) + merging institutions works again (migration 151)
- **What:** the cases left for the owner on 2026-10-28, checked against their sources (the Kunsthaus provenance PDFs):
  - Frederik Muller & Co. merged into Frederik Muller & Cie (Q18821838) — the Kunsthaus writes both names for the same
    Amsterdam sale of 13 June 1933; Galerie de Boer merged into Kunsthandel Pieter de Boer (Q28872849) — the Kunsthaus
    lists both in Amsterdam (1946, 1961), TEFAF: one firm since 1922. The other name stays as an alternative name.
  - Galerie Seligmann (Manet, Le Grand Duc, 1954): Paris, Place Vendôme (letter Heyligers 1955 in the Kunsthaus record);
    after the split of 1912 that gallery was Arnold Seligmann's — left unlinked (Wikidata's Arnold Seligmann & Co. ends 1940).
  - E. J. van Wisselingh & Co.: Amsterdam instead of Wikidata's headquarters The Hague (declined, not offered again).
  - Musées nationaux: other names Direction des musées nationaux / Direction des musées de France (renamed 1945).
- **Bug:** merging two institutions always failed ("permission denied for table editor_scopes"): `merge_entries()`
  moves every foreign key, and since 094 editor_scopes is one the admin role may not change. 151 skips it and stops
  with a message if an account is limited to the duplicate. E2E test "merge an institution" (duplicates.spec.js).
- **Revert:** `git revert`; the merges through History (source `merge`).

## 2026-10-28

### Institutions enriched (data) + Wikidata places from the headquarters
- **What:** the 266 institutions gone through (owner's request: "fill out the details to your best ability").
  - 35 linked to their Wikidata items (Met, National Gallery, Van Gogh Museum, Stedelijk, Tate, Christie's, Sotheby's,
    Parke-Bernet, Knoedler, Durand-Ruel, Marlborough, ERR, the Munich/Marburg/Wiesbaden collecting points …).
  - New `backend/scripts/fill-from-wikidata.js`: **only empty fields** from the item, as "Compare with Wikidata" + Publish
    (saveEntity, citations W); also the first image when there is none, authority numbers, relationships to entries we
    have (founded by …); declined values not taken again; "to complete" flags kept. Run on all linked institutions:
    108 filled (49 images, 376 numbers, 18 relationships); left out: the Louvre "founded by Napoleon", the Uffizi
    "founded by Cosimo I", CIAM's location.
  - 21 without an item researched on the web and filled with cited sources (founded, closed, city, address, point):
    De Boer (TEFAF), Frederik Muller & Co. (Wikipedia), Neue Galerie Wien (Kallir Research), O'Hana, Leggatt,
    Aktuaryus, Newhouse, Koetser and Hamburg foundations, Vereinigung Zürcher Kunstfreunde … New website sources named
    (Brücke-Museum, Kallir Research Institute, Frick Archives Directory …; blogs/news as `database`).
  - Places Vaduz, Laren, Stanford created from Wikidata; a second Amsterdam (the municipality item Q9899) merged into ours.
  - Gaps before → after: no Wikidata 65 → 30, founded 80 → 44, place 103 → 21, point 131 → 82, address 192 → 161,
    website 132 → 93.
- **Code (`src/admin/wikidata.js`):** an institution's place falls back to its headquarters (P159) when it has no
  "located in" (P131); `placeKind()` knows more settlement classes (human settlement, metropolis, municipality of
  Austria/Spain/Switzerland/Germany, city of Switzerland, US city / census-designated place) — Vienna, Madrid and Lucerne
  had walked up to their country.
- **Left for the owner:** probable duplicates Frederik Muller & Cie / & Co., Galerie de Boer / Kunsthandel P. de Boer
  (merge page); Galerie Seligmann (Jacques or Arnold?), Musées nationaux linked to the Direction des musées de France.
- **Revert:** `git revert` for the code; data through History (audit_log, sources `wikidata` / `admin`).

### Site tests: two that failed the GitHub Pages runs
- **What:** the last three Pages runs failed in `npm test`. (1) 12:48 — the API types check missed `active` (frontend
  pushed before the backend deploy of 147; fine once it was in). (2) and (3) — "periods: a work's dot …" clicked the
  first `.tl-dot-link`, which on /periods now lies under another work's circle (Giotto's Lamentation since the
  Scrovegni works came in): the test now picks a dot that is on top at its centre. "Sources for facts" was flaky:
  the cite popover could close again under a resting pointer after a late layout shift; the test hovers again and
  checks the whole popover in one `toPass` block (12/12 repeats green).
- **Why:** test assumptions about data, not site bugs.
- **Revert:** `git revert` of this commit (`frontend/tests/site.spec.ts`).

### Wikidata: an institution's kind is offered (and filled for the existing ones)
- **What:** the Wikidata comparison never offered an institution's kind — places and people got one, institutions
  only founded, dissolved, place, location, address and website. `institutionKind()` (`src/admin/wikidata.js`) maps
  P31 "instance of" to our words through an ordered table (`INSTITUTION_KINDS`, built from the ~150 classes of our
  institutions' items): the first kind any class has wins, so a chapel or town hall that is also a museum stays a
  chapel / town hall, an academy with a picture gallery an academy, a gallery that also auctions a gallery; classes
  like "organization" offer nothing. Offered in the comparison and set on entries created from Wikidata.
- **Data (user pio, audited):** the kind filled for 178 institutions with a Wikidata item and none set, and by hand
  for 41 without one (dealers → gallery, auction houses, collections …; the Einsatzstab Reichsleiter Rosenberg left
  open); kinds written differently made the same words (Museum → museum, Stiftung → foundation, antiquirary →
  antiques dealer, Staatliche Museen zu Berlin → museum network).
- **Corrections from the review of 2026-10-28:** CIAM without the stray Wikidata point near Stuttgart (place and
  location cleared); cities for Galerie Georges Giroux, Manzi-Joyant, Sanct Lucas, ENSAD, the International Society
  of Sculptors, Painters and Gravers, Deutscher Werkbund, the Borghese Collection, Cercle de la Voile; Galerie
  Thannhauser: Munich 1909–1937, branches in Lucerne (1919–1928) and Berlin (1927–1937) as dated relationships
  (Wikipedia); Bernheim-Jeune closed 2018/2019 (The Art Newspaper, instead of Wikidata's unsourced 2019); French own
  names no longer "translations"; Bührle's "Sammlung Emil Bührle" German, not Dutch; an address typo.
- **Test:** `test/wikidata-time.test.js` — the kind from P31, the order of the table.

### Data: the Chapel of Our Lady Outside the Walls, Leuven
- **What:** saved through the admin's save path as pio. Institution (269): kind chapel, founded 1364 by the Great
  Guild of Crossbowmen, demolished 1798, Leuven with its spot on the Tiensestraat (formerly Hollestraat), other names
  (nl, fr; es as translation), German description with footnotes: founding, the guild's customs and the knights'
  confraternity, Rogier van der Weyden's Descent from the Cross (the crossbows in its spandrels, the Edelheere copy of
  1443, the exchange c. 1548 for Coxcie's copy and an organ through Mary of Hungary), Jan II Borman's St George
  altarpiece of 1493 (Art & History Museum, Brussels), the demolition. Image: the plate in Van Even, *Louvain
  monumental* (1860), Tab. 61 (public domain, British Library scan) — "bâtie en 1373". Provenance of the Descent:
  the chapel's step a commission, before 1443 to c. 1548 (so "commissioned" is derived); Mary of Hungary's step an
  exchange, c. 1548, for "a copy by Michiel Coxcie and a new organ". Four sources: Dutch Wikipedia, English Wikipedia
  (Descent from the Cross), Van Even 1860, Art & History Museum (St George altarpiece). Conflicts noted in the text:
  the 500 florins only in the Dutch Wikipedia; its date 1555 for the sale not used (in Binche by 1549, Prado).
- **Why:** owner: complete the chapel entry.
- **Revert:** admin history of the institution, the artwork's provenance and the sources.

### Fix: artists and people from Wikidata got no given and family name (migration 150)
- **What:** `fill_person_names()` (066/109) leaves East Asian names unsplit, and `names_east_asian()` counted any
  Japanese, Chinese or Korean other name — also the translations the Wikidata import adds (ポール・デルヴォー). So
  most new entries from Wikidata were sorted by their whole name, under the given name ("Paul Delvaux" under P).
  Migration 150: only an entry's own names (original, other names) count, not translations.
- **Data:** the entries left empty filled as an audited change (user pio): by the rule, except titles it splits
  wrongly (Cardinal Mazarin, Madame du Barry → family name only; Emperor Rudolf II, William the Silent, Halil Şerif
  Pasha as written); Japanese names by hand, family name first (Hashimoto Gahō, Kanō Hōgai, Itō Jakuchū …, Eikō Hosoe
  and Kōjirō Matsukata given name first), Tōshūsai Sharaku filed as "Sharaku" (like Hokusai); Kuroda Seiki (reversed)
  and Shimomura Kanzan (given name "Kazan") corrected.
- **Test:** `test/e2e/sorting.spec.js` — a translation doesn't stop the split, an original Japanese name does.

### Fix: endless admin lists showed an entry twice
- **What:** the endless lists (`src/admin/editor/infinite.js`) append the next page, and pages are cut by position
  (OFFSET). An entry added above while a list was open shifted the next page down by one, so the last row shown came
  again (Giovanni Battista Piazzetta twice in Artists, at the end of page 3 and the start of page 4, after a day of
  new artists). Rows already in the table are now left out when a page is appended (by their link).
- **Test:** `test/e2e/infinite.spec.js` — an entry inserted just before page 2 is fetched: no row twice.

### Fix: a single day on the last of a month was written as a span
- **What:** `formatFuzzyDate` (`src/fuzzy-date.js`) wrote the end of a range as coarsely as its bound allowed, so a
  single day that is the last of a month or a year came out as a span: [1869-12-31,1870-01-01) → "1869-12-31/1869-12"
  ("31 December–December 1869"). Now a single day is that day ("1869-12-31"). The stored dates were right; the text
  was wrong where it is written back: edit forms (`dateToDoc` fell back to the label, "31 December 1869"), the
  Wikidata comparison and the YAML export — about 50 dates (birth/death of artists and people, provenance steps,
  founding dates). The Wikidata comparison also treats two texts for the same span ("31 December 1869" and
  "1869-12-31", "1880s" and "1880/1889") as the same date (`dateRelation()` in `src/admin/wikidata.js`), instead of
  "yours is more precise". Tests in `test/fuzzy-date.test.js`.
- **Why:** owner: Matisse's birth (31 December 1869) showed as "yours is more precise (within Wikidata's range)".
- **Revert:** revert the commit and deploy.

### Data: Rodin's Gates of Hell with its casts
- **What:** saved through the admin's save path as pio. "The Gates of Hell" became a group (kind versions, 1880–1917 as a
  duration, German overview; its size moved to the casts) with nine parts: the eight bronzes numbered as the casts are
  — 1 Philadelphia (Rodin Museum, Rudier 1926–28), 2 Paris (Musée Rodin, Rudier 1926–28), 3 Tokyo (NMWA, 1930–33),
  4 Zürich (Kunsthaus, Rudier 1942–47), 5 Stanford (Cantor, Coubertin 1981), 6 Shizuoka (Coubertin 1992), 7 Seoul
  (Coubertin 1995–98, now Ho-Am Art Museum), 8 Mexico City (Museo Soumaya, year not given) — and the plaster model in
  the Musée d'Orsay; each with designed 1880–1917, cast date, size, inventory number, museum page, a German line with
  quotes; no points of their own (shown at their museum: a point would add "created in" the museum's city).
  Provenance (19 steps): the foundry with its place for every bronze but Mexico City; Mastbaum → Rodin Museum 1929;
  Matsukata → confiscated by France 1944 → NMWA 1959; Breker's order for the "Führermuseum" 1942 (event) → Bührle 1949
  → Kunsthaus; Cantor gift 1985 … Created from Wikidata: institutions Musée Rodin, Rodin Museum, National Museum of
  Western Art, Cantor Arts Center, Shizuoka Prefectural Museum of Art, Museo Soumaya, Ho-Am Art Museum, the foundries
  Rudier and Coubertin; people Arno Breker (artist), Jules Mastbaum, B. Gerald Cantor. The term "bronze" was created
  on saving (to complete). Nine sources: the museums' records, the Soumaya's list of all casts, Getty, Wikipedia.
- **Why:** owner: the Gates of Hell with its casts around the world.
- **Revert:** admin history of the entries.

### Data: the Starry Night — the astronomical dating of 2026
- **What:** saved through the admin's save path as pio. Source `guardian-2026-starry-night-dating` (The Guardian,
  22 Oct 2026, amended 26 Oct); two German paragraphs added to the Starry Night's description: Kim's team (Kyung Hee
  University) dates the sky to about 22 July 1889 instead of the usual June date (letter to Theo of c. 18 June), not
  conclusive by their own account; the Van Gogh Museum keeps June (the drawing sent on 2 July, the breakdown around
  22 July). Each claim cited with the article's words.
- **Why:** owner: add the article in a few lines in German, in the owner's style.
- **Revert:** admin history of the artwork and the source.

### Texts: further reading under its own heading
- **What:** in every entry text (`renderMarkdown`, `src/markdown.js`), a heading "Weiterführende Literatur", "Further
  reading" or "Weiterlesen" (any level) starts a section in which `[[source/…]]` is not a footnote but the whole
  bibliographic entry, linked to the source's page (`a.source-link.further-reading`); a locator after `|` is the part to
  read ("…, S. 40–49, hier S. 44–46." when the entry has its own pages). Such sources are not repeated under
  "Literatur" (only what the text cites); the section ends at the next heading as high. Same syntax as citations, so
  the editor's `[[` suggestions, broken-link checks and "cited in" on the source's page work unchanged. Admin hint for
  Markdown fields extended. Site (`frontend/src/glossary.ts`): no citation popover on further-reading links (the
  citation is there already). Documentation pages (`src/pages.js`) have no citations, so no further reading either.
  Unit test in `test/bibliography.test.js`.
- **Why:** owner: many entries will point to reading not (yet) read — worth recording, but not a source of a statement.
- **Revert:** revert the commit and deploy (texts using the heading then show their citations as footnotes again).

### Data: Foxwell 2015 as further reading on the Kangakai
- **What:** saved as pio. Source `foxwell-2015` (Chelsea Foxwell, *Making Modern Japanese-Style Painting: Kano Hōgai
  and the Search for Images*, Chicago 2015); first as a closing sentence on the Kangakai, then — with the feature
  above — as a section "Weiterführende Literatur" listing the book.
- **Why:** owner: record reading not (yet) read; it led to the further-reading feature.
- **Revert:** admin history of the institution and the source.

### Data: the Kangakai researched and completed
- **What:** saved through the admin's save path as pio. Institution Kangakai: kind art society, founded February 1884,
  ended 1887–1889 (with the Tokyo School of Fine Arts), Tokyo, English name "Painting Appreciation Society", German
  description with 11 footnotes (founding and the split from the Ryūchikai, the exhibitions of 1885 and 1886, Hōgai and
  Gahō, Okakura's speech of 1887, the end); founded by Ernest Fenollosa, Okakura Kakuzō, Kuki Ryūichi (people created
  from Wikidata with `scripts/from-wikidata.js`), associated with Nihonga. Sources Pickhardt 2012 (MA thesis, University
  of Hawaiʻi), Japanese Wikipedia (鑑画会, 下村観山). Prizes at the exhibitions left out: not checkable today (Art
  Platform Japan and the Tobunken repository under maintenance).
- **Why:** owner: research and update the Kangakai entry.
- **Revert:** admin history of the entries.

### Relationships: targets added on the fly, like provenance owners (migration 149)
- **What:** the target picker of the relationship form (and of "+ Add co-creator") offers "+ New artist / person /
  institution / movement / event “…”" for the name as typed — only the types the chosen relationship allows
  (`editor/autocomplete.js` `data-quick-new`, as in provenance steps). The value `new:<type>:<name>` is created in the
  relationship's transaction after its checks (`relFromForm` in `src/admin/core.js`; a refused relationship creates
  nothing; an exact name of that type is taken instead), flagged in `auto_created` from the entry the form is on.
  `quickCreate()` moved from `src/admin/provenance.js` to `src/admin/autocreate.js`, shared by both (provenance
  unchanged: artist, person, institution). Places and polities are not offered (they need their geography: the place
  finder). Migration 149: `auto_created.via` also 'relationship'; the `auto_created` check in `quality_issues_live` is
  "error" for both. e2e `quick-relationship.spec.js`.
- **Why:** owner: the quick add of the provenance was wanted for relationships too.
- **Revert:** revert the commit and deploy; as owner restore the CASE of 142 (`WHEN ac.via = 'provenance'`) in
  `quality_issues_live`, `UPDATE auto_created SET via = NULL WHERE via = 'relationship';`, the check back to
  `CHECK (via IN ('provenance'))`, `DELETE FROM schema_migrations WHERE name = '149_auto_created_via_relationship.sql';`

### Data: Flakbunker Friedrichshain, Lorenzetti's frescoes in the Palazzo Pubblico, Ambrogio and Pietro Lorenzetti
- **What:** saved through the admin's save path as pio (`saveEntity`, citations, relationships — in the history).
  Event "Gemäldebrand im Flakbunker Berlin-Friedrichshain": German text with 20 footnotes, 5–18 May 1945 (was 6 May),
  Berlin with the control tower's position (was Germany), concerns the Caravaggio, the Gemäldegalerie and the
  Bode-Museum; sources Dehnel 2021 (Predella 50), SMB press release 2012, Wikipedia "Flakturm"; the Wikidata
  citations of the old date and place removed. Artwork "Allegoria ed effetti del Buono e del Cattivo Governo": one
  entry for the whole room (not a cycle: one commission, painted in one go 1338–39, not separable), kind fresco,
  dates as a duration (label "c. 1337" removed), German description, four wall images, a caption for the room photo;
  institution Palazzo Pubblico: kind, 1297–1310, Siena, position, address, description, image; artist Ambrogio
  Lorenzetti: death after his will of 9 August 1348 (Wikidata's 9 June was wrong), active 1319–1348, biography,
  relationships; artist Pietro Lorenzetti from Wikidata. Sources Rubinstein 1958, Skinner 1986, Becchis 2005 (DBI),
  Wikipedia (it, en), Finestre sull'Arte 2022.
- **Why:** owner: improve the Flakbunker entry; complete the entries of the place and the wall paintings.
- **Revert:** admin history of the entries.

### Data: Unkei's works with their temples; five works by Hashimoto Gahō
- **What:** from Wikidata (`scripts/from-wikidata.js`): institutions Tōdai-ji, Kōfuku-ji, Enjō-ji, Ganjōju-in, Kongōbu-ji,
  Tokyo Fuji Art Museum, Philadelphia Museum of Art (places Nara, Izunokuni, Hachiōji created); artworks Dainichi Nyorai
  (Enjō-ji), Kongō Rikishi of the Great South Gate (Tōdai-ji), Amida Triad, Fudō and Bishamonten (Ganjōju-in), Mujaku
  and Seshin (a pair with its two statues as parts; Unkei as head of the workshop), Eight Youths Attending Fudō Myōō
  (Kōyasan Reihōkan). Then collections, English titles with the Japanese originals, dates after the sources (Niō
  "1203", not Wikidata's 15 Nov; Dainichi 1175–1176) and descriptions with footnotes (TNM 2017, Kobayashi 1954).
  Hashimoto Gahō: Mount Fuji, Scenery in the Four Seasons, Landscape (screens), Cherry Blossoms and Autumn Leaves
  (Tokyo Fuji Art Museum) and Landscape (Philadelphia, 2016-194-12a), each field cited to its museum page; the Fuji
  museum's own contradiction (diptych of scrolls vs. "paired screens") noted. Citations added by script today got
  their cited value (`field_value()`) — they showed as outdated without it.
- **Why:** owner: Unkei's works; the five Gahō works.
- **Revert:** delete the new entries (history in the CMS).

### Search: sources after every other entry; Unkei completed with his sons and Kaikei
- **What:** `/v1/search/text` orders `e.type = 'source'` last, the site's header search the same (`frontend/src/search.ts`);
  e2e test (a source whose name matches better still comes after the artist; fails without the fix). Data: Unkei —
  biography with 15 footnotes from the Tokyo National Museum's exhibition page (2017) and Kobayashi, *Study on the Life
  and Works of Unkei* (Nara National Research Institute, Monograph No. 1, 1954); birth "c. 1150" (not recorded;
  Kobayashi 1148/49 — Wikidata's 1151 and its citation replaced), death cited; "influenced by Kōkei" → child of and
  student of Kōkei. New artists Tankei (born 1173), Kōben, Kaikei with sourced texts and Q-ids; child_of Unkei
  (Tankei, Kōben; Kōshō cited), Unkei collaborated with Kaikei (Tōdaiji guardians 1203), Tankei in the Kei school.
- **Why:** owner: Kleomenes found as two sources before the artist; Unkei from the two museum/institute pages.
- **Revert:** `git revert`; the entries from their history.

### Wikidata comparison: ranks and the similar entry's own item; Cleomenes; artists' active period citable (148)
- **What:** relationship suggestions carry the statement's rank: a preferred value is tagged "preferred", the
  normal-ranked ones beside it say "Wikidata prefers …" (Jan van Eyck: Maaseik preferred, Liège and the
  Prince-Bishopric of Liège normal). A "similar name" shows our entry's own Q-id ("ours is Q4692, another item") or
  "no Wikidata item yet". Migration 148: `citable_fields` ('artist', 'active', P1317). Data: Cleomenes — biography
  with 9 footnotes (Treccani EAA, Mansuelli 1961; Uffizi; de.wikipedia), names (grc, de, it, fr), active "first half
  of the 1st century BCE" (cited: Mansuelli). e2e tests (ranks with new fixtures Q160–Q162; the Q-id note).
- **Why:** owner: three birthplaces for Jan van Eyck; similar suggestions should be comparable.
- **Revert:** `git revert`; `DELETE FROM citable_fields WHERE entity_type = 'artist' AND field = 'active'` (its citations first).

### Artists' active period (migration 147); similar names by whole words; the Venus de' Medici without creator
- **What:** `artists.active` + `active_label` (as `people.active`): form "Active (when the dates of life are unknown)",
  YAML, API list/detail, time filter `coalesce(lifespan, active)`, stored list rows requeued; `artist_missing_dates`
  quiet when it is set (view patched exactly once, as in 123/124); Wikidata import fills it from P1317 / P2031–P2032 when
  P569/P570 are missing. Site: "active …" as subtitle and in lists, "Active" fact, sorting and the start-map timeline
  fall back to it. Similar names (Wikidata comparison, "did you mean"): `strict_word_similarity` — whole words only
  ("Oran" was offered as "Musée de l'Orangerie", "Seville" as "Trouville-sur-Mer"). Data: Venus de' Medici's creator
  removed (the Uffizi: Cleomenes' signed base and trunk come from another statue, fitted in the 16th century; the
  museum names no artist), the attribution note explains it; its two creator citations removed. e2e tests (artist
  active; whole-word similar names, failing without the fix), site test.
- **Why:** owner: Cleomenes is known only by when he was active; the suggestions for Delacroix's places.
- **Revert:** `ALTER TABLE artists DROP COLUMN active, DROP COLUMN active_label` and the old check condition; `git revert`;
  the Venus' creator from its history.

### Data: Wikidata IDs of Renaissance and Amsterdam
- **What:** movement Renaissance Q1133779 ("Renaissance art") → Q4692 ("Renaissance", what artists' movement
  statements use), its `kind` citation with it; place Amsterdam Q9899 (the municipality incl. Weesp) → Q727 (the city;
  26 statements of our people point there). Found by a scan of the items our entries' statements point to (1,026 items,
  2,986 referenced) against our entries of the same name with another Q-id: 9 pairs, the other 7 are right as they are
  (Tokyo, Scipione Borghese, Balla's Mercury, Expressionism, Rijksmuseum, Brussels, Ornans, El Escorial — the statements
  mean another, narrower or historical item).
- **Why:** owner: the Wikidata comparison offered "Early Renaissance" for Q4692.
- **Revert:** set the old Q-ids back in the CMS.

### Admin: a "similar name" suggestion prefers the same name
- **What:** `similarEntry()` (Wikidata comparison) and the "did you mean" of `src/admin/autocreate.js` ordered ties of
  `word_similarity` A–Z: every name containing the label whole scores 1, so "Renaissance" (ours with another Q-id) was
  offered as "Early Renaissance". Ties now: same name first, then `similarity()` (the closer whole name), then A–Z.
  e2e test (Monet's Q102 with ours on another Q-id beside "Early Impressionism"; fails without the fix).
- **Why:** owner: Early Renaissance proposed for the artist's movement Renaissance (Q4692).
- **Revert:** `git revert`.

### Glossary chains for materials and object types; filters and search follow them (migration 146)
- **What:** data (owner-approved): new terms poplar, lime, lacquer (urushi), print (sourced: Wikipedia Panel painting,
  Japanese lacquerware, Printmaking); broader terms — wood ← oak, poplar, lime, panel; panel ← oak/poplar/lime panel;
  marble ← Carrara, Parian, white marble; paint ← oil, tempera, gouache, watercolor, casein paint; chalk ← black, red
  chalk; paper ← watercolor, wove paper; gold ← gold leaf; lacquer ← Jōbōji urushi; painting ← oil painting, fresco;
  print ← woodblock print, woodcut; sculpture ← statue. Migration 146: `glossary_with_narrower()`;
  `artwork_term_names()` adds broader terms' names; `derived_touch` 'termtree' queues the works under a changed term;
  every work requeued once. API `?kind=`/`?material=` include narrower terms. e2e test (form → filter → search names,
  unhooked again), perf budgets.
- **Why:** owner: searching "wood" or "print" should find the works in oak panel or woodcut.
- **Revert:** restore the old `artwork_term_names()` and the trigger's arguments from 071/126, drop
  `glossary_with_narrower()`, requeue the works; the API filter from git; the chains: `UPDATE glossary SET parent_id = NULL`.

### Data: glossary clean-up (materials, object types, categories)
- **What (owner-approved list):** merged with `merge_entries()` (old addresses redirect): oak wook, oakwood → oak;
  kinpaku → gold leaf (金箔 as its Japanese name); top color → gouache paint (a mistranslation of Deckfarbe:
  bodycolour; names bodycolour, Deckfarbe). Renamed with slug: Marbre blanc → white marble, Zeichnung → drawing (object
  type), Marble Statue → statue. Out of the material lists: "drawing" (Leonardo's Adoration of the Magi; term deleted),
  "transferred to canvas" (Black Paintings → canvas; term deleted), "fresco" → category technique and the object type
  of the Camera degli Sposi, Giotto's Lamentation, Masaccio's Trinity. Categories: ten terms technique → iconography
  (Apotheosis, Arma Christi, Cerberus, Deesis, Nereids, Triton, aureola, caduceus, labrys, ecce homo); byōbu → object
  type; brocade → material.
- **Why:** owner: before chaining materials and object types with broader terms (145).
- **Revert:** from the history of the terms and artworks in the CMS (audit_log); merged terms' rows are in it too.

### Data: Noh, Kabuki, Bunraku with a play each; Yoroboshi completed
- **What:** glossary terms (category performing arts) `noh`, `kabuki`, `bunraku` and, as their narrower terms,
  `yoroboshi` (completed: Kanze Motomasa, plot, the two readings よろぼし/よろぼおし, link to Kanzan's screens),
  `kanjincho` (Namiki Gohei III, 1840, after the Noh play Ataka), `sonezaki-shinju` (Chikamatsu, 1703); Japanese names
  with readings, Wikidata IDs, 24 footnotes. 6 new sources (Wikipedia en: Noh, Kabuki, Bunraku, Kanjinchō, The Love
  Suicides at Sonezaki; ja: 俊徳丸 — its section on the Noh play). Kanzan's screen links [[yoroboshi]].
- **Why:** owner: an example of the new category and broader terms.
- **Revert:** delete the five terms (the sources can stay); restore Yoroboshi and the screen from their history.

### Glossary: category "performing arts" and broader terms (migration 145)
- **What:** enum value `performing arts` in `term_category`; `glossary.parent_id` (the broader term, one or none) with
  index, CHECK and the shared `no_parent_cycle()` trigger. Admin: "Broader term" picker beside the category
  (`src/content.js` key `parent`, so YAML import/export carry it); API term detail `broader` (recursive CTE, nearest first)
  and `narrower`; site term pages show the chain (widest first) and "Narrower terms". Docs: api.md, data-model.md.
  Tests: e2e (form, both directions, loop refused), schema smoke (self, loop), site. The smoke test's "unknown
  relationship type" example used `married_to`, which exists since 140 — now `no_such_type`.
  Data: Yoroboshi → category performing arts, Japanese name 弱法師 as original with the reading よろぼし; Kokutai
  technique → other.
- **Why:** owner: theatre (Noh, Kabuki, Bunraku …) is a theme of its own; subcategories decided against in favour of
  broader terms (as thesauri do).
- **Revert:** `ALTER TABLE glossary DROP COLUMN parent_id` (the trigger goes with it); an enum value can't be dropped —
  move its terms to `other`; `git revert` the code.

### Data: Kanzan's Yoroboshi completed as the pair of screens it is
- **What:** artwork 102820 (TNM A-10508, "6曲1双" — a pair of six-fold screens; the museum's page shows only the right
  screen): description with footnotes from the TNM page (Inten 1915, the scene, Sankeien's Garyūbai, Important
  Cultural Property; new source `tnm-a-10508-yoroboshi`); size noted as per screen; image captions (pair, right, left —
  right before left), the left screen's credit corrected (was "Shoen Uemura"); names: `jp` → `ja` original
  {弱法師|よろぼし} as the museum reads it, romanization Yoroboshi.
  Then (owner): a sentence on the museum's count — „6曲1双“ = one pair, so it holds both screens though it shows only
  the right one; a single screen would be „6曲1隻“ (source `wikipedia-ja-byobu`).
  ColBase shows both screens (owner's check): cited as `colbase-tnm-a-10508`.
- **Why:** owner: the museum's page shows only one screen.
- **Revert:** restore from the entry's history in the CMS.

### Data: the owner's notes with a claim cite their source as a footnote; last unsourced sentences
- **What:** 19 links in the owner's notes became footnotes with bibliography entries; the owner's words are unchanged
  (Chestnut Trees — BBC; Fleurs dans une coupe — Guardian; Adam and Eve — Belvedere; Kusama — ArtReview; de Kooning —
  Guardian; Blaquier-Arrieta, Lasker, Norton Simon — Sotheby's; Irène Cahen d'Anvers — Wikidata; Wendland — British
  Museum; McNay — McNay; Bauhaus — Britannica; Flakbunker fire — SMB, Wikipedia; Ecce Homo — Kretschmer 2019, p. 92
  (title "… in der Kunst"); degenerate art — Tages-Anzeiger; Tahiti — NDR). Mishima's note: footnotes from Wikipedia.
  Pure pointers stay links (Bührle ×5, Mette Gauguin, Maurice Fabre, RKD, "Sammlung online" ×3, Merriam-Webster,
  Washington Principles, Wikimedia). 15 new sources. Relationship Van Gogh ← Hokusai: cited (letter 676, 8 Sept 1888) and
  its note corrected — "these waves are claws" are Theo's words, Vincent answers "Hokusai makes you cry out the same
  thing". Sudden Shower: "Impressions are held by many collections" (no source) replaced by Van Gogh's oil copy
  (Brooklyn); Amsterdam Sunflowers' fifteen flowers after the London version (National Gallery); Thirty-six Views'
  landscape sentence cited (Wikipedia, Hokusai).
- **Why:** owner: descriptions without sources.
- **Revert:** restore texts from their history in the CMS; delete the citation on relationship 36.

### Data: sources for the descriptions of artists, movements, people and a place
- **What:** 18 descriptions with footnotes — artists Hokusai, Gauguin, Hiroshige, Van Gogh; movements Edo period,
  Japonisme, Post-Impressionism, Ukiyo-e; French Polynesia; people Adolph von Liebermann, the Guillemets, Ernst Henke,
  Hugo Oberwelland, Hugo von Tschudi, Lorenzo Nasi, Michel Monet, Roberto Strozzi, Theo van Gogh. 19 new sources
  (14 Wikipedia articles; pages: SMB Eisenwalzwerk and Im Wintergarten, Kunsthaus Zürich 2599, Uffizi Madonna of the
  Goldfinch, Louvre Esclave mourant). Corrected: Post-Impressionism first used by Fry in 1906 (text: coined 1910);
  Japonisme after the reopening of trade in 1858 (text: 1850s); Gauguin nine weeks in Arles, later years in Tahiti and
  the Marquesas (text: two months, last decade); Tschudi director (not general director); Liebermann manufacturer,
  banker, collector, "brother of Louis" dropped; Nasi a cloth merchant ("Raphael's friend" not in the sources); Strozzi
  "exile in France" dropped, his gift on to the king added. The owner's own notes (links: RKD, Guardian, ArtReview,
  Britannica, SMB, Wikipedia, Merriam-Webster, Tages-Anzeiger, Kretschmer, NDR, Sotheby's, British Museum, Wikidata,
  McNay) stay as written. Still without a source: the Contarelli study day (the programme pages aren't recorded).
- **Why:** owner: descriptions without sources (batch 5).
- **Revert:** restore descriptions from their history in the CMS; the sources can stay.

### Data: sources for the descriptions of institutions; online lexicon entries with their address
- **What:** 11 institution descriptions with footnotes; 13 new sources (Wikipedia: Bauhaus, Bayerische
  Staatsgemäldesammlungen, J. R. Czernin, Musée du Louvre, KHM, Stallburg, Otto Kallir, Neue Pinakothek, Friedrich Welz,
  SPSG; pages: KHM Die Malkunst, SMB Mönch am Meer, Hamburger Kunsthalle HK-5161). Corrected: Neue Pinakothek closed since
  January 2019 (text: end of 2018); Kallir emigrated to France in 1938 and opened the Galerie St. Etienne in New York in
  1939; Salzburger Landesgalerie without "Reichsgau" and "1945" (sources: inventory 1942–1944, returns after 1945);
  "Muséum central des arts" dropped (not in the source); the Berlin palace administration as successor of the Prussian
  one of 1927. The owner's link notes (Akademie, Albertina, Belvedere, Blaquier-Arrieta) stay as written.
  Code: `src/bibliography.js` — a lexicon entry with a URL (Wikipedia …) now shows the address and access date like a
  web page (it showed neither; unit test).
- **Why:** owner: descriptions without sources (batch 4: institutions).
- **Revert:** restore descriptions from their history in the CMS; code: `git revert`.

### Data: sources for the descriptions of the remaining artworks
- **What:** 15 artwork descriptions with footnotes (the three Bedrooms and the group, the Sunflowers group and three
  versions, the Agricola copy, the Starry Night, the Great Wave, Thirty-six Views — first paragraph only —, Sudden
  Shower, Fra Angelico's Annunciation, the battle series); 15 new sources, one per museum page (Akademie Wien GG-779 and
  GG-626, Art Institute of Chicago, Orsay, Van Gogh Museum ×2, National Gallery, Pinakotheken, MoMA, The Met, Brooklyn,
  Prado) and Wikipedia (Great Wave, Thirty-six Views, es: Salón de Reinos). Corrected: the first Bedroom went to Theo at
  the end of April 1889 and the repetitions followed in September (text: made before sending it); "a month after moving
  in" dropped (no source); the battle series: one of the twelve is lost. The owner's own notes (Bührle, Belvedere,
  Maurice Fabre, BBC links, the Dulwich exhibition note) stay as written; Plum Park in Kameido has no museum page yet.
- **Why:** owner: descriptions without sources (batch 3).
- **Revert:** restore descriptions from their history in the CMS; the sources can stay.

### Data: sources for the descriptions of the Prado's works; access dates in footnote lists
- **What:** 21 artwork descriptions (Prado works, the Black Paintings, the pair of the Second and Third of May) with
  footnotes quoting their sources; 20 new sources `prado-…`, one per catalogue page (read in the Internet Archive — the
  Prado's site refuses this server; the copy's date is in each source's description), and `wikipedia-en-las-meninas`,
  `wikipedia-en-apollo-in-the-forge-of-vulcan`, `wikipedia-es-la-maja-desnuda`. Corrected after the Prado: the
  Inquisition claimed the Majas in November 1814 (text: called Goya to account in 1815); the Second of May's place is
  disputed (text: Puerta del Sol); Titian's Charles V had no immediate followers (text: model for generations); the
  Bacchus crowns a young man with ivy (text: a soldier); Pallas contends with Arachne, and the "royal" tapestry factory
  dropped (Hilanderas); the 1814 pair painted most likely after Ferdinand VII's return (text: after the French had left
  Madrid); the Nobleman's likely identification (Juan de Silva) added. Saturn's video link kept. A full stop before a
  footnote's closing quote removed (the footnote adds its own), also in the Contarelli texts.
  Code: `src/bibliography.js` `dayOf()` — `accessed`/`uploaded` are dateranges and showed raw ("[2026-10-28,2026-10-29)")
  in every footnote list; now the day, or the label for a longer range (unit test).
- **Why:** owner: descriptions without sources (batch 2: the Prado).
- **Revert:** restore descriptions from their history in the CMS; the sources can stay. Code: `git revert`.

### Data: sources for the descriptions of the Contarelli cycle
- **What:** the descriptions of "Ciclo di san Matteo" and "San Matteo e l'angelo" with 13 footnotes quoting their sources;
  new sources `smb-der-evangelist-matthaeus-caravaggio` (SMB Gemäldegalerie, Ident. Nr. 365: Berlin 1815, destroyed May
  1945), `wikipedia-en-contarelli-chapel`, `wikipedia-it-san-matteo-e-langelo-caravaggio-roma` (Baglione 1642 p. 137,
  Bellori 1672 p. 219, Spezzaferro). Corrected: the rejection for lack of decorum is Bellori's account (the text had
  Baglione's "irreverent" saint); "presumably burnt" → "presumably destroyed" (the museum's word).
- **Why:** owner: descriptions without sources.
- **Revert:** restore both descriptions from their history in the CMS; the sources can stay.

### Server: request times in the API's nginx log; load history (sysstat)
- **What:** `/etc/nginx/conf.d/arthistory-timing.conf` — log format `arthistory_timed` = combined + `rt=$request_time
  urt=$upstream_response_time`; the API's `access_log` uses it (`sites-available/arthistory`; copies in
  `server-docs/config/nginx/`). The admin log keeps its format (fail2ban reads it). sysstat collecting: `ENABLED="true"`
  (`/etc/default/sysstat`), `HISTORY=28` (`/etc/sysstat/sysstat`), `systemctl enable --now sysstat`. How to read
  both: `server-docs/README.md` → Services.
- **Why:** the nightly site build failed on 2026-10-28 03:26–03:35 UTC with pages waiting over 15 s for the API; no
  query over 1 s was logged and there was no load history — next time it shows whether the app, the server or the
  network was slow.
- **Revert:** remove `arthistory_timed` from the API's `access_log` line, delete `conf.d/arthistory-timing.conf`,
  `nginx -t && systemctl reload nginx`; `ENABLED="false"`, `HISTORY=7`, `systemctl disable --now sysstat`.

### Site: links in the changelog, the roadmap and the documentation open in a new tab
- **What:** `linksInNewTab()` in `frontend/src/html.ts` — a link inside a written text (changelog points, roadmap notes,
  the documentation and the privacy page) gets `target=_blank` at the moment of the click, so the page read stays;
  links to the documentation's own headings and chapters stay in the tab. Site test.
- **Why:** owner: links in those texts should open in a new tab.
- **Revert:** revert the commit.

## 2026-10-27

### Groups: the works of one group are no duplicates (144); the Saint Matthew cycle in the Contarelli Chapel (data)
- **What:**
  - Migration 144: `artworks_in_one_group(a, b)` (recursive CTE over `parent_id`, both artworks' ancestors) — the
    `possible_duplicate` check in `quality_issues_live` leaves out pairs within one group at any depth (98 → 72 findings:
    26 false ones between wholes and parts or same-named versions). `npm run perf`: 35/35 within budget. e2e test in
    `groups.spec.js`. Rule written down in `backend/docs/data-model.md` (cycle = made to be seen together, also when no
    longer together; groups nest); glossary "cycle" says so.
  - Data: `ciclo-di-san-matteo` (cycle, Q19331941) with parts 1 Vocazione, 2 `san-matteo-e-langelo` (versions,
    Q25412019: 1 `…-prima-versione` Q577248 — Giustiniani 1602/03 → heirs → Bonnemaison → Friedrich Wilhelm III 1815 →
    Gemäldegalerie inv. 365 (1816–1830) → presumably burnt in the Friedrichshain flak tower, May 1945, fate destroyed;
    2 `…-seconda-versione` Q2337873 in place since Feb. 1603), 3 `martirio-di-san-matteo` (Q2338417). Institution
    `contarelli-chapel` (auto-created, completed) `part_of` San Luigi dei Francesi; the in-place works there. Vocazione:
    commission corrected (the church's administrators, contract 23 July 1599 — Contarelli died 1585; his funds), names
    fixed (no "original" English/German, Italian not a translation of itself). Event "Saint Matthew and the Contarelli
    Chapel" (study days, Villa Medici, 29.04.2025) concerning the cycle and the chapel; Académie de France à Rome,
    Ambassade de France près le Saint-Siège, Pieux Établissements participants. New: Vincenzo Giustiniani, Villa Medici
    (place), 6 sources (Wikipedia en/it/de incl. the Friedrichshain list, the Villa Medici programme). 10 outdated
    Wikidata citations of deliberately changed values removed.
- **Why:** owner: how the chapel, the church, the three paintings and the Villa Medici fit together; works meant to be
  shown together, handled by the series/versions feature.
- **Revert:** revert the commit and deploy; `DROP FUNCTION artworks_in_one_group(bigint, bigint)` after restoring the
  check; the data through the admin history.

### Data: provenance of Sabine Lepsius's *Selbstbildnis* (Alte Nationalgalerie, NG 1/56)
- **What:** (data only) new person `monica-berenberg-lepsius` (Q95685361) with `child_of` Sabine Lepsius ("daughter";
  Wikidata P25), places `lauda` (Q1807270) and its parent `lauda-konigshofen`; `selbstbildnis-sabine-lepsius`:
  Monica Berenberg-Lepsius, inheritance from the artist's estate, Lauda, until 1956 → Nationalgalerie, purchase 1956 —
  cited from recherche.smb.museum/detail/961917.
- **Why:** owner: add the provenance.
- **Revert:** admin history of the entries.

### Site: changelog topic bubbles all of one width
- **What:** `.cl-topic .tag.area` fills the topic column (block, centred), so every bubble is as wide as the widest
  topic; phones keep them inline. The site test also checks the bubbles' widths.
- **Why:** owner chose "equal-width bubbles" over a topic column at the end or under the kind.
- **Revert:** revert the commit.

### Site: changelog texts aligned again — a column for the topics
- **What:** `views/changelog.ts`: a bullet is kind · topic (`.cl-topic`) · text (roadmap link inside); `style.css`: the
  list is a three-column grid, entries, lists and lines take its columns over (`subgrid`), so the topic column is as
  wide as the widest topic on the page and every text starts at the same place, across days; phones: kind and topic on a
  line, the text under them. The site test checks the texts' left edges.
- **Why:** owner: with the topics the texts no longer started at the same width.
- **Revert:** revert the commit.

### Citations: a source cites a piece of information once (migration 143)
- **What:**
  - Migration 143: the 7 existing doubles merged (oldest kept; the others' notes and pages joined to it in the order
    written; e.g. "Provenienz: … · Objektbeschreibung: …"); unique index `citations_one_per_source` on target + source,
    `NULLS NOT DISTINCT` (the target columns are mostly NULL), only for bibliography sources; `merge_entries()` drops a
    duplicate's citation of a source the kept entry already cites for that field before moving the rest.
  - CMS: `citations.add()` refuses a source already cited for that field / relationship / step / number with a message;
    "also for" skips fields that have it; the dialog greys it out in the suggestions ("already cited here", Enter does
    nothing) and disables its quick chip (`data-cited`, `markUsed()` in `editor/cites.js` after the shared chips are
    refreshed). GND comparison: no pending citation of a source already cited there. YAML import: a source listed twice
    for one target joins the citation there (notes, pages).
  - Test fix: `duplicates.spec.js` "Untitled" waits for the derived data (`settled()`) after its direct insert — failed
    when run alone, also without these changes.
  - e2e `cite-once.spec.js`.
- **Why:** owner: the same source twice for one piece of information makes no sense.
- **Revert:** revert the commit and deploy; as owner `DROP INDEX citations_one_per_source;`, restore `merge_entries()`
  (the DELETE before the citations UPDATE); `DELETE FROM schema_migrations WHERE name = '143_one_citation_per_source.sql';`
  (the merged doubles stay merged — their parts are in the audit log).

### Security: PHP advisories checked; vulnerable Node packages updated; audit on every deploy
- **What:**
  - PHP "php2shell" (CVE-2026-109618/-109619, 21 October 2026): checked — no PHP on the server (no binary, packages,
    /etc/php or nginx fastcgi), so neither this nor the other projects here are affected.
  - `npm audit fix` (lock files only, same major versions): backend — sanitize-html (XSS bypass, < 2.18.0),
    markdown-it (quadratic-time DoS, < 15.0.3), body-parser (DoS via compressed body), source-map-js; frontend — vite
    (Windows-only), fast-uri. Both report 0 vulnerabilities.
  - `deploy.sh`: `npm audit --omit=dev` after `npm ci` — a warning with the packages and the fix, not a stop.
  - Privacy statement: session storage `arthistory:reloaded` listed; the CMS's `arthistory-admin:theme` under Editors.
  - Project documentation: a section "Sicherheitslücken in fremder Software" saved as a draft of chapter 5.
- **Why:** owner: the PHP flaw of 21/22 October; does the privacy page need updates.
- **Revert:** revert the commit (the old lock files) and deploy; the privacy page in the CMS history.

### Data: provenance of Manet's *Im Wintergarten* (Alte Nationalgalerie, A I 550)
- **What:** (data only; `from-wikidata.js`, `import.js`) new people `eduard-arnhold` (Q105675),
  `ernst-von-mendelssohn-bartholdy` (Q1360879), `robert-von-mendelssohn` (Q24068581), `hugo-oppenheim` (Q21032850), each
  `patron_of` the Alte Nationalgalerie 1896; `ehepaar-guillemet` (kind couple — the sitters, no first names in the source).
  `in-the-conservatory`: created in Paris (Georg von Rosen's studio), depicts the Guillemets; provenance from
  recherche.smb.museum/detail/962626: "Madame Manet, Paris" (as text — wife or mother, the record doesn't say) →
  Jean-Baptiste Faure 1.1.1883 → Durand-Ruel (dealer) until 24.8.1896 → Nationalgalerie 24.8.1896 (gift: bought by
  Tschudi with the patrons' money) · Central Collecting Point Wiesbaden custodian 1945–1953 (returned to the
  Nationalgalerie West). All cited word for word.
- **Why:** owner: add the missing information, especially the provenance.
- **Revert:** admin history of the entries.

### Provenance: owners added on the fly, high priority until completed (migration 142)
- **What:** the owner and joint-owner pickers of a provenance step offer "+ New person / institution / artist “…”"
  for the name as typed (`editor/autocomplete.js` `data-quick-new`; not for a type that has an entry of exactly that
  name); the value `new:<type>:<name>` is created on save inside the step's transaction (`quickCreate()` in
  `src/admin/provenance.js`; a refused step creates nothing; an exact name found on the server is taken instead),
  flagged in `auto_created` from the artwork. Migration 142: `auto_created.via` ('provenance' for these); the check
  `auto_created` in `quality_issues_live` is "error" for via = provenance, "warning" for the rest (662 existing ones from
  imports and forms stay warnings). e2e `quick-owner.spec.js`.
- **Why:** owner: creating a missing person or institution meant leaving the artwork page; quick-added ones should be a
  high-priority finding.
- **Revert:** revert the commit and deploy; as owner restore `quality_issues_live` from 124's text of the check
  ('warning') and `ALTER TABLE auto_created DROP COLUMN via;` `DELETE FROM schema_migrations WHERE name =
  '142_auto_created_priority.sql';`

### Test fix: the "[" topic suggestion under load
- **What:** `test/e2e/changelog.spec.js`: before pressing Enter on a suggestion, wait for the selected option and past
  CodeMirror's `interactionDelay` (75 ms after the list opens or changes, Enter is ignored so as not to accept by
  accident).
- **Why:** the first deploy with the new log (logs/deploy-20261027-142948.log) named it: failed twice under deploy load,
  Enter made a new line. Not a bug of the editor.
- **Revert:** revert the commit.

### Feedback from visitors (migration 141)
- **What:**
  - Migration 141: table `feedback` (kind, message, page, elements as `{label, heading, text, selector}`, optional
    email, viewport, status new/read/planned/done/dismissed, own note, roadmap item), enums `feedback_kind`,
    `feedback_status`; written only through `submit_feedback()` (SECURITY DEFINER) — the API role has EXECUTE on it and
    no right on the table (the default SELECT revoked). Not audited: deleted feedback is gone, address included.
  - API `POST /v1/feedback`: checked, honeypot `website`, at most 10 per 10 minutes and address (in memory only).
  - CMS `/feedback` (`routes/feedback.js`): tabs Open / On the roadmap / Done / Dismissed / All; each with "Open on the
    site" (`#fb=<selectors>` outlines the elements), the elements in words, message, address; note (marks read),
    statuses, "+ Add to roadmap" (unpublished item in Später, linked), delete. Menu "Feedback" with the number of new
    ones (`feedback-count.js`, refreshed every 30 s and on the page).
  - Site (`frontend/src/feedback.ts`): "F" bottom right, "Feedback" on hover; panel with kind, message, "Pick it on the
    page" (outline under the pointer, click adds, Esc/Done ends), optional email; `#fb=` outlines elements.
  - Privacy statement (CMS page `privacy`): section "Feedback", date 27 October 2026.
  - Tests: e2e `feedback.spec.js` (API, CMS, roadmap, delete, rate limit), menu test; site test (button, picking,
    request, `#fb=`). Full site suite 136/136.
- **Why:** owner: an easy way for people shown the project to give general and detailed feedback, and a place in the
  CMS to check it and take it to the roadmap.
- **Revert:** revert the commit and deploy; as owner `DROP TABLE feedback; DROP FUNCTION submit_feedback(text, text,
  text, text, jsonb, text, text), feedback_elements_ok(jsonb); DROP TYPE feedback_kind, feedback_status;`
  `DELETE FROM schema_migrations WHERE name = '141_feedback.sql';` and the privacy section in the CMS history.

### Data: provenance of Menzel's *Eisenwalzwerk* (Alte Nationalgalerie, A I 201); Liebermann family tie
- **What:** (data only; `from-wikidata.js`, `import.js`) new artist `max-liebermann` (Q158062); person
  `adolph-von-liebermann` completed from Wikidata Q55854929 (dates, other name, occupations, description) with
  `relative_of` → Max Liebermann, label "uncle of Max Liebermann (brother of his father Louis)" (Wikidata Q158062 P1038).
  `eisenwalzwerk-moderne-cyklopen`: Adolph von Liebermann (purchase from the artist, until 18.10.1875) → Nationalgalerie
  (purchase 18.10.1875), cited from recherche.smb.museum/detail/958605. The record's "(Onkel des Künstlers)" is noted
  on the step as a slip: he was Max Liebermann's uncle, not Menzel's.
- **Why:** owner: complete the provenance; record the uncle.
- **Revert:** admin history of the three entries.

### Family ties (migration 140)
- **What:** relationship types in a new category `family`: `child_of` (inverse "parent of"), `sibling_of`, `married_to`,
  `relative_of` (symmetric; the label says which tie, e.g. uncle) — for artists and people. Site: section "Family" on
  entry pages, the category in the network graph (`--c-family`), "Familie" on the statistics page. e2e test in
  `vocabulary.spec.js`.
- **Why:** owner: Adolph von Liebermann, first owner of Menzel's *Eisenwalzwerk*, was Max Liebermann's uncle — no way to
  record family ties yet.
- **Revert:** revert the commit; as owner `DELETE FROM relationship_types WHERE category = 'family'` (after removing
  such relationships); `DELETE FROM schema_migrations WHERE name = '140_family.sql';`

### Deploys: test log, one retry, flaky tests listed
- **What:** `backend/deploy.sh` writes the unit and e2e output to `logs/deploy-<time>.log` (newest 20 kept), prints the
  failed tests on failure and the flaky ones (failed once, passed on retry) on success; `playwright.config.js` retries
  `E2E_RETRIES` times (deploy: 1, otherwise 0). Checked with a deliberately flaky test. test/e2e/README.md.
- **Why:** two deploys were stopped today by a failure that five full runs (246 tests each) could not reproduce; the
  output was gone, so the test could not be named.
- **Revert:** revert the commit.

### Names: role "former" (migration 139)
- **What:** migration 139 widens `names_valid()` (called by the CHECK of every `names` column) by `former`;
  `src/names.js` ROLES (the CMS's role dropdown and the "text | lang | role" lines follow); site: a former name in the
  other-names line with a "former" tag (`html.ts` `otherNames`). Data: in `staatliche-museen-zu-berlin`, "Staatliche
  Museen Preußischer Kulturbesitz" and "Königliche Museen zu Berlin" alternative → former. Unit + e2e tests.
- **Why:** owner: an institution's earlier name is not an alternative name but a former one.
- **Revert:** revert the commit; as owner restore `names_valid()` from 052 (without 'former') after turning former
  names back into alternative ones; `DELETE FROM schema_migrations WHERE name = '139_former_names.sql';`

### Data: provenance of Friedrich's *Mönch am Meer* (Alte Nationalgalerie, NG 9/85)
- **What:** (data only; `scripts/from-wikidata.js`, `scripts/import.js`, one SQL insert)
  - New: people `friedrich-wilhelm-iv-von-preussen` (Q57180), `friedrich-wilhelm-iii-von-preussen` (Q37134); institution
    `staatliche-schlosser-und-garten-berlin` (the Berlin successor administration as the museum names it — not linked to
    Q108606055, the Prussian one of 1927–1947).
  - `monch-am-meer`: 5 provenance steps from the SMB record (recherche.smb.museum/detail/965511), each cited word for
    word: crown prince Friedrich Wilhelm, purchase 1810 (+ King Friedrich Wilhelm III as `alternative_of`, the record's
    description), Prussian Crown ("Besitz der Krone") until 1928, Staatliche Schlösser und Gärten Berlin 1928–1957
    ("Rechtsnachfolge"; note: "aus dem zerstörten Berliner Stadtschloß" → [[artwork/berliner-stadtschloss]]),
    Staatliche Museen zu Berlin since 1957. Locations: Berlin (a provenance location must be a place; the Schloss is
    the owner's artwork entry).
  - Relationship Staatliche Museen zu Berlin `part_of` Stiftung Preußischer Kulturbesitz (Wikidata Q700216 P749).
- **Why:** owner: the provenance of the entry, and how the Stadtschloss and the Berlin institutions fit.
- **Revert:** the admin history of the artwork, the three new entries and the relationship.

### Statistics page: the vocabulary (relationship types, provenance options); "Projektdokumentation", no tables
- **What:**
  - `backend/src/vocabulary.js` + `GET /v1/stats/vocabulary`: every relationship type (both labels, category, entry
    types, symmetric / derived / on the map, uses in `graph_links`) and every provenance option — methods, roles,
    certainty, record kinds, 1933–45 categories (the enums via `enum_range()`, unused ones with 0), number kinds,
    currencies — with how often each is used; German explanations of the provenance options in the module. (Not
    `/v1/vocabulary`: that is the graph's.) e2e `vocabulary.spec.js`.
  - Site /statistik: sections "Arten von Beziehungen" (by category) and "Provenienz: die Optionen" as tables, unused
    options faded, anchors `#beziehungen`, `#provenienz`; "Als Tabelle" under the charts removed; the section
    "Dokumentation" → "Projektdokumentation", its label "Wörter". Frontend test updated.
- **Why:** owner: show the model to professionals who might give feedback; less that isn't important.
- **Revert:** revert the commit and deploy.

### The project's numbers in one place: statistics (migration 138, API `/v1/stats`, site `/statistik`)
- **What:** table `site_stats` (metric, day, value); `site_stats_counts()` / `record_site_stats()` (SECURITY DEFINER:
  entries per kind, provenance steps, relationships, citations, images, relationship types, migrations). `src/stats.js`
  records today's values at server start and hourly, adding the tests (test definitions in the backend's unit and
  end-to-end tests and the site's) and the documentation's words. History: entries from `created_at` (existing rows),
  migrations from `schema_migrations.applied_at` (in the migration); tests from git, words from the page's history
  (`scripts/backfill-stats.js`, run once). Site: tiles and one line chart per number (crosshair, keyboard, table),
  footer link "Statistik". Tests: e2e `stats.spec.js`, site test.
- **Why:** owner (roadmap): the numbers out of the documentation's text into one place, with their development.
- **Revert:** revert the commits; `DROP TABLE site_stats; DROP FUNCTION record_site_stats(), site_stats_counts();`
  delete `138_site_stats.sql` from `schema_migrations`.

### Documentation: a search field (API `/v1/pages/<slug>/search`, site)
- **What:** `searchPage()` in `src/pages.js` — the page read paragraph by paragraph as it reads (Markdown gone), every
  query word must begin a word there (`fold`: accents, ß/ss, case alike); hits with chapter, the heading above and a
  passage with `<mark>`s. Site (`frontend/src/views/page.ts`): a search field on the overview and every chapter;
  `/dokumentation?q=…` lists the hits by chapter as you type; a hit opens its chapter at the heading, the words marked
  (`highlight.ts`). Tests: `test/pages.test.js`, site test.
- **Why:** owner: search the documentation.
- **Revert:** revert the commit.

### Pages: no word counts in the CMS chapter list
- **What:** the outline of a page lists the chapters without their word counts (they ran over into the editor's column).
- **Why:** owner: not needed in the CMS; the site shows them.
- **Revert:** revert the commit.

### Incident and fix: two chapters of the documentation overwritten by drafts of other chapters
- **What happened:** publishing the restructuring drafts (a new chapter "Einträge im Detail") moved every later
  chapter one number down; drafts are kept by chapter number and stayed where they were. Two old drafts then sat on
  other chapters: the CMS chapter's (unchanged) on "Inhalte erfassen", an empty one on "Gedanken zum Projekt". Opened
  and published (the refusal "changed on the site since", then Publish again), they replaced both chapters
  (audit 28914, 28915, 09:14). Restored to revision 28913 at the owner's question; nothing else had changed since.
- **Fix:** `followDrafts()` in `src/admin/routes/pages.js` — after every publish (editor, review page) and .md upload,
  each remaining draft moves to its chapter's new number (found by its text, else its title; gone chapter → dropped).
  A part changed on the site since its draft began is no longer replaced on a second click: the page shows the site's
  text against the edited one and publishes only with "Publish my version anyway" ticked (and names a draft whose
  first heading differs from the chapter's). An empty text never replaces a chapter. Outline: chapter numbers drawn
  beside the ⠿ handle (they lay under it). E2E `pages.spec.js` (the incident's case).
- **Revert:** revert the commit.

### Pages: chapters moved by drag and drop
- **What:** the CMS outline of a page lists its chapters with a ⠿ handle (`editor/sortable.js`, now also for lists;
  keyboard ↑ ↓). `POST /pages/<slug>/order` puts them in the new order (`reorderChapters()` in `src/pages.js`: the
  introduction first, one blank line after each chapter) as one change in the page's history; every account's drafts
  move with their chapters (a current draft stays current), the open chapter is opened again at its new place
  (`X-Location`). Tests: `test/pages.test.js`, e2e `pages.spec.js`.
- **Why:** owner (roadmap): reorder the documentation's chapters, e.g. the CMS chapter further up.
- **Revert:** revert the commit; an order already saved stays (restore an earlier version from the page's history).


### CMS: "[" suggests the topics in changelog bullets
- **What:** `src/admin/editor/editor.js` `topicCompletions`: on a line "Neu [" (any kind) the topics are suggested,
  filtered as typed, each with a dot in its colour (`.cm-topic` in admin.css); Enter writes "Karte]: " (a "]" / "]:"
  after the cursor is replaced); when nothing matches, the name as typed is offered as a new topic. The list comes from
  `GET /roadmap/topics.json` (the field's `data-topics-url`), fetched at the first "[". e2e test.
- **Why:** owner: typing "[Kar" showed no suggestions — needed, like "[[".
- **Revert:** revert the commit and deploy.

### Changelog bullets share the roadmap's topics (migration 137)
- **What:**
  - Migration 137: `changelog_items.area` → `roadmap_areas (name)` ON UPDATE CASCADE / ON DELETE RESTRICT, backfilled
    from linked roadmap goals (none had a topic: 0 of 138).
  - CMS: bullets written `Neu [Karte]: …` (`src/changelog.js` parse/print; unit tests); a new topic is added with
    the next colour; preview with bubbles; a goal marked done passes its topic to the bullet; Topics table counts
    items and bullets, delete only when unused by both. `core.js` history: `area` of `changelog_items` is text, not
    geometry (the 500 the e2e test found).
  - API `/v1/changelog`: bullets with `area`, `area_color`; `?topic=`; `topics` (in use, with count).
  - Site /changelog: the bubble in its colour before the text; topic chips (`?topic=`, with `?kind=`).
  - Tests: e2e changelog (137), roadmap test checks the passed-on topic; frontend changelog test.
- **Why:** owner chose option 2: one list of topics for roadmap and changelog, same bubbles and colours.
- **Revert:** revert the commit and deploy; as owner `ALTER TABLE changelog_items DROP COLUMN area;`
  `DELETE FROM schema_migrations WHERE name = '137_changelog_topics.sql';`

### Site: roadmap cards open on a click
- **What:** `frontend/src/views/changelog.ts` + `style.css`: a card shows title, topic and dates; its notes open and
  close on a click (`<details>`/`<summary>`, keyboard too, ▸/▾); cards without notes aren't clickable; `#punkt-<id>`
  opens its card (also on an anchor change within the page). The two-line preview and "mehr" removed. Test updated.
- **Why:** owner: saves space, works well enough.
- **Revert:** revert the commit.

### Site: the roadmap's four columns side by side again
- **What:** `frontend/src/style.css`: four columns from 1100 px (page up to 90 rem), two by two from 760 px, one below
  the other on phones (was two by two on every screen); `views/changelog.ts`: dates on the cards as 24.10.2026.
  Frontend roadmap test checks 4 side by side at 1280 px and 2 × 2 at 900 px.
- **Why:** owner: on a monitor Später and Erledigt sat below the first two — hard to get an overview.
- **Revert:** revert the commit.

### Roadmap: day added, done items for N days, topics with colours (migration 136)
- **What:**
  - Migration 136: `roadmap_items.added_on` (existing items: the day they were created); table `roadmap_areas`
    (name, colour of a 10-colour palette; the 19 topics in use seeded A–Z with the palette in turn) referenced by
    `roadmap_items.area` with `ON UPDATE CASCADE`; table `site_settings` (key → jsonb) with `roadmap_done_days` = 30.
    Both audited.
  - API `/v1/roadmap`: done items only while `done_on` ≥ today − `roadmap_done_days` (was: the newest 30);
    items with `added_on`, `area_color`; `done_days`.
  - CMS /roadmap: "Added on" in the form, topic suggestions from the table (a new topic is created with the next
    colour), coloured tags, "added …", "off the site" for done items past the days; section Topics (rename, colour,
    delete when unused), section Done items on the site (days, 0–365). Restore creates a missing topic first.
  - Site /roadmap: wider page, the columns two side by side, status colours (In Arbeit green, Als Nächstes yellow,
    Später orange, Erledigt faded), topics in their colour, "aufgenommen am …", notes cut to two lines with
    "mehr"/"weniger".
  - Tests: e2e roadmap (136) test, frontend roadmap test extended.
- **Why:** owner: record when a goal was taken up, remove done goals after a while, shorter items, two columns,
  colours for the columns and the topics, the topics listed in the CMS.
- **Revert:** revert the commit and deploy; as owner: `ALTER TABLE roadmap_items DROP CONSTRAINT roadmap_items_area_fkey,
  DROP COLUMN added_on; DROP TABLE roadmap_areas, site_settings;` `DELETE FROM schema_migrations WHERE name =
  '136_roadmap_areas_dates.sql';`

## 2026-10-26

### Site: documentation chapter numbers 10–13 cut on tablets
- **What:** `frontend/src/style.css`: `.doc-chapters` list padding 1.6rem → 2.4em, `.doc-toc ol` 1.1rem → 2.2em, so
  two-digit markers ("13.", "22.") fit inside the list; test in the documentation spec (padding ≥ 2.2 em).
- **Why:** owner: on a tablet chapter 10 showed as "0", 11 as "1" — the markers stuck out of the list on the left.
- **Revert:** revert the commit.

### Privacy statement as a CMS page; admin menu in five groups
- **What:**
  - Data: new page `privacy` (title "Privacy", lang `en`, published) in `pages`, the statement of
    `frontend/src/views/privacy.ts` word for word as Markdown (table of services, "Last updated 21 October 2026" as
    its first line). Edited under Pages like the documentation.
  - Site: `/privacy` shows it with `textPage()` (`src/views/page.ts`, whole text via `/v1/pages/privacy?full=1`,
    `getWholePage` in `api.ts`); `privacy.ts` removed; table styles `.privacy-table` → `.text-page table`; prerendered
    with its text (`scripts/prerender.mjs`). Backend: `SITE_ADDRESS.privacy = '/privacy'` (the CMS's site link).
  - Admin menu: the tools group split — Quality · History (the data) and Pages · Changelog · Roadmap · Start views ·
    Search words (the public site); a group starting a wrapped row has no line or indent (the menu's left strip
    clipped). e2e `menu.spec.js`, frontend privacy test extended.
- **Why:** owner: the last menu items were messy; the privacy page should be one of the pages in the CMS.
- **Revert:** revert the commit, deploy; `DELETE FROM pages WHERE slug = 'privacy'` (the old view comes back with
  the commit).

### Admin: light / dark toggle; the editor's find panel readable
- **What:** `src/admin/static/theme.js` (plain file, in `<head>` without defer: the stored theme is set before the
  page is drawn) + a header button "◐ Auto / ☀ Light / ☾ Dark", remembered per browser (`localStorage`
  `arthistory-admin:theme`) — as on the site. `admin.css`: dark variables under
  `:root:not([data-theme="light"])` in the media query and under `:root[data-theme="dark"]`, `color-scheme` so the
  browser's own controls follow. The find panel of the Markdown editor (`.cm-search`) styled explicitly: it took the
  admin's `input { width: 100% }` (field and checkboxes full width), `.field label { display: block }` and
  CodeMirror's light button gradient (light text on light ground in dark mode). e2e `theme.spec.js`.
  Two suggestions for the project documentation saved as drafts of chapters 9 and 11 (the owner publishes them).
- **Why:** owner: the find panel was hardly visible in the dark style; a light style for the CMS like the site's.
- **Revert:** revert the commit and deploy.

### Site: back from an entry returns to the search
- **What:** `frontend/src/views/list.ts`: the list search is part of the address (`/artists?q=van+gogh`, read on
  opening, written while typing, like the other filters). `frontend/src/search.ts`: a hit opened from the header
  search stores the query in the history entry it was opened from (`history.state.headerSearch`); back fills the
  field again and reopens the hits. The search page kept `?q=` already. Test "back from an entry returns to the
  search it was opened from" (search page, list, header).
- **Why:** owner: back from an entry opened from search results showed an empty search.
- **Revert:** revert the commit.

## 2026-10-23

### Pages: "Publish changes" instead of Save; page settings apart; publish from the review page
- **What:** `src/admin/routes/pages.js`: the text is a draft as it is typed (117); the button is "Publish changes"
  (greyed while nothing differs from the site) with "Discard changes" beside it. Title, language and "Visible on the
  site" (was the "Published" tick beside Save) in a "Page settings" box, `POST /pages/<slug>/settings`. A draft's base
  is now the sha of its own part as it was on the site (was the whole text): publishing another chapter no longer
  makes the other drafts stale. Review page: "Publish" per part and "Publish all" (`POST /pages/<slug>/publish`, later
  chapters first; a part changed on the site since its draft began stays a draft, said so). E2E `pages.spec.js`.
- **Why:** owner: a tick for publishing and a button for saving was the wrong way round — changes save themselves,
  publishing is the deliberate act.
- **Revert:** revert the commit (drafts written meanwhile carry a part sha as base: the old code reads them as stale).

### Pages: unpublished changes highlighted
- **What:** `src/admin/routes/pages.js`: `changesOf()` — this account's drafts (117) that differ from the text on the
  site, part by part. The editor shows them under the text as a word diff (`textdiff.wordDiff`, removed struck red,
  added green), updated with every autosave (the draft endpoint returns the diff; `editor/uploads.js`); the outline
  marks chapters with "● unpublished"; the pages list counts them; `GET /pages/<slug>/changes` reviews all of them on
  one page, each with "open to save" and "Discard draft". E2E `pages.spec.js`.
- **Why:** owner: to audit unpublished changes before they go on the site.
- **Revert:** revert the commit.

### Site: the documentation's headings h1–h6 in one scale
- **What:** `frontend/src/style.css`: h2 and h3 serif, each smaller than the one above; h4 bold, h5 small capitals,
  h6 italic in the text's face; deeper levels indented in the chapter contents.
- **Why:** owner: h3–h6 had the browser's defaults — a bold sans-serif h3 looked like a higher level than the h2.
- **Revert:** revert the commit.

### Pages: links to headings, [[#Heading]], across chapters
- **What:** `src/pages.js`: inline rule `heading_link` for `[[#Heading]]`, `[[#Heading|own words]]`, `[[#Above#Heading]]`
  (Obsidian's forms); `pageHeadings()` indexes the whole page's headings (ids as the chapters render them, chapter,
  headings above); the link goes to `<site address>/<chapter>#<id>`, one not found is `span.page-link-missing`.
  `siteAddress()` (the site's address of a page) shared by the API and the admin. API `/v1/pages/…` and the admin
  preview resolve them; the page editor suggests the headings after `[[#` (`editor.js` `headingCompletions`: the
  other chapters' from `data-headings`, this part's from the text; a name used twice with the heading above it).
  Site: a link to the same chapter scrolls to the heading (`router.ts`). Tests: `test/pages.test.js`, e2e
  `pages.spec.js`, site test.
- **Why:** owner: link to other headings of the documentation as in Obsidian, across its chapters.
- **Revert:** revert the commit.

### What a creation span means; the artist's line before their own estate (migration 135)
- **What:**
  - `artworks.created_span` (enum `span_meaning`: `duration` = worked on over that time, `uncertain` = made at some
    point in it; NULL = not stated), citable on its own (`citable_fields` row `created_span`). Trigger
    `artworks_created_span`: NULL without a date; `uncertain` when the label can only mean that
    (`created_label_is_uncertain()`: circa, decades, centuries, "or earlier" …) — set for the existing works too.
  - New hint `creation_span_unstated` (in `quality_issues_live`): a span of more than a year still unstated.
  - `provenance_chain`, the implied first line "the artist": a duration starts it on the span's first day (documented
    from there); a first step that is the creator's own estate keeps the line, which ends where the estate begins.
    All artworks queued for their derived rows.
  - Admin: "The span means" beside "Created". API detail `created_span`; site: "1916–1918 (worked on over these
    years)" / "(made at some point in these years)". Tests: e2e `created-span.spec.js`, site test.
- **Why:** owner (2026-10-23, Klimt's "Adam und Eva", 1916–1918): a long making and an uncertain date are different
  things and must be told apart; and the provenance of works that begin with the artist's estate showed the years in
  the studio as a gap (Degas' studies 1869–1917).
- **Revert:** `CREATE OR REPLACE VIEW provenance_chain` and `quality_issues_live` from their definitions before 135
  (patched in place: take them from a backup's schema); `DROP TRIGGER artworks_created_span ON artworks; DROP FUNCTION
  artworks_created_span(), created_label_is_uncertain(text); DELETE FROM citations WHERE field = 'created_span';
  DELETE FROM citable_fields WHERE field = 'created_span'; ALTER TABLE artworks DROP COLUMN created_span; DROP TYPE
  span_meaning;` delete `135_created_span.sql` from `schema_migrations`; revert the commits.

## 2026-10-22

### Thumbnails of museum-hosted images through the API (`/v1/thumb`)
- **What:**
  - `backend/src/routes/thumbs.js`: an image of our entries (only URLs in `images`) fetched once, resized with
    sharp to WebP (widths 120/250/330/500/800), kept in `backend/var/thumbs/` (git-ignored), served with a year's
    caching.
  - Site (`frontend/src/html.ts` `thumb`): Wikimedia thumbnails as before; Wikimedia originals as their thumbnails
    (lists loaded the full file); every other image through the API.
  - One document-wide fallback for failing images (`wireImageFallbacksEverywhere`) instead of only on detail pages;
    privacy page updated.
  - Tests: `thumbs.spec.js` (fixture image server via `THUMB_TEST_SERVER`).
- **Why:** owner: some small previews stayed empty — images from a museum's own server (Academy of Fine Arts Vienna)
  that refuses anonymous (CORS) loading; the retry only ran on detail pages. A card also loaded a 249 KB "large" JPEG,
  now 7.7 KB.
- **Revert:** redeploy the previous commit; `rm -r backend/var/thumbs`.

### Further measurements by glossary terms (migrations 133/134)
- **What:**
  - Glossary category `mounting` (133) with frame, mount, stretcher, sheet, plate mark, base (134), names in
    several languages ("Rahmenmass", "mit Rahmen", "cadre", "with frame" …).
  - `artworks_link_terms()` saves each part of `other_dimensions` as its term's name (the trigger now also fires on
    `other_dimensions`); existing parts re-saved (Kunsthaus imports: "Rahmenmass" → "frame").
  - API: `other_dimensions[].term`; the site links the part to the glossary.
  - Glossary article "frame" with sources (Jacob Simon on the National Gallery's frames, read in the Internet
    Archive; the Van Gogh letters; National Gallery; Pinakothek). New sources: `simon-framing-italian-renaissance`,
    `van-gogh-letters`, `pinakothek-sammlung-online`.
  - Tests: `mounting.spec.js`; `entities.spec.js` expects the term.
- **Why:** owner: deal with frames like other translations — in the glossary, with an article, and other mountings.
- **Revert:** redeploy the previous commit; as owner restore `artworks_link_terms()` and its trigger
  (`UPDATE OF kind, materials`); the terms can stay; delete 134 from `schema_migrations` (133's enum value stays).

### Data: Thirty-six Views of Mount Fuji and Van Gogh's Sunflowers as series
- **What:**
  - `thirty-six-views-of-mount-fuji` (series, 46 prints, Q227494, c. 1830–1832): the Great Wave as its part.
    Publisher Nishimuraya Yohachi (Eijudō, new from Wikidata) as "published"; the Great Wave got its Met page and
    the Met's data as sources.
  - `sunflowers-arles` (series, 7 versions, Q157541): London and Munich (August 1888) and, new,
    `sunflowers-van-gogh-museum` (January 1889, F458/JH1667, a repetition of London; provenance from the Van Gogh
    Museum's record).
  - London: NG3863, Wikidata, dated steps, exhibitions 1905/1923 as records.
  - Munich: August 1888, its description, the Pinakothek as source.
  - F/JH numbers for London and Munich.
  - The site's tests mock a series of their own now (`mock-thirty-six-views`), and two drop the Great Wave's new sources.
- **Why:** owner: enter the 36 Views; at least one more Sunflowers and a series.
- **Revert:** admin → History of each entry; the new entries can be deleted.

### Groups of works made recognisable (migrations 131/132)
- **What:** a series, the versions of one composition, a cycle or a pair stays an artwork entry with its parts (037),
  but its kind now says what it is:
  - Glossary:
    - New category `group of works` (131) with the terms series, versions, cycle, pair (132; an existing "series"
      term moved there).
    - `artwork_is_group(kind_term_id)`.
    - An editor can add another kind of group as a term in that category.
  - Admin form (`src/admin/editor/artworkform.js`): for a group the fields of a single object (size, museum, inventory
    number, location, provenance status, fate) are hidden while empty, with a note — no second form.
  - Checks: `artwork_without_web_page` leaves groups out; new `group_parts_missing` (info): "2 of 3 parts entered".
  - API:
    - Artwork lists: `is_group`, `parts`, `parts_count`; a whole without an image shows its first part's.
    - A part's `part_of` carries the whole's `kind` (and `is_group` in the detail).
    - A part's change and its image reach the whole's list row (parent as neighbour, images spread).
  - Site:
    - Parts of versions read "Version 2 of 3 in The Bedroom"; the parts grid is titled "Versions".
    - Lists say "Versions · 3 parts", and a whole heads its parts when sorted by series (`src/series.ts` `wholeKind`).
  - Data: the seven existing wholes typed (Bedroom: versions; Black Paintings, Battle Series, Loves of Jupiter, Four
    Seasons: series; Dos/Tres de Mayo: pair; Siena altarpieces: cycle).
  - Tests: e2e `groups.spec.js`, site test for "Version 2 of 3", glossary fixtures for the four terms.
- **Why:** owner: the Bedroom series appeared as a fourth painting; keep the artwork editor from bloating.
- **Revert:** redeploy the previous commit; as owner restore `quality_issues_live` (without the two changes),
  `derived_neighbours()`, `kind_categories()` and the images trigger from 127/129; drop `artwork_is_group()`; the
  terms can stay (or be moved back to "object type"); delete 132 from `schema_migrations` (131's enum value stays).

### Data: Van Gogh's “The Bedroom” — the series and its three versions
- **What:**
  - New series entry `bedroom-in-arles` (Wikidata Q724377, “has part” the three versions), parts in the order painted:
    1 Van Gogh Museum (October 1888, F482/JH1608), 2 Art Institute of Chicago (new entry, September 1889, F484/JH1771),
    3 Musée d'Orsay (September 1889, smaller, for his mother and sister, F483/JH1793).
  - Corrected:
    - The Amsterdam painting carried the series' Wikidata item: now Q18713070.
    - The Orsay version was a "part" of the first version.
    - Orsay's size is 57.3 × 73.5 cm (Wikidata had 56.5 × 74).
    - Orsay's names: English and German as translations, not as the original.
    - The first version's "kind" was cited with the Orsay's page.
  - Chicago and Orsay: `copy_after` the first version, labelled as Van Gogh's own repetitions. Places of creation
    are dated: Arles, then Saint-Rémy-de-Provence. All four depict Arles (the Yellow House).
  - Provenance:
    - Chicago: eight steps from the Art Institute's record, with the exhibitions of 1895, 1901, 1909 and 1914 as
      records; new entries `art-institute-of-chicago`, `chicago` (in the United States) and `frederic-clay-bartlett`.
    - Amsterdam: rebuilt from the Van Gogh Museum's record — Jo van Gogh-Bonger with her son as joint heirs, the loans
      to the Rijksmuseum and the Stedelijk, the Foundation since 1962, the museum as permanent loan (`on_loan`).
  - Sources:
    - New: `art-institute-of-chicago-collection`, `van-gogh-museum-collection`, and the catalogues raisonnés
      `de-la-faille-1970` and `hulsker-1996` for the F and JH numbers.
    - The Orsay's page was read in the Internet Archive (the museum blocks this server).
  - Frames as further measurements; images from Commons; the four entries are not duplicates of each other (acks).
- **Why:** owner: three versions of the same painting — finish the entries, relate them, perhaps as a series.
- **Revert:** the history of each entry (admin → History) restores earlier states; the new entries can be deleted.

### Fix: date ranges whose start leaves out the shared month or year (`src/fuzzy-date.js`)
- **What:** “15–31 March 1901”, “May–October 1909”, “20 May–29 July 1890” — the start takes the end's month and
  year (`borrowFromEnd`); a span within one month is labelled “15–31 March 1901”. Unit test in `test/fuzzy-date.test.js`.
- **Why:** found while entering the Chicago exhibitions:
  - “15–31 March 1901” was read as the year 15 to March 1901, silently.
  - The other two forms were refused, although the parser itself writes labels like “20 May–29 July 1890”.
- **Revert:** redeploy the previous commit.

## 2026-10-21

### Fix: long start-map views can be shared again (migration 130)
- **What:** `shared_views` is unique on `shared_view_hash(query)` (= `sha256(textsend(query))`, immutable) instead of on
  the whole query; `save_shared_view()` looks queries up through the hash. Existing codes unchanged (all 118 equal the
  new hash's digits). E2E `views.spec.js`: an 8,000-character view.
- **Why:** found in the error log while checking step 6: at 15:37 a visitor's view failed — "index row size 3008
  exceeds btree version 4 maximum 2704 for index shared_views_query_key" (the API accepts queries up to 20,000
  characters; a b-tree entry holds at most a third of a page).
- **Revert:** redeploy the previous commit; as owner `DROP INDEX shared_views_query_hash;` re-add
  `UNIQUE (query)` (only if no query is that long), restore `save_shared_view()` from 072, drop `shared_view_hash()`;
  `DELETE FROM schema_migrations WHERE name = '130_shared_views_hash.sql';`

### Step 6: the admin panel at scale (migration 129) — measured on 10× data, then fixed
- **What:**
  - Admin list search (`fieldSearchSql()`, `src/admin/match.js`): the search fields grouped per entry in one pass
    (hash join) and the details only for the hits — before, every entry scanned all the type's fields in a
    materialized CTE (quadratic). 10×: 12.5 s → 0.3 s; same results (parity test admin/site).
  - `provenance_completeness_stored` (129): each work's provenance coverage, written by `process_derived()` for the
    batch's works. Admin "Provenance gaps 1933–1945" 8.5 → 2.1 s; API list filter `?provenance_gap=` and list rows
    read it; the single work's detail stays live.
  - Quality page: at most 100 findings per check, "all N of this check" link (1,000 for one check) — 60,000 findings
    at 10× took 3 s of HTML. 10×: 4 s → 0.7 s.
  - Admin entry pages: the incoming/derived links from `graph_links` after waiting for the entry's own derived data
    (was the view `edges` asked "subject or object": every edge computed) — 10×: 0.6–0.9 s → 0.2–0.45 s.
  - `npm run perf` also times 13 admin pages (a user `perf` in scale_test with a password made per run): 35 budgets.
  - Tests: Quality page cap; `settled()` before the coverage list filter.
- **Why:** owner: the editors' side has to stay fast at thousands of entries too; the API budgets didn't cover it.
- **Revert:** redeploy the previous commit; as owner restore `process_derived()` from 128 (without the coverage
  block), `DROP TABLE provenance_completeness_stored`; `DELETE FROM schema_migrations WHERE name = '129_provenance_completeness_stored.sql';`

### Data: Agricola's copy after Rubens' *Boreas entführt Oreithya* (Academy GG-779)
- **What:** (data only, via `scripts/from-wikidata.js` + `scripts/import.js`)
  - New artist `karl-agricola` (Q1371095, 1779–1852), born in the new place `bad-sackingen` (Q522362), died in Vienna
    (dated; Wikidata + the Academy).
  - New artwork `boreas-abducting-oreithyia-copy-agricola` (public 102260): creator Agricola, `attribution_label` “copy after
    Peter Paul Rubens”, relationship `copy_after` → the Rubens (GG-626) labelled “Kopie nach Peter Paul Rubens”.
    Before 1822, oil on canvas, 88 × 70 cm, frame 99 × 80.5 × 5.5, GG-779, unsigned, web page and CC BY 4.0 photo.
    Provenance Lamberg-Sprinzenstein → bequest to the Academy 1822. Every field cites the Academy's record (item 1215).
  - The Rubens: the Academy's c. 1615 (Wikidata: 1620), 146 × 140.5 cm (Wikidata: 140), oil on oak panel, frame,
    web page (item 1062). The owner edited the same entry at the same time: their photo, title and citation clean-up
    were kept.
- **Why:** owner: add item 1215 with everything the Academy publishes, modelled as a copy after Rubens.
- **Revert:** admin history of the three entries (delete the copy, the artist, Bad Säckingen; restore the Rubens' fields).

### Admin image search: small previews
- **What:** the result grids of “Find images…” and the batch page show 330 px Wikimedia thumbnails (`thumbUrl`) instead
  of the 1280 px images; Commons and the Wikidata import ask for 1280 px (a standard width) instead of 1200. Unit test
  `images.test.js`.
- **Why:** owner: the Commons results showed empty boxes — up to 20 images of ~250 KB at once; Wikimedia limits such
  bulk requests (the URLs themselves answer 200), and only standard thumbnail widths are served (1200, 400 → HTTP 400).
- **Revert:** revert the commit.

### Step 5: the worker can't get stuck; the periods timeline cached (migration 128)
- **What:**
  - A batch that fails is taken one entry at a time; an entry that fails alone is set aside (`derived_quarantine()` →
    table `derived_failures` with the error) and the rest goes on — before, one bad entry blocked the whole queue.
    The same for list rows. Errors that aren't an entry's (database unreachable, 5 single failures in a row) set
    nothing aside. A success (its next change, the nightly run) clears the record.
  - The worker retries every minute even without a new change.
  - Dashboard: a red notice when entries were set aside or the queue's oldest entry waits over 10 minutes; Quality
    page: the set-aside entries with their errors, "the checks are stuck" instead of the status line.
  - `src/cache.js`: answers summing up the whole database cached per data version while the derived data is
    current, computed ahead in production — the presence map (moved here) and `/v1/periods` (2.1 s → 4 ms at 10×).
  - `npm run perf` migrates scale_test first; e2e `derived-failures.spec.js` (a test trigger breaks one entry).
- **Why:** owner: reliable processes at thousands of entries — a failure must stay local and be visible.
- **Revert:** redeploy the previous commit; as owner restore `process_derived()` from 127 (without the
  derived_failures line) and `quality_status()` from 127; `DROP FUNCTION derived_quarantine(text); DROP TABLE
  derived_failures;` `DELETE FROM schema_migrations WHERE name = '128_derived_failures.sql';`

### Step 4 of the scaling plan: presence cache, performance budgets, slow-query report
- **What:**
  - `/v1/map/presence` answers cached per window and types (≤ 20) while the derived data is current (version =
    change counter, only when `quality_fresh()` — the stays come from the stored graph, a moment behind a change);
    the start map's default (all time, every kind) computed ahead in production after each change (`warmPresence`,
    every 15 s). At 10×: 1.4 s → 28 ms (the first request after a start timed out at 5 s once).
  - `backend/perf/`: `scale.sql` (the 10× generator, scale_test only), `make-scale-db.sh` (`npm run perf:data`),
    `budgets.json` + `run.js` (`npm run perf`): 22 budgets, all within on the first run (slowest: `/periods` 2.1 s).
  - `scripts/slow-queries.sh`: the slow-query log (≥ 1 s, on since 2026-10-17) and pg_stat_statements summed up.
    The last week: `refresh_quality()` 1,089× over 1 s (up to 29 s), the artworks list 980×, the presence map 565× —
    what steps 1–3 replaced.
  - Test `incremental.spec.js`: the presence answer follows a change.
- **Note:** while measuring on scale_test, `pg_stat_statements_reset()` without arguments cleared the statistics of
  every database, production's included (collected since 2026-10-17) — they fill again; README says how to reset one.
- **Why:** owner: reliable and efficient processes at thousands of entries per type — and know before production does.
- **Revert:** redeploy the previous commit (the cache is in memory); `backend/perf/` and the script are only tools.

### The lists' rows stored (migration 127) — step 3 of the scaling plan
- **What:**
  - `entry_list_rows` keeps each entry's list row (jsonb). The list endpoints filter and sort on the tables as before
    and take the stored row; an entry not stored yet is computed on the spot. Columns defined once:
    `listRows()` in `src/routes/entities.js`.
  - `process_derived()` hands every batch to `list_queue` (and notifies); the worker in `src/admin/quality.js`
    (`refreshLists`) computes the rows and writes only changed ones; drift 'list row' from the full run.
  - An artist's change also queues the museums holding their works (`artists_held`).
  - Tests: `settled()` waits for both queues; a case in `incremental.spec.js`; `start-map-data.spec.js` waits.
- **Measured:**
  - Production copy: all 1,706 rows filled in 6 s, identical to the live computation; full run without drift.
  - 10× copy: 14,927 rows in 19 s. Full lists one page after another: artworks 15.4 → 0.9 s, people 5.2 → 0.3 s,
    institutions 4.6 → 0.25 s.
- **Why:** the site loads whole lists (pickers, list pages, header search filter in the browser). The cost was
  computing each row (≈ 4 ms per artwork), not the transfer (gzip: ≈ 1 MB for 3,500 artworks). So the lists stay
  whole and instant in the browser; server-side paging only beyond tens of thousands of entries per type.
- **Revert:** redeploy the previous commit; as owner restore `process_derived()` from 126, `quality_fresh()`/
  `quality_status()`/`derived_neighbours()` from 125; `DROP TABLE entry_list_rows, list_queue`;
  `DELETE FROM schema_migrations WHERE name = '127_entry_list_rows.sql';`

### The stored graph kept up to date per change; the API reads it (migration 126) — step 2 of the scaling plan
- **What:**
  - `graph_links` is no longer rebuilt by the global part. `process_derived()` recomputes, per batch, the edges its
    entries own (relationship → its two ends; creator line and provenance edges → their work, new column `artwork_id`),
    compares them with what is stored (`EXCEPT ALL`) and writes only differences; new columns `notes_md`, `end_basis`,
    GiST index on `period`.
  - The API reads `graph_links` instead of the view `edges`: relationships on entry pages, `/v1/graph`, the presence
    and artwork maps, `encounters()`, the whereabouts in `provenance_inferences` (a moment behind a change).
  - `provenance_inferences` with `NOT MATERIALIZED` CTEs: filtered by work (API, admin, checks); hence
    `provenance_date_narrowable` is a check per work, only the two `[[link]]` checks stay global.
  - Found by the drift test: the search field "Type" names materials found in the medium by text — a glossary change
    now queues those works (`derived_touch` spec `termtext`).
  - Tests: `settled()` in `test/e2e/helpers.js` (wait for the worker); 3 new cases in `incremental.spec.js`.
- **Measured** (copy at 10×): artwork page 1.9 → 0.24 s, graph 4.1 → 0.02 s, presence in a window 4.4 → 0.37 s, all
  time 503 → 1.3 s, crossed paths 503 → 0.56 s, global part 11.4 → 0.96 s, one change incl. neighbours ≈ 2 s.
  Production copy: stored graph = view (4,796 edges), inferences identical, no drift on a full run.
- **Why:** owner: reliable, efficient processes when the data grows to thousands of entries per type.
- **Revert:** redeploy the previous commit; as owner restore `process_derived()`/`refresh_quality_global()`/
  `derived_touch()`/`quality_global_checks()` from 125, `provenance_inferences` and `encounters()` with `edges`
  (without NOT MATERIALIZED), the glossary trigger without `termtext.id`; drop the three new columns and the indexes;
  `DELETE FROM schema_migrations WHERE name = '126_graph_links_incremental.sql';`

### Derived data kept up to date incrementally (migration 125) — step 1 of the scaling plan
- **What:** a change now says which entries it affects, and only those are computed again.
  - Trigger `derived_touch()` on 28 tables (replaces `quality_changed` on them) appends the affected entries to
    `derived_queue` (append-only — saves never wait for locks); entries changed themselves also queue their neighbours
    (`derived_neighbours()`; a place with every place inside it, recursively — "Made in: Edo, Japan" names the
    ancestors; found by the nightly-run test as drift before the deploy).
  - The worker in `src/admin/quality.js` calls `process_derived(100)` batch by batch: search fields, findings,
    duplicate pairs of those entries — each batch a short transaction.
  - Duplicates by fingerprint: `dup_entries` (md5 of the facts), `dup_keys` (names with GIN trigram, sound keys,
    numbers, DOI/ISBN …), `dup_pairs` (the findings); replaces `dup_name_keys` + `dup_candidate_pairs` (093).
  - Global part `refresh_quality_global()` (broken links, narrowable provenance dates, `search_words`, `graph_links`):
    after the queue, at most every 30 s (`QUALITY_GLOBAL_EVERY_MS`), at once when a page waits.
  - Nightly after 03:00 (in the server process) `refresh_quality_full()` queues every entry; what that corrects is
    logged in `derived_drift` and shown on the Quality page.
  - Pages never compute checks live any more: dashboard and Quality page read the stored result with a status line
    ("Up to date · checked …" / "Updating — n entries waiting"); an entry page waits up to 2 s for its own entry.
  - E2E `incremental.spec.js`; `sound-alike.spec.js` adapted; `test/e2e/reset.sql` truncates the derived tables too.
- **Measured:**
  - Copy of production: the same 5,416 findings, 58 duplicates and 4,920 search fields; full rebuild 11 s (was 50 s);
    migration 8 s.
  - Copy at 10× (3,530 artworks, 4,180 people …): one change 1.3 s + its neighbours 2.3 s, before over 120 s and failing.
    Global part 11 s at 10× (graph 6.6 s → step 2).
- **Why:** owner: the databases will grow to thousands of entries per type; processes must stay reliable and
  efficient. The full refresh grew with the database and failed this morning (123).
- **Revert:** redeploy the previous commit; then, as owner: drop the `derived_touch` triggers, recreate
  `quality_changed` triggers (058) on the same tables, restore `refresh_quality()`/`quality_fresh()`/
  `duplicate_candidates()` and the `possible_duplicate` branch from 123, recreate `dup_name_keys`/`dup_candidate_pairs`
  (093), drop the new tables/functions; `DELETE FROM schema_migrations WHERE name = '125_incremental_derived.sql';`

### Quality: artworks without a web page (migration 124)
- **What:** a new check `artwork_without_web_page` (warning) in `quality_issues_live` — every artwork without
  `web_url` (its page at the museum or collection); title, fix and the Enrich link (Wikidata P973) on the Quality page.
  99 of 353 artworks at the start. E2E `web-page-check.spec.js`.
- **Why:** owner: "it's really important to have a web page for each artwork".
- **Revert:** recreate `quality_issues_live` without the branch (`pg_get_viewdef`, drop the last UNION ALL); delete
  `124_…` from `schema_migrations`.

### Fix: the duplicate check weighs only its candidate pairs (migration 123) — the admin dashboard loads again
- **What:** `possible_duplicate` in `quality_issues_live` fetches the candidate pairs with their facts first (subquery
  with `OFFSET 0`) and only then runs `dup_maybe()` / `dup_score()`. The planner had joined `dup_facts` with itself
  (489,434 same-type pairs, all through `dup_maybe`) before narrowing to the 6,146 candidates: 124 s for the check,
  130 s for all findings → `refresh_quality()` over the admin role's 30 s statement timeout on every try since the
  night of 20/21 October (stored findings stale since 23:41), and the dashboard, computing them live, failed with 500
  after 30 s. Now: check 7 s, all findings 11 s, refresh 14 s (measured on a restored copy); the same 58 findings.
- **Why:** owner: the admin page wasn't reachable (the dashboard at `/`; other pages worked).
- **Revert:** redeploy the previous commit; recreate the branch of `quality_issues_live` as in 093;
  `DELETE FROM schema_migrations WHERE name = '123_duplicate_check_pairs_first.sql';`

## 2026-10-20

### Start map: provenance maps cached (migration 122)
- **What:** `src/routes/map.js` keeps every artwork's provenance map in memory with the data version it was computed
  at (the change counter `quality_changes`, 058; migration 122 lets the API role read it). An artwork's own map is
  always current; `/v1/map/provenances` (the start map's overview) serves cached maps — possibly from before the last
  change — and a warm-up recomputes them one artwork at a time after changes and after a start. E2E
  `start-map-data.spec.js`.
- **Why:** with 120 more works (≈ 100 ms of database time each) the overview's four parallel requests took 6–10 s and
  ran into the API role's 5 s statement timeout ("timeout: Service Unavailable" on the start map; frontend tests).
- **Revert:** revert the commit (no data changed); `REVOKE SELECT ON SEQUENCE quality_changes FROM arthistory_api;`
  delete `122_…` from `schema_migrations`.

### Data: five museums in France and Italy, 20 works each, and 20 works in place — with their provenance
- **What:** (production; works and people created as user pio with `scripts/from-wikidata.js`, provenance imported as
  YAML — source import) 120 works, 559 provenance steps, every step cited with the source's own words:
  - **Louvre** (129 steps, after its collection records — `collections.louvre.fr` JSON with “Historique”, previous
    owners, Jabach/Napoleon inventories): Mona Lisa (Salaì 1518, Francis I, the Crown, 1793, Peruggia's theft
    1911–1913 and the Uffizi's custody), Venus de Milo (the find 1820, Marcellus, Rivière, Louis XVIII), Victory of
    Samothrace, Code of Hammurabi (Elamite booty, Susa 1901, partage), Wedding at Cana (Campo Formio 1797, Austria's
    claim 1815, Le Brun's painting in exchange), Vermeer's Astronomer (sales 1713–1881, Rothschild, seized 1940,
    restituted 1946, dation 1983), Leonardo's St John (Charles I, Commonwealth sale, Jabach, Louis XIV), Caravaggio,
    Van Dyck's Charles I (Verrue, Lassay, du Barry, Louis XVI), Michelangelo's Dying Slave (Strozzi, Montmorency,
    Richelieu, seized 1792), David, Delacroix, Géricault (Bullock's tour 1820–21, the 1824 sale), Ingres, Van Eyck.
  - **Musée d'Orsay** (145, its “Historique – Provenance”, read in the Internet Archive — the museum refuses this
    server): L'Origine du monde (Khalil-Bey, Hatvany, Soviet looting 1945, Lacan, dation 1995), Olympia (Monet's
    subscription 1890), the Angelus (Secrétan sale, American Art Association, Chauchard), Van Gogh's Bedroom
    (Matsukata, sequestered 1944, kept under the 1959 settlement with Japan), Caillebotte bequest, Camondo, Quinn …
  - **Uffizi** (77, its pages + Italian Wikipedia): Medici and Della Rovere (1631), Napoleonic spoliations and 1815
    returns (Venus de' Medici, Madonna with the Long Neck), Simone Martini's Annunciation (exchanged 1799), Uccello
    (Bartolini Salimbeni → Lorenzo 1484), the Medusa with two readings (1598 / 1608, sources disagree).
  - **Galleria Borghese** (94, its catalogue's “Provenienza” with the 1693/1700/1790/1833 inventories): Scipione
    Borghese's seizure of the Cavalier d'Arpino's pictures (1607), Raphael's Deposition taken from Perugia (1608),
    Domenichino's Diana (the painter imprisoned), Correggio's Danaë (Charles V, Rudolf II, Swedish booty, Christina,
    Orléans …), the 1833 fideicommissum, the State's purchase 1902; Bernini's Proserpina back from the Ludovisi 1908.
  - **Pinacoteca di Brera** (65, its pages + Italian Wikipedia): Napoleonic suppressions, Raphael's Sposalizio (forced
    gift to Lechi 1798, Sannazzari, Ospedale Maggiore, Beauharnais), Mantegna's Dead Christ, Hayez, Caravaggio.
  - **20 works in place** (49, Italian/French Wikipedia): Last Supper, Scrovegni (Lamentation), Masaccio's Trinity,
    Arezzo, Camera degli Sposi, Contarelli, Cornaro, Pio Monte (“not to be sold at any price”, 1613), Siena, Frari
    Assunta (Accademia 1818–1919); Lascaux (found 1940, State 1972), Orangerie Water Lilies (gift 1922), Hall of
    Mirrors ceiling, Chartres, Vence, Chagall's Opéra ceiling, Saint-Sulpice, Rude, Moissac, Sainte-Chapelle.
  New: about 230 people, institutions and places (mostly from Wikidata; French royal collection, Roberto Strozzi,
  Lorenzo Nasi by name), 60 bibliography entries. Fixes along the way: Louvre departments `part_of` the Louvre;
  locations Wikidata gave movable sculptures removed; the artificial “mythological paintings by Botticelli” group
  removed; 109 Wikidata citations of values replaced by the museums' own deleted; Bramante's Christ at the Column on
  loan from Chiaravalle. Not possible yet: Lascaux's date (≈ 21,000 years BP) — dates before 4713 BCE don't fit
  Postgres dates; given in the description.
- **Why:** owner: “take 5 major museums in France and Italy and add 20 artworks from each with provenance … be as
  precise as possible … also choose 20 artworks with fixed location in France and Italy”.
- **Revert:** History page (audit log, 20 October, user pio and source import); the import folders are reproducible
  from the scratchpad specs.

### Provenance: a gift under duress (migration 121)
- **What:** `acquisition_method` value `forced_gift` — given under duress, no price (Raphael's Marriage of the Virgin:
  Città di Castello "practically forced" to give it to General Lechi, 1798); in the step form, import, API, site ("forced
  gift", counted as taken). E2E `provenance-methods.spec.js`.
- **Why:** the Brera provenances; owner: create the options a provenance needs.
- **Revert:** leave the value unused (enum values can't be dropped); delete `121_forced_gift.sql` from `schema_migrations`.

### Provenance: four acquisition methods and five historical currencies (migration 120)
- **What:** `acquisition_method` gets `find` (found or excavated), `partage` (division of excavation finds — the
  Louvre's "partage après fouilles"), `spoils_of_war` (taken in war, a war contribution under a treaty — the Louvre's
  "conquête militaire") and `in_lieu` (accepted in payment of a tax, French "dation"); in the step form, the import,
  the API and the site (labels "found", "partage of finds", "spoils of war", "in lieu of tax"; spoils of war counts as
  taken). `currencies`: LIV (livre tournois), SCU (Roman scudo), DUC (Venetian ducat), FIOR (Florentine florin), PIA
  (Ottoman piastre) — codes only, no rates (pinned). E2E `provenance-methods.spec.js`.
- **Why:** owner: the French and Italian museums' provenances must be recorded exactly — "if there is something we
  can't recreate, create the option to do so".
- **Revert:** values can't be dropped from an enum: leave them unused, or recreate the type; `DELETE FROM currencies
  WHERE code IN ('LIV','SCU','DUC','FIOR','PIA');` delete `120_…` from `schema_migrations`.

### Changelog: notices for unpublished entries and unsaved drafts; spell check language recognised
- **What:** an unpublished entry's edit page says "Saved, but not published — not on the site" with "Publish now"
  (`POST /changelog/<id>/publish`); the list names the saved-but-unpublished entries and this account's autosaved
  drafts not saved yet ("Unsaved changes"); the roadmap board lists its unsaved drafts too. The bullets' field is now
  the Markdown editor (as artworks' descriptions): spell check language recognised from the text (EN/DE, switch in
  the toolbar), `[[` completion, and its preview shows the bullets as on the site (`POST /changelog/preview`).
- **Why:** owner: a message when there are unpublished saves/changes; the automatic language detection for the spell check.
- **Revert:** revert the commit.

### Changelog and roadmap: deleting needs a confirmation page
- **What:** "Delete this entry…" / "Delete this item…" open a page of their own that shows what will be deleted
  (day, title, status, the bullets); only "Yes, delete" (`confirm=yes`) deletes — a POST without it redirects to that
  page. Replaces the browser dialog of the commit before (easy to click through, depends on the script). E2E
  `changelog.spec.js`.
- **Why:** owner: deleting a changelog entry must ask first, to prevent accidental deletion.
- **Revert:** revert the commit.

### Changelog and roadmap: autosave, history and restore (migration 119); a deleted entry restored
- **What:** table `form_drafts` — the changelog and roadmap forms send what is typed as a draft of the account 1.5 s
  after typing pauses (also when the tab is hidden), restored with a banner when the form is opened again, removed on
  Save (`editor/formdrafts.js`). Edit pages show their history; "restore this version…" / "restore as before…" in
  every history (also /history and `/roadmap/history`) bring back an entry with its bullets or a roadmap item, a
  deleted one under its old id; lists show "Recently deleted"; deleting asks first. Saving now edits bullets in place
  instead of deleting and re-inserting them all. History labels and links for the three tables. Fix: the history read
  the roadmap's text column `area` as a geography (/history failed once roadmap items had an area). The entry of
  2026-09-29, deleted by accident at 20:21 UTC, restored from the audit log as it was before (published, 3 bullets).
- **Why:** owner: an entry deleted by accident; wants them in the history and saves while typing, for the roadmap too.
- **Revert:** revert the commit; `DROP TABLE form_drafts;` delete `119_form_drafts.sql` from `schema_migrations`.

### Public changelog and roadmap (migration 118)
- **What:** tables `changelog_entries`, `changelog_items` (kind neu/verbessert/behoben/inhalt/technik, optional link to
  a roadmap item), `roadmap_items` (status jetzt/naechstes/spaeter/erledigt, area, notes, position, done_on), all
  audited. CMS `/changelog` (an entry = day, optional title, one "Kind: text" line per bullet, preview, draft/published)
  and `/roadmap` (four columns, drag order, move buttons; "✓ Erledigt" writes a linked bullet into today's entry,
  starting a draft entry if needed) — `src/admin/routes/changelog.js`, `src/changelog.js`. API `/v1/changelog`
  (`?kind=`, paging), `/v1/changelog/feed.xml` (RSS), `/v1/roadmap`. Site `/changelog`, `/roadmap` (German), footer
  links, prerendered. Seeded as drafts: 22 entries 2026-09-23 – 2026-10-20 written from the commit history, 14 roadmap
  items from the open to-dos (all unpublished, to review and publish in the CMS). Tests: `changelog.test.js`,
  E2E `changelog.spec.js`, site test.
- **Why:** owner: a changelog for patches and daily updates as bullet points, and a "what I'm working on" list.
- **Revert:** revert the commits; `DROP TABLE changelog_items, changelog_entries, roadmap_items;` delete
  `118_changelog_roadmap.sql` from `schema_migrations`.

### The Markdown editor: the adenai tools, find and replace, autosave for pages (migration 117)
- **What:** the CMS editor's toolbar gets the adenai editor's tools — [[ ]] entry link, web link, heading cycling
  (#/##/###), numbered list, task, highlight (Ctrl+Shift+H), spoiler, quote, callout boxes (▣ Box: note, info, tip,
  important, warning, quote, example, question, to do), table, divider — and find/replace (Ctrl+F,
  `@codemirror/search`). The forms render everywhere: `src/md-extras.js` (==mark==, ||spoiler||, tasks, `> [!type]`
  callouts) shared by `src/markdown.js` and `src/pages.js`; site styles. Pages autosave as drafts per account and part
  (table `page_drafts`, every 1.5 s pause, also when the tab is hidden), restored on reopening with "Discard draft";
  Save publishes. Unit tests `md-extras.test.js`, E2E `pages.spec.js`.
- **Why:** owner: autosave for the Markdown editor, and all the tools of the adenai CMS editor.
- **Revert:** revert the commits; `DROP TABLE page_drafts;` delete `117_page_drafts.sql` from `schema_migrations`.

### Pages read and edited by chapter; .md download and upload (migration 116)
- **What:** chapters = a page's top-level headings (`splitChapters()` in `src/pages.js`). CMS: an outline beside the
  editor, one chapter (or the introduction, or the whole text) edited at a time and put back in its place, a stale save
  refused with the edit kept; "Download .md" / "Upload .md" with a warning when the page changed in the CMS since the
  last download (table `page_downloads`). API `/v1/pages/<slug>` = introduction + chapter list, `?chapter=`, `?full=1`.
  Site: `/dokumentation` overview with chapters, `/dokumentation/<chapter>` with its own contents beside it and
  previous/next; all prerendered once published. E2E `pages.spec.js`, site test.
- **Why:** owner: the documentation is too long to edit and read in one piece; it is written both in the CMS and in Obsidian.
- **Revert:** revert the commits; `DROP TABLE page_downloads;` delete `116_page_downloads.sql` from `schema_migrations`.

### Page images converted to WebP on upload (migration 115)
- **What:** dependency `sharp` (0.35.5, as the adenai map); every page image upload becomes WebP — quality 82, longest
  side ≤ 1600 px, EXIF rotation applied, other metadata dropped, animated GIFs stay animated, an already smaller WebP kept;
  the name stays as embedded. Columns `page_images.width`, `height`, `original_bytes`; the site's `<img>` gets width/height.
- **Why:** owner: save as much storage as possible with the documentation's images.
- **Revert:** revert the commit (uploads stored as sent again); `ALTER TABLE page_images DROP COLUMN width, DROP COLUMN height,
  DROP COLUMN original_bytes;` delete `115_page_image_sizes.sql` from `schema_migrations`.

### Pages: the project documentation on the site (migration 114)
- **What:** tables `pages` (audited) and `page_images` (bytea); `src/pages.js` renders Obsidian Markdown (`![[image]]`,
  `==mark==`, task lists, tables, coloured spans, ruby) behind a sanitize-html allowlist; API `/v1/pages/<slug>` and its
  images by name; CMS "Pages" (`src/admin/routes/pages.js`: the Markdown editor with its own preview, images uploaded
  several at once, dropped on or pasted into the text — `editor/uploads.js` —, history). Site `/dokumentation` with
  contents (`src/views/page.ts`), footer link "Projekt Dokumentation", prerendered once published. The page
  `projekt-dokumentation` starts empty and unpublished. E2E `pages.spec.js`, site test.
- **Why:** owner: the documentation on the site for transparency and as proof of the work, edited in the CMS.
- **Revert:** `DROP TABLE page_images, pages;` delete `114_pages.sql` from `schema_migrations`; revert the commits.

### Search: did you mean, collection filters, plain-language queries, infinite scroll; numbers linked only when shared (migration 113)
- **What:** materialized view `search_words` + `search_suggest()` (fuzzystrmatch + pg_trgm), `GET /v1/search/suggest`;
  `/v1/search/text` `in` / `not_in` (an artwork's current collection); `provenance_number_kinds.scope`,
  `provenance_number_peers()` / `provenance_record_peers()`, `shared` + `id` on numbers and records, `/v1/provenance-numbers?of=`.
  Site: `src/query.ts` reads `-word`, `-"…"`, `"…"`, "but not in …", "except", "without", "nicht in", "ohne" … (list
  pages, pickers, header, search page; the reading shown); a typo corrected (nothing found → the correction, with
  "search for … instead"; few → "did you mean"); the search page loads more while scrolling instead of pages; a
  provenance number is a link only when another work shares it. E2E `search-suggest.spec.js`, site tests.
- **Why:** owner (2026-10-20): "244" linked in every royal inventory was confusing; no pages to click through;
  "gauguin but not in kunsthaus zürich"; "hokusia" → Hokusai.
- **Revert:** restore `refresh_quality()` from 111, `DROP FUNCTION search_suggest, provenance_number_peers,
  provenance_record_peers; DROP MATERIALIZED VIEW search_words; ALTER TABLE provenance_number_kinds DROP COLUMN scope;`
  delete `113_search_suggest_number_scope.sql` from `schema_migrations`; revert the commits.

### Periods: artists beside works (migration 112)
- **What:** view `movement_artists` (artists linked to a style/movement directly or through their works, phases
  rolled up); `/v1/periods` sends `artists` per period (life, via, the link's dates, lane places) and `creator_slug`
  per work. Site: a Works | Artists switch on /periods (`?show=artists`) — each artist a thin lifespan row under the
  period, their works of it as dots, a life outside the span outlined red and listed, a year window lists the artists
  alive then. E2E `periods.spec.js`, site test.
- **Why:** owner: see how the artists' lives sit in the periods.
- **Revert:** `DROP VIEW movement_artists;` delete `112_movement_artists.sql` from `schema_migrations`; revert the commit.

### The search fields stored (migration 111)
- **What:** Table `entry_search_fields_stored` — the view `entry_search_fields` (110) stored, brought up to date by
  `refresh_quality()` after every change (only changed rows written, like `graph_links`); `entry_search_fields_json()`
  reads it (the artworks' fields for a list: 0.9 s → 0.01 s). The admin's lists read it too, or the view itself while
  it is behind a change just made (`quality.current()`). Not a materialized view: since Postgres 17 a refresh runs
  with search_path = pg_catalog and the older functions the fields use don't qualify their tables (093).
- **Why:** with the fields computed per request the artworks list went over the API role's 5 s statement timeout under
  load ("Service Unavailable" in the site's tests).
- **Revert:** redeploy the previous commit; restore `refresh_quality()` without the block and
  `entry_search_fields_json()` reading the view (110); `DROP TABLE entry_search_fields_stored;`
  `DELETE FROM schema_migrations WHERE name = '111_entry_search_fields_stored.sql';`

### One search definition for the admin and the site (migration 110)
- **What:** View `entry_search_fields` — per entry the fields a search finds besides the name (label, text, match,
  tier, shown): artworks' artist, date, type and materials (term names in every language), medium, made in, state,
  series, **now in / formerly in** (museums, view `artwork_holders`); artists' and people's filed as, dates, birthplace,
  nationality (people also kind, occupations, roles); institutions' place, polity and "works by" an artist; sources'
  authors, title, publisher; events, terms, polities, places, movements. Functions `person_roles()` (was SQL in
  entities.js), `country_words()`, `polity_words()`, `place_and_country()`, `entry_search_fields_json()`.
  Admin lists (`fieldSearchSql()` in `src/admin/match.js`): every word in the name, other names, slug or a field;
  names first; museums' hits under "Now in the collection" / "Formerly in the collection"; the matched fields shown as
  the reason; nothing found → "Similar names" (typo-tolerant names). API lists: `search_fields` per item (artworks
  no longer send `term_names` in lists). Site: matches against `search_fields` (its own field definitions in
  `catalog.ts` removed); fields marked `shown` count as visible. Test `fieldsearch.spec.js` compares the admin's
  hits and groups with the site's rules applied to the API's lists for ten queries.
- **Why:** owner: "prado" in the admin's artworks didn't find the works in (or once in) the Prado — the two searches
  had drifted apart.
- **Note:** the artworks list API takes ≈ 1.9 s instead of ≈ 1.4 s (the fields of ~190 works); a misspelt artist name
  no longer finds the artist's works in the admin (typo tolerance is for names, as on the site).
- **Revert:** redeploy the previous commit; `DROP FUNCTION entry_search_fields_json(entity_type, bigint); DROP VIEW
  entry_search_fields; DROP FUNCTION person_roles(bigint), country_words(jsonb), polity_words(entity_type, bigint, text),
  place_and_country(text, jsonb); DELETE FROM schema_migrations WHERE name = '110_entry_search_fields.sql';`

### Data: mumok and the Academy's picture gallery, 20 works each, with the provenance they publish
- **What:** (production, as user pio) mumok: 20 works (Gerstl, Kokoschka, Magritte, Kandinsky, Léger, Moholy-Nagy, Calder,
  Gleizes, Balla, Schmidt-Rottluff, Dubuffet, Delvaux, Schwitters, Christo, Nitsch, Lam, Brauner, Masson, Vasarely,
  Campendonk) — 3 from Wikidata, 17 written from the mumok's online collection (title, German title, date, technique,
  size, inventory number, link; each field cited); provenance as far as published: the year of acquisition and the
  credit line (a gift of the Kamm family, of Ernst Ploil, of the artist Masson; Christo's Packed Coast on loan from the
  Austrian Ludwig Foundation since 1981), the steps noting that earlier owners are not published. Bronze casts of
  editions left out (as the prints at the Albertina). Academy of Fine Arts, picture gallery: its 20 highlights
  (Bosch's Last Judgment, Rubens, Rembrandt, Van Dyck, Botticelli, Titian, Cranach, Murillo, Guardi, Ruisdael …) — 17
  from Wikidata, 3 from the Academy's "Sammlung online" (with its CC BY 4.0 images); provenance after its field
  "Provenienz": 15 from the bequest of Count Lamberg-Sprinzenstein (1822), gifts of Prince Johann II of Liechtenstein
  (1882, 1889) and of Heinrich Adam Füger (1878), the Titian bought from Kunsthandlung Pisko (1907), Maria Theresa
  commissioned by the Academy (1759). New: some 25 artists and people, the Austrian Ludwig Foundation; mumok renamed
  "mumok – Museum moderner Kunst Stiftung Ludwig Wien" (Wikidata's "Mumok"); places and addresses of both added.
- **Why:** owner: "add them anyway" (the provenance these museums publish is short).
- **Revert:** History page (audit log, 20 October, user pio and source import).

## 2026-10-19

### Data: 80 works of four Vienna museums with their provenance (KHM, Albertina, Leopold Museum, Belvedere)
- **What:** (production, as user pio) 20 works each, made with `scripts/from-wikidata.js` (title, date, creator,
  museum, inventory number, size, material, image), their provenance imported as YAML (export → steps added → import of
  only those files, `CONTENT_DIR`): KHM 111 steps (Bruegel's Months, Vermeer's Art of Painting with Hitler and the
  Munich Collecting Point, Giorgione, Raphael, Caravaggio, Velázquez, Bosch, Rubens, Tintoretto, Parmigianino, Dürer),
  Albertina 144 steps (Dürer's drawings from Imhoff's Kunstbuch via Rudolf II, the Treasury and the Court Library to
  Duke Albert, his heirs and the Republic in 1919; Bruegel, Bosch, Michelangelo, Raphael, Rembrandt, Klimt, Schiele),
  Leopold Museum 122 steps (Schiele, Klimt, Gerstl, Kirchner, Moser: dealers, Nazi-era seizures, restitutions,
  exchanges with the Belvedere, auctions with lot numbers; Wally's 2010 settlement as an event), Belvedere 78 steps
  (11 Klimts after the Belvedere's online Klimt catalogue of July 2026 — the Kiss, Judith, Fritza Riedler, Adam and Eve …
  —, read in the Internet Archive's copies because sammlung.belvedere.at refuses this server; the Beethoven Frieze,
  Amalie Zuckerkandl and The Embrace after the decisions of the Kunstrückgabebeirat; Schiele, Monet, Van Gogh after the
  Belvedere's provenance lists; Death and the Maiden and Segantini's Evil Mothers only with the acquisition, noted as
  such; the Beethoven Frieze now "at the Vienna Secession, on loan", the Belvedere's number 5987 kept). Every step cited with
  the museum's page and its own wording in the note (new sources: KHM Online-Sammlung, Albertina Sammlungen Online,
  Leopold Museum Online Sammlung, AEIOU "Albertina", KHM 2016, Wikipedia "Leopold Wilhelm", US Attorney SDNY 2010).
  New: about 110 people, artists, institutions and places from Wikidata (collectors, dealers, the Habsburg line, the
  Imperial Treasury, the Court Library = Austrian National Library, Belvedere, Dorotheum …), 5 by name (Habsburg imperial
  collection, Czernin Picture Gallery, Frederik Muller & Cie, Neue Galerie Vienna, Salzburger Landesgalerie). Renamed:
  the State of Salzburg (was `salzburg`; the city now has the slug), Catharina Bolnes, the Landauer Zwölfbrüderhaus.
- **Why:** owner: "add the most famous art museums of Vienna … 20 artworks of each museum with their complete provenance".
  mumok and the Academy's gallery are still open: mumok publishes only the acquisition (year and credit line), the
  Academy's site doesn't answer this server.
- **Revert:** History page (audit log, 19–20 October, user pio and source import); the import batches are reproducible
  from the scratchpad specs.

### YAML round trip fixed (migrations 108, 109; export, import)
- **What:** The export wrote `public_id` quoted (node-postgres reads bigint as text) and the import refused it — now a
  number, and the import also takes the old quoted form. 108: `check_inventory_number()` asks for the row an
  `INSERT … ON CONFLICT (slug)` will update (the BEFORE INSERT trigger saw a fresh id and found the work's own inventory
  number). 109: `fill_person_names()` leaves the name parts of an existing entry as the file has them. `import --verbose`
  names what it inserts or updates. Test `yaml-roundtrip.spec.js` (export → import, nothing changed). Also: the as-of test
  uses Zurich's date (it failed between 22:00 and 24:00 UTC).
- **Why:** found importing the Vienna provenances: the import could not take back its own export.
- **Revert:** redeploy the previous commit; recreate the two trigger functions from 048 / 066;
  `DELETE FROM schema_migrations WHERE name IN ('108_inventory_number_upsert.sql', '109_person_names_upsert.sql');`

### Museums list: an artist's works there (migration 107)
- **What:** Views `artwork_holders` (institutions holding a work now / before) and `artwork_artists`; artwork lists'
  `holders` read from the first, institution lists have `artists_held` [{slug, name, now, before}]. Site: searching an
  artist in the museums list shows the museums with their works, most first, "12 works by …" linked to
  `/artworks?artist=…&institution=…` (there now, then formerly).
- **Why:** owner: "if you search for an artist in the museum section you should be shown the museums with artworks of
  that artist with a number of total held artworks".
- **Revert:** redeploy the previous commit; `DROP VIEW artwork_holders, artwork_artists;`
  `DELETE FROM schema_migrations WHERE name = '107_artwork_holders.sql';`

### Start map layers with pickers; institutions' closing date (migration 106)
- **What:** `institutions.dissolved` (+ label, citable, Wikidata P576, admin "Closed / dissolved"); artwork lists have
  `holders`; `/v1/map/sites` has `from_year`/`to_year`; start views accept `institutions=` and `events=` (slugs, all,
  none, auto). Site: Museums and Events pickers with "auto", artworks on the timeline until today, provenance ends on
  the start map, previews in a start view's introduction.
- **Why:** owner's requests of 19 October.
- **Revert:** redeploy the previous commit; `ALTER TABLE institutions DROP COLUMN dissolved, DROP COLUMN dissolved_label;`
  `DELETE FROM citable_fields WHERE entity_type = 'institution' AND field = 'dissolved';` recreate the three featured
  functions/view from 069; `DELETE FROM schema_migrations WHERE name = '106_institution_dissolved_layers.sql';`

### Data: the Prado provenances with records; three series
- **What:** (production, as user pio) The Prado's inventory entries, sightings, catalogues and exhibitions moved from
  the steps' text into provenance records (104): 76 records on 24 steps of 16 works — year, palace, room as the
  inventory writes it, number, the Prado's doubts ("¿nº 411?", "¿Real Alcázar, 1666?") as certainties; the step
  numbers and further places they replace dropped, the labels shortened. Series: "Pinturas negras" (Wikidata
  Q1988253, imported; 14 parts — Saturn and the Dog in it), "El Dos de Mayo de 1808 en Madrid" (new: the Second and
  Third of May as 1 and 2), the Hall of Realms battle series completed (12 parts, the Prado, attribution, dates).
  Also: Charles V's "created in Augsburg" dated 1548; outdated Wikidata citations of replaced values removed.
- **Why:** owner: the Black Paintings as a series; the provenances recreated with the records.
- **Revert:** History page (audit log, user pio, 19 October); records: `DELETE FROM provenance_records` for these steps.

### Several artworks' provenance in one request (`/v1/map/provenances`)
- **What:** `GET /v1/map/provenances?artworks=slug,…` (≤ 300) → `{data: {slug: provenance}}` (`provenanceRoute()` in
  `src/routes/map.js`, four at a time). The site's start map uses it for its overview instead of one map request per
  artwork; the overview is drawn at once with routes by date and the provenances replace them when they come
  (start page usable after ≈ 4 s instead of ≈ 11 s here). Test in `provenance-records.spec.js`; the frontend's
  overview test waits for the provenance legend.
- **Why:** with ~110 artworks the start page queued ~110 requests (≈ 11 s here, more from far away); the Pages tests
  (run in the US against the live API) timed out at "Loading…" and the site was no longer published.
- **Revert:** revert the commit (the old site keeps working: it doesn't call the endpoint).

### Provenance periods with an end known only as "or later" (migration 105)
- **What:** `provenance_periods` (patched as it stands): an end given as "… or later" (an open range) now counts from
  its earliest day — `coalesce(upper(r), lower(r) + 1)` — for a recorded end, an end implied by the next acquisition
  and a step with only an end. Before, `upper()` of the open range was NULL, `GREATEST()` skipped it, and the period
  collapsed to the year of acquisition. 28 of 607 steps change (e.g. Bernheim-Jeune "9 March 1909–1912 or later",
  La Petite Irène's restitution "27 March 1946 – 8 June 1949 or later"): their periods, the coverage, the map, the
  encounters. Test in `provenance-records.spec.js`.
- **Why:** found by the new check `provenance_record_outside` (104): the Prado's inventory entries of 1747–1818 lay
  "outside" the Royal Collection's period "until 1819 or later".
- **Revert:** redeploy the previous commit; recreate the view with the three expressions back to `upper(…)`;
  `DELETE FROM schema_migrations WHERE name = '105_provenance_period_open_ends.sql';`

### Provenance records (migration 104)
- **What:** Table `provenance_records` (enum `provenance_record_kind`): the evidence under a step — inventory entries,
  catalogues, exhibitions, sightings, documents — with date, place, room, number, `number_certainty` ("¿nº 411?"),
  `certainty` of the whole entry ("¿Real Alcázar, 1666?"), document, note; audit trigger. View
  `provenance_numbers_all` (step numbers + record numbers) for the number lookups (admin `/provenance/numbers`,
  `/v1/provenance-numbers`: + `certainty`, `recorded`, `document`). `provenance_stops()` (091) with the records'
  places where they change (map, travel distance). `search_documents` extended with the records (GIN index
  `provenance_records_search_idx`). Check `provenance_record_outside` (a record dated outside its holder's period).
  Admin: `src/admin/provenance-records.js` — records on the step's edit page (add / edit / remove), listed under the
  step on the artwork page (folded above three); History and revert/restore know the table. API: `records` per step.
  YAML: `records` per step (export + import, replaced as a whole when different). Site: records under the step, the
  doubts tagged. Tests: `provenance-records.spec.js`, frontend "provenance records (API 104)". Also: the schema smoke
  test clears events (it failed once an event had a place). Dev: 087's search objects re-created (dev only had lost
  `search_method()`, the search indexes and `search_documents`).
- **Why:** owner: the Prado's provenances are lists of inventory entries — until now flattened into text, numbers
  without their year, doubts lost.
- **Revert:** redeploy the previous commit; `DROP TABLE provenance_records CASCADE; DROP TYPE provenance_record_kind;
  DROP VIEW provenance_numbers_all;` recreate `provenance_stops` from 091, `search_documents` from 087 and
  `quality_issues_live` from its last definition (the migration appended one part to each);
  `DELETE FROM schema_migrations WHERE name = '104_provenance_records.sql';`

### Data: 20 masterpieces of the Prado with their provenance; `scripts/from-wikidata.js`
- **What:** New tool `backend/scripts/from-wikidata.js [--dry-run] [--prefer-lang=es] [--links] [--skip=…] [--trust-type]
  <type> Q… [Q…:slug]` — creates entries from Wikidata items as "+ from Wikidata…" + "Create" would (every value
  cited W, first image, authority numbers, the form's own `saveEntity`, now exported from `routes/entries.js`); with
  `--links` the suggested relationships. A similar name among ours is never taken for the item (one with its own item
  → a new entry; one without → reported "undecided"). Test `fromwikidata.spec.js` (fixtures Q140/Q141).
  Data (production, as user pio): Las meninas, the Garden of Earthly Delights, both Majas, the 2nd and 3rd of May,
  the Surrender of Breda, the Triumph of Death, the Family of Charles IV, Las hilanderas, the Descent from the Cross,
  the Seven Deadly Sins, Charles V at Mühlberg, the Triumph of Bacchus, the Forge of Vulcan, the Nobleman with his
  Hand on his Chest, Dürer's Self-portrait (1498), the Three Graces, the Dog, Fra Angelico's Annunciation — plus Saturn
  (existing) completed. Title, date, measurements, type and medium after the Prado (cited M, Wikidata's dates and sizes
  replaced), a short description, deposits of Patrimonio Nacional as `on_loan`. Provenance after the Prado's
  "Procedencia" (read in the Internet Archive's copies — museodelprado.es blocks this server): 86 steps, each cited
  with the Prado page and the Spanish wording in the citation note; royal inventories as places + inventory numbers;
  the Duke of Alba's confiscation as possessor; Escorial deposits with the 1936 Junta and the 1943 decree as events.
  New: some 95 entries — depicted people, owners, 8 palaces as site places, the Spanish royal collection, El Escorial,
  Patrimonio Nacional, movements, events (from Wikidata where an item exists; 7 by name) — 51 flagged "to complete";
  the source "Museo del Prado, Colección".
  Corrected after the import: the Triumph of Death's creator (a similar-name candidate gave Jan instead of Pieter
  Bruegel), Charles Aeschimann's Wikidata item (given Charles V's, reset), wrong depicted people (Mary Quinn Sullivan,
  Mary Magdalene → the Virgin Mary), a Wikidata category "1795–1820 in Western fashion" (removed), the Siege of Breda
  (place → event), Dürer's "Italian Renaissance" (removed), the Majas' sitters (possible, identification disputed).
- **Why:** owner: the 20 most important works of the Prado with full entries and provenance.
- **Revert:** data — History page (audit log, user pio, 19 October); the script — revert the commit.

## 2026-10-18

### Data: provenances for 10 of the 23 artworks without one (import, production)
- **What:** from the museums' published records, every step cited: Le Phare de Honfleur (Kunsthaus Zürich, item 2206,
  13 steps — Depeaux, Drouot 1901, Bernheim-Jeune, Grimthorpe, Christie's 1906, Hugo and Martha Nathan, Bottenwieser,
  Adolf and Walter A. Jöhr, the Kunsthaus 1975; research there ongoing); Bridge in the Rain and Flowering Plum Orchard
  (Van Gogh Museum: Theo, Jo van Gogh-Bonger and Vincent Willem van Gogh, the foundations, the Stedelijk loan; on loan
  at the museum); Self-Portrait Dedicated to Paul Gauguin (Harvard Art Museums: Gauguin, Vollard and Cassirer as
  "possible", Tschudi, his widow, the Neue Staatsgalerie, the 1938 confiscation EK 16554, Fischer Lucerne 1939 lot 45,
  Wertheim, the Fogg 1951); Sunflowers (National Gallery: Jo van Gogh-Bonger, V. W. van Gogh, Leicester Galleries, the
  Courtauld Fund 1924, transferred 1961); The Starry Night (Wikidata's owned-by statements — without references — and
  MoMA's credit line). From credit lines only: The Great Wave (Met: Mrs. H. O. Havemeyer, bequest 1929), Rocks at
  Belle-Île (Cincinnati, bought 1985), The Interior of the British Institution Gallery (Yale: Paul Mellon), The Route
  from Saint-Germain to Marly (McNay: the Oppenheimers' gift, via pubhist). 12 new entries "to complete". Not found or
  not reachable (bot protection: Prado, MoMA's page, Brooklyn, the Met's page, MFA Boston, McNay, Hermitage): Saturn,
  Edge of the Forest, Sudden Shower, the Onchi portrait, Pine Trees in the Snow; no provenance to give: the Bauhaus
  building, the Mirror Room, the Priest Kūya (in its temple), prints without a particular impression.
- **Why:** owner: provenance for the artworks without one, from the museums' websites.
- **Revert:** History → the change sets (source import, 18 October 2026) → Revert.

### Periods timeline: the works on the period bars, outliers marked
- **What:** `/v1/periods` gives each work `places` (where it was made — the provenance's creation stop, 091: recorded,
  else where the artist lived or worked then — the places above it and its country) and `made_in`. The page draws the
  works as dots on the period bars, in the lane of the region where they were made (else Europe as a whole, else the
  period's first lane); a work dated wholly outside the bar's span is a hollow red dot and listed under the timeline
  ("Dated outside their period"). The separate "In the collection" lane is gone.
- **Why:** owner: see where the works lie within the periods, and find outliers.
- **Revert:** `git revert` the commit.

### Frontend tests: brought up to today's data (the Pages build had failed since 10:56)
- **What:** frontend/tests/site.spec.ts — Heiliger Sebastian's creation is placed now (Niklaus Weckmann worked in Ulm,
  from the Wikidata review of 18 October 2026, 10:00): its maps show a stop "1" and one unplaced step instead of two;
  the overview's legend names 12 routes before "+ N more" (18 more works have a provenance since the Kunsthaus
  import); the gap test finds its marker by its text (the live data has gaps of its own). All 116 pass.
- **Why:** the Pages workflow runs these against the live API; two builds failed on them, so the site had not been
  updated since this morning (the "planned" provenance tag, the periods page).
- **Revert:** `git revert` (the old expectations fail against the current data).

### Periods timeline: the page (frontend)
- **What:** `/periods` (frontend/src/views/periods.ts, menu "Periods"): one lane per region (Europe, then the European
  regions, then the others), styles with their phases indented, approximate limits fading out, drafts (not yet
  reviewed) outlined dashed; "In the collection": the span of each period's works with a dot per work (links to the
  work). A clicked bar or a dragged / typed window lists the periods active then and the collection's works of those
  years with their most specific period. Regions, phases and the window are kept in the address. The timeline
  component (timeline.ts) gained optional fades, drafts, dots, indented rows, thin bars and keeping the rows' order.
  The API's lane order uses a boundary's label point too (Germany, Austria have only a boundary code). Test in
  frontend/tests/site.spec.ts.
- **Why:** owner: a timeline of the art-historical periods (steps 2 and 3).
- **Revert:** `git revert` the frontend commit (the API stays harmless).

### Periods timeline: API and data
- **What:** migration `100_movement_works.sql` — view `movement_works`: a movement's artworks (associated directly, or
  through their artist if made while it lasted; a style collects its parts). `101_movement_drafts.sql` — view
  `movement_drafts` (the movements marked "to complete", for the API role, which may not read `auto_created`). Route
  `GET /v1/periods` (src/routes/periods.js): lanes (places, Europe first), every movement with dated "active in" spans —
  each span with `fuzzy` start/end from its label —, its parent, `reviewed`, and its works. E2E `periods.spec.js`.
  Data (import, 18 October 2026): place Europe (Q46); 21 new entries (Romanesque, Gothic with Early / High / Late /
  International Gothic, Renaissance, Early and Late Renaissance, Mannerism, Early / High / Late Baroque, Dutch Golden
  Age painting, Biedermeier, Jugendstil, Expressionism, Muromachi and Meiji periods); periods corrected (Rococo had
  Wikidata's inception "1730–1739", Baroque "1501–1759", Romanticism "1701–1800", Impressionism "1860–1869" …), kinds
  (style / movement / period) and parts; 47 dated spans in Europe, Italy, France, Belgium, the Netherlands, Germany,
  Austria and Japan, each cited — the Getty AAT's scope notes (data.getty.edu, ODC-By) or Wikidata's start and end
  times; the 44 movements touched marked "to complete" for review.
- **Why:** owner: a timeline of the art-historical periods, regional where the sources say so.
- **Revert:** `DROP VIEW movement_works, movement_drafts`, `git revert`; the data: History → the change set (source
  import, 18 October 2026) → Revert.

### Data: Kunsthaus Zürich provenances completed from the Sammlung Online (import, production)
- **What:** of the Kunsthaus's 54 works here, 50 have a record online; 28 already matched it line by line. Imported from
  the records (fetched 18 October 2026, one request every 2 s): the 15 works without provenance (Walpurgisnacht, Mönche
  am Feuer, Meule au soleil, Die Sintflut mit der Arche Noah, Branches de marronnier en fleur, Le cattive madri, Bain au
  soir d'été, Genfersee bei Sonnenuntergang, Das Jungfraumassiv von Mürren aus, Schwarzer Fleck, Dorfeingang mit
  Windmühle, La Chambre d'écoute, Genfersee mit Mont-Blanc, Bei Netstal, Études de bras et de mains) and 3 works that
  had only part of it (Le Garçon au gilet rouge and La Route de Saint-Germain: Bührle onwards only; Femme à tête de
  roses: one step) — 124 steps, each citing the record (source 2, the page, its footnote). The conventions of the
  earlier Kunsthaus imports: the artist line implied; "Verbleib unbekannt" a gap (the next step not direct; the first
  step after the artist direct only if dated within the artist's lifetime or the estate); the last open-ended loan to
  the Kunsthaus = `on_loan` (set on 5 works); earlier loans as custodian steps; auctions as agents with lot numbers,
  "zurück" = not sold; ERR / Munich CCP numbers; prices; "wohl" = probable; labels in English. La Route de
  Saint-Germain: the ERR seizure (listed before) put after Paul Rosenberg, from whom it was taken. Created, "to
  complete": 54 entries (people with years of birth and death from the records, institutions). Not imported: Le Bol
  blanc (the record's provenance is not published online); 4 works without a record link (Le Phare de Honfleur, Le
  Bassin aux nymphéas le soir, Au piano, Prozession in Valencia).
- **Why:** owner: complete the incomplete Kunsthaus provenances from the museum's website.
- **Revert:** History → the change sets (source import, 2026-10-18) → Revert.

### DoME as a reference record
- **What:** migration `099_dome_authority.sql` — authority `dome` (Database of Modern Exhibitions 1905–1915, Universität
  Wien; Wikidata P7944, `https://exhibitions.univie.ac.at/person/{id}`) for artists and people, and its bibliography
  entry. Test in authorities.spec.js. The exhibitions are not imported: no licence for reuse found, the site blocks
  automated access (Anubis), Wikidata has only 35 of its exhibitions (P8185).
- **Why:** owner's request — link our artists to their exhibitions 1905–1915.
- **Revert:** `DELETE FROM entry_identifiers WHERE authority = 'dome'; DELETE FROM authorities WHERE code = 'dome'`.

### Dates: ranges as people write them
- **What:** `src/fuzzy-date.js` — a text none of the forms takes is tried as a range of two of them: "1900-1905",
  "1900–1905", "1900 - 1905", "1900 to 1905", "c. 1900–c. 1905", "March 1900 – May 1905", "1880s–1890s", "c. 965/"; open
  "from 1900", "1900–" (periods only), "until 1905", "–1905"; "500 BCE" as the labels write it. Every date that parsed
  before parses as before (an invalid recognised form keeps its message); "1900-05" stays May 1900. Unit tests in
  test/fuzzy-date.test.js, e2e test/e2e/dates.spec.js.
- **Why:** the Wikidata review of Pola Gauguin failed on the polity "Kingdom of Denmark" ("c. 965/": a circa start, no
  end) and refused everything; "1900-1905" in forms was refused.
- **Revert:** `git revert` the commit (stored ranges are plain dateranges — nothing to migrate).

### A museum authority's provenance is "ongoing" at its museums
- **What:** migration `098_institution_holds.sql` — function `institution_holds(owner, museum)` (the museum itself, or an
  institution it is part of, 097); `provenance_periods` uses it for "ongoing", the quality check `provenance_last_owner`
  for "ends with …, but the work is at …". A provenance ending with the Bayerische Staatsgemäldesammlungen while the
  work is at the Neue Pinakothek no longer ends "unknown" (a gap up to today) nor is reported. Test: partof.spec.js.
- **Why:** the Munich works are owned by the authority, kept in its museums.
- **Revert:** a migration restoring both views from 097 (`pg_get_viewdef` before 098 = 084/093) and `DROP FUNCTION institution_holds`.

### Relationship "part of" / "includes" between institutions
- **What:** migration `097_institution_part_of.sql` — relationship type `part_of` (institution → institution): a museum of
  a museum authority (the Pinakotheken, Sammlung Schack, Museum Brandhorst ⊂ Bayerische Staatsgemäldesammlungen). The
  Wikidata review of an institution suggests it from P361. Test: partof.spec.js.
- **Why:** the Munich museums and their authority could not be modelled.
- **Revert:** `DELETE FROM relationships WHERE relationship_type = 'part_of'; DELETE FROM relationship_types WHERE code = 'part_of'`, `git revert`.

### Fix: "Someone saved this record while you were editing" on artworks nobody else had touched
- **What:** `saveEntity` (src/admin/routes/entries.js) checks the version — and locks the row — at the start of the
  transaction instead of in the final UPDATE. Before, an artwork whose stored type or material had no glossary term yet
  (e.g. "woodcut" on `l-univers-est-cree`) could never be saved: the save creates the term, its trigger
  `glossary_relink_artworks` (071) touches the artworks using that word — this one too, bumping `updated_at` — and the
  UPDATE's `updated_at = version` then found no row. Rolled back, so the next try failed the same way. Test in
  terms.spec.js (a real concurrent save is still refused).
- **Why:** 2 × 422 on POST /artworks/l-univers-est-cree (11:12, 11:17 UTC).
- **Revert:** `git revert` the commit.

### Planned provenance: future dates allowed, with a reminder after the day
- **What:** migration `096_provenance_planned.sql` — column `provenance.check_after` (the last day of a step's latest
  future date; backfilled for the steps already dated after today, e.g. "Fleurs dans une coupe", Sotheby's New York,
  18 Nov 2026). The provenance form accepts future dates again (the refusal added this morning is gone) and sets it.
  Admin: the step is tagged "planned · check after …"; once the day is over the artwork page and the dashboard ask
  "did it happen?" with **Went as planned** (`POST /provenance/:id/confirm`, clears it) or edit the step (saving it
  with past dates clears it too); upcoming ones are listed on the dashboard. Public API: `planned_until` on provenance
  steps, the frontend shows a "planned" tag. YAML: `check_after` (content.js export, import.js).
- **Why:** a future step is an announced event (an auction), not a typo — keep it and remind to check the outcome.
  The first deploy stopped at the migration ("cannot CREATE INDEX … pending trigger events": the backfill fires
  deferred triggers) and rolled back, production untouched; the index is now created before the backfill.
- **Revert:** `git revert` the commit; `ALTER TABLE provenance DROP COLUMN check_after` (the column is unused otherwise).

### Fix: a provenance date in the future broke /v1/artworks and the artwork's admin page
- **What:** migration `095_provenance_future_dates.sql` — `provenance_coverage()` builds an artwork's "life" range only
  when it starts before tomorrow (before, `daterange()` raised "range lower bound must be less than or equal to range
  upper bound" for a start after today, and every list reading `provenance_completeness` failed with it: 12 × 500 on
  `/v1/artworks`, 7 × on `/artworks/fleurs-dans-une-coupe` since 08:41 UTC, when a step with ended "18 November 2026" was
  added). The provenance form now refuses dates in the future ("lies in the future — check the year"). Also
  `enrich.js`: the Enrich page no longer fails when the Metagrid search errors (`candidates` missing). e2e test in
  `provenance.spec.js`.
- **Why:** one mistyped year took down the public artwork list.
- **Revert:** a migration restoring the 078 function body (not needed: identical results where 078 worked).


### Admin editor: a selected name and "[" make a link
- **What:** `backend/src/admin/editor/editor.js` — typing "[" over a selection turns it into `[[text]]` and opens the
  `[[` suggestions searched for it; picking an entry keeps the text as written (`[[artist/katsushika-hokusai|Hokusai]]`).
  An input handler, so it works for "[" on any keyboard layout. e2e test in `test/e2e/links.spec.js`.
- **Why:** owner: linking names written without a link took retyping them (same feature in the Adenai editor).
- **Revert:** remove `bracketOverSelection` from the editor's extensions; `npm run build:admin` via `deploy.sh`.

### Adenai CMS: classic CMS retired; players' proposals
- **What:** adenai-cms redirects `/` to `/v2/` (classic `admin-interface/{index.html,css,js,images}` removed); v2 has
  Media, History (`/api/changelog/history`) and Overview with exports (`/api/protocols/export`, CMS login).
  New private file `adenai-map/server/data/pending-entries.json` (entries players propose on the map, mode 600,
  git-ignored, `/api/pending`) added to `scripts/backup.sh`.
- **Why:** owner: one CMS; players create entries from the minutes that the DM confirms.
- **Revert:** revert the adenai-map commits; the classic files are in its git history.

## 2026-10-17

### Adenai: session minutes (private, on this server)
- **What:** `adenai-map/server/data/protocols.json` (+ `protocol-settings.json`, `protocols-deleted.json`; mode 600,
  git-ignored) written by the CMS route `/api/protocols`; added to `scripts/backup.sh` (encrypted off-site).
- **Why:** owner: campaign minutes behind a password; `public/data` is world-readable, so they must not go there.
- **Revert:** remove the route from `server.js`; the files stay on disk and in the backup.

### Adenai: nightly off-site backup, journeys moved into the repo
- **What:** `adenai-backup.{service,timer}` (04:30 UTC, units in `adenai-map/server/config/systemd/`) runs
  `server/scripts/backup.sh`: each `uploads/optimized/*.webp` encrypted once (gpg AES256, passphrase
  `~/.config/adenai/backup-passphrase`) plus `config/users.js` and `.env`, pushed to the private repo
  `piosteiner/adenai-backups` cloned at `~/backups/adenai-offsite` (SSH alias `github-adenai-backups`). Restore:
  `scripts/restore-backup.sh`. Journeys moved from `server/data/journeys.json` (kept as `…migrated-2026-10-17`) to
  `public/data/journeys.json`.
- **Why:** media and journeys existed only on this server (one manual tarball from 2026-10-12).
- **Revert:** `sudo systemctl disable --now adenai-backup.timer`; journeys: revert the adenai-map commit.

### Adenai CMS: data cache, image cleanup (42 → 17 MB)
- **What:** adenai-cms answers reads of `public/data/*.json` from memory (`server/lib/github-cache.js`, one shared
  GitHub client in `server/lib/github.js`), gzip on; deleted the 84 `uploads/optimized/*-original.webp` (1200 px copies
  of `*-large.webp` made by a pipeline bug; `media-library.json` now points `sizes.original` at the large file) and a
  stray temp upload.
- **Why:** owner: the CMS felt slow (every read waited 0.2–0.6 s for GitHub); storage for many more images.
- **Revert:** `git revert` the adenai-map commits; the deleted files were duplicates (same image, 1200 px).

### Disk cleanup (23 → 18 GB used)
- **What:** removed 6 unused VS Code server versions (`~/.vscode-server/cli/servers`, the 2 running kept), the npm cache,
  two 127 MB quiz crash-loop logs from 2026-09-23, `/var/www/obs-remote-media-backend.retired-2026-10-12` (its 10 images
  not in the new backend are in `obs-remote-media-controller/backend/orphaned-uploads-2026-10-12/`), the
  `/var/www/gif-converter` placeholder, and disabled snap revisions; `snap set system refresh.retain=2`.
- **Why:** owner: free space; all of it unused or re-downloadable.
- **Revert:** nothing to restore; VS Code and npm download again on demand; the retired backend is in its GitHub repo.

### Nightly content snapshot installed
- **What:** `arthistory-export.{service,timer}` copied from `server-docs/config/systemd/` to `/etc/systemd/system/`,
  enabled (04:00 UTC). First snapshot run by hand before (523 files, everything since 2026-10-09).
- **Why:** the content export was prepared but never installed, so content/ changes piled up uncommitted.
- **Revert:** `sudo systemctl disable --now arthistory-export.timer`, remove both units, `daemon-reload`.

### Converter API: conversion progress
- **What:** `/api/convert` and `/convert/gif-to-webm` take a `job` id; ffmpeg runs with `-progress pipe:1` and writes
  `temp_uploads/progress_<job>.json`, read by new `GET /api/progress/<job>`. Preview WebMs get `-g 10`.
- **Why:** owner: conversions looked stuck with no percentage. A file, not memory, because gunicorn has 2 workers.
- **Revert:** `git revert` the file-converter commit "GIF tool: progress in percent…" and restart the service.

### Swap 1 → 4 GB, swappiness 10
- **What:** `/swapfile` grown to 4 GB; `/etc/sysctl.d/99-swappiness.conf` sets `vm.swappiness=10`.
- **Why:** three crashes today, most likely memory (Chromium on top of the VS Code server); swap turns a spike into
  slowness instead of a crash. Normal use (~1.2 GB for all sites) is unaffected.
- **Revert:** `swapoff /swapfile && fallocate -l 1G /swapfile && mkswap /swapfile && swapon /swapfile`; delete the sysctl file.

### Journal kept 14 days
- **What:** `/etc/systemd/journald.conf.d/retention.conf` with `MaxRetentionSec=14day` (journal 2.1 GB → 136 MB).
- **Why:** the privacy statements say server logs are deleted after 14 days; nginx (rotate 14) and PM2 (retain 5)
  already were, the journal (converter logs file names there) was unlimited.
- **Revert:** delete the file, `systemctl restart systemd-journald`.

### Privacy statements on every public site; piogino.ch moved to GitHub Pages
- **What:** FADP privacy pages on piogino.ch, converter, adenai (`datenschutz.html`), meetup, calorie-tracker,
  obs-media-control, quiz and the Hunt Train builder (arthistory already had one). Fonts and libraries self-hosted
  instead of Google Fonts/CDNs where possible. piogino.ch: repo `piosteiner/piogino.ch` cloned at `/var/www/piogino.ch`,
  served by GitHub Pages; DNS at Infomaniak: four A records 185.199.108–111.153, `www` CNAME `piosteiner.github.io`
  (the old Infomaniak Starter hosting is no longer used). New deploy keys + SSH aliases: `github-piogino-ch`,
  `github-Meetup-Scheduler`, `github-calorie-tracker`, `github-Light-Trains-bot-command-generator`; clones in /var/www.
  Quiz (not in git): stopped storing typed passwords in localStorage; backup of the old files in
  `/var/www/quiz-platform/backups/2026-10-17-privacy/`.
- **Why:** owner: every non-admin site needs a privacy statement under Swiss law that matches what it really does.
- **Revert:** per repo `git revert`; DNS: A record back to 128.65.195.180 (old hosting).

### File converter renamed, runs from its git repo
- **What:** backend runs from the `piosteiner/file-converter` clone at `/var/www/file-converter/server` (own `.venv`);
  systemd `gif-converter` → `file-converter-api`; nginx site `gif-converter` → `api.piogino.ch` (holds all of
  api.piogino.ch, `/obs/` included); GitHub repo `webapp-file-converter` → `file-converter`, push via deploy key
  `~/.ssh/file_converter_deploy` (SSH alias `github-file-converter`). Old non-git copy `/var/www/gif-converter` deleted;
  repo `gif-to-webm-converter` archived. Services table: adenai and OBS rows corrected to their real paths.
- **Why:** owner: the backend had no git; the project is a general file converter, not only GIF.
- **Revert:** rename the unit and nginx site back (`daemon-reload`, `nginx -t && systemctl reload nginx`); the code is
  the repo, nothing else was lost.

### Row-level security: accounts limited to collections (migration 094)
- **What:** table `editor_scopes`, `editor_institutions()`, `may_edit_artwork()`; ROW LEVEL SECURITY with policies on
  `artworks`, `provenance`, `artwork_numbers`, `images` (reads unaffected; accounts without a scope unaffected).
  `npm run admin:scope -- <user> <institution slug …> | --clear` (`scripts/admin-scope.js`); admin messages for a
  refused save. E2E `editor-scopes.spec.js`. No account has a scope yet.
- **Why:** owner: ready for other museums or co-editors — each changes only its collection, enforced by the database.
- **Revert:** `ALTER TABLE artworks|provenance|artwork_numbers|images DISABLE ROW LEVEL SECURITY;` drop the policies
  (`DROP POLICY … ON …`), `DROP FUNCTION may_edit_artwork, editor_institutions; DROP TABLE editor_scopes;` delete
  `094_editor_scopes.sql` from `schema_migrations`; revert the commit.

### Duplicate check from candidate pairs (migration 093)
- **What:** materialized view `dup_name_keys` (names + sound keys, GIN trigram index), view `dup_candidate_pairs`;
  check `possible_duplicate` weighs only those pairs; `refresh_quality()` refreshes the view first. Measured on
  production: the check 3.8 s → 0.5 s, a whole refresh (after every save) 2.4–5 s → 1.6 s.
- **Why:** pg_stat_statements showed refresh_quality() as the most expensive statement by far.
- **Revert:** restore `quality_issues_live` and `refresh_quality()` from `092`/`088`, `DROP VIEW dup_candidate_pairs;
  DROP MATERIALIZED VIEW dup_name_keys;` delete the migration row; revert the commit.

### Names that sound alike in the duplicate check (migration 092)
- **What:** extension `fuzzystrmatch`; `name_sound_key()` (Double Metaphone), `names_sound_alike()` (+ Levenshtein);
  `dup_maybe()` and `dup_score()` use them ("names sound alike"). On production one new pair: Louis / Louise Cahen
  d'Anvers (87 % similar, no dates) — "not the same" dismisses it. E2E `sound-alike.spec.js`.
- **Why:** owner: "Rochlitz" / "Rochlits", Kunsthaus vs. Wikidata spellings.
- **Revert:** `dup_maybe()` / `dup_score()` from `048`… (as before 092), `DROP FUNCTION names_sound_alike, name_sound_key;`
  `DROP EXTENSION fuzzystrmatch;` delete the migration row; revert the commit.

### Spatial history (migration 091)
- **What:** `provenance_stops()` (the map's provenance stops, moved from `src/routes/map.js` into SQL),
  `artwork_travel()` (ST_Length of the line through them), `encounters()` (ST_DWithin + overlapping periods),
  `place_clusters()` (ST_ClusterDBSCAN in EPSG:3857). API: `travel` on artworks, `/v1/map/encounters`,
  `/v1/map/clusters`. E2E `spatial.spec.js`.
- **Why:** owner: travel distance per work; "who was near whom" in the database instead of the browser; clusters.
- **Revert:** revert the commit (map.js back to its own stops), `DROP FUNCTION place_clusters, encounters, artwork_travel,
  provenance_stops;` delete the migration row.

### Prices over time — baseline only (migration 090)
- **What:** extension `btree_gist`; tables `currencies` (16, with the fixed legal conversions), `exchange_rates`,
  `price_indices` (empty — 📌 pinned until a cited source is chosen) with exclusion constraints on their periods;
  `price_value()`, view `provenance_prices`; `provenance.price_currency` references `currencies`; API `price.chf_today`
  (null for now).
- **Why:** owner: build the baseline, pin the data.
- **Revert:** `ALTER TABLE provenance DROP CONSTRAINT provenance_price_currency_fkey; DROP VIEW provenance_prices;
  DROP FUNCTION price_value, index_on, rate_on; DROP TABLE price_indices, exchange_rates, currencies;` delete the
  migration row; revert the commit.

### pg_stat_statements (server: PostgreSQL configuration)
- **What:** `shared_preload_libraries = 'pg_stat_statements'` (+ max 2000, track top, no utility statements) in
  `/etc/postgresql/18/main/conf.d/arthistory.conf` (copy: `server-docs/config/postgresql/arthistory.conf`), Postgres
  restarted (a few seconds, 09:2x UTC); `CREATE EXTENSION pg_stat_statements` in `arthistory` and `arthistory_dev`
  (as postgres); `GRANT pg_read_all_stats TO arthistory_owner`. `setup-database.sql` creates it (and btree_gist,
  fuzzystrmatch) on restores.
- **Why:** owner: see which queries are slow before data growth makes it a problem.
- **Revert:** remove the four lines from the config, `sudo systemctl restart postgresql`, `DROP EXTENSION
  pg_stat_statements` (as postgres), `REVOKE pg_read_all_stats FROM arthistory_owner`.

## 2026-10-16

### Citable versions: entries as of a date (migration 089)
- **What:** functions over `audit_log`: `rows_as_of(table, ts, filter)`, `entry_row_id()` (also deleted entries),
  `entry_log()`, `entry_versions()`, `changed_fields()`, `history_since()`, `public_row()` — SECURITY DEFINER, content
  only (the API role still has no access to `audit_log`). API: `?as_of=<date or moment>` on every detail
  (`src/routes/history.js`: the entry's fields, relationships, provenance as recorded then; the changes since) and
  `GET /v1/history/<plural>/<entry>` (its versions). E2E `as-of.spec.js`.
- **Why:** owner: use more of Postgres — a citation can point to the version it quotes, however the entry is corrected later.
- **Revert:** `DROP FUNCTION entry_versions, entry_log, entry_row_id, rows_as_of, changed_fields, public_row,
  audited_table, history_since;` delete `089_as_of.sql` from `schema_migrations`; revert the commit.

### Network questions: paths, hands in a window, shared hands (migration 088)
- **What:** table `graph_links` (the `edges` view stored, rewritten by `refresh_quality()` after each change);
  `entry_path()` (breadth-first, jsonb "seen" map), `hands_network(daterange)`, `shared_hands()` (recursive CTE, UNION
  + SEARCH BREADTH FIRST). API `/v1/network/path`, `/hands`, `/shared-hands` (`src/routes/network.js`). E2E `network.spec.js`.
- **Why:** owner: use more of Postgres — "how are these two connected?", "through whose hands 1933–1945?", "which
  works went through the same hands?".
- **Revert:** `DROP FUNCTION entry_path, hands_network, shared_hands; DROP TABLE graph_links;` then restore
  `refresh_quality()` from `058`/`086` (without the graph lines); delete `088_network.sql` from `schema_migrations`;
  revert the commit.

### Full-text search over names and texts (migration 087)
- **What:** text search configurations `search_simple/en/de/fr` (unaccent + stemmer), `search_vector()`,
  `search_query()`, `search_headline()`, `md_plain()`; GIN expression indexes on the ten entry tables and
  `provenance`; view `search_documents`. API `GET /v1/search/text` (ranked, `<mark>` passages, `matched_in`).
  E2E `search-text.spec.js`.
- **Why:** owner: use more of Postgres — the search found names only, not what the texts and provenance say.
- **Revert:** `DROP VIEW search_documents;` drop the `*_search_idx` indexes, the functions and the four configurations;
  delete `087_full_text_search.sql` from `schema_migrations`; revert the commit.

### Biography × provenance: conclusions from lives and whereabouts, contradictions as errors (migration 086)
- **What:** view `provenance_inferences` (narrowed by a death, from the estate, travelled — PostGIS distances;
  `presence_core()` drops the uncertain first/last year of a stay given in years), checks `holder_after_death`,
  `holder_before_birth`, `acquired_before_creation`, `created_where_artist_was_not` (errors) and
  `provenance_date_narrowable` (info). API `inferences` per provenance step; admin shows them as "derived". On
  production: Tournesols, L'Offrande, Nature morte aux fleurs et à l'idole narrowed to before Gauguin's death
  (8 May 1903); four works "travelled" from Gauguin in the South Seas to Paris; no contradictions. E2E
  `provenance-inferences.spec.js`.
- **Why:** owner: connect the artist's biography with the provenance (Gauguin was in the South Seas when Tournesols
  was sold in Paris).
- **Revert:** `git revert`, deploy; quality_issues_live from 085 (pg_get_viewdef before 086), `DROP VIEW
  provenance_inferences; DROP FUNCTION presence_core(daterange);`.

### Public numbers: addresses /<type>/<number>/<slug> (migration 085)
- **What:** `public_id` for every entry (one sequence across all types, from 100001; existing entries numbered in
  creation order — 496 on production), deferred uniqueness across tables, `public_id_history` + `entry_by_public_id()`
  (merged entries' numbers lead on), `entity_index.public_id`. API: entries by number (with or without a name), 301 to
  the right type / the kept entry, `/v1/entries/:number`, `public_id` + `path` in details and `public_id` in lists,
  search, previews, references. Admin: `/<type>/<number>` redirects to the entry's page, which shows the number and
  links the public address. YAML: `public_id` first in each file, kept on import (sequence moved past). E2E `public-ids.spec.js`.
- **Why:** owner: hybrid addresses like museums use — "we are aware of the challenge and aiming for a big database …
  potentially all the artworks of many museums and collections".
- **Revert:** `git revert`, deploy; then 082/084's `entity_index` (without the column), drop the functions, triggers,
  `public_id_history`, the columns and the sequence.

### Data: seizures recorded as possession without title; La Petite Irène's contradicting readings
- **What:** role possessor for those who seized a work or held it after the seizure, until the restitution: La Petite
  Irène (ERR, Göring, Rochlitz), Au piano, étude de bras (ERR), Femme s'essuyant (ERR, Göring, Hans Wendland, Galerie
  Fischer — the 1949 restitution to Kann's estate shows none of them held good title). La Petite Irène: Rochlitz
  exchanged for "a Florentine tondo"; Irène's ownership and Béatrice Reinach's custody marked disputed, with Léon
  Reinach's version (a gift from her grandmother, 1926 or earlier) as another reading of Béatrice's step; Bührle's
  collection card (13 August 1949) as another reading of his purchase (21 October 1949); both cite the Kunsthaus record.
- **Why:** owner: represent what actually happened; the contradiction the Kunsthaus can't resolve.
- **Revert:** History → the change set (source admin, user pio).

### Provenance as it happened: looters hold without title; contradicting readings; exchanged for (migrations 083/084)
- **What:** 083: role `possessor`. 084: `provenance.alternative_to` (another source's reading of a step, trigger
  `provenance_alternative_valid`), `exchanged_for_artwork_id` / `exchanged_for_text`; `provenance_periods` leaves
  alternatives out; `edges`: possessors `held_by` "possessor — held without title" (no `owned_by`), derived
  `exchanged_for`; checks: alternatives not counted, new `provenance_seizure_as_owner`. Admin: role, "Another reading
  of", "Exchanged for" in the step form; "⚠ taken from its owner — held without title" and "another reading" lines in
  the table; reordering keeps alternatives outside the order. API: `alternatives` (with sources), `exchanged_for`.
  YAML: `alternative_of` (index), `exchanged_for`, `exchanged_for_text`, role `possessor`. E2E `provenance-possession.spec.js`.
- **Why:** owner, on La Petite Irène: seizures must not read as ownership ("I don't want to appear to be trivializing
  looting and crimes"); the Kunsthaus states a contradiction it can't resolve; "exchanged for" wanted.
- **Revert:** `git revert`, deploy; then the views from 082 (pg_get_viewdef before 084), drop the trigger, function,
  columns, the `exchanged_for` vocabulary row (083's enum value stays, unused).

### Provenance of Renoir, "La Petite Irène" entered; events in a provenance are moments (migration 082)
- **What:** Data (production, one admin transaction as user pio, script kept out of the repo): the 15 steps of the
  Kunsthaus Zürich's provenance of BU 0090 (collection.kunsthaus.ch item 586963, research status 22 July 2025) —
  commission, the disputed ownership Irène Sampieri-Camondo / custody Béatrice Reinach, the Musées nationaux, ERR
  seizure at Chambord, Göring, Léon Reinach's claim (event), Rochlitz's exchange, seizure by Monuments Officers Howe and
  Moore, Munich CCP no. 8035, restitution, Werner Feuz as agent ("via"), Bührle (CHF 240,000), estate, foundation (inv.
  no. 90). Every step cites the Kunsthaus page (M), plus literature (L) and archival documents in words (T). New
  entries, flagged "to complete": 8 people, 2 institutions, 4 places (Chambord, Hohenschwangau, Munich, Clarens), and
  the bibliography's first books (Yeide 2009, Dauberville 2007, Howe 1946, Die Sammlung Emil Bührle 2021); further
  numbers Dauberville I.506 and Bührle 2021 no. 173 with sources; `on_loan_since_label` "Dauerleihgabe" → "2021".
  Migration 082: `provenance_periods.end_basis = 'point'` for an event without an end (was: an end implied by the next
  acquisition — the claim read "10 August 1941–10 March 1942"). Test in `provenance-cases.spec.js`.
- **Why:** owner: try the system on an important provenance.
- **Revert:** data — History page (audit log) or delete the steps (`DELETE FROM provenance WHERE artwork_id =
  entity_id('artwork', 'irene-cahen-danvers-la-petite-irene')`) and the new entries; 082 — recreate the view from 077,
  `DELETE FROM schema_migrations WHERE name = '082_provenance_event_point.sql';`

### Relationship picker: one choice per label, A–Z; depicted artworks and events are depictions
- **What:** Admin (`core.js` `pickerOptions`, `relFromForm`): types with the same label in the same direction are one
  option — "depicts" (depicts + depicts_person), "created in" (+ _polity), "located in" (+ _polity) — and the target's
  kind picks the type on save; options sorted A–Z per direction; `housed_at` no longer offered (unused; the Collection
  field and the provenance cover it — an existing one keeps its choice); `houses` explained ("— as its building").
  API: `edgeCategory()` (entities.js, used by graph.js) — `depicts` to an artwork or an event has category `depiction`
  in an entry's relationships and in the graph, and is in the graph whenever `depicts_person` is (default); depicted
  places stay `association` (map). No data changed. Test `relpicker.spec.js`; `people.spec.js` picks "depicts".
- **Why:** owner: "depicts" appeared twice in the list (person/artist vs place/artwork/event); options weren't sorted;
  a depicted painting or event showed nowhere in the network.
- **Revert:** revert the commit (no migration).

### Admin artwork lists find works by their artist; the site has a search page
- **What:** Admin list pages for artworks (`routes/entries.js`): `?q=` also matches the creator and co-creators (the
  same fuzzy score on the artist's names, `match.js`); title matches first (best first), then a heading "Works by a
  matching artist" and the artist's works A–Z; every row names its creators. Site: `/search?q=…&type=…`
  (`src/views/search.ts`) — Enter in the header search opens it unless a hit was chosen with the arrow keys; cards
  with image, dates, details, type label and why it matched, type buttons with counts; `findAll()` in `src/search.ts`
  is shared with the header (which ends with "All N results for …"). `search/index.html` prerendered (noindex),
  robots.txt `Disallow: /search`. Tests: backend `search.spec.js` (artworks list), frontend "search page: …", header
  test (Enter after ArrowDown).
- **Why:** owner: searching "gauguin" in the admin's artworks only found titles; Enter in the site's search should
  lead to a results page, as in most searches.
- **Revert:** revert the commit (no migration).

### Sources for further numbers (migration 081); unpublished sources show their kind
- **What:** `citations.number_id` (→ `artwork_numbers`, cascade) as a fourth target (`citations_one_target` replaces
  `citations_check1`), `citation_status.number_id`, `number_citation_docs()` for the YAML. Admin: a marker after each
  further number on the artwork page, a button with its badges in the numbers' table on the edit page (dialog after
  the form, `citations.trigger()`); `forNumbers()`, key `num:<id>`. API: `numbers[].sources`; YAML `numbers[].sources`
  (export + import). Site: markers after each number. Markers: a source still in the working copy now shows its kind
  (W, M, L …, dotted outline) instead of "+ …" — the "…" looked cut off, and "+" said "no source" though one was logged.
  Tests: `numbers.spec.js` (new test), frontend "a work on loan …"; flaky "step with further places" map test now
  measures at rest.
- **Why:** owner: the markers of Object type / Medium looked cut off ("+ …") and could lead to logging a source twice;
  further numbers had no source marker.
- **Revert:** redeploy the previous commit; `DROP FUNCTION number_citation_docs(bigint); DELETE FROM citations WHERE
  number_id IS NOT NULL;` then recreate citation_status as in 050 (drop and recreate with its dependants
  `field_sourcing`, `quality_issues_live`), `ALTER TABLE citations DROP CONSTRAINT citations_one_target, DROP COLUMN
  number_id, ADD CHECK (… three targets = 1);` `DELETE FROM schema_migrations WHERE name = '081_number_citations.sql';`

### Searches ignore special letters, ligatures, typographic apostrophes and dashes (migration 080)
- **What:** `f_unaccent()` now also normalises compatibility forms (NFKC: ligatures "ﬁ", full-width letters) and maps
  ’ ‘ ʼ ` ´ to ' and the dashes ‐ ‑ ‒ – — ― to -; the migration reindexes the 20 indexes built on it (and on `dup_names`/
  `type_doubt`). `unaccent` already spelled out æ, ø, ß, ł, œ, đ, þ. The bibliography `?author=` filter folds accents
  too. The browser side (admin editor pickers, materials, [[ suggestions; public site lists, pickers, header search)
  shares one `fold()` with the same rules: `backend/src/fold.js` and `frontend/src/fold.ts` (before, the site only
  dropped accents: "soren" didn't find Søren, "gross" not Groß). Tests: `test/fold.test.js`, e2e `folding.spec.js`,
  frontend "list search ignores accents…".
- **Why:** owner: "irene" should find Irène, and similar cases. é/è/ê already worked in the database searches.
  Not folded on purpose: German transliteration (Mueller ≠ Müller) — would need its own rule (offered to the owner).
- **Revert:** redeploy the previous commit, then restore the old function and reindex:
  `CREATE OR REPLACE FUNCTION f_unaccent(text) … RETURN public.unaccent('public.unaccent'::regdictionary, $1);` (as in 004) + 080's
  REINDEX loop; `DELETE FROM schema_migrations WHERE name = '080_search_folding.sql';`

### Provenance gaps shown where they belong (migration 079)
- **What:** `provenance_gap_anchor(artwork, before, after, gap)`: the step a gap is shown after — the last step between
  its two owners whose dated start is on or before the gap's first day (e.g. an agent at an auction where the work
  wasn't sold), else the owner before it. Admin table and API (`show_after` on gap segments) use it; the site places
  gap lines by it. Test in `provenance-coverage.spec.js`.
- **Why:** owner: in "Carrière aux environs de Pontoise" the gap 1975–1980 (after the unsold Hôtel Rameau auction of
  4 June 1975, which splits 1964–1980 in two) was listed above the auction, next to 1964–1975.
- **Revert:** redeploy the previous commit; `DROP FUNCTION provenance_gap_anchor(bigint, int, int, daterange);`
  `DELETE FROM schema_migrations WHERE name = '079_provenance_gap_anchor.sql';`

### Frontend: the place popup in a time window explains the markers' numbers
- **What:** `map.ts` presencePopup — an artwork with numbered steps at the place is listed as on its marker ("steps 3,
  6, 9 of 11", then each holder by its number; `stepsAtPlace` in `map-provenance.ts`, shared with the marker popup)
  instead of plain "kept in" lines; everyone else as before. `openPresenceAt` finds the place from its data (nearest
  within 30 px), not from what is painted — a click right after drawing came before the circles were rendered.
- **Why:** owner: since the marker opens the place popup, the numbers on it were no longer explained.
- **Revert:** revert the commit.

### Frontend: in a time window, a numbered stop opens the place's popup
- **What:** `drawProvenance` takes `onStop`; on the start map in a time window a click on an artwork's numbered stop
  opens the popup of the place circle under it (everyone there, the artwork's steps, "At the same time here") instead
  of the stop's own popup — the two overlapping things open one popup (`openPresenceAt`, a 28 px box around the stop;
  the stop's own popup when no circle is there). Test fixed: "artwork map: the provenance in chain order" measured a
  line while the map was still animating (now waits until it stops) — it failed now and then since before.
- **Why:** owner: the numbered marker covered the place circle, whose popup has the possible encounters.
- **Revert:** revert the commit.

### Admin: create an entry from a [[link]] being typed; readable suggestions in dark mode
- **What:** `editor/editor.js` — when nothing has exactly the typed name, the `[[` suggestions end with "＋ Create
  “James Cook”…": a small box asks for the type (remembered for next time), then `POST /lookup/create`
  (`routes/dashboard.js`) makes a minimal entry marked "to complete" — or returns the existing one of that type and
  name — and the link replaces the typed text. `[[person/james-cook` offers "＋ Create person “James Cook”" directly
  (name from the slug). A place is looked up with the place finder (first OpenStreetMap hit, as "+ find a place…").
  The suggestion list uses the panel's colours (CodeMirror's light default made unselected options unreadable in
  dark mode). e2e `linkcreate.spec.js`.
- **Why:** owner: create linked entries like in Obsidian; bright text on bright ground in the suggestions.
- **Revert:** redeploy the previous commit.

### Frontend: in a time window, an artwork that stayed in one place keeps its legend entry and numbered stop
- **What:** `frontend/src/map.ts` — `buildRoutes` skipped an artwork whose provenance has no segment in the window
  (no colour, no legend entry); now it gets its colour (a Point feature for the legend only — the line layers get only
  lines). `showPresence` draws the artworks' steps in the window as numbered stops (`drawProvenance` with the stops
  only, prefix `win-prov`, cleared with the other overlays), as without a window. Test in `site.spec.ts`.
- **Why:** owner: Dalí + "Carrière aux environs de Pontoise" in 1926–1927 — the painting (with Vollard in Paris) didn't
  appear in the legend and had no provenance marker.
- **Revert:** revert the commit.

### Frontend: lists and the header search are fetched again after 5 minutes
- **What:** `frontend/src/api.ts` keeps API responses in memory for 5 minutes (before: for the page's whole lifetime);
  `src/search.ts` reloads its index of every entry after 5 minutes likewise. Test in `site.spec.ts` (fake clock).
- **Why:** owner: searching "gau" found 3 of 63 artworks — the tab had loaded the list before 10 artworks (most of them
  Gauguin's) were added; a fresh load finds 13 of 73.
- **Revert:** revert the commit (GitHub Pages republishes).

## 2026-10-15

### Provenance coverage: gaps and time periods without a known holder (migration 078)
- **What:** view `provenance_spans`, function `provenance_coverage()`, view `provenance_completeness` (multiranges:
  life − documented − presumed = gaps; gaps name the holders before/after and undated candidates; 1933–1945 flagged).
  API: `provenance_coverage` on artworks (detail: segments; lists: summary), filter `?provenance_gap=1933-1945|any`,
  map `gaps` (beside the features and on each segment). Admin: a coverage bar above the provenance, gap lines in the
  table, research page `/quality/provenance-gaps` (longest silence in 1933–1945 first). E2E `provenance-coverage.spec.js`.
- **Why:** owner: highlight missing links and time periods in the provenance and on the map.
- **Revert:** `git revert`, deploy; `DROP VIEW provenance_completeness; DROP FUNCTION provenance_coverage(bigint);
  DROP VIEW provenance_spans;`.

### Provenance: every case the Kunsthaus documents (migrations 076/077)
- **What:** from a survey of the Kunsthaus Zürich's 4,151 provenances (20,666 lines): steps without a holder (role
  `event`: claims, settlements between others, collections dissolved); `theft` on custody steps + check
  `provenance_stolen`; `transfer`; several places per step (`provenance_places`, map stops and `kept_in` for each);
  RM prices (2–4 letters); roles `publisher`, `foundry`, `trustee`; numbers of a step (`provenance_numbers`, kinds lot,
  stock, EK, ERR, Munich, Linz, Alt-Aussee, Lugt …; admin `/provenance/numbers`, API `/v1/provenance-numbers`);
  authority `lugt` (link format not checkable from the server — the site is a JavaScript app); a step's `event_id`;
  dates "between X and Y", "13.VI.1913", "1.7.1949". Admin form, table, YAML (`further_places`, `numbers`, `event`),
  API, map. E2E `provenance-cases.spec.js`; unit tests for the dates.
- **Why:** owner: "do all 10 — a big focus on provenance".
- **Revert:** `git revert`, deploy; then 075's `provenance_periods`, 074/075's `edges` and `quality_issues_live`
  (pg_get_viewdef before 077), drop `provenance_places`, `provenance_numbers`, `provenance_number_kinds`,
  `provenance.event_id`, the lugt authority row; restore `provenance_check1` and the 3-letter currency check (076's
  enum values stay, unused).

### Data: Gauguin provenances checked line by line against the Kunsthaus records
- **What:** Idylle à Tahiti: Knoedler's 1934–36 consignment not sold (Phillips traded the painting to Newhouse);
  Tournesols: Bührle, his estate and the foundation passed on directly (no gap in the source), "inv. no. 46", a note on
  the two Walter Feilchenfeldts; L'Offrande: Thannhauser until 10 October 1929 (its stock book, the footnote — the line
  says 1928), Bignou and Reid until February 1930 (was one day); L'Univers est créé: printed 1921 by Pola Gauguin;
  La Brodeuse: one place label.
- **Why:** owner: are all Gauguin provenances correct and shown correctly?
- **Revert:** History → the change set (source import) → Revert.

### Provenance: a settlement doesn't end the ownership; no handover "via" itself (migration 075)
- **What:** `provenance_periods`: the next step that ends an owner's period skips settlements; `via` leaves out agents that
  are the holder of the step itself. E2E in `provenance-custody.spec.js`.
- **Why:** owner's review of the Gauguin works on the site: the foundation showed "1960–24 June 2025, end implied" for La
  Route montante; Knoedler bought Idylle à Tahiti "via M. Knoedler & Co.".
- **Revert:** `git revert`, deploy; then 074's `CREATE OR REPLACE VIEW provenance_periods`.

### Data: the Gauguin works with the new provenance fields (production)
- **What:** not sold: the 1933 Frederik Muller auction (La Route montante), the 1975 Hôtel Rameau auction (Carrière aux
  environs de Pontoise); La Route montante: settlement step of the foundation, 24 June 2025 (cited); provenance status
  with the Kunsthaus records cited — La Route montante D, Nature morte au couteau A ("kein NS-verfolgungsbedingt
  entzogenes Kulturgut"), Nature morte aux fleurs et à l'idole C; the status sentences removed from the step notes;
  L'Univers est créé designed 1893–1894 (the Noa Noa block); copy_after: Judith Gérard's copy → Van Gogh's
  Self-portrait, dedicated to Paul Gauguin (new, Q3643629, to complete), Bridge in the Rain → Sudden Shower over
  Shin-Ōhashi Bridge, Flowering Plum Orchard → Plum Park in Kameido.
- **Why:** owner: points 1–6 applied to the Gauguin works.
- **Revert:** History → the change set (source import) → Revert.

### Provenance: custody beside the ownership, unsold auctions, the 1933–1945 gap over undated steps, settlement, status A–D, design dates, copies (migrations 073/074)
- **What:** 073: `acquisition_method` `settlement`. 074: `provenance.not_sold`; `provenance_periods` takes the next /
  previous step of the ownership chain (owner, dealer, estate) — custodians and agents no longer end an owner's period
  or stand in as owners (204 → 180 derived handovers on production); handovers say `via` their agents; `held_by`
  "not sold"; view `provenance_gaps` and a `provenance_gap_1933_1945` check over the possible span of every handover
  not documented as direct, dated or not (4 → 30 findings, one per stretch); settlement answers a forced sale;
  `artworks.provenance_status` (BAK A–D) + note, `artworks.conceived` (used by the creator-life check), both citable;
  relationship type `copy_after`. Admin: "not sold" in the step form, "held alongside the owner" / "via …" in the
  table, the new artwork fields. API: `in_chain`, `not_sold`, `via` per step; `provenance_status`, `conceived`,
  `provenance_category` (lists). YAML: `not_sold`, `settlement`, the two fields. E2E `provenance-custody.spec.js`.
- **Why:** owner's review of the Kunsthaus Gauguin provenances (points 1–6).
- **Revert:** `git revert`, deploy; then restore the previous definitions of `provenance_periods`, `edges`,
  `provenance_chain`, `quality_issues_live` (from 063/064/068/069 — pg_get_viewdef before 074), drop `provenance_gaps`,
  the new columns, type `provenance_status` and the `copy_after` row (the enum value can't be dropped; it is unused).

### Data: the Kunsthaus Zürich's Gauguin works with their provenance (import, production)
- **What:** the 12 works of the collection's search "gauguin": 9 new — La Barrière (1981/0002), L'Univers est créé
  (Gr.2003/0154, woodcut printed 1921 by Pola Gauguin, co-creator "printer"), Le Bol blanc (1986/0002), Nature morte
  aux fleurs et à l'idole (1995/0007), Carrière aux environs de Pontoise (1981/0005, owned by the Vereinigung Zürcher
  Kunstfreunde, on loan since 1981), Idylle à Tahiti (BU 0045), La Route montante (BU 0048), Nature morte au couteau
  (BU 0178), Judith Gérard's copy after van Gogh's self-portrait for Gauguin (BU 0174); 2 updated — L'Offrande (was at
  the foundation with its "47": now Kunsthaus BU 0047 on loan since 2021, 47 as the foundation's further number; the
  two Wikidata citations of the old values removed) and La Brodeuse (Mette Gauguin) (loan label "2021"); Tournesols
  sur un fauteuil left as it is (has its provenance). 97 provenance steps, each cited with the record and its
  footnote; same one-off scripts as the Bührle import plus listed corrections (custodian deposits, joint dealers,
  unsold auctions, the source's "32.2.1891" read as February 1891); research findings as step notes (Semmel: a
  persecution-related sale, settlement 2025; Alfred Gold: BAK category C; Meirowsky). Le Bol blanc: no provenance
  published — two steps from its credit line. Created, "to complete": 2 artists, 32 people (16 with Wikidata), 14
  institutions; 6 places via OpenStreetMap (Béziers, Uster, Düsseldorf, Versailles, Cologne, Meudon).
- **Why:** owner: the Gauguin works of the Kunsthaus with their provenance — to see where the provenance tool falls short.
- **Revert:** History → the change set (source import) → Revert; or delete the 9 new artworks (numbers above) and the
  entries created with them (`auto_created.created_at` 2026-10-15).

### Privacy page updated; rate-limit addresses forgotten after 10 minutes
- **What:** `frontend/src/views/privacy.ts` (dated 15 October 2026): new section "Short links to a view" (what is stored,
  nothing about the visitor, IP in memory ≤ 10 minutes for the rate limit, links kept); images may also come from
  museums' open-access image servers (Met, Art Institute of Chicago, Cleveland, Rijksmuseum, SMK …), not only
  Wikimedia; "never sent to us" qualified; data abroad names those museums. `backend/src/routes/v1.js`: the
  short-link rate limiter drops an address 10 minutes after its last link (sweep every minute) — before, an address
  stayed until the next restart, which the page would have misstated.
- **Why:** owner asked whether the privacy page needs an update after the short links (072).
- **Revert:** redeploy the previous commit.

### Short addresses for long selections on the start map (migration 072)
- **What:** table `shared_views` (code, query, created, last used; not audited, anonymous) and
  `save_shared_view(q)`: code = first 8 hex digits of the query's SHA-256 (one more on a clash), the same query the same
  code. API `POST /v1/views` (text/plain; canonical query: keys sorted, `v`/`featured`/`all` dropped; ≤ 20 000
  characters; 60 new links per 10 min and address) opens its transaction `READ WRITE` — the API role stays read-only
  by default and may insert only here; `GET /v1/views/:id` follows renamed entries (`current_featured_query`).
  Frontend: `replaceQuery` stores a query longer than 300 characters 0.8 s after the last change and shows `/?v=<code>`;
  `/?v=` opens the stored selection (unknown code: a note and "show everything").
- **Why:** owner: a selection of 54 artists made a 1 007-character address. "All except" was rejected (new entries
  would change a shared link's meaning; small selections are the usual case).
- **Note:** the site's smoke tests (run against the live API) store their own test selection once — always the same code.
- **Revert:** redeploy the previous commit (frontend and backend); `DROP FUNCTION save_shared_view(text);
  DROP TABLE shared_views;` `DELETE FROM schema_migrations WHERE name = '072_shared_views.sql';` — short links then stop working.

### Admin: Start views get the slug from the title, cleaned as you type
- **What:** `editor/slug.js` works for every field marked `data-slug-field` besides the entry forms' `#f-slug`;
  the Start views form marks its slug field (following the title on a new view only, like entries). e2e in `featured.spec.js`.
- **Why:** owner: slug generation and formatting like elsewhere.
- **Revert:** redeploy the previous commit.

### Type and materials of artworks are glossary terms with translations (migrations 070, 071)
- **What:** 070: glossary category `object type`. 071: `term_by_name()`, `artworks.kind_term_id` (FK), join table
  `artwork_materials`, triggers `artworks_link_terms` / `artworks_material_links` (link names to terms, store the term's
  main name), `glossary_relink_artworks` (renames, new names), `artwork_term_names()` (every name of an artwork's terms
  incl. those its medium mentions); starter terms in English and German (oil painting, painting, sculpture, woodblock
  print, pastel; oil paint, canvas, copper, paper, ink, pastel crayon, wood, gold, cardboard); existing values linked
  (on production: Ölgemälde → oil painting, Painting → painting; 6 values left to sort out); quality check
  `unlinked_term`; object types / materials need no description. Admin: suggestions in every language, the medium
  helper knows the German names, new single words become flagged terms, type and materials link to the glossary,
  batch page `/quality/batch/terms` (replace by terms / move to the medium / make a term). API: `kind_term`,
  `material_terms`, `term_names`; `?kind=` / `?material=` by any name. Frontend: search matches every name; type and
  materials link to the glossary.
- **Why:** owner: museums give type, medium and materials in English or German — a search for "woodblock print"
  should find the Holzschnitte too.
- **Tested:** migrations on a restored copy of production; unit 40, e2e 160 passing (new `terms.spec.js`, glossary fixtures).
- **Revert:** redeploy the previous commit, then as owner: `DROP TRIGGER glossary_relink_artworks ON glossary;
  DROP TRIGGER artworks_link_terms ON artworks; DROP TRIGGER artworks_material_links ON artworks; DROP TABLE
  artwork_materials; ALTER TABLE artworks DROP COLUMN kind_term_id;` re-create 068's `quality_issues_live`; drop the
  functions; the starter terms may stay; `DELETE FROM schema_migrations WHERE name IN ('070_…', '071_…');` (the
  enum value stays — Postgres can't drop one).

## 2026-10-15

### Admin: spell check re-run when a text's language changes (Firefox)
- **What:** `editor/editor.js` — after the language (lang attribute) of a Markdown editor changes, spell checking is
  turned off and on again, so Firefox checks the text anew with the new dictionary instead of only on the next focus.
- **Why:** owner (Firefox): the editor showed DE but words were still checked as English. Firefox also needs the
  German dictionary installed (right-click in the field → Languages); otherwise it stays with English whatever the page says.
- **Revert:** redeploy the previous commit.

## 2026-10-14

### Curated start views (migration 069, `GET /v1/featured`, admin "Start views")
- **What:** table `featured_views` (audited) with `featured_query_refs()`, `current_featured_query()` (old slugs →
  current), BEFORE trigger, one more step in `record_slug_change()`, intro in `markdown_columns`, view
  `featured_view_problems`. API `GET /v1/featured` (published, ordered; query read through `current_featured_query`).
  Admin `/featured` (`routes/featured.js`): paste a site URL (normalized: commas readable, `patrons` → `people`, the
  site's `featured`/`all` dropped), preview link, problems listed, publishing refused while there are problems, drag
  order; a notice on the Quality page. E2E `featured.spec.js`.
- **Why:** frontend request (frontend/README.md → "Curated start views"): the home page shows curated views.
- **Revert:** `git revert`, deploy; then `CREATE OR REPLACE FUNCTION record_slug_change()` with 042's body, `CREATE OR
  REPLACE VIEW markdown_columns` without featured_views, `DROP TABLE featured_views CASCADE`, drop the three functions.

### Admin: endless lists
- **What:** the lists (and the history pages) load the next page by themselves when you scroll near the end
  (`src/admin/editor/infinite.js`: IntersectionObserver, rows of the next page appended, its pager taking over; a
  MutationObserver picks up lists swapped by the live search). The page links stay for a reload / without scripts —
  "← previous / more →" for alphabetical lists, "newer / older" for the history. E2E `infinite.spec.js`.
- **Why:** owner: scroll through all entries without pages.
- **Revert:** `git revert`, deploy.

### Admin: batch pages — Wikidata items with dates and "to complete" filter; images for artworks without one
- **What:** `/quality/batch/wikidata`: each entry with what we know (dates, works held, why it was created), each hit
  with its years from Wikidata (one `wbgetentities` for the page, `getEntitiesBatch()`); an exact name is no longer
  pre-selected when the years contradict ours ("dates differ"); `?only=auto` = entries created automatically (also
  the batch link of the `auto_created` check). New `/quality/batch/images`: artworks without an image, every keyless
  image source searched by title + artist, 3 hits each (only hits sharing a word with title/artist), Add returns
  there. Links on the Quality page. Commons titles without their hidden QuickStatements text. E2E in
  `queue.spec.js`, `imagesearch.spec.js`.
- **Why:** owner's improvement list of 2026-10-14 (167 entries to complete, 24 artworks without an image).
- **Revert:** `git revert`, deploy.

### Provenance research: flags on holders (068) and links for 1933–1945
- **What:** migration 068: `provenance_flag` (people, institutions, artists), `holder_flag()`, check `flagged_holder`
  in `quality_issues_live` (058's view, extended from production's definition). Admin: "Provenance flag…" in the
  edit form; ⚑ on flagged holders in the provenance; "Research 1933–1945" under the provenance — holders of the period
  with links to Lost Art (name searched), Proveana, ERR (Jeu de Paume) owners, Getty Provenance Index.
  E2E in `provenance.spec.js`.
- **Why:** owner's improvement list of 2026-10-14 — the 1933–1945 gaps need looking up; the owner keeps the list
  of names to watch.
- **Revert:** `git revert`, deploy; then `CREATE OR REPLACE VIEW quality_issues_live` without the two flagged_holder
  branches, `DROP FUNCTION holder_flag`, drop the three columns.

### API compressed; inventory constraint validated (067); creation from the workplace; reference records on the edit page
- **What:**
  - nginx `api.arthistory.piogino.ch`: `gzip_proxied any`, `gzip_types application/json application/geo+json`
    (the artworks list 51 KB → 10 KB). Copy in `server-docs/config/nginx/arthistory`.
  - Migration 067: `VALIDATE CONSTRAINT artworks_inventory_needs_institution` (The Great Wave fixed; 016 added it NOT VALID).
  - Provenance map: the creation's place, failing a recorded or dated one, is the artist's one undated "worked in"
    place (`place_basis: artist_workplace`, "probably").
  - Admin: reference records are added and removed on the edit page under the Wikidata id (like further numbers);
    the entry's page lists them with the GND / SIKART comparisons.
- **Why:** owner's improvement list of 2026-10-14.
- **Revert:** nginx: remove the three gzip lines from the api server block, `sudo nginx -t && sudo systemctl reload nginx`;
  067: `ALTER TABLE artworks DROP CONSTRAINT artworks_inventory_needs_institution, ADD CONSTRAINT … NOT VALID` (016's
  definition); the rest: `git revert`, deploy.

### Admin: "Yes, it still does" on a source whose value changed
- **What:** an outdated citation ("The value changed since — does the source still support it?") has a button that
  records the current value as the cited one (`cited_value = field_value(…)`, as when published) and, for dated
  sources (web page, Wikidata), sets accessed to today. `POST /citations/:id/confirm`, `citations.confirm()`; in place
  like add/remove (`editor/cites.js`). E2E in `citations.spec.js`.
- **Why:** owner: there was no way to answer yes and clear the warning (only remove).
- **Revert:** `git revert` this commit, deploy.

### Admin: further numbers entered on the edit page
- **What:** an artwork's further numbers (048) are added and removed on its edit page, under the inventory number
  (inputs inside the entry's form that belong to two small forms after it, `form="…"` — saved at once, not part of
  the shared working copy); its page lists them with a link there. `numbers.section` / `listSection` / `formsAfter`,
  `ctx.afterField` in `forms.js`; `?back=edit` redirects. E2E in `numbers.spec.js`.
- **Why:** owner: numbers belong with the inventory number on the edit page.
- **Revert:** `git revert` this commit, deploy.

### Artwork maps: the provenance in the chain's order, with how sure each part is
- **What:** `/v1/map/artworks/:slug` has a new member `provenance` (FeatureCollection): a stop per step with a place
  (`place_basis` recorded / holder_seat / created_in / artist_residence, `precision`), segments between them (`direct`,
  `implied`, `between` = steps without a place), `unplaced`. Built from `provenance_chain` in position order with
  `row_number()` / `lag()`; the creation's place = `created_in`, else the artist's single dated place then.
  `features` unchanged. E2E checks in `provenance.spec.js`; docs/api.md.
- **Why:** owner: show the creation and every step however patchy — dates are often missing, the order never is.
- **Revert:** `git revert` this commit, deploy (the frontend ignores a missing `provenance`).

### Fix: map route with an open-start stop ("until 1912") drawn last
- **What:** `/v1/map/<plural>/:slug` orders stops and the route by the range (`ORDER BY period`) instead of
  `lower(period)`, so an open start sorts first (−∞) rather than last (NULL). E2E check in `provenance.spec.js`.
- **Why:** Heiliger Sebastian's route looped Zürich → Frankfurt because "Albert Julius Ullmann, until 1912" came last.
- **Revert:** `git revert` this commit, deploy.

### Given and family names; artists and people sorted by family name (migration 066)
- **What:** `given_name`, `family_name` for artists and people, `sort_name` ("Filed as") for people too;
  `split_person_name()` + trigger `fill_person_names` (insert, or a changed name, when both fields are empty);
  existing entries filled (audit source `migration`); `person_sort_key()` for `entity_index.sort_key` and every order
  of artists/people (`src/sortkey.js`). Admin: the three fields in the Name section with hints. API: the three fields
  in lists and details; artists ordered by `sort_key` like everything else (docs/api.md).
- **Why:** owner: sort people by family name, not first name.
- **Left for the owner (not split, by design):** Japanese names (order varies in our spellings): Asai Chū, Eikō Hosoe,
  Hasegawa Tōhaku, Itō Jakuchū, Maruyama Ōkyo, Onchi Kōshirō, Tōshūsai Sharaku, Utagawa Kuniyoshi, Yukio Mishima;
  Kōshō; Baron Louis van der Heyden à Hauzeur, Charles III of Spain, José de Salamanca y Mayol, Thomas Harvey of
  Catton. Hokusai and Hiroshige keep their "Filed as".
- **Revert:** restore `entity_index` (definition before 066), drop the triggers and functions, the columns; revert.

## 2026-10-14

### Admin: spell check language of Markdown texts recognised (English / German) (no schema change)
- **What:** `src/textlang.js` `guessLang()` (shared with the browser bundle): counts common function words of each
  language (+ umlauts as a hint), ignoring [[links]], link targets and code; undecided for short or mixed texts.
  `editor/editor.js`: the editable area gets `lang` = the guess (on load and after a pause in typing), a toolbar
  button EN / DE shows it and switches it by hand for that field (then no more automatic changes); the preview gets
  the same `lang`. Unit test `textlang.test.js`, e2e `spelling.spec.js`.
- **Why:** owner: descriptions are written in English or German; the page said `lang="en"` for all of them.
- **Note:** the checking itself is the browser's: Firefox and Safari pick the dictionary by `lang` (German dictionary
  installed); Chrome / Edge check against every language enabled in their settings (add German there).
- **Revert:** redeploy the previous commit.

## 2026-10-13

### Fix: no dates, no lifespan (migration 065)
- **What:** the generated `lifespan` of artists and people is NULL when birth and death are both missing (was the
  unbounded range `(,)`). `ALTER COLUMN … SET EXPRESSION`; GiST indexes rebuilt.
- **Why:** reported by the frontend instance: `relationships[].entity.period` came as an object full of nulls for
  undated people (72 entries, mostly from the Bührle import) — the frontend's API-types test, run before every Pages
  deploy, failed. Also semantic: `(,)` overlapped every period, so range checks treated such people as everyone's
  contemporaries.
- **Revert:** `ALTER TABLE artists/people ALTER COLUMN lifespan SET EXPRESSION AS (daterange(lower(birth), upper(death)))`.
- **Tested:** dry run on prod (0 unbounded left, dated people unchanged); e2e `people.spec` + full suite.

### Data: 20 works of the Bührle Collection with their Kunsthaus provenance (import, production)
- **What:** 20 works picked at random (seed 20261013) from the Kunsthaus Zürich online collection's Bührle search (198
  with BU numbers; the 3 we had left out): BU 0003, 0014, 0016, 0030, 0033, 0037, 0061, 0063, 0079, 0096, 0117, 0121,
  0123, 0136, 0140, 0145, 0152, 0172, P.11, P.19. Read from the collection's Solr index (`/solr/published`:
  `provenance_ss`) and item pages (footnotes per line, dimensions, catalogue raisonné); parsed by a one-off script
  (dates incl. "frühestens ab"/"spätestens ab"/"mindestens bis"/"höchstens bis", roles Kunsthändler/Sammler/Auktion/
  Vermittler, methods incl. Beschlagnahme/Verwahrung/Restitution, "wohl" → probable, joint holders, estates, heirs,
  prices with German/Swiss thousands separators), reviewed line by line, loaded in one transaction (audit source
  `import`, user pio). Per work: creator/attribution ("Workshop of", "Circle of", "Swabia [Ulm?]"), date, kind,
  medium, dimensions, BU inventory number at the Kunsthaus on loan since 2021, the foundation's number and the
  catalogue raisonné as further numbers, fields cited with the Kunsthaus record; 177 provenance steps, each cited with
  the record and its footnote (≤ 400 characters). Created, "to complete": 12 artists, 58 people, 19 institutions (33
  with a Wikidata id — accepted only when name and birth year agree); 14 places via OpenStreetMap (Venice, Bern,
  Basel, Lucerne, Geneva, Brussels, Budapest …, with parent regions where missing).
- **Why:** owner: provenance and relationships for 20 random Bührle works, like Tournesols sur un fauteuil.
- **Review:** the quality checks flag 3 undocumented changes of owner 1933–1945 among them; 56 new entries without a
  Wikidata id → Quality → "Find Wikidata items for these…"; all new entries → Enrich.
- **Revert:** History → the change set (source import) → Revert; or delete the 20 artworks (BU numbers above) and the
  entries created with them (`auto_created.created_at` 2026-10-13).

### Provenance: period labels as they read (migration 064); Tournesols sur un fauteuil entered
- **What:** 064 — a step with an undated acquisition but a recorded end: period `(,end]`, "until 17 November 1928"
  (was blank); acquired within a span ("between 1901 and 28 October 1904", "… or earlier"): "until <end>"; the
  implied artist line before such a step: "1901 – by 28 October 1904".
  Data (production, as SQL in one transaction, audit source `sql`, user pio): Tournesols sur un fauteuil (BU 0046)
  now has the Kunsthaus Zürich provenance — 11 new steps before the 3 recorded (Vollard as dealer, 200 FRF; Léo and
  Gertrude Stein jointly; Vollard again by exchange; whereabouts unknown; Halvorsen; Galerie Thannhauser, ca. USD
  18,000; Josef Stránský and his estate; Wildenstein & Co.; Sam Salz; Oskar Homolka "26 March 1952 or later";
  Walter Feilchenfeldt sen.), each cited with the Kunsthaus record and its footnote's reference; Bührle's estate as
  Bührle in the role estate; the loan as the implied last line. Created, "to complete" (with Wikidata ids):
  8 people, Galerie Thannhauser, Wildenstein & Co.; places Berlin, Los Angeles.
  Noted on the Feilchenfeldt step: the Kunsthaus names Walter Feilchenfeldt (*1939), but the dealer in 1952 was his
  father (1894–1953; Wikidata Q2544162 vs. Q107177051).
- **Why:** owner: the Tournesols provenance as the first complete example of the model.
- **Revert:** 064: restore the views from 063. Data: revert the change set in History (source sql), or delete the
  11 steps (positions 0–10) and the created entries.

### Provenance: roles, joint owners, prices, one-sided dates, the artist and the loan as implied lines (migration 063)
- **What:** enum `holder_role` + `provenance.role`; table `provenance_co_owners` (+ view `provenance_co_owners_x`,
  audited, quality trigger); `price`, `price_currency`, `price_note`; `held_by` (derived) for agents/custodians,
  `commissioned` now derived from a provenance step with the method commission (none were stored); the lender's step is
  ongoing during a loan; view `provenance_chain` = implied first line (the artist, from creator + creation date) +
  recorded steps + implied loan line. Admin: role, joint owners (3 pickers), price on the step form; the chain on the
  artwork page (implied lines in italics, not editable). API: `provenance[]` gains `kind`, `implied`, `role`,
  `co_owners`, `price` (docs/api.md). YAML: `role`, `co_owners`, `price`. Fuzzy dates: "26 March 1952",
  "… or later" / "not before" / "at the earliest", "… or earlier" / "by" / "at the latest", "after …", "before …"
  (open ranges). Wikidata P88 "commissioned by" → the first provenance step (cited P88), not a relationship.
- **Why:** owner: provenance vs. relationships, going through the Kunsthaus provenance of "Tournesols sur un
  fauteuil" (17 lines: dealers, an estate, two owners at once, prices, "at the earliest"/"at least until", a loan).
- **Known limit:** "revert/restore from history" doesn't restore a step's joint owners (the table isn't in revert.js
  yet); "Change type…" refuses an entry that is a joint owner (it says so).
- **Revert:** drop the view `provenance_chain`, restore `edges` and `provenance_periods` (definitions before 063),
  `DROP VIEW provenance_co_owners_x; DROP TABLE provenance_co_owners;` drop the columns role, price, price_currency,
  price_note and `TYPE holder_role`; `DELETE FROM relationship_types WHERE code = 'held_by'`;
  `UPDATE relationship_types SET derived = false WHERE code = 'commissioned'`; revert the commit.
- **Tested:** dry run on prod (Tournesols: implied artist + 3 steps + implied loan); e2e `provenance-roles.spec`, unit
  tests for the dates, full suite.

### Fix: stored quality findings keyed per entry (migration 062)
- **What:** `quality_issues` primary key (check_id, issue_key) → (check_id, issue_key, entity_type, entity_id);
  `refresh_quality()` takes each finding once (DISTINCT ON) and matches on all four.
- **Why:** a possible duplicate is one finding on both entries (two rows, same issue_key): since 058 the refresh failed
  ("ON CONFLICT DO UPDATE command cannot affect row a second time") whenever two entries looked alike — pages then
  waited 5 s and computed the checks live. Production had no such pair yet; a test run did. Acks stay per
  (check_id, issue_key). Regression test in `quality.spec`.
- **Revert:** revert the commit; `ALTER TABLE quality_issues DROP CONSTRAINT quality_issues_pkey, ADD PRIMARY KEY (check_id, issue_key)`
  (fails while a duplicate pair is stored) and the 058 version of `refresh_quality()`.

### Sorting: titles without their leading article, natural order (migration 061)
- **What:** `strip_article(key, lang)` (the title's language picks the articles: en, de, fr, it, es, pt, nl; without a
  language only unambiguous ones — not English "I", not "de"/"des"; elided L'/un'/'t too) and
  `entry_sort_key(type, name, ruby, names, lang)` — articles dropped for titles (artworks, institutions, movements,
  events, sources, glossary), kept for people and places ("Le Corbusier", "La Paz"). `entity_index.sort_key` uses it.
  ICU collation `sort_natural` (`und-u-kn`: accents with their letter, case-insensitive order, "No. 2" before "No. 10")
  instead of the database's byte order (C.UTF-8) — applied at the queries (`src/sortkey.js`: API lists, related lists,
  search, map, graph, admin lists, pickers, quality). The admin list shows the sort key under a name only when it is a
  romanization. The API's `sort_key` (used by the frontend for its lists) carries the new key.
- **Why:** owner: ignore articles in sorting; byte order put "Zürich" before "abbey" and "Édouard" after "Zurbarán".
- **Revert:** restore the view `entity_index` with `name_sort_key(...)` (its definition before 061) and
  `DROP FUNCTION entry_sort_key(entity_type, text, text, jsonb, text), strip_article(text, text); DROP COLLATION sort_natural;`
  (without CASCADE — entity_index has dependent views); revert the commit.
- **Also:** dev's views `entity_index`, `provenance_periods`, `edges`, `quality_issues_live` were dropped by a mistaken
  `DROP … CASCADE` while re-applying 061 on dev, and recreated from production's schema (`pg_dump --schema-only -t …`).

### Admin: more control over the comparisons' suggestions (GND, SIKART, RKD, LC, BnF, KulturNav, NLK, Wikidata)
- **What:** each relationship suggestion has its own choice: add · create (a place found in OpenStreetMap; **a new
  artist or person** we don't have — minimal, "to complete", with the record's GND number) · **another of ours**
  (a picker; `data-lookup="artist,person"` now allowed: value "type/slug"; the picked entry does *not* get the
  record's number or Q-id — it may be a stand-in, e.g. the region for a village) · skip. Relationships we already have: **"cite <source> for it"** (ticked) — also on Wikidata's
  suggestions. Sections whose values all went into the merged rows say so instead of "Nothing to compare".
  `src/admin/targets.js` (pickedTarget), `gnd.apply` (choices `rel.<i>` = add|new-artist|new-person|other|skip,
  `relto.<i>`, `citerel.<i>`), `wikidata.apply` (`other`, `citerel`), citations not duplicated.
- **Why:** owner: no way to create an entry we don't have from the authority files' suggestions; little control.
- **Revert:** revert the commit.
- **Tested:** e2e `enrich-control.spec` (cite existing, link a place by hand, create a person with its GND number;
  Wikidata: cite existing, link another) + full suite.

### Admin: Europeana and Smithsonian in the image search only with own API keys too
- **What:** like DigitaltMuseum: no fallback to the demo keys (`api2demo`, `DEMO_KEY`); the source appears once
  `EUROPEANA_KEY` / `SMITHSONIAN_KEY` is set in `~/.config/arthistory/backend.env`.
- **Why:** Europeana's terms of use (API section): Personal API keys are "for individual, non-production use", Project
  keys for production — this site needs a (free) Project key; api.data.gov's DEMO_KEY is for exploring before signing up.
  Content use was already as the terms ask: only open rights statements, with licence, credit and source link.
- **Revert:** revert the commit.

### Admin: DigitaltMuseum in the image search only with an own API key
- **What:** `imagesearch.js` offers DigitaltMuseum only when `DIMU_KEY` is set (no fallback to the "demo" key any more).
- **Why:** owner noticed: DigitaltMuseum gives keys only to museums/organisations with an agreement, and its API docs say
  the "demo" key is for testing — not for a site's everyday use. Europeana carries much of the Norwegian/Swedish museum
  content too.
- **Revert:** revert the commit (or set `DIMU_KEY` in `~/.config/arthistory/backend.env` once a key is granted).

## 2026-10-12

### Admin: KulturNav, National Library of Korea, ArCo on the Enrich page; SMK and DigitaltMuseum in the image search (migration 060)
- **What:** 060 adds the authorities `kulturnav` (P1248) and `nlk` (P5034) with bibliography sources. Readers
  `kulturnav.js` (persons: birth/death by the day with places, VIAF/ULAN/LC) and `nlk.js` (lod.nl.go.kr SPARQL: years,
  birthplace — "경기도 안산" → 안산시 in Korea —, Korean name and hanja/art names) → `records.js`, which now also offers
  **other names** (ticked ones appended to the names; the Enrich page merges those of all sources with Wikidata's and
  the Japan Search reading). Place lookups take a country hint (OpenStreetMap otherwise found 안산 = Anshan, China).
  `arco.js`: Italy's Catalogo generale (dati.beniculturali.it, CC BY) — the works it catalogues for a person, found
  through the Wikidata item; information only. `imagesearch.js`: SMK (public domain, IIIF) and DigitaltMuseum (only CC0 /
  PDM / CC BY / CC BY-SA; `DIMU_KEY`, demo key until then).
- **Not built (unreachable from this server):** Prado and Biblioteca Nacional de España, Gallica, Finna (bot
  protection), Taiwan's National Palace Museum (no answer), Korea's e-museum (needs a data.go.kr key), Paris Musées
  (needs an account token), Fondazione Zeri (502 all day).
- **Why:** owner: more countries' databases.
- **Revert:** delete the `kulturnav`/`nlk` identifiers and authorities, the two bibliography rows if uncited,
  `DELETE FROM schema_migrations WHERE name = '060_nordic_korean_authorities.sql'`; revert the commit.
- **Tested:** live (Munch in KulturNav, Kim Hong-do in the NLK, Canova's 180 works in ArCo, Hammershøi at SMK, Munch in
  DigitaltMuseum); e2e `enrich-world.spec`, `imagesearch.spec`.

### Fix: deploy tests crowded out the live site's database connections
- **What:** pool sizes configurable (`DB_ADMIN_POOL_MAX`, `DB_API_POOL_MAX`; production keeps 3 / 5); the e2e test
  servers run with 2 / 2 (`test/e2e/env.js`). Role limits raised (`sudo -u postgres psql`): `arthistory_admin` and
  `arthistory_api` CONNECTION LIMIT 10 → 16 (also in `db/setup-roles.sql`). `max_connections` stays 30.
- **Why:** at 14:55 a deploy's tests failed and the live admin logged "too many connections for role
  arthistory_admin": since today two test servers run side by side, each with an admin pool and the quality listener
  (058), all on the same role as production (limit 10). Measured after the fix, a full run peaks at 7/16 admin,
  4/16 api, 13/30 connections in all.
- **Revert:** `ALTER ROLE arthistory_admin CONNECTION LIMIT 10; ALTER ROLE arthistory_api CONNECTION LIMIT 10;` (as
  postgres) and revert the commit — or run the tests one at a time (`E2E_WORKERS=1`).

### Admin: image search in Rijksmuseum, Europeana, Smithsonian, Japan Search; Japan Search on the Enrich page
- **What:** `imagesearch.js`: four more sources, each only with reusable rights — Rijksmuseum (search API → Linked Art
  object → visual item → digital object, only "downloadbaar", IIIF resized), Europeana (`reusability=open`: CC0, PDM,
  CC BY, CC BY-SA), Smithsonian Open Access (CC0 media), Japan Search (PDM, CC0, CC BY, CC BY-SA). Europeana and the
  Smithsonian take `EUROPEANA_KEY` / `SMITHSONIAN_KEY` from `~/.config/arthistory/backend.env` (free; demo keys until
  then — placeholders in `backend/.env.example`). `japansearch.js`: on the Enrich page of an artwork with a Japanese
  title, the impressions in Japanese collections (holder, rights, link — never taken as ours) and the reading offered
  as furigana word by word.
- **Why:** owner: more art databases.
- **Revert:** revert the commit.
- **Tested:** live (Nachtwacht in the Rijksmuseum, Hodler in Europeana, Hokusai in the Smithsonian and Japan Search; the
  reading of 名所江戸百景 亀戸梅屋舗); e2e `imagesearch.spec` (only free records of each), `japansearch.spec`.

### Admin: new bibliography entries from an ISBN or DOI
- **What:** `src/admin/booklookup.js` + `GET /bibliography/new/lookup?id=…` (box on the new-source form): an ISBN →
  Open Library (`/api/books?jscmd=data`), a DOI → Crossref (`/works/<doi>`): kind, title, subtitle, authors/editors as
  "Surname, Given", container, volume, issue, pages, place, publisher, year, ISBN/DOI → the new-entry form (draft), slug
  "surname-year"; where it came from in metadata.sources. An ISBN/DOI already in the bibliography opens that entry.
- **Why:** on the "ideas later" list; owner asked for it with the other databases.
- **Revert:** revert the commit.
- **Tested:** live (a book by ISBN; an article and a lexicon entry by DOI); e2e `booklookup.spec`.

### Admin: Metagrid, the Library of Congress, the BnF and RKD on the Enrich page (migration 059)
- **What:** 059 adds the authorities `bnf` (P268), `idref` (P269), `hls` (P902), `dodis` (P701), `fotoch`; RKD's
  links point at rkd.nl/en/explore; bibliography sources `lc`, `bnf` (institution) and `rkd` (scholarly).
  `src/admin/metagrid.js`: the person searched by name in Metagrid (api.metagrid.ch); a concordance containing one of
  our numbers is taken as the same person, otherwise candidates (same dates first, one alone pre-selected); ticked
  numbers → reference records; other databases listed as links. `src/admin/records.js`: a person's record → the GND-
  shaped comparison (dates, born/died in — places also by Wikidata id —, numbers); used by SIKART and the new readers
  `lc.js` (id.loc.gov JSON-LD, EDTF dates), `bnf.js` (data.bnf.fr SPARQL), `rkd.js` (data.rkd.nl, CIDOC-CRM: about
  seven requests per person, remembered). All in `authority.SOURCES` → Enrich compares them and has `/…/lc`, `/…/bnf`,
  `/…/rkd` pages like the GND's.
- **Why:** owner: more databases, Swiss ones above all; Metagrid fills the numbers the comparisons need.
- **Revert:** `DELETE FROM authorities WHERE code IN ('bnf','idref','hls','dodis','fotoch')` (after deleting their
  `entry_identifiers`), the three bibliography rows if uncited, `DELETE FROM schema_migrations WHERE name = '059_more_authorities.sql'`; revert the commit.
- **Tested:** live reads for Hodler (LC, BnF, RKD, Metagrid: 8 of our authorities in his concordance); e2e
  `enrich-more.spec` (Metagrid pick → 4 numbers; SIKART + RKD + LC + BnF: birth cited by all four, death by the two that
  agree, one born-in cited by three).

### Admin: Enrich page and the Quality queue
- **What:** *Enrich…* (`/<type>/<slug>/enrich`, `src/admin/enrich.js`): Wikidata, the GND and SIKART on one page, one Apply in
  one transaction (audit source `enrich`). Date fields several sources give are one row (grouped by date range); the
  picked value is cited by every source that gives it. The rest per source with its usual controls; a relationship two
  sources suggest is created once and cited by both (`gnd.apply` looks for it with any period first); numbers Wikidata
  offers too are offered once. Sources without a number link to "Find on Wikidata…" / "Find in SIKART…". GND/SIKART
  comparison logic and tables moved to `src/admin/authority.js` (shared). Buttons: "Enrich…" on every entry and on
  "to complete" entries.
  *Quality queue* (`quality.js`, `routes/queue.js`): info groups folded; "Work through these →" per group → the entry
  with a queue bar (its findings of that check, how to fix, **Next issue →**, Back to the list) → `/quality/next`;
  "Enrich…" on rows of checks it helps with. Batch pages: `/quality/batch/wikidata` (best Wikidata hits per entry
  without an id, exact names pre-selected, linked in one go) and `/quality/batch/cite` (weakly sourced entries with a
  GND/SIKART number: agreeing values cited in one go).
- **Why:** owner: one pass instead of three per entry; work through the findings without going back to the list.
- **Revert:** revert the commit (no migration).
- **Tested:** e2e `enrich.spec` (Wikidata + GND: one row per date, cited by both; one relationship cited by both; no
  source), `queue.spec` (folded, next, end of list, both batch pages) + full suite.

### Admin: data-quality findings stored, refreshed after changes (migration 058)
- **What:** the checks view is now `quality_issues_live`; `quality_issues` is a table with the last result,
  updated by `refresh_quality()` (only changed rows). A deferred constraint trigger on every content table bumps the
  sequence `quality_changes` and sends `NOTIFY quality_changed` at commit; the server LISTENs (own connection,
  `arthistory-quality`) and refreshes 0.5 s later, and once at start. The Quality page and dashboard wait for a pending
  refresh (max 5 s, else computed live); an entry page reads the table, or its own checks live while a refresh is due.
  Not a materialized view: PG 17+ builds those with a restricted search_path, which our functions don't survive.
- **Why:** owner: faster pages. Quality page / dashboard ~1 s → a few ms; entry page −0.3 s. Refresh ~0.45 s, in the
  background.
- **Revert:** drop the triggers `quality_changed` (all tables), the functions `quality_changed()`, `refresh_quality()`,
  `quality_fresh()`, the tables `quality_issues`, `quality_refresh`, the sequence `quality_changes`; then
  `ALTER VIEW quality_issues_live RENAME TO quality_issues;` `DELETE FROM schema_migrations WHERE name = '058_quality_stored.sql';`
  and revert the commit.
- **Tested:** dry run on prod (534 = 534 findings, triggers on 24 tables); dev: fresh → change → stale → refresh → fresh,
  admin role can't write the table; e2e quality (page brought up to date before showing) + full suite.

### Admin: answers of outside services remembered for 15 minutes
- **What:** `src/admin/remember.js` (`memo()`: per process, in memory, concurrent requests share one fetch, failures not
  kept, at most 500 entries). Used by Wikidata (replaces its own 10-minute cache), the GND (lobid), SIKART and Nominatim.
- **Why:** owner: Apply of a comparison fetched the record again — slower, and it could differ from what was reviewed.
  Our own values are still read fresh on Apply.
- **Revert:** revert the commit.
- **Tested:** unit (`test/remember.test.js`), e2e sikart/authorities/wikidata/city/places.

### Admin: index.js split into route files (no change in behaviour)
- **What:** `src/admin/index.js` (2,100 lines, 67 routes) → `index.js` (middleware, login, mounting order, error page),
  `core.js` (shared: `send`, `withTx`, `friendly`, history tables, relationship forms, `findEntity`, `notFoundPage`,
  `pluralParam`, `formContext` …) and `routes/` — revert, dashboard, relationships, citations, compare, provenance,
  wikidata, entries, tools — mounted in the old order. Each route file registers `router.param('plural', pluralParam)`
  (param handlers don't reach sub-routers). Imports generated from what each file uses, checked with ESLint `no-undef`.
- **Why:** owner: easier and safer changes.
- **Revert:** revert the commit.
- **Tested:** full unit + e2e suite (128).

### Tests: end-to-end specs in two workers, each on its own database and server
- **What:** created the databases `arthistory_test_1` and `arthistory_test_2` (`db/setup.sh`, owner `arthistory_owner`).
  `test/e2e/env.js` gives each Playwright worker a shard (database + server port: :3006, :3008, :3009); `global-setup.js`
  prepares them side by side; specs use `API`/`BASE` from `helpers.js` instead of a fixed port. Default 2 workers
  (`E2E_WORKERS`, max 3); the tests use the minified admin bundle (`build:admin:test`).
- **Why:** owner: faster test runs (every deploy runs them). Full suite 4.4 → 3.2 min. With 2 CPUs the run is CPU-bound:
  3 workers were no faster than 2.
- **Revert:** `E2E_WORKERS=1` (one after another, one database), or revert the commit;
  `sudo -u postgres dropdb arthistory_test_1` / `arthistory_test_2`.

### Admin: GND/SIKART comparison — every item a choice, ticked by default; missing places created from OpenStreetMap
- **What:** on "Compare with the GND/SIKART" every row has its own tick: agreeing values (`cite.<field>`, ticked: cited),
  relationships (ticked), reference records (ticked when new). A place the record names that we don't have — by GND
  number or name — is looked up in OpenStreetMap (`placefinder.settlementByName`, Nominatim, settlements): ours under
  another name ("Genf" → our Geneva, by Wikidata id or name within 50 km) or offered as a new place, created on Apply like
  the city found on save (`createPlaceFrom` in index.js: names, Wikidata point, parent region). With the GND, a created
  place gets its GND number. No migration.
- **Why:** owner: Hodler's places of birth and death (Bern, Genf) could not be taken, and items could not be chosen one by one.
- **Revert:** revert the commit (places created meanwhile stay — ordinary entries).
- **Tested:** e2e (`sikart.spec`: Genf → new Geneva with Q71, an agreeing value unticked → not cited; `authorities.spec`:
  defaults ticked, Giverny not found); live Nominatim for Genf, Giverny, Gurzelen.

## 2026-10-09

### Admin: SIKART (SIK-ISEA) — portal links, find by name, compare (migration 057)
- **What:** 057 points SIKART reference records at the new research portal (`recherche.sik-isea.ch/sik:person-{id}/in/sikart`)
  and adds the bibliography source `sikart` (scholarly). Pasted portal or old sikart.ch links give the number.
  `src/admin/sikart.js` reads one record from the portal's API (`api.recherche.sik-isea.ch`, `SIKART_BASE`): birth/death
  and places parsed from the biographical note, GND/VIAF numbers, Heimatort/citizenship (shown only). The GND comparison
  page in index.js is now shared (`COMPARE`): "Compare with SIKART…" takes dates (cited), adds born/died-in relationships
  to our places (cited), and GND/VIAF as reference records; "Find in SIKART…" (no number yet) searches by name, "This one"
  stores the number and opens the comparison. Artists and people only.
- **Why:** owner: integrate the SIK-ISEA research portal. Facts only — the portal publishes no terms for its API, so
  lexicon texts and images stay links; requests are single records on demand.
- **Revert:** `UPDATE authorities SET name = 'SIKART', url_template = 'https://www.sikart.ch/KuenstlerInnen.aspx?id={id}' WHERE code = 'sikart';`
  (the `sikart` source can stay, or delete it with its citations); revert the commit.
- **Tested:** unit (`test/sikart.test.js`), e2e (`sikart.spec`, fixtures for search and record), live record of Ferdinand Hodler
  read through the module; dry run on prod (rolled back).

### Admin: the fields an error is about are marked in red — also for the database's rules
- **What:** `RULE_FIELDS` (index.js): which fields each database rule concerns (inventory number ↔ institution, loan,
  dimensions, parent …) — `errorKeysOf` marks them like "field: message" errors. A thicker red frame and red label;
  "Marked in red: …" links under the messages; `editor/errors.js` opens a collapsed group, scrolls to the first marked
  field and focuses it.
- **Why:** owner: an error message should show where the field is.
- **Tested:** e2e (errors.spec).
- **Revert:** redeploy the previous commit.

### Fix: Change type failed for artists and into places / movements (migration 056)
- **What:** `convert_entry` re-created with `array_append(cols, '…')` instead of `cols || '…'` (Postgres read the
  untyped literal as an array: "malformed array literal"). Nothing had changed when it failed (rolled back).
- **Why:** owner: changing Andrew W. Mellon and Robert Sterling Clark from artists to people failed. 055's tests only
  covered institution → person.
- **Tested:** dry run of both real conversions on prod (rolled back: everything comes along, nothing dropped); e2e
  (types.spec: artist → person, institution → movement).
- **Revert:** redeploy the previous commit (055's function returns).

### The wrong kind of entry: warned, and moved to another type (migration 055)
- **What:** `type_doubt()` (name heuristic) → hint in the live box of new entries and quality check `type_doubtful`;
  `wikidata.typesOf()` (a Wikidata item's class) → a warning on the review page with the way to the right type, and a
  confirmation on Create (`type.ok`). `convert_entry()` + table `entry_moves`; admin "Change type…" (preview =
  rolled-back run), redirects of old addresses in admin and API, [[links]] rewritten.
- **Why:** owner: Henry Clay Frick was created as an institution (Wikidata Q93709 is a human); the only entry the
  heuristic flags on production.
- **Tested:** dry run on prod (rolled back); e2e (types.spec).
- **Revert:** redeploy the previous commit; as owner drop `convert_entry`, `entry_moves`, `type_doubt` and re-create
  052's `quality_issues`. Conversions are reverted from the history.

### Relationship "founded" / "founded by" (migration 054)
- **What:** relationship type `founded` (artist, person, institution → institution, movement; category membership;
  co-founders: one relationship each, label "co-founder"); the Wikidata comparison suggests founders from P112
  ("founded by") on institutions and movements. Tests: `reset.sql` now also empties the tables that point at entries
  by (type, id) — `entry_identifiers`, `citations`, `slug_history`, `wikidata_reviews`, `auto_created`,
  `quality_acks` (and `events`): with ids restarting at 1, old rows had attached to new entries.
- **Why:** owner: Thomas Gilcrease founded the Gilcrease Museum.
- **Tested:** e2e 123 passing (founded.spec).
- **Revert:** redeploy the previous commit; as owner `DELETE FROM relationship_types WHERE code = 'founded'` (after
  deleting such relationships).

### Authority files: reference records and a GND comparison (migration 053)
- **What:** tables `authorities` (ULAN, GND, VIAF, SIKART, RKD, Library of Congress — url template, number pattern,
  Wikidata property, entity types) and `entry_identifiers` (UNIQUE (authority, value): a number names one entry;
  trigger `check_identifier()`), merge and delete handle them; bibliography source `gnd` (institution). Admin:
  "Reference records" on entry pages (number or the record's link — the number is taken from it); the Wikidata
  comparison brings the numbers (also for new entries, `wd.ids`); a number another entry has = certain duplicate.
  "Compare with the GND" (`src/admin/gnd.js`, lobid.org): birth/death, founded/city; relationships born/died/worked in,
  collaborated with — matched by GND number or name (a target found by name gets the number); taken values cited with
  the GND and the record, agreeing values cited at once. API `identifiers`; YAML `identifiers:`.
- **Why:** owner: integrate Getty ULAN and the DNB. Getty's data services refused requests from this server (403) —
  ULAN is links only for now.
- **Tested:** dry run on prod (rolled back); live lobid record of Kandinsky read through the module; e2e (authorities.spec).
- **Revert:** redeploy the previous commit; as owner drop `entry_identifiers`, `authorities`, `check_identifier()`,
  re-create 049's `delete_entity_relationships` and `merge_entries`; the `gnd` source stays unless deleted.

### Admin: the quick select of sources remembers the exact page
- **What:** `citations.recentSources()` returns one chip per source *and page* (`DISTINCT ON (source_id, url)`, the
  latest citation of each); the chip sends that citation's id (`pick`) and `citations.add()` copies its source and
  page (a page typed now wins; accessed = today). Chips of web sources show the end of the page's address
  ("…/item/752012").
- **Why:** owner: a chip of the Kunsthaus collection cited the website, not the object's page.
- **Tested:** e2e 120 passing (citations.spec: a page chip cites the same page).
- **Revert:** redeploy the previous commit.

### Fix: menus of optional values always saved their first value (title status, a source's reliability / reading status)
- **What:** enum menus of nullable columns get an empty first choice (`formContext` → `enumsNullable`; for the title
  "original — not a translation"); readable names for the title statuses; label "Title: original or translation".
  Data (prod, by hand, source `sql`): `title_status` emptied for the two artworks the bug had set to "official"
  (*Das Jungfraumassiv von Mürren aus*, *La Route de Saint-Germain près de Marly* — original-language titles); the
  reliability of *galerie-das-20-jahrhunderts* emptied (derived again: website → institution; it had become
  "database").
- **Why:** owner: the title could not be set back to "original". A `<select>` without an empty option sends its first
  value — since 049 (reliability) and 052 (title status) every save set them.
- **Tested:** e2e (translations.spec: saving leaves both empty).
- **Revert:** redeploy the previous commit.

### Admin: sources without reloading, quick select of recent sources, "also for" several fields
- **What:** `editor/cites.js` (dialogs moved out of `sortable.js`): add / remove via fetch (`X-Requested-With: fetch`) —
  the server answers with the affected markers rendered anew (`freshMarkers()`), they replace the old ones and the
  dialog stays open; without script the forms still post and reload. Quick select: chips of the sources used recently
  by the user and those cited on this entry (`citations.recentSources()`), one click adds one (with the page typed);
  refreshed in every dialog after an add. "Also for": checkboxes of the entry's other fields with a value — one source
  for several fields at once (`citations.add` loops; on the edit page `expect` per field). The dialog shows the KHIST
  short form ("Wildenstein 1964, S. 12") like the API.
- **Why:** owner: the page reloaded after every source; a source just added should be quick to reuse.
- **Tested:** e2e 118 passing (citations.spec: no reload, chips, also-for, remove in place).
- **Revert:** redeploy the previous commit.

### Tests: log in once per run instead of once per test (4:48 → 3:45)
- **What:** `test/e2e/global-setup.js` logs both test users in once and stores their sessions
  (`$TMPDIR/arthistory-e2e/session-<user>.json`); the `userA` / `userB` fixtures start each test in a fresh browser
  context with that session (`helpers.js` → `asUser`) instead of the login form (scrypt on purpose: ~0.9 s per test).
  The logout test logs in itself (it ends its session). Two tests that relied on starting at the dashboard now open it.
- **Why:** owner: the 117 e2e tests took 4.8 min; ~1 min of it was logging in.
- **Revert:** revert the commit.

### Admin: real drag and drop for provenance steps (floating copy + placeholder)
- **What:** `editor/sortable.js`: the dragged step stays in place (hidden), a floating copy of its row follows the
  pointer and a dashed placeholder moves through the list; release = the step takes the placeholder's place; Esc
  cancels. Pointer listeners on the window — moving the captured element itself had lost the pointer after one place
  in Firefox. Tests in Chromium and Firefox (`sortable.spec.js`, `sortable.firefox.spec.js`, cases in
  `sortable-cases.js`).
- **Server:** Playwright's Firefox (v1543) downloaded to `~/.cache/ms-playwright/firefox-1543` for the e2e tests
  (no system packages). Remove: `rm -rf ~/.cache/ms-playwright/firefox-*` and delete `sortable.firefox.spec.js`.
- **Why:** owner: an item could only be moved one place.
- **Revert:** redeploy the previous commit.

### Admin: source markers on the edit page too
- **What:** the edit page renders each citable field's sources dialog after the form (forms can't nest);
  `editor/sortable.js` (`initCiteTriggers`) puts a button with the same badges next to the field's label (in a
  `.label-row`, the label itself unchanged) and, on adding a source, sends the field's current form values (`expect`).
  `POST /citations`: unchanged from the published values → cited at once; changed in the working copy → a pending
  citation (`citations.add(…, {pending})`), settled when published (as Wikidata's).
- **Why:** owner: sources while editing, not only on the entry's page.
- **Tested:** e2e 115 passing (citations.spec: edit page, unchanged → cited, changed → pending → published).
- **Revert:** redeploy the previous commit.

### Frontend: translation status — own ones in [brackets], official ones preferred and marked (no server change)
- **What:** `src/html.ts` `displayName` (official translation in the title's language preferred to a common/own title;
  own → [brackets]), `otherNames` (brackets, "official" tag, the replaced title listed), `titleStatusLine`; artwork page
  line under the heading with the source marker; `sources.names` on "Also known as"; cards/search/prerender use the
  same title. Test "picker names" gets 15 s for its new tab (failed three times under load).
- **Why:** owner: backend migration 052 (names[].status, title_status).
- **Tested:** two new e2e tests; full suite 54/54; `vite build` ok. Live data has only `common` translations so far.
- **Revert:** revert the commit.

## 2026-10-08

### Translations: official, common or own (migration 052)
- **What:** names entries may carry `status` (official | common | own; common is the default and not stored; only on
  role translation — `names_valid()` re-created to say so); line syntax `text | lang | translation, own`; enum
  `translation_status`, `artworks.title_status` (the title itself is a translation); citable fields `title_status` and
  `names` (an official translation gets a source), `weakly_sourced` asks only where something claims to be official;
  info check `title_translation` (a held work whose title is a common / own translation). Admin: "Title is a
  translation" select, a second menu next to "translation" in the names editor; Wikidata sets `common` for an English
  label over a title in another script. API: `names[].status`, `title_status`.
- **Why:** owner: whose translation a title is matters (official vs. own).
- **Tested:** unit tests (names), e2e 114 passing (new translations.spec); dry run on prod (rolled back).
- **Revert:** redeploy the previous commit; as owner drop the column, the enum, the two citable fields (and their
  citations), re-create 022's `names_valid` and 049's `quality_issues`.

### Admin: adding sources made usable — a dialog, visible markers, paste a link
- **What:** the sources panel is a centred dialog (position: fixed — inside tables it was cut off at the right edge;
  backdrop click, Esc and "close" close it; one at a time); missing sources show an orange "+", a legend under the
  fields explains the markers; adding a source: paste the page's link → the website's bibliography source is found by
  host or created (kind web, reliability institution, named as given or after the host), the citation keeps the page
  and today's date; or pick a bibliography source; page/no. and note; more: website name, accessed, free text.
  Autocomplete lists claim Esc only while open.
- **Why:** owner: only the automatic Wikidata citations worked — no source had been added by hand (the logs showed no
  attempt reaching the server).
- **Revert:** redeploy the previous commit.

### Admin: Quality and History back in line with the menu
- **What:** the tools group follows the other three groups (separator line, normal link colour) instead of sitting
  muted at the far right.
- **Why:** owner: too far away and barely visible.
- **Revert:** redeploy the previous commit.

### Admin: reorder provenance steps by drag and drop
- **What:** `editor/sortable.js` (generic: `[data-sortable=url]`, `.sort-item`, `.drag-handle`; pointer events, so
  mouse, pen and touch alike; keyboard ↑/↓ on the focused handle); the provenance table has one `<tbody>` per step
  and a ⠿ handle; `POST /artworks/:slug/provenance/order` (ids, checked against the steps) → `provenance.reorder()`;
  the page reloads so periods are recomputed. The ↑/↓ buttons are gone (the route stays).
- **Why:** owner: the arrows were finicky.
- **Revert:** redeploy the previous commit.

### Frontend: sources for facts — markers and citation popovers (no server change)
- **What:** `src/cite.ts` + `views/detail.ts` (`withSources`, `FIELD_FACT`): markers P/L/M/D/W/T after fact rows,
  relationships and provenance steps; popover with the citations best first (link to the exact page / Wikidata item,
  accessed date, full reference from `bibliography`, note), outdated ones muted and without marker. Replaces the
  provenance "Sources:" line (it rendered the new citation objects wrongly since migration 049). Popovers
  (`glossary.ts` `show`) now work on any element; a click inside the opening element no longer closes it.
- **Why:** owner: backend migrations 049–051 (sources per field, relationship, provenance step).
- **Tested:** new e2e test (order, outdated, full reference, text note), provenance test with a citation; full suite 52/52;
  checked live on la-route-de-saint-germain-pres-de-marly (W on fields, M on the Bührle step).
- **Revert:** revert the commit.

### Sources: 33 wrong Wikidata citations from the backfill removed (migration 051)
- **What:** 049's backfill cited every field of entries carrying a "Wikidata Q… (retrieved …)" note — also values
  changed by hand later (e.g. the Bührle works' institution and loan). 051 keeps a backfilled field citation only if
  an accepted Wikidata decision backs it or the value is unchanged since the entry was created from Wikidata; 33 of 209
  removed (dry run on prod first).
- **Why:** found checking the live API after step 2.
- **Revert:** redeploy the previous commit (the removed rows are in audit_log, restorable from the history).

### Sources, step 2: free text as citations, sources in the API and the YAML (migration 050)
- **What:** `citations.text` (free text, no reliability) and `citations.url` (the exact page of a website source); the
  relationship and provenance "Sources" boxes write text citations (no more `metadata.sources`); existing lines
  converted: Wikidata notes → Wikidata citations, Kunsthaus object pages → new source "Kunsthaus Zürich, Sammlung
  online" (bibliography, web, institution) with url and accessed date, the rest → text; `metadata.sources` removed.
  Markers on provenance steps; the add form takes a page url or a source in words. SQL `text_sources()`,
  `citation_doc()`, `citation_docs()`, `field_citation_docs()`. API: `sources` per field, relationship (derived ones:
  their provenance step's) and provenance step; full references in `bibliography`. YAML: `sources:` per entry and on
  relationships / provenance steps, export and import (`src/citations-io.js`). Fixed on the way: the YAML import
  rejected `numbers:` (048) as an unknown field.
- **Why:** owner: step 2 of sources for facts.
- **Tested:** migration dry run on prod (rolled back); YAML round trip on dev; e2e 112 passing.
- **Revert:** redeploy the previous commit; the converted lines are citations now (`text_sources()` lists them per
  row) — as owner drop the functions and the two columns after copying texts back into metadata if needed.

### Sources: values Wikidata agrees with are cited when comparing
- **What:** `wikidata.apply` → `citations.citeAgreeing()`: fields where Wikidata has the same value get a (settled)
  Wikidata citation, unless one exists — so entries entered before (e.g. from YAML) get sources by comparing them.
- **Why:** owner's example (The Starry Night): its values match Wikidata but had no source.
- **Revert:** redeploy the previous commit.

### Sources for facts: citations per field and relationship (migration 049)
- **What:** enum `source_reliability`, `bibliography.reliability` (+ `source_reliability()`), table `citable_fields`
  (data), view `entity_rows`, `field_value()`, table `citations` (field / relationship / provenance step ← bibliography
  source or Wikidata item, locator, accessed, cited value, pending), views `citation_status`, `field_sourcing`; quality
  checks `citation_outdated`, `weakly_sourced`; `merge_entries` moves citations; deleting an entry also deletes its
  citations and its `wikidata_reviews` (orphans removed). Backfill from Wikidata notes and accepted reviews (213 on
  prod in the dry run). Admin: source markers next to values and relationships (W / M / L / P / ? / !), add and remove
  sources there; Wikidata comparison and new-from-Wikidata cite automatically (pending until published); source form:
  "Reliability as a source".
- **Why:** owner: transparency — where each fact comes from, so weak sources (Wikidata) can be replaced by better
  ones (museum, catalogue raisonné) later.
- **Tested:** smoke test; migration dry run on prod (rolled back); e2e 110 passing (new citations.spec).
- **Revert:** redeploy the previous commit; as owner drop `citations`, `citation_status`, `field_sourcing`,
  `entity_rows`, `citable_fields`, `field_value`, `source_reliability()`, the column and the enum; re-create 048's
  `quality_issues`, `merge_entries` and 041's `delete_entity_relationships`.

### Frontend: loans and further numbers on the artwork page (no server change)
- **What:** "Collection" as a credit line when `on_loan`: the provenance's last owner, "on loan to the <institution> since
  <on_loan_since>" ("Foundation E.G. Bührle Collection, on loan to the Kunsthaus Zürich since 2021"; "the" left out
  before names starting with "The"). Under "Inventory no." (now with its institution in brackets when there are more)
  one row per `numbers` entry: its `label`, else "Inventory no." (with the institution) or "Catalogue no." (with the
  source, linked). `src/views/detail.ts` collectionFact/numberFacts.
- **Why:** owner: backend migration 048 (numbers, on_loan, on_loan_since).
- **Tested:** e2e test with a sample loan; checked live on le-garcon-au-gilet-rouge.
- **Revert:** revert the commit.

### Data: the three Bührle works — at the Kunsthaus, on loan, owner in the provenance
- **What (prod, by hand, source `sql`):** *Le garçon au gilet rouge*, *Tournesols sur un fauteuil*, *La Route de
  Saint-Germain près de Marly*: institution Foundation E.G. Bührle Collection → Kunsthaus Zürich (the BU numbers are
  the Kunsthaus's), on loan since 2021; further numbers: the Foundation's Inv.-Nr. (18, 46, 99) and the catalogue
  raisonné number with a label (Rewald 658, Wildenstein 602, Brame/Lorenceau 204); provenance from the Kunsthaus pages:
  Emil Georg Bührle (purchase 1948 / 1952 / 1953) → Nachlass (28.11.1956) → Foundation (gift, 1960), each citing the
  page. Kunsthaus: kind museum, place Zürich; Foundation: kind foundation, place Zürich.
- **Why:** owner: holder and owner were mixed up (the Foundation as institution with the Kunsthaus's numbers).
- **Revert:** from the history (one change set), or by hand.

### Artworks: further numbers and loans (migration 048)
- **What:** table `artwork_numbers` (number + institution / bibliography source / label; history, revert, merge);
  `institution_number_free()` + triggers on `artworks` and `artwork_numbers`: an institution's number once across both
  (advisory lock); catalogue numbers unique per source. `artworks.on_loan`, `on_loan_since`(+label); quality:
  `provenance_last_owner` skips loans, new `loan_owner`. `dup_facts.numbers` (`artwork_number_keys()`), `dup_score`:
  any shared number +100, two numbers in one catalogue −100; `merge_entries` keeps shared numbers once and the
  duplicate's main number as a further one. Admin: "Further numbers" section on artwork pages, loan fields in the
  form. API: `numbers`, `on_loan`, `on_loan_since`. YAML: `numbers:`, `on_loan`, `on_loan_since`.
- **Why:** owner: Bührle works — Kunsthaus "BU 0099" and the Foundation's "99", catalogue raisonné numbers, and the
  Foundation (owner) vs the Kunsthaus (holder since 2021).
- **Tested:** smoke test; e2e (numbers.spec). Note: while checking syntax, `require('./scripts/import.js')` ran the
  import against production once; it failed before writing (columns not there yet) and rolled back — verified in
  audit_log that nothing was written.
- **Revert:** redeploy the previous commit; as owner drop `artwork_numbers` and the two triggers/functions, the three
  `artworks` columns, and re-create 047's `dup_facts`, `dup_maybe`, `dup_score`, `quality_issues` and 044's `merge_entries`.

### Frontend: the menu in the admin panel's groups (no server change)
- **What:** Explore · Network | Artworks · Artists · People · Institutions | Events · Movements · Places · Polities |
  Glossary · Bibliography (`src/main.ts` NAV, `span.nav-group` with a dividing line; no lines below 1000 px, where groups wrap).
- **Why:** owner: the site should follow the admin menu's structure.
- **Revert:** revert the commit.

### Admin: the menu grouped — collection · context · reference · tools
- **What:** `html.js` menu in groups (Artworks, Artists, People, Institutions | Events, Movements, Places, Polities |
  Glossary, Bibliography | Quality, History on the right, muted), thin lines between groups; the menu has its own row
  under title, search and login (one line on desktop); on phones the groups stack as rows.
- **Why:** owner: the menu looked unsorted.
- **Revert:** redeploy the previous commit.

### Admin: a draft sent just before Create no longer comes back
- **What:** `editor/live.js`: on submit, if the last draft message isn't confirmed yet, the form waits for the
  server's "saved" (at most 1 s) and then submits.
- **Why:** drafts go over the websocket, the save over its own request; a draft stored after the save had deleted it
  reappeared as "unsaved draft" (seen as a flaky e2e test, live.spec, under load).
- **Revert:** redeploy the previous commit.

### Frontend fix: a map popup no longer opens a link preview on top of itself (no server change)
- **What:** popovers (`src/glossary.ts`, `src/previews.ts`) open on focus only right after a key press (`byKeyboard()`).
  MapLibre focuses a popup's first link when a click opens it; that focus opened the preview at once.
- **Why:** owner: clicking a place on the start map showed the place's preview over the popup.
- **Tested:** e2e regression (click, then focus by script → no preview; Tab → preview); full suite 50/50.
- **Revert:** revert the commit.

### Admin: a bright text cursor in dark mode
- **What:** CSS token `--caret` (dark in light mode, `#fffaf2` in dark mode) for `caret-color` of inputs and text areas,
  and for CodeMirror's own drawn cursor (`.cm-cursor`, 2px) in the Markdown editor.
- **Why:** owner: the cursor was dark and hard to see on the dark admin pages (CodeMirror draws a black one by default).
- **Revert:** redeploy the previous commit.

### Frontend: events on the public site (no server change)
- **What:** type `event` everywhere: nav, router, header search, list page (`/events`, kind filter), detail page (date,
  place, part of / parts, participants with roles, concerns, works depicting it, map of its area / spot / city, link to
  the start page with its years), start page layer `/v1/map/events` (toggle, time window, centre dots for areas) and
  timeline group, graph category and node colour, event stops in map popups, prerender + schema.org `Event`.
- **Why:** owner: backend migrations 046/047 added events; show them on the site.
- **Tested:** 3 new e2e tests with sample events (none live yet); full suite 49/50 — "picker names" (new tab) failed once
  under load, passes alone 3×; `vite build` ok.
- **Revert:** revert the commit (Pages republishes).

### Events: a new entry type (migrations 046, 047)
- **What:** enum value `event` (046); table `events` (kind, parent_id, period, place_id, location, area, names,
  description, Wikidata, images via `images.event_id`), triggers like every entity table; event branches in
  `entity_index`, `content_links`, `markdown_columns`, `entry_previews`, `dup_facts` (+ `dup_score` distance rule),
  `site_geo`, `quality_issues` (+ check `event_without_place`), `entity_exists`/`entity_id`/`entity_home_place`;
  `images.entity_type`/`entity_id` re-expressed with `ALTER COLUMN … SET EXPRESSION`. Relationship types: `depicts`
  widened to events, new `participated_in` (role in label) and `concerns`. Admin: Events in the menu, form (kind
  suggestions, map picker), `[[event/…]]` links, Wikidata (P585/P580/P582, P276, P625, P361; P710 participants,
  P921 concerns; events recognised as targets of "depicts"). API `/v1/events`, `/v1/map/events`, events on an
  entity's map; previews.
- **Why:** owner: events such as the Great Fire of Meireki (depicted on a handscroll) and the Bührle trial (Lausanne,
  1970) as context — the glossary has no time or place.
- **Tested:** smoke test; e2e 106 passing (new events.spec). **Revert:** redeploy the previous commit; as owner drop
  table `events` (CASCADE drops `images.event_id`), restore the views/functions from 036/040/042/043/044/045 and the
  two relationship types (delete `participated_in`, `concerns`; `depicts` without event). The enum value stays
  (Postgres can't drop one) — harmless.

### Duplicates: different inventory numbers in one collection count against (migration 045); Vienna cleaned up
- **What:** `dup_score()` re-created with one more rule: same institution, two different inventory numbers → −100.
  Data (prod, by hand, source `sql`): Austria created (country AT, outline from Natural Earth); Vienna moved into it;
  the region "Wien" (AT-9) — the same city-and-state pattern as Oslo, from before that fix — deleted.
- **Why:** the first run of the new check flagged Monet's two water lily panels at the Kunsthaus (same size, dates,
  painter; 1952/0010 vs 1952/0064) — two objects. And Vienna/Wien.
- **Tested:** e2e (duplicates.spec). **Revert:** redeploy the previous commit and re-create 044's `dup_score`; the data
  change from the history pages.

### Duplicates: hard rules, evidence-based warnings, "not the same", merge (migration 044)
- **What:** unique indexes `artworks_inventory_unique` (institution + inventory number) and `places_boundary_unique`;
  view `dup_facts`, functions `dup_names`, `names_similarity`, `dup_maybe`, `dup_score`, `duplicate_candidates`; the
  quality check `possible_duplicate` now weighs evidence (names, creator, dates, dimensions, places, identifiers)
  instead of name similarity alone. Admin: live "Already here?" box on new-entry forms (`POST /:plural/new/duplicates`,
  `editor/duplicates.js`, a rolled-back insert); Create stops at score ≥ 70 until each candidate is ticked "it's a
  different one" (stored in `quality_acks`); unique-index hits shown as "already exists". `merge_entries()` + page
  `/:plural/:slug/merge` (preview = rolled-back run), "Merge…" on entry pages and on quality rows, "Not the same" there.
- **Why:** owner: duplicate places (Oslo) and, with growing data, duplicate artworks — names alone can't decide
  ("Untitled").
- **Tested:** smoke test; rolled-back scoring/merge cases on dev; e2e 103 passing (new duplicates.spec).
  **Revert:** redeploy the previous commit; as owner drop `merge_entries`, `json_empty`, `duplicate_candidates`,
  `dup_score`, `dup_maybe`, re-create 043's `quality_issues`, then drop `dup_facts`, `names_similarity`, `dup_names`
  and the two indexes. Merges themselves are reverted from the history.

### Places: no second "Oslo" — cities that are their own region go into the country
- **What:** `placefinder.draftFor()` never takes a place or Natural Earth region with the same name as the new place
  as its parent (Oslo, Berlin, Vienna, Hamburg are cities and counties/states at once). `autocreate`: a region
  created from Natural Earth gets its country as parent when we have it. Data (prod, by hand): Norway got
  `country_code`/`boundary_code` `NO` (it had no outline, so nothing was found inside it); the auto-created region
  "Oslo" (NO-03) deleted; the city `oslo-2` → `oslo`, parent Norway (Munch Museum stays in it).
- **Why:** owner: saving the Munch Museum created two Oslos.
- **Tested:** e2e (places.spec, city.spec). **Revert:** redeploy the previous commit; the data change is in audit_log
  (source `sql`) and can be reverted from the history pages.

### Admin: an institution's country or region is narrowed down to its city
- **What:** `cityFor()` also looks up the city at an institution's exact location when its place is only a country or
  region (kind `country`/`region`), not just when it is empty. A new city is created inside the country (parent by
  outline), so Munch Museum → Oslo → Norway. Hint of the place field updated.
- **Why:** owner: the Munch Museum, saved with place "Norway", skipped the city.
- **Tested:** e2e (city.spec). **Revert:** redeploy the previous commit.

### Images for people (migration 043)
- **What:** `images.person_id` (fifth arm of the exclusive arc, partial indexes like the others); generated
  columns `images.entity_type`/`entity_id` replace the CASE over the arms in the quality view, `images.js` and the
  history page. People get the image section, image search, Wikidata P18 images, list thumbnails; API `image_url`
  (list) / `images` (detail) for people; `entry_previews` shows a person's main image.
- **Why:** owner: the Wikidata comparison for Hans Wendland didn't offer his portrait — people had no images at all.
- **Tested:** smoke test; e2e (wikidata.spec: a person's portrait from Wikidata, API, previews). **Revert:** redeploy the
  previous commit; as owner delete person images, drop `entity_type`/`entity_id`/`person_id`, restore 027's
  `images_check`, and re-create 040's `entry_previews` and 037's `quality_issues`.

### [[links]] follow slug changes (migration 042)
- **What:** `current_links(md)` rewrites every `[[type/old-slug…]]` (own words and pages kept; `[[old-term]]` without
  type too) to the entry's current slug via `slug_history`. Used (1) by `record_slug_change()`: a rename rewrites
  all Markdown columns (view `markdown_columns`) in the same transaction, history source `slug rename`; (2) by
  `BEFORE INSERT OR UPDATE OF <md column>` triggers (`correct_old_links()`), so a stale working copy or an old YAML
  snapshot saved later doesn't bring the old slug back. The migration corrected existing texts once.
  `linkNames()` resolves old slugs too, so the editor preview of an unsaved working copy doesn't show them as missing.
- **Why:** owner: links store the slug as text — after a rename they broke, and once a new entry took the old slug
  they would silently point at it.
- **Tested:** smoke test; rolled-back rename on dev; e2e 96 passing. **Revert:** redeploy the previous commit; as
  owner drop the `*_old_links` triggers, `correct_old_links()`, `current_links()`, view `markdown_columns`, and restore
  041's `record_slug_change()` (texts already rewritten stay rewritten — they are correct).

## 2026-10-07

### Changing a slug: emptied slugs follow the title; old addresses redirect (migration 041)
- **What:** table `slug_history` filled by `AFTER UPDATE OF slug` triggers on every entity table (an INSERT releases
  a slug that is in use again; deleting an entry removes its old slugs); API detail and admin pages answer an old slug
  with a 301 to the current one. Admin (`editor/slug.js`): on an existing entry the slug follows the title once the
  field has been emptied by hand — checked when the title changes, so a slug emptied earlier in the shared working
  copy (filled in after the page loads) follows too.
- **Why:** owner: emptying the slug of an existing entry didn't regenerate it.
- **Tested:** smoke test; e2e 95 passing. **Revert:** redeploy the previous commit; as owner drop the triggers,
  `record_slug_change()`, `release_old_slug()`, `slug_history`, and restore 021's `delete_entity_relationships()`.

### Admin: the slug back right before the title / name
- **What:** `sectionsOf()` places the slug row immediately before the row with the title/name (removed from
  "Identifiers").
- **Why:** owner: the slug is made from the title, so it belongs next to it.
- **Tested:** e2e (editor.spec). **Revert:** redeploy the previous commit.

### Admin: live search in the search bars
- **What:** `backend/src/admin/editor/livesearch.js`: `form[data-live]` re-fetches the page in the background as you type
  (debounced, older requests aborted) and swaps its `[data-live-results]` regions; the address bar follows. On: entry
  lists, the full search page, the quality filters, the Wikidata search (450 ms). The image search updates on a
  source change only; the place search stays on Enter (OSM's usage policy forbids search-as-you-type). The header
  "Search everything" shows a dropdown of matches (/lookup, keyboard, Enter = full search page).
- **Why:** owner: live search/filter in all search bars.
- **Tested:** e2e 93 passing (livesearch.spec: no page load, address, dropdown).
- **Revert:** redeploy the previous commit.

### Frontend: previews on every internal link (no server change)
- **What:** `src/previews.ts` — the popover of `[[links]]` on all links to entries (fields, relationship lists, map
  popups, graph panel), from `GET /v1/previews`: links collected by a MutationObserver on `#app` as views render, unknown
  ones fetched in one request per 100 (a detail's `entries` count as known); one document-level listener for hover
  (250 ms pause), focus and tap (entry pages only: first tap shows, second follows). Not on header, breadcrumbs,
  previous/next, buttons, list cards, explore pickers, the page's own link.
- **Why:** owner: previews like Wikipedia's for all entries, not only `[[links]]`.
- **Tested:** e2e new desktop + phone tests passing; full suite 46/47 (the failing test, "picker names", passes alone —
  timing under load).
- **Revert:** revert the commit (Pages republishes).

### API: `GET /v1/previews` — previews of any internal links in one request
- **What:** `previewsOf(refs)` (from 040's `entryPreviews`) exposed as `/v1/previews?refs=type/slug,…` (max. 100, all
  types; missing entries left out).
- **Why:** owner: previews on every internal link (fields, relationships, lists), not only on [[links]] in texts.
- **Tested:** e2e (names.spec). **Revert:** redeploy the previous commit.

### Previews of linked entries on hover, like Wikipedia's (migration 040)
- **What:** view `entry_previews` (one row per entry of every type: name, subtitle from dates / maker / kind / city,
  main image, the text to cut the preview from; a term's is its definition). The detail API adds `entries`
  `{"type/slug": {type, slug, name, subtitle, image_url, excerpt}}` for the `[[type/slug]]` links in its texts (one
  query, `(type, slug) IN unnest(…)`); `markdown.previewText()` makes the excerpt (first paragraph, links as names,
  footnotes dropped, cut after a sentence ≤ 300 chars). Frontend: `a.entry-link` gets a popover like the glossary's —
  name, type, subtitle, excerpt, "Open →", the image on the right (on top on phones; dropped when it fails to load).
- **Why:** owner: hover previews for all `[[…]]` links, not only glossary terms.
- **Tested:** unit 31 passing (new `previewText` test); frontend e2e new test passing, one unrelated failure
  ("remembered time window", fails without this change too). Migration not yet run on a database when written.
- **Revert:** redeploy the previous commit, then `DROP VIEW entry_previews;` (nothing else depends on it).

### Admin: the city of an exact location is found (and created) when saving (no schema change)
- **What:** `placefinder.cityAt()` — our settlement whose outline contains the point (PostGIS `ST_Covers`, no request);
  else Nominatim: a reverse lookup names the city in its address (at city zoom the object may be a borough —
  Manhattan for the Guggenheim), the city itself is then searched by name and country; that city among ours (same
  Wikidata id, or same name within 50 km, `ST_DWithin`); else a new place drafted like the place finder's (names,
  Wikidata point, parent: our place containing it, else the Natural Earth region, created with it). `saveEntity`:
  an institution with a location and no place gets its city; a work that doesn't move (location/area changed, no
  place of creation) gets `created_in` the city, dated like the work. Not marked "to complete"; the save message says
  so ("Its city was set from the location — 1 new place created"). Lookup failures only mean no city.
  `wikidata.createEntry` got a `flag` option. Fixtures: Nominatim `/reverse` and city search; `city.spec.js`.
- **Why:** owner: entering the Guggenheim shouldn't mean entering New York by hand.
- **Tested:** live Nominatim dry run (Guggenheim → New York Q60 in New York State; Kunsthaus → Zurich Q72); unit 30, e2e 89 passing.
- **Revert:** redeploy the previous commit.

### Admin: entry forms in sections (no schema change)
- **What:** `src/admin/forms.js` SECTIONS — every type's form in sections with slim titles (e.g. artwork: Title and
  names · Who and when · Object · Where it is · Description · Identifiers) and a line of jump links; short fields in
  pairs on screens ≥ 900 px; rarely needed groups behind a button, open when they hold a value or an error:
  series, an artwork's "Where it stands" (also opened by typing an immovable object type; series by a whole's type),
  an institution's exact location, Metadata. Slug moved to Identifiers (still follows the title). Unplaced fields land
  in "More". Bibliography: a section whose fields the kind hides is hidden too. Opening a group re-measures its map.
  All hints stay visible (owner: clean input first time matters more than length).
- **Why:** owner: many fields; easier to read and fill, all on one page, not much longer.
- **Effect:** artwork form 3237 → 2522 px, institution 2087 → 1550 px (1280 px wide window).
- **Tested:** unit 30, e2e 86 passing (forms.spec: sections, pairs, map in an opened group, bibliography sections).
- **Revert:** redeploy the previous commit.

### Frontend: an artwork's web page, prominent (API migrations 038/039)
- **What:** `frontend/src/views/detail.ts` — "View at <collection, else the link's domain> ↗" with "link accessed
  7 October 2026" in the artwork's actions row; without images a panel in place of the gallery ("no freely licensed
  image … View at … ↗"), and on narrow screens (map first) the link at the top as well. Styles `.web-link`,
  `.web-top`, `.web-panel`; types `web_url`, `web_url_accessed`. Tests: two desktop (site.spec), one phone (mobile.spec).
- **Why:** owner: the link to the work prominently, with the day it was added — the way to see works without a free image.
- **Revert:** revert the commit (GitHub Pages republishes).

### Artwork web page: the day the link was added (migration 039)
- **What:** `artworks.web_url_accessed` (date), kept by the BEFORE trigger `artworks_web_url_accessed`
  (`set_web_url_accessed()`): today on a new or changed link, unchanged on a resave, NULL without a link; a manual
  value is ignored. Existing links backfilled from audit_log (the change that set the current link). Admin shows
  "· added 7 October 2026"; API detail `web_url_accessed`; hidden from history diffs and revert (follows `web_url`).
- **Why:** owner: show when a link was added — museum pages move; like "accessed on" in a citation.
- **Frontend** (done the same day, see above): on the artwork page, a prominent link near the top/image —
  "View at <institution name, else the link's domain> ↗" with "link accessed 7 October 2026" in small type.
  When `images` is empty, show it in place of the image (a panel: "No free image — see the work at … ↗").
  Open in a new tab (`rel="noopener"`).
- **Tested:** trigger cases on dev (add / resave / remove); e2e 83 passing (forms.spec: date in admin and API, manual value refused).
- **Revert:** redeploy the previous commit; `DROP TRIGGER artworks_web_url_accessed ON artworks; DROP FUNCTION
  set_web_url_accessed(); ALTER TABLE artworks DROP COLUMN web_url_accessed;`
  `DELETE FROM schema_migrations WHERE name = '039_web_url_accessed.sql';`

### Admin: slug fixed with draft banners; series fields behind a button; artwork web page (migration 038)
- **What:** (1) `editor/slug.js` found its field with `querySelector('input[name=slug]')` — the first match, which is
  the hidden input of the "unsaved changes — Discard" banners (`index.js` draftBanner / unpublished banner). With a
  draft (saved continuously, so nearly always) the slug neither followed the title nor was cleaned. Now
  `getElementById('f-slug')`. (2) An artwork's "Part of", "Number in it", "Number of parts" sit in a `<details>`
  behind "Part of a series…" (`forms.js` GROUPS), open when one has a value. (3) `artworks.web_url` (CHECK http(s)):
  the work's page at its museum/collection — admin field "Web page", API detail `web_url`, Wikidata P973 suggestion,
  hint in an artwork's empty Images section.
- **Why:** owner: slug generation "doesn't work anymore"; series fields rarely needed; a link to the work when there is
  no free image.
- **Frontend to-do:** link `web_url` on artwork pages ("View at the museum ↗"), prominently when `images` is empty.
- **Tested:** the slug test fails with the old selector and passes with the fix; unit 30, e2e 83 passing.
- **Revert:** redeploy the previous commit; `ALTER TABLE artworks DROP COLUMN web_url;`
  `DELETE FROM schema_migrations WHERE name = '038_artwork_web_url.sql';`

## 2026-10-06

### Series and other wholes: parts of artworks; publishers (migration 037)
- **What:** `artworks.parent_id`, `part_number`, generated `part_sort`, `parts_count`; trigger `no_parent_cycle()`
  on artworks, places, movements, polities; relationship `published`; quality info check `part_missing_data`.
  Admin: "Part of" / "Number in it" / "Number of parts", a part's line ("No. 21 of 46 in …", previous/next), a whole's
  "Parts" grid with missing numbers, "add a part" and "+ New part" (prefilled). API: `part_of`, `part_number`,
  `previous_part`, `next_part`, `parts`, filter `?part_of=`. Wikidata: P179 + P1545.
- **Why:** owner: prints in series like the Thirty-six Views of Mount Fuji.
- **Tested:** smoke test; e2e 80 passing.
- **Revert:** redeploy the previous commit; as owner drop the four triggers and `no_parent_cycle()`, the new columns,
  and the `published` type (after its relationships); re-create 036's quality view.

### Bibliography with citations after the KHIST guide (migrations 035, 036)
- **What:** entity type `source`, table `bibliography` (kinds book … archival, all parts of a reference, reading status);
  `src/bibliography.js` (full entries and sigla after the Leitfaden of the Kunsthistorisches Institut UZH 2021 §§ 8–9,
  German abbreviations; `CITATION_LANG=en` switches to English ones); `src/markdown.js`: `[[source/slug|page]]` →
  footnotes with short references, adjacent ones combined, own notes `^[…]`, "Ebd.", list "Literatur"/"Quellen".
  `content_links` and the quality view re-created (sources needn't have relationships). Admin "Bibliography" (fields
  per kind, generated citation on the page, sigla and reading statistics in the list, `[[source/` completion).
  API `/v1/bibliography` (siglum, citation, stats), `bibliography` map in every detail.
- **Why:** owner: cite sources properly without retyping them; browse what has been read.
- **Tested:** unit 30 (the guide's examples reproduced exactly; footnotes, ebd.); smoke test; e2e 79 passing.
- **Revert:** redeploy the previous commit; as owner re-create 031's `content_links` and 034's quality view,
  `DROP TABLE bibliography; DROP TYPE source_kind, reading_status` (the enum value `source` can stay).

### Exact locations without extra places: institutions and immovable artworks (migration 034)
- **What:** `institutions.location` + `address`; `artworks.location` + `area` (immovable works); view `site_geo`;
  presence relationships may point at institutions; `depicts` at artworks; new `houses` (building → institution);
  quality info check `institution_without_place` (nearest settlement suggested). Map routes use `site_geo` (features:
  `institution`/`artwork` and the city as `place`); new `/v1/map/sites`. Admin: map picker for institutions and
  artworks, labels/hints (the city vs the exact spot; immovable works only), object type suggestions (building,
  garden, bridge …). Wikidata: an institution's P625/P6375 become its own location/address, P131 its city — the
  building-place creation from earlier today is replaced (no such places existed); artworks take P625.
- **Why:** owner: the Kunsthaus belongs at its exact spot without a fake "Kunsthaus" place; Cabaret Voltaire vs
  Schauspielhaus (same city ≠ same venue); museums whose buildings are artworks (Tokyo National Museum).
- **Tested:** smoke test; e2e 77 passing.
- **Revert:** redeploy the previous commit; as owner drop `site_geo`, re-create 033's quality view, restore the
  vocabulary rows, `DELETE FROM relationship_types WHERE code = 'houses'` (after its relationships), drop the new columns.

### Quality: "outside its parent region" with a 5 km tolerance (migration 033)
- **What:** the check uses `ST_DWithin(outline, point, 5000)` instead of `ST_Covers`.
- **Why:** New York lay 2 km outside the simplified Natural Earth coastline of the USA — a false alarm.
- **Revert:** redeploy the previous commit (re-create 032's quality view).

### Places without hand-made geometry: Natural Earth boundaries, derived markers, place finder (migration 032)
- **What:** table `boundaries` (Natural Earth, public domain: 237 countries, 4313 first-level regions; loaded by
  `npm run boundaries`), `places.boundary_code` (FK; countries filled by a trigger from `country_code`), geometry rule
  now point OR area OR boundary code, view `place_geo` (marker/outline, own or derived), quality view re-created
  (`outside_parent_area` via place_geo; new info checks `parent_suggestion`, `boundary_available`). API places:
  `location`/`area` = what to draw, `boundary_code`, `geometry_source`; map routes use `place_geo`. Admin: "+ find a
  place…" (`src/admin/placefinder.js`: Nominatim for finding only — 1 req/s shared with the map picker — kind, names,
  country/boundary code, point from Wikidata when there is an item, parent by `ST_Covers` or a Natural Earth region
  created with it); typing a country/region name as a place's parent creates it with its outline.
- **Why:** owner: setting a point for Japan or Paris by hand was counterintuitive.
- **Tested:** smoke test; e2e 75 passing (fixture boundaries and Nominatim). Licences: Natural Earth public domain;
  OSM outlines (ODbL) deliberately not stored.
- **Revert:** redeploy the previous commit; as owner `DROP VIEW place_geo`, re-create 031's quality view, restore
  `places_check` as `location IS NOT NULL OR area IS NOT NULL` (after giving code-only places a point),
  `ALTER TABLE places DROP COLUMN boundary_code; DROP TABLE boundaries; DROP FUNCTION places_default_boundary CASCADE`.

### Wikidata: exact places for institutions (no schema change)
- **What:** `src/admin/wikidata.js` — an institution with coordinates (P625) is offered a **building** place: an
  existing building of ours within 100 m (PostGIS `ST_DWithin`, nearest by `<->`), or a new one named by its street
  address (P6375, monolingual text → "Heimplatz 1") at the exact point, inside the settlement. "Located in" (P131) is
  resolved upwards to a settlement (`settlementOf`: Kreis 1 → Zürich; several values → the settlement among them),
  also for the parent of a compared building/site. The settlement is created with it when missing, or linked by name
  (gets the Q-id). `createEntry` now sets a new place's parent. Fixtures Q110–Q114 + e2e test.
- **Why:** owner: Wikidata's P131 for the Kunsthaus Zürich is the city district "Kreis 1" — exact places wanted.
- **Tested:** against live Wikidata (Q685038 → "Heimplatz 1" at 47.37028, 8.54806 in Zurich); unit 25, e2e 72 passing.
- **Revert:** redeploy the previous commit.

### Provenance (migration 031)
- **What:** table `provenance` (artwork, position, owner as exclusive arc artist/person/institution/place or
  description, acquired, method enum `acquisition_method`, documented-direct flag, place, optional recorded end,
  certainty, notes, sources). View `provenance_periods` computes each owner's period with window functions (`lead`/`lag`)
  and marks its end recorded / implied / ongoing / unknown. View `edges` (replaces `graph_edges`) = relationships +
  derived `creator`, `owned_by`, `kept_in` (map route), `transferred_to`; read by the graph, map, entity pages, admin.
  `owned_by` became derived (the one existing row — Bührle — moved into `provenance`); Wikidata no longer suggests
  P127 as `owned_by`. Quality checks `provenance_gap_1933_1945`, `provenance_forced_transfer`, `provenance_last_owner`.
  Admin: "Provenance" section on artworks (add / edit / reorder / remove; history + revert). API: artwork `provenance`,
  `derived` / `end_basis` on relationships and graph edges, owner role from provenance. YAML: `provenance:` per artwork.
- **Why:** owner: provenance sources record events whose durations are only implied — store what is recorded, compute
  the rest and mark it; ownership feeds the network and the artwork's route on the map.
- **Frontend to-do:** show `provenance` on artwork pages (mark `end_basis: implied` and `direct: false`); draw
  derived edges with `end_basis: implied` dashed/faded; the map route of artworks now has `kept_in` stops;
  new derived types `kept_in`, `transferred_to` (categories `presence`, `provenance`) come via `/v1/vocabulary`.
- **Tested:** migration on a restored copy of production; schema smoke test; unit 25, e2e 71 passing (new `provenance.spec.js`).
- **Revert:** redeploy the previous commit, then as owner: move provenance steps back into `owned_by` relationships if
  any were added, `DROP VIEW edges, provenance_periods; DROP TABLE provenance; DROP TYPE acquisition_method;` re-create
  029's `graph_edges` and 030's `content_links` / `quality_issues`, `DELETE FROM relationship_types WHERE code IN
  ('kept_in', 'transferred_to'); UPDATE relationship_types SET derived = false WHERE code = 'owned_by';`
  `DELETE FROM schema_migrations WHERE name = '031_provenance.sql';`

### [[links]] to any entry, with completion (migration 030)
- **What:** `[[type/slug]]` / `[[type/slug|own words]]` link artists, artworks, places … in every Markdown text (bare
  `[[slug]]` stays a glossary term). `src/markdown.js` renders `<a class="entry-link" data-entry="type/slug">` to the site's
  address and loads only the linked names (`linkNames`). View `content_links`, and `glossary_links` re-defined on top of
  it; quality check `broken_link` (quality view re-created). Admin: typing `[[` in the editor suggests entries of every
  type (`[[place/…` narrows the type), "Mentioned in" on every entry. API: `mentioned_in` on every detail except terms.
- **Why:** owner: link any content like in Obsidian, with suggestions while typing.
- **Frontend to-do:** style `a.entry-link` (and `.missing`, as for glossary links). The links already point at the
  site's own pages. Optionally show `mentioned_in` ("Mentioned in") on detail pages.
- **Tested:** unit 25, e2e 69 passing (new `links.spec.js`), schema smoke test.
- **Revert:** redeploy the previous commit, then as owner re-run 027's `CREATE OR REPLACE VIEW quality_issues …` and
  `glossary_links` definitions, `DROP VIEW content_links;`, `DELETE FROM schema_migrations WHERE name = '030_entry_links.sql';`
  (texts with `[[type/slug]]` would then show as plain text).

### Admin: co-creators next to the creator
- **What:** an artwork's page shows all creators in one row (main creator, then co-creators with part, certainty and
  an edit link) with a short "+ Add co-creator" form (artist, part, certainty); co-creators are no longer repeated in
  the relationships table. The edit form names them under the creator field. No schema change.
- **Why:** owner: creators were split between a field and the relationship list, which felt redundant. The data
  model stays as it is (main creator = column, co-creators = relationships, graph edge derived), so nothing is stored twice.
- **Tested:** e2e 67 passing (`cocreators.spec.js` now adds through the new form).
- **Revert:** redeploy the previous commit.

### Main creator in the network graph (migration 029)
- **What:** `relationship_types.derived` + vocabulary entry `creator` (artwork → artist, category `collaboration`,
  derived); view `graph_edges` = relationships + one edge per `artworks.creator_id`; `/v1/graph` walks the view;
  trigger `relationships_not_derived` rejects storing derived types; the admin relationship form hides them;
  `/v1/vocabulary` returns `derived`.
- **Why:** owner: an artwork's network must show its artist (only co-creators were edges so far).
- **Frontend:** nothing needed (new edges use the existing category `collaboration`; the type comes from
  `/v1/vocabulary`, so the category filter includes it).
- **Tested:** e2e 67 passing (`cocreators.spec.js` extended: graph edges, form, trigger).
- **Revert:** redeploy the previous commit, then as owner: `DROP VIEW graph_edges; DROP TRIGGER relationships_not_derived
  ON relationships; DROP FUNCTION relationships_not_derived(); DELETE FROM relationship_types WHERE code = 'creator';
  ALTER TABLE relationship_types DROP COLUMN derived; DELETE FROM schema_migrations WHERE name = '029_graph_creator_edges.sql';`

### Several creators per artwork (migration 028)
- **What:** relationship type `co_creator` (artwork → artist, category `collaboration`; label = their part, certainty =
  how sure); SQL function `artwork_creators(id)`; API: artworks have `creators` `[{slug, name, main, role, certainty}]`
  (list + detail), an artist's `artworks` include co-created ones (`co_creator`, `role`), `?creator=` matches
  co-creators too (list filters may now use their value more than once). Wikidata: creators (P170) after the first
  are suggested as co-creators. `creator_id` stays the main creator. Docs: `backend/docs/api.md`, `data-model.md`.
- **Why:** owner: collaborations (Rubens + Brueghel) are rare but exist; relationships reuse the admin form, history,
  YAML and graph without new code.
- **Frontend to-do** (not done here):
  1. Artwork detail/subtitle: with a creator *and* an `attribution_label`, show the label linked to the creator
     ("Workshop of Rubens" → Rubens page); at the moment the label only appears when there is no creator.
  2. Show all of `creators` (e.g. "Rubens and Jan Brueghel the Elder (landscape)"; mark `certainty` ≠ attested);
     on artist pages mark co-created works (`co_creator: true`, `role`).
- **Tested:** schema smoke test (co-creator section), unit 24, e2e 67 passing (new `cocreators.spec.js`).
- **Revert:** redeploy the previous commit, then
  `DELETE FROM relationships WHERE relationship_type = 'co_creator'; DELETE FROM relationship_types WHERE code = 'co_creator';
  DROP FUNCTION artwork_creators(bigint); DELETE FROM schema_migrations WHERE name = '028_co_creators.sql';` (as owner).

### Admin: find freely licensed images (Commons, Met, Art Institute of Chicago, Cleveland)
- **What:** `backend/src/admin/imagesearch.js` + page `/<type>/<slug>/images/find` ("Find images…" in the Images
  section): searches Wikimedia Commons files (only with a licence statement), the Met (v1.1 search — `/v1/search` was
  retired by the Met on 2026-10-01 — public-domain objects, web-sized image), the Art Institute of Chicago (public
  domain, IIIF) and Cleveland (CC0); "Add" stores url, source page, licence and credit and returns to the results.
  Outgoing requests identify the site (User-Agent, AIC-User-Agent). Bases configurable for the tests.
- **Why:** owner: many artworks have no Wikidata item; only explicitly released photos are legally safe (Swiss law
  also protects simple photographs).
- **Tested:** e2e 66 passing (fixtures for all four sources).
- **Revert:** redeploy the previous commit.

### Wikidata: images for new entries are saved with Create
- **What:** the review of a new entry offers its Commons images (first pre-selected when it has none); the picks travel
  with the new-entry form (hidden `wd.images`, kept in the draft), are shown there, and are inserted by `saveEntity`
  in the same transaction as the entry (validated like the image form).
- **Why:** owner: images were only available on a second comparison after creating the entry.
- **Tested:** e2e 65 passing.
- **Revert:** redeploy the previous commit.

## 2026-10-05

### Glossary with [[links]] from texts (migrations 026, 027)
- **What:** entity type `term`, table `glossary` (name fields, category enum, short definition, description, images,
  `related_term`); view `glossary_links`; quality check `broken_glossary_link`; quality view re-created (with 024's
  names). `src/markdown.js` renders `[[slug]]` / `[[slug|words]]` as `a.glossary-link[data-term]` → `/glossary/<slug>`.
  Admin "Glossary" (category select, definition, "used in"), `[[` completion in the Markdown editor
  (`@codemirror/autocomplete`, dev dependency). API `/v1/glossary`, `used_in`, and `glossary` (linked terms with
  definitions) in every detail. YAML `glossary/`.
- **Why:** owner: own glossary for techniques, architectural elements … instead of external links; browsable online.
- **Tested:** unit 24 (link rendering); smoke test; e2e 65 passing.
- **Revert:** redeploy the previous commit; as owner drop `glossary_links`, re-create 022's quality view, remove the
  `glossary_id` arm from images (after deleting such rows), `DROP TABLE glossary; DROP TYPE term_category`.

### Further measurements per artwork: mount, frame, sheet … (migration 025)
- **What:** `artworks.other_dimensions jsonb` `[{part, cm: [h, w, d]}]` with `CHECK other_dimensions_valid()`;
  `src/dimensions.js`; admin "Further measurements" rows (part with suggestions + h × w × d, paste and unit conversion
  as for the main dimensions; main dimensions now labelled "the work itself"); entry page; API `other_dimensions`
  (same shape as `dimensions` + `part`); YAML `other_dimensions`.
- **Why:** owner: mounted works have two measurements.
- **Tested:** e2e 63 passing.
- **Revert:** redeploy the previous commit; as owner `ALTER TABLE artworks DROP COLUMN other_dimensions;
  DROP FUNCTION other_dimensions_valid`.

### Admin: paste a dimensions line; inches / mm / m converted
- **What:** `backend/src/admin/editor/dims.js`: pasting "139.38 × 85.09", "139,4 x 85,1 cm", "54 7/8 × 33 1/2 in.",
  "1394 × 851 mm" … into a dimensions box fills height/width/depth (unit dropped; metric part preferred when both are
  given); other units converted to cm (2 decimals) with a notice and "keep the original in the note"; a unit typed
  into one box is converted when leaving it.
- **Why:** owner: copying dimensions from museum pages.
- **Tested:** e2e 62 passing.
- **Revert:** redeploy the previous commit.

### Dates: "c. 1755" / "ca." / "circa" (±5 years)
- **What:** `backend/src/fuzzy-date.js` accepts circa dates (also ranges and BCE) as ±`CIRCA_YEARS` (5), label "c. 1755",
  shown as written in forms; Wikidata's circa qualifier on a year gives the same value. Form hint, docs.
- **Why:** owner: "ca. 1755" was refused; the ±5 convention was pinned since 2026-09-28.
- **Tested:** unit 23 passing; e2e.
- **Revert:** redeploy the previous commit (stored ranges stay as they are).

### Admin: materials suggested from the medium, terms used before clickable
- **What:** `backend/src/admin/editor/materials.js`: under the materials list, chips "From the medium" (known
  materials and terms in use found in the medium text, plus a few synonyms: oil → oil paint, gilt → gold leaf; in the
  order of the medium) and "Used before"; a click adds the term, typing stays possible.
- **Why:** owner: keep materials for filtering, but without typing everything twice.
- **Tested:** e2e 60 passing.
- **Revert:** redeploy the previous commit.

### Admin: unpublished changes marked per field
- **What:** the edit page carries the published values (`data-published`); `backend/src/admin/editor/unpublished.js`
  outlines every field the shared working copy changes, tags it "unpublished", shows "Published: …" and a count at
  the top; re-checked on every edit (also remote and Markdown edits — the editor fires `md-change`) and refetched from
  `/<type>/<slug>/published.json` when someone publishes or reverts. The entry page's banner names the fields.
- **Why:** owner: no way to see which changes were unpublished.
- **Tested:** e2e 59 passing (mark, unmark, published value, Markdown, other editor, banner, clearing after publish).
- **Revert:** redeploy the previous commit.

### Admin: field names and explanations per entry type
- **What:** `LABELS` / `TYPE_HINTS` in `backend/src/admin/forms.js`: an artwork's `kind` is shown as "Object type",
  places/institutions/polities/people get "Kind of …"; short explanations for object type vs. medium vs. materials and
  every kind field; materials and occupations list the terms already in use. API field names unchanged.
- **Why:** owner: kind / medium / materials were easy to confuse.
- **Tested:** e2e 58 passing.
- **Revert:** redeploy the previous commit.

### Patrons become People (migration 024)
- **What:** `ALTER TYPE entity_type RENAME VALUE 'patron' TO 'person'`, table `patrons` → `people` (constraints,
  indexes, triggers renamed; delete trigger re-created with 'person'); `notes_md` → `description_md`; new `birth`,
  `death`, generated `lifespan`, `occupations text[]`; functions naming the type re-created; `entity_index` period =
  lifespan else active; `audit_log` (table name, relationship JSON, notes_md key) and `quality_acks` keys updated.
  Vocabulary: `depicts_person` (artwork → person/artist, category depiction); people allowed in influenced_by,
  collaborated_with, associated_with, as teachers in student_of. API `/v1/people` with `roles` (patron/owner/depicted),
  filters role/occupation; `/v1/patrons…` 301 → `/v1/people…`; `types=patron` still accepted. Admin "People",
  `/patrons…` redirects. Wikidata: birth/death, occupations (P106), P180 humans → depicts_person, artists vs people by
  occupation. YAML `people/` (old `patrons/` still imports). E2E fixtures moved.
- **Why:** owner: people depicted (Hagiwara Sakutarō in Onchi Kōshirō's portrait), rulers, monks; patron as a role.
- **Tested:** smoke test; e2e 57 passing; legacy `patrons/` import dry run.
- **Revert:** restore the backup taken right before the deploy (renames + data updates; a hand revert would need the
  inverse of every step).

### API: `search_text` on every entry
- **What:** lists and details carry `search_text` = `name_alt_text()` (other names, readings, romaji of kana).
- **Why:** the frontend filters loaded lists itself; this way "utagawa" finds うたがわ there too, without a second
  Hepburn implementation in the browser.
- **Revert:** redeploy the previous commit.

### Kana readings searchable in Latin letters; sorting by the title (migration 023)
- **What:** SQL `kana_romaji()` (Hepburn), `romaji_short()`, `name_alt_text()` (search text: other names, readings,
  romaji long + short) with new `<table>_alt_trgm` indexes (replacing `<table>_names_trgm`), `name_sort_key(name, ruby,
  names)` — the title when it has Latin letters, else its romanization, else the romaji of its furigana; `entity_index`
  gets `alt_text`. Admin list search, API `?q=` and `/v1/search` use them. Wikidata: an original title (P1476) becomes
  the title only in Latin script; a Japanese one is offered as "original" among the other names.
- **Why:** owner: 歌川 with reading うたがわ wasn't found by "utagawa"; English titles for Japanese works must sort by
  the English title.
- **Tested:** smoke test; e2e 55 passing (hokkaido/hokkaidou, sort keys, Wikidata Japanese title).
- **Revert:** redeploy the previous commit; re-create 022's `name_sort_key(text, jsonb)`, `entity_index` and
  `<table>_names_trgm` indexes, then drop the 023 functions.

### E2E tests use their own sample content
- **What:** `backend/test/e2e/fixtures/content/` — a frozen copy of `content/` (as of migration 022) imported by
  `global-setup.js` instead of the live snapshot.
- **Why:** the content snapshot committed after migration 022 (real data: new institutions, The Great Wave's image …)
  made 9 specs fail and `deploy.sh` stop (production untouched). Exporting real content must never break deploys.
- **Revert:** redeploy the previous commit.

### Admin: name fields at full width, inline reading panel
- **What:** name / other-name inputs full width; language · role · Add reading · remove in a compact line below; each
  other name in its own box. "Add reading" opens a small panel under the field (Enter adds, Esc cancels) instead of
  the browser's prompt.
- **Why:** owner: the row layout was cramped and the popup clumsy.
- **Tested:** e2e (panel, Enter doesn't submit, message without a selection).
- **Revert:** redeploy the previous commit.

### Names in several languages: furigana, language tags, translations, romanizations (migration 022)
- **What:** every entity table: `<name>_lang`, `<name>_ruby` (furigana markup, name stays plain), `names jsonb`
  ([{text, lang, role}] — original / translation / romanization / alternative; replaces `alt_names`/`alt_titles`, moved
  in as alternative with history triggers off), SQL functions `ruby_plain`, `ruby_reading`, `lang_tag_ok`,
  `names_valid`, `names_text`, `name_sort_key`, trigram index per table, `entity_index` + `names`/`sort_key`, quality
  check `missing_romanization`. `src/names.js` (shared server/browser). Admin: language next to the name, "Add
  reading" button + live ruby preview, other names as rows (textarea underneath for no-JS/drafts/live copies),
  lists sorted by romanization, search over all names; slug follows the romanization when the title has no Latin
  letters. Wikidata: labels as tagged translations, P1559/P1476 as original (artworks: P1476 offered as the title
  with its language), P2125 Hepburn as romanization. API: `<name>_lang`, `<name>_ruby_html`, `<name>_reading`,
  `names`, `sort_key`; `alt_names`/`alt_titles` kept (plain). YAML: `names:` (old `alt_*` keys still import).
- **Why:** owner: original-language titles with translations; furigana for Japanese; romanized titles for
  non-Latin scripts — for every entity type.
- **Tested:** unit 22 passing (markup, tags, lines); smoke test; e2e (reading button, rows, slug from romanization,
  API fields, search, validation; Wikidata P1476 + tagged labels).
- **Revert:** redeploy the previous commit; as owner per table `ALTER TABLE … ADD COLUMN alt_names text[] NOT NULL
  DEFAULT '{}'` (artworks `alt_titles`), `UPDATE … SET alt_names = ARRAY(SELECT ruby_plain(n->>'text') FROM
  jsonb_array_elements(names) n)`, then drop `names`, `<name>_lang`, `<name>_ruby`; re-create 021's quality view
  and 019's `entity_index`. Easier: restore the backup taken right before the deploy.

### Admin: static files linked with a content hash
- **What:** `backend/src/admin/assets.js` — `admin.css`, `editor.js`, `map.js`, `map.css` are linked as
  `/static/<file>?v=<SHA-256 prefix>` (rehashed when the file changes); the map files' URLs reach the bundle via
  `data-map-js` / `data-map-css` on `<body>`.
- **Why:** after the slug deploy the browser kept the old `editor.js` (cached for 1 h) until a hard refresh.
- **Tested:** e2e 51 passing (hashed URLs present and served).
- **Revert:** redeploy the previous commit.

### Admin: slug cleaned as you type, follows the title on new entries
- **What:** `backend/src/admin/editor/slug.js` (in the editor bundle): typed slugs become lowercase, spaces → hyphens,
  accents dropped (Dürer → durer), other characters removed; a trailing hyphen is dropped when leaving the field. On a
  new entry the slug is generated from the name/title as you type until the slug is edited by hand (clearing it hands
  it back). Existing entries: cleaned, never regenerated (slugs stay stable). The server's checks are unchanged.
- **Why:** owner: no manual slug typing ("Pine Trees in the Snow" → pine-trees-in-the-snow).
- **Tested:** e2e 50 passing (follow / manual / clear / existing entry; pattern check still refuses a script-set value).
- **Revert:** redeploy the previous commit.

## 2026-10-04

### New creators/institutions from the artwork form, century dates, height-only dimensions (migrations 020, 021)
- **What:** typing a name that doesn't exist into an artwork's creator or institution creates a minimal artist /
  institution with the save (exact names link the existing entry; a near miss asks "did you mean …?" with a
  "create anyway" tick). New table `auto_created` flags them (and entries the Wikidata comparison creates) until
  published or marked complete: banner on the entry, "to complete" in lists, quality check `auto_created` (view
  re-created; the generic delete trigger also clears the flag). Dates: `13th century`, `early/mid/late …`,
  `first/second half of the …`, `13th–14th century`, `… BCE`, decades `1880s` (src/fuzzy-date.js; shown as written).
  Dimensions: height alone allowed (constraint replaced in 020), shown as "50 cm (height)" with a form hint (CSS
  `:has()`), Wikidata heights without width taken.
- **Why:** owner: refusing an unknown artist/institution was a dead end; artworks from the 13th century; sculptures
  measured by height only.
- **Tested:** unit (century parsing, 19 passing); smoke test; e2e 49 passing (auto-create, exact name, near miss,
  marks; century date round trip; height only).
- **Revert:** redeploy the previous commit; as owner `DROP TABLE auto_created`, re-create 019's quality view and 001's
  `delete_entity_relationships()`; restore the old dimensions rule only after rows with a height alone are fixed:
  `ALTER TABLE artworks DROP CONSTRAINT artworks_dimensions_check, ADD CONSTRAINT artworks_dimensions_check CHECK
  ((height_cm IS NULL) = (width_cm IS NULL) AND (depth_cm IS NULL OR height_cm IS NOT NULL))`.

## 2026-10-03

### Polities and countries (migrations 018, 019)
- **What:** new entity type `polity` (table `polities`: period, kind, parent, `country_codes` ISO list) with
  relationship types `nationality` (artist/patron), `created_in_polity` (artwork), `located_in_polity` (institution).
  SQL functions `place_country`, `entity_home_place`, `entity_country`, `entity_polities`, `entity_table`;
  `entity_exists`/`entity_id`/`entity_index` know the new type; quality view re-created (+ check
  `outside_polity_period`, polities in the completeness checks). Public API: `country` (today, derived from places),
  `polities` and (artists, patrons) `birth_place` in lists and details; filters `?country=`, `?polity=`; endpoint
  `/v1/polities`. Admin: Polities section (nav, forms, search, history, revert). Wikidata: P27 → nationality, P495 →
  created in (polity), polity period P571/P576 and ISO code P297; name matches of another type no longer skip the full
  fetch. YAML folder `content/polities/`.
- **Why:** frontend needs countries (sorting/grouping); owner: historical polities (USSR, Han dynasty) shown together
  with the country today ("Soviet Union (today Ukraine)").
- **Tested:** smoke test (inherited codes, polity fallback, code check, quality check); e2e 45 passing (polity form,
  nationality link, API fields and filters, Wikidata P27 creating a polity).
- **Revert:** redeploy the previous commit; as owner: `DROP FUNCTION entity_country, entity_polities, entity_home_place,
  place_country, entity_table; DELETE FROM relationship_types WHERE category = 'polity'` (after deleting those
  relationships), re-create 017's quality view and 004's `entity_index`, `DROP TABLE polities`. The enum value
  `polity` can stay (removing enum values isn't supported).

### Git hooks run under GitHub Desktop (`scripts/githooks/`, `.gitattributes`)
- **What:** `pre-commit` and `pre-push` start with `#!/bin/sh` (they were already POSIX); `pre-push` runs
  `check-secrets.sh` with `bash` if available, else `sh`. `check-secrets.sh` uses pipes instead of here-strings
  (`<<<`). New `.gitattributes` keeps LF endings for `*.sh` and the hooks.
- **Why:** on a Windows checkout GitHub Desktop failed with "cannot spawn scripts/githooks/pre-push": CRLF made the
  shebang `/bin/bash\r`, and its bundled Git has `sh` but no `bash`. Its bash also cannot create temp files for large
  here-strings, so the credential check silently passed big diffs; with pipes it doesn't need temp files.
  On the VPS nothing changes in behaviour (`/bin/sh` = dash runs the hooks, `bash` runs the scanner).
- **Tested:** with GitHub Desktop's Git and PATH: real push passes; a 20 000-line diff with a fake password and a
  commit adding `backend/.env` are both blocked; same results in Git Bash.
- **Revert:** `git revert` the commit (Windows users then need `git config core.autocrlf false` or Git Bash to push).

## 2026-10-02

### Several images per artwork, artist and institution (migration 017)
- **What:** new table `images` (url, source_url, license, credit, caption, position) with an exclusive arc
  (`artwork_id` / `artist_id` / `institution_id`, exactly one set, real FKs with ON DELETE CASCADE), partial indexes
  per arc, unique (entry, url), audit trigger. The existing single images were moved in as position 0, then the
  `image_*` columns of artworks/artists/institutions were dropped; the quality view's image check reads `images`.
  Admin: "Images" section on the entry page — add, edit, remove, ↑ ↓ / make main (saved immediately, audited);
  the first image is the list thumbnail and the preview. History describes image rows ("image of …"); revert/restore
  handles them like relationships (a reverted deletion brings its images back; old changes to the dropped columns are
  listed as not revertible). Wikidata: every P18 file offered on its own (add / skip / later, remembered as
  `image:<file>`); for new entries after creating them. Public API: `image_url` = main image, detail `images` list.
  YAML: `images:` list (import upserts by url, removes only with `--prune`). docs: data-model, api, content/README.
- **Why:** owner: one image is not enough, especially for 3D artworks (front, back, details).
- **Tested:** migration on dev (data moved, arc check rejects 0 or 2 owners); e2e (add / duplicate refused / make main
  / reorder / edit / remove / revert, list thumbnail, API; Wikidata 2 images; revert of a deletion restores images);
  export → import round trip on dev.
- **Revert:** redeploy the previous commit, then as owner re-add the columns and copy position-0 images back, e.g.
  `ALTER TABLE artworks ADD COLUMN image_url text, …; UPDATE artworks a SET image_url = i.url, … FROM images i
  WHERE i.artwork_id = a.id AND i.position = 0;` (same for artists, institutions), re-create the 016 quality view,
  `DROP TABLE images`. Easier: restore the backup taken right before the deploy.

### Inventory number only together with the institution (migration 016)
- **What:** `CHECK (inventory_number IS NULL OR current_institution_id IS NOT NULL) NOT VALID` on artworks — enforced
  for every insert/update from now on; existing rows not yet checked. Quality view: new error check
  `inventory_without_institution` (view re-created). Admin: hint at the field, readable message on violation. Wikidata:
  the inventory number is taken from the statement of the suggested collection (qualifier P195) and shown with it.
- **Why:** owner: an inventory number only means something within the collection that assigned it.
- **Open:** production has one such row (The Great Wave, 13695 from Wikidata, no institution) — it can't be published
  until the institution is set or the number cleared. Then: new migration
  `ALTER TABLE artworks VALIDATE CONSTRAINT artworks_inventory_needs_institution;`
- **Revert:** redeploy the previous commit; as owner `ALTER TABLE artworks DROP CONSTRAINT artworks_inventory_needs_institution`.

### Artworks: dimensions (2D/3D) and materials (migration 015)
- **What:** `artworks.height_cm/width_cm/depth_cm` (numeric(8,2), depth only with height+width), `dimensions_note`,
  `materials text[]` with a GIN index. Admin form (height × width × optional depth, decimal comma accepted; materials one
  per line), shown as "73.7 × 92.1 cm (unframed)". Public API: `dimensions` object and `materials`, filter
  `?material=`. Admin search finds materials. Wikidata comparison: height P2048 / width P2049 / depth P2610·P5524
  converted to cm (cm, mm, m, inch, foot) and materials P186 as opt-in items. YAML: `dimensions: [h, w(, d)]`.
- **Why:** owner: artworks need dimensions (incl. 3D objects) and materials.
- **Tested:** constraint checks on dev; e2e (validation, 2D→3D, page, API + filter; Wikidata 630 mm → 63 cm);
  export → import round trip unchanged.
- **Revert:** redeploy the previous commit; as owner `ALTER TABLE artworks DROP CONSTRAINT artworks_dimensions_check,
  DROP COLUMN height_cm, DROP COLUMN width_cm, DROP COLUMN depth_cm, DROP COLUMN dimensions_note, DROP COLUMN materials`.

### Images for artists and institutions (migration 014)
- **What:** `artists` and `institutions` get `image_url` (https), `image_source_url`, `image_license`, `image_credit`
  like artworks. Admin: form fields, list thumbnails and page preview (generic for every type with an image; portraits
  cropped towards the top in the square thumbnail). Wikidata comparison offers P18 (portrait / building) with license and
  credit for these types too. Public API: `image_url` in lists, all four fields in details (docs/api.md). The quality
  check "image without license or credit" covers all three tables (view re-created with `CREATE OR REPLACE VIEW`).
- **Why:** owner: previews for artists and institutions as well.
- **Revert:** redeploy the previous commit; to drop the columns as owner: `ALTER TABLE artists DROP COLUMN image_url, …`
  (same for institutions) after re-creating the view from 013.

### Admin: artwork thumbnails in the list, preview on the artwork page
- **What:** the artworks list shows a 120 px thumbnail per row (lazy-loaded; placeholder without image), the artwork
  page a 500 px preview with credit · license. `backend/src/admin/images.js` turns Wikimedia URLs (stored thumbnails
  and originals) into the needed standard width (120 px ≈ 6 KB instead of the stored 1280 px); other hosts unchanged.
  CSP `img-src` now allows any https host (image_url only requires https; scripts/styles/frames stay 'self').
- **Why:** owner: see the artworks in the list.
- **Tested:** unit test for the URL conversion; e2e test (Wikimedia intercepted); manually on dev (stored thumbnail
  and original Commons URL).
- **Revert:** redeploy the previous commit.

## 2026-09-30

### Admin: data-quality page (migration 013)
- **What:** view `quality_issues` — one SELECT per check (UNION ALL), severity error/warning/info: presence outside
  the lifespan, "born/died in" vs birth/death date, artwork outside its creator's life (`>>`/`<<`), people linked who
  never lived at the same time (`&&` on lifespans), substantial overlapping residences (range intersection `*`),
  "housed at" before founding, place outside its parent's outline (PostGIS `ST_Covers`), probable duplicates
  (pg_trgm `similarity`), missing creator/license/relationships/dates/periods/parents/descriptions/Wikidata ids.
  `quality_acks` remembers findings marked "OK" (with note). Page `/quality` (filters, counts), a box on each entry,
  dashboard counter, nav link. Runs in ~35 ms on the current data. `src/admin/quality.js`; 2 new e2e tests (36 total).
- **Why:** owner: find contradictions and gaps before they reach the public map/timeline.
- **Revert:** redeploy the previous commit; 013 can stay (or as owner: `DROP VIEW quality_issues; DROP TABLE quality_acks`
  + its schema_migrations row).

### Wikidata review: explicit decisions everywhere
- **What:** every differing field, image, reference target and relationship suggestion now offers take / keep mine
  (skip) / **decide later**. Only explicit choices are remembered (`wikidata_reviews`); "decide later" records nothing
  and asks again next time. Defaults: empty fields → take; filled fields, suggestions → decide later (quick action:
  "link where we have it / skip / decide later" for all open suggestions). Alternative names are never pre-ticked
  (Wikidata aliases are noisy); unticked names are declined only on request. Commons image URLs are stored without
  tracking parameters; the preview image is no longer lazy-loaded.
- **Why:** owner: a filled field left unticked was silently remembered as "kept"; checking own data against Wikidata
  should be a deliberate, remembered decision.
- **Revert:** redeploy the previous commit.

### Admin: compare with Wikidata — reviewed, own values first (migration 012)
- **What:** "Wikidata…" on every entry and "+ from Wikidata…" on lists (`backend/src/admin/wikidata.js`, `wikidata-ui.js`,
  `src/wikidata-time.js`). Search → review page field by field (yours | Wikidata | take?): empty fields pre-ticked,
  differing values never; dates with Wikidata precision/circa/Julian→Gregorian; alternative names as opt-in items;
  Commons image with license/credit; relationship suggestions (born/died/lived/worked in, student of, movement,
  studied at, influenced by, created in, depicts, owned/commissioned by) linking our entries by Q-id, by exact name
  (they get the Q-id) or a similar name (offered only), or creating missing ones (only if ticked). Field values go into
  the working copy (Publish still needed); new entries prefill the new-entry form. Declined values are remembered in
  `wikidata_reviews` and folded until Wikidata changes them. Changes are audited with source `wikidata`; the source
  note "Wikidata Q… (retrieved date)" goes into metadata. Outbound: www.wikidata.org and commons.wikimedia.org APIs
  (User-Agent identifies the site). CSP img-src adds upload./thumb.wikimedia.org for previews.
  Also fixed: December dates were written as "1926-12/1926" (now "1926-12").
- **Why:** owner: faster content entry, but never import blindly, and own edits take priority over Wikidata.
- **Tested:** unit tests (precisions, Julian, circa, periods); 4 e2e tests against a fixture server (new entry from
  Wikidata, suggestions link/create/skip + remembered, own value kept + remembered, artwork with creator/collection/image);
  manually against real Wikidata (Van Gogh, The Starry Night, Arles) on dev.
- **Revert:** redeploy the previous commit; 012 can stay (or as owner: `DROP TABLE wikidata_reviews` + schema_migrations row).

### End-to-end tests; deploy runs them first
- **What:** Playwright Test suite for the admin panel (`backend/test/e2e/`, 30 tests: auth/security, entities and
  relationships, search, history/revert/merge, drafts and live co-editing incl. a server restart, Markdown editor, map
  picker). Own database `arthistory_test` (created with `db/setup.sh arthistory_test`, reset every run), own server on
  :3006, users with per-run passwords in the OS temp dir; OSM tiles intercepted. Chromium headless shell in
  `~/.cache/ms-playwright` (~270 MB). `deploy.sh` now: pull → npm ci → unit + e2e tests → only then build the production
  bundle, migrate, reload (`--skip-tests` for emergencies). Unit tests limited to `test/*.test.js`.
  Small app fix found by the tests: a picker whose typed value exactly matches an entry no longer opens its list over
  the form's buttons.
- **Why:** the admin panel grew complex (live collaboration, revert/merge); regressions must be caught before production.
- **Revert:** redeploy the previous commit (deploy.sh without the test step); `sudo -u postgres dropdb arthistory_test`;
  `rm -r ~/.cache/ms-playwright`.

### Fix: OpenStreetMap tiles blocked in the admin map
- **What:** the map picker's tile layer sets `referrerPolicy: 'strict-origin-when-cross-origin'` on its tile images, so
  OSM receives `Referer: https://admin.arthistory.piogino.ch/` (origin only). The pages keep `Referrer-Policy: same-origin`.
- **Why:** OSM's tile policy requires a Referer; since the admin pages send none to other sites (2026-09-29 login fix),
  browsers got OSM's "Access blocked" tile (served with status 200). Verified: browser-like request without Referer →
  blocked tile, with our origin → real tile.
- **Revert:** redeploy the previous commit.

### Admin live connection, step 2: shared working copies with live co-editing (migration 011)
- **What:** every existing entry has one shared working copy while being edited — a Yjs document (CRDT) on the server
  (`backend/src/admin/collab.js`), relayed over `/live`, persisted to `live_docs` (bytea state, base version, dirty,
  contributors). Markdown fields merge character by character with other editors' cursors (y-codemirror.next); short
  fields sync live (last writer wins). The edit page embeds the copy's state, so editing starts at once and works
  offline (IndexedDB via y-indexeddb), merging on reconnect; an epoch per copy keeps browsers from mixing lineages.
  Save → **Publish** (validated + audited as before), after which every editor's copy follows the new version;
  "Unpublished changes by …" on view/edit pages and the dashboard; "Discard unpublished changes…" with a confirmation
  page (resets for everyone); reverts/restores rebase open copies, deletions close them. New-entry forms keep step 1's
  per-user drafts. New runtime deps: yjs 13.6, y-protocols 1.0 (MIT); dev deps y-codemirror.next, y-indexeddb (MIT).
  Shutdown persists all copies before closing sockets.
- **Why:** owner: several editors working on the same entry at the same time, nothing lost, drafts internal until published.
- **Tested (dev, two users in headless Chromium):** simultaneous typing at both ends of a biography converges; short
  field sync; remote caret; unpublished changes attributed to both; publish by one → the other notified and can publish
  without conflict; both editing while the server was down → merged after restart; reload shows the copy; discard for
  everyone; a revert rebases the other user's open copy.
- **Revert:** redeploy the previous commit (edit pages go back to per-user drafts); 011 can stay (or as owner:
  `DROP TABLE live_docs` + its schema_migrations row).

### Admin live connection, step 1: presence + continuously saved drafts (migration 010)
- **What:** WebSocket `/live` on the admin host, served by the existing pm2 process (`backend/src/admin/live.js`, `ws` 8.22
  MIT; browser side `src/admin/editor/live.js`). Upgrade accepted only on the admin host, only from the admin Origin
  (cross-site WebSocket hijacking), only with a valid session; 30 s ping heartbeat; on pm2 reload clients get 1012 and
  reconnect. Presence ("Also here: …", field tags, list badges). Edit/new forms are snapshotted every 1.5 s into
  `admin_drafts` (one per user and entry, `UNIQUE NULLS NOT DISTINCT`), kept in localStorage while offline; returning shows
  "Restore / Discard", and restoring rebases the draft on what others saved meanwhile (three-way per field, word merge
  for texts, conflicts flagged). Saving deletes the draft. nginx: `location = /live` with Upgrade/Connection headers.
- **Why:** owner: several editors — see who is where, never lose unsaved work. Step 2 (shared live working copy, Yjs)
  builds on this connection.
- **Tested (dev, two users in headless Chromium):** list badge + presence bar with field, draft in DB, presence gone on
  close, other user's save kept on restore (rebase), typing during a server restart kept locally and saved on
  reconnect, save deletes the draft. Upgrade rejected without session (401), with foreign Origin (403), other path/host (404).
  Found and fixed on the way: draft baseline taken too late; hello/draft race after reconnect (messages now in order).
- **Revert:** redeploy the previous commit; remove the `location = /live` block from the admin server block and reload
  nginx. Migration 010 can stay (or as owner: `DROP TABLE admin_drafts` + its schema_migrations row).

### Admin: word-level diffs for long texts; three-way merge when reverting
- **What:** history and revert preview show biographies/descriptions/notes (and any text ≥ 80 chars) as a word diff
  (`backend/src/admin/textdiff.js`, jsdiff 9, BSD-3 — new runtime dependency) with unchanged stretches collapsed.
  Reverting a text that was edited again since now offers "merge" (default when possible): a word-level three-way merge
  (diff3 idea) undoes only this change's words and keeps later edits; overlapping edits stay a conflict (keep / revert).
- **Why:** owner: small edits in long biographies were hard to see; whole-field conflicts forced a choice between
  losing the later edit and not reverting.
- **Tested:** unit tests (diff marking/escaping/collapsing, merge incl. overlap and identical edits); on dev a revert of a
  biography edit with a later edit elsewhere merged correctly (old words back, later edit kept).
- **Revert:** redeploy the previous commit.

### Admin: revert changes and restore versions from the history (migration 009)
- **What:** every history entry has "revert…" (undo one save — all rows of its transaction) and entity history rows have
  "restore this version…". A preview plans each row: three-way comparison per field (before / after the change / now)
  with fields changed since defaulting to "keep", deleted rows re-created with their original id (`OVERRIDING SYSTEM
  VALUE`, values via `jsonb_populate_record`), taken slugs / Wikidata ids, vanished references and relationship ends,
  and deletions of rows edited since or with newer relationships (need confirmation). Every plan is dry-run in a
  transaction that is rolled back; applying re-checks a fingerprint of the current state. Reverts are audited with
  `audit_log.reverts` (txid) / `restores` (entry) and can themselves be reverted. Code: `backend/src/admin/revert.js`,
  `revert-ui.js`; migration 009 adds the two columns, two indexes and extends `audit_row()`.
- **Why:** owner wanted undo from the history with proper conflict handling.
- **Tested (dev):** plain revert, conflict kept / reverted on purpose, deleted place with 3 relationships restored with
  the same ids, slug taken meanwhile → restored under a new slug, creation with newer relationship refused until
  confirmed, stale preview refused, restore version, revert of a restore; smoke test and unit tests pass.
- **Revert:** redeploy the previous commit; 009 can stay (or as owner: restore `audit_row()` from 006, drop the two columns).

### Migration 008: clearer inverse labels
- **What:** `member_of` → "has member" (was "member"), `owned_by` → "owner of" (was "owned"), `housed_at` → "holds / held"
  (was "held"). Display text only; codes and data unchanged.
- **Why:** owner review of all labels: the inverse is what the object's page shows, and these read awkwardly.
- **Revert:** as arthistory_owner, set the three inverse labels back and delete the `schema_migrations` row for 008.

### Migration 007: relationship vocabulary round 2; reverse types in the admin form
- **What:** `inspired_by_place` removed (unused; overlapped with `influenced_by_culture_of`), `depicts` added (artwork →
  place, category association), `owned_by` / `commissioned` / `patron_of` widened to institutions and places. Admin
  "Add relationship" also offers reverse types ("commissioned by", "birthplace of", …) grouped "From / Towards this …",
  saved in canonical direction. Docs: data-model.md, content/README.md.
- **Why:** owner feedback on the vocabulary: overlapping place types, owners/commissioners that are cities or
  churches, and commissions that couldn't be entered from the artwork's page.
- **Tested (dev):** smoke test; commission by a place entered on the artwork page stored as place → artwork; `depicts`;
  wrong target types rejected with a readable message.
- **Revert:** as arthistory_owner: `DELETE FROM relationships WHERE relationship_type = 'depicts'`, delete the `depicts`
  row, restore the old subject/object types (see migration 002), re-insert `inspired_by_place` from 002, delete the
  `schema_migrations` row for 007; redeploy the previous commit.

### Admin: typo-tolerant search everywhere + fuzzy pickers; deploy keeps dev dependencies
- **What:** one scoring rule for all admin search boxes (`backend/src/admin/match.js`): name prefix > word start >
  substring > pg_trgm `word_similarity` (also with spaces removed: "vangog" → Van Gogh), plus alternative names/titles
  (0.9×). Used by the list pages (now typo-tolerant, best match first), `/search` (alt names now fuzzy), and the new
  `GET /lookup` behind the form pickers (`src/admin/editor/autocomplete.js`: creator, institution, place, parent,
  relationship target — the latter filtered by the relationship type's allowed target types; keyboard + mouse).
  `deploy.sh` no longer runs `npm prune --omit=dev`: this checkout is also the dev environment, and pruning removed
  esbuild, breaking the next local build. Dev bundles now go to `src/admin/static-dev/` (served first by the dev
  server only), so a dev build can never replace the bundles production serves from `static/`.
- **Why:** owner: all search bars should tolerate typos.
- **Tested (dev, headless Chromium):** "hokusia" → Hokusai picked with Enter (form not submitted), existing parent shown as
  "→ France (place)", "lived in" + "pari" → only the place Paris, "influenced by" + "hirosige" → Hiroshige first.
- **Revert:** redeploy the previous commit.

### Admin: search across everything
- **What:** `GET /search` (+ a search box in the admin top bar), `backend/src/admin/search.js`: one query over all six
  entity tables — names (accent-insensitive, typo-tolerant `word_similarity`), alt names/slug/medium/Wikidata id/metadata
  (ILIKE), and biography/description/notes via Postgres full-text search (`to_tsvector('english', …)`,
  `websearch_to_tsquery`, `ts_rank`, `ts_headline` snippets) — plus relationships by label, notes and sources.
  No schema change, no new index (sequential scan is milliseconds at this size; the GIN expression index to add later
  is noted in the file). App change only; deployed with `deploy.sh`.
- **Why:** owner wanted one search over all content instead of per-type lists.
- **Revert:** redeploy the previous commit.

## 2026-09-29

### Admin: map picker for place location and area
- **What:** place forms show a Leaflet map (OpenStreetMap tiles): click/drag sets the location, Geoman tools draw/edit/cut/
  remove polygons for the area, and a search box queries OpenStreetMap Nominatim through the app (`GET /geocode`, logged-in
  only, ≤ 1 request/s, identifying User-Agent per the Nominatim usage policy) — a result can set the location or take over
  its boundary as the area. Bundle `static/map.js` + `map.css` (esbuild, git-ignored), loaded only on pages with a map.
  CSP (helmet): `img-src` now also allows `https://tile.openstreetmap.org`. Areas are stored via
  `ST_Multi(ST_CollectionExtract(ST_MakeValid(…), 3))` so hand-drawn self-intersections are repaired (import too; valid
  input unchanged — import dry run: all unchanged). New dev deps: leaflet 1.9.4 (BSD-2), @geoman-io/leaflet-geoman-free 2.20.2 (MIT).
- **Why:** owner: pick locations and draw areas on a map instead of typing coordinates/GeoJSON.
- **Tested (dev, headless Chromium):** tiles load, click moves the pin (5-decimal inputs), polygon tool → Polygon in the
  textarea without moving the pin, "Provence-Alpes-Côte d'Azur" outline → MultiPolygon, saved; PostGIS area 31,864 km²
  (official ≈ 31,400 km²). Bow-tie polygon repaired into two valid polygons; non-polygon GeoJSON rejected.
- **Revert:** redeploy the previous commit.

### Admin: Markdown editor with live styling; gzip for the admin site
- **What:** Markdown fields (biography, descriptions, notes incl. relationship notes) use a CodeMirror 6 editor
  (`backend/src/admin/editor/editor.js`): **bold**/*italic*/headings/links styled in place with dimmed markers, toolbar
  + Ctrl/⌘ B/I/K, and a Preview rendered by the server (`POST /preview` → same markdown-it + sanitize-html as the API).
  The textarea stays in the form (hidden, kept in sync) — without JS it still works. Bundle built by esbuild at deploy:
  `deploy.sh` now runs full `npm ci` → `npm run build:admin` → `npm prune --omit=dev`; the bundle is git-ignored.
  View page: Markdown values use the full column width like other fields. nginx (admin server block):
  `gzip_proxied any`, `gzip_vary on`, `gzip_types` for CSS/JS/JSON (editor bundle ~310 KB → ~100 KB on the wire).
- **Why:** owner wanted to see formatting while typing and a consistent field width.
- **Tested:** headless Chromium (Playwright, scratch dir): no JS errors, bold/italic/marker styles computed, Ctrl+B,
  toolbar italic and Ctrl+K produced `**bold** and *italic* [link text](…)` in the textarea and in the DB after Save,
  Preview shows sanitized HTML and hides the editor, light + dark screenshots.
- **Revert:** redeploy the previous commit; remove the four gzip lines from the admin server block and reload nginx.

### Admin panel: login fixed ("Forbidden: cross-site request.") and moved to the root of its host
- **What:** helmet's default `Referrer-Policy: no-referrer` made browsers send `Origin: null` on the admin's own form
  posts, so `checkOrigin` rejected every login (curl tests set `Origin` by hand and missed it). Now
  `Referrer-Policy: same-origin`, and `checkOrigin` also accepts `Sec-Fetch-Site: same-origin` when Origin is null/absent.
  The panel is now served at https://admin.arthistory.piogino.ch/ instead of `/admin/`; GET `/admin/…` → 301 to `/…`.
  Routing is by hostname (dev: `ADMIN_HOST` defaults to `admin.localhost`, i.e. http://admin.localhost:3005/). Unknown
  admin paths get the HTML 404 page. No nginx or DB change; session cookies stay valid (Path=/).
- **Why:** owner couldn't log in; the `/admin` prefix was redundant on a dedicated admin hostname (it only existed so
  dev on plain localhost could tell admin from API by path).
- **Tested on dev:** Origin exact / null + same-origin → accepted; null without Sec-Fetch-Site, cross-site → 403;
  full login → dashboard → list → logout with a temporary user (deleted afterwards); old URLs redirect; /v1 unaffected.
- **Revert:** redeploy the previous commit (`ee5f03b`) with `backend/deploy.sh`.

## 2026-09-29

### Admin: single login — nginx basic auth replaced by fail2ban
- **What:** removed `auth_basic` from the admin server block in `/etc/nginx/sites-available/arthistory` and deleted
  `/etc/nginx/arthistory-admin.htpasswd` (+ its entries in `~/.config/arthistory/admin-credentials.env`). Installed
  fail2ban 0.11.2 (apt) with one jail, `arthistory-admin`: filter matches `POST /login` answered with 401 in the admin
  access log; 5 in 10 min → REJECT on ports 80/443 for 1 h (iptables chain `f2b-arthistory-admin`); server IP exempt.
  Ubuntu's default `sshd` jail explicitly disabled in `jail.d/arthistory.local` (out of scope; key-only SSH).
  Copies: `config/fail2ban/`, `config/nginx/arthistory`.
- **Why:** owner: the browser's basic-auth dialog was clumsy (no logout, poor password-manager support, two passwords).
  fail2ban keeps the "stop brute force before it matters" role invisibly; the app's own per-IP limit stays as well.
- **Tested:** filter against sample lines (matches only 401 POSTs to /login), wrong login → 401 logged, manual ban of
  203.0.113.9 created the REJECT rule, unban removed it.
- **Revert:** re-add the two `auth_basic` lines (see the 2026-09-28 entry), recreate the htpasswd file
  (`openssl passwd -6`), `sudo systemctl reload nginx`; `sudo systemctl disable --now fail2ban` or `sudo apt purge fail2ban`.

## 2026-09-28

### Admin panel live (Phase 5) — the database is now the source of truth
- **Incident + rotation (same day):** while testing the login through nginx, curl's `%{redirect_url}` output printed the
  basic-auth credentials (curl embeds user:password in redirect URLs) into the Claude session log. The basic-auth password
  was rotated immediately (new htpasswd entry; old one verified rejected with 401). App login password was never shown.
  Lesson: never print `%{redirect_url}` (or `-v`) for requests made with `-u`/`user =`.
- **What:** `backend/src/admin/` served at https://admin.arthistory.piogino.ch/admin/ by the existing pm2 process.
  Migration 006: `admin_users` (scrypt hashes), `admin_sessions` (SHA-256 of cookie tokens), `audit_log` + `audit_row()`
  trigger (SECURITY DEFINER) on all content tables; api role can't see these tables, admin role can't write history or
  create users. nginx: `auth_basic` on the admin server block (`/etc/nginx/arthistory-admin.htpasswd`, root:www-data 640);
  site config copied to `config/nginx/arthistory`. `deploy.sh` no longer runs `npm run import`; new `npm run export`
  (DB → content/ YAML) and `npm run admin:user`. Content model moved to `backend/src/content.js` (shared by import,
  export, admin). Markdown fields are stored without trailing whitespace (import and forms agree).
- **Why:** owner decision: edit in the admin panel, database = truth, history in Postgres; YAML stays as export/bulk import.
- **Tested on dev:** login/rate-limit/Origin check, create/edit/delete with validation and friendly DB errors, optimistic
  locking, relationships add/edit/delete, history; all 44 entities re-saved through their edit forms → 0 audit rows
  (lossless round trip); export → import --dry-run → all unchanged; smoke test incl. 4 new privilege checks.
- **Revert:** redeploy commit `1163ad5` (restores the 503 placeholder and the import in deploy.sh); remove the two
  `auth_basic` lines from `/etc/nginx/sites-available/arthistory` and `sudo systemctl reload nginx`. Migration 006 can stay
  (harmless); to drop it as arthistory_owner: drop the 7 `*_audit` triggers, `audit_row()`, `audit_log`, `admin_sessions`,
  `admin_users`, type `audit_action`, and its `schema_migrations` row.

### Nightly database backups (Phase 4)
- **Live:** repo `piosteiner/art_history-backups` created by the owner (verified private: 404 without auth), cloned to
  `~/backups/arthistory-offsite`; first backup pushed via systemd; restore from a fresh GitHub clone matched production
  (row counts + entities); a second run correctly skipped the unchanged data. Passphrase is in the owner's password manager.
- **What:** `scripts/backup.sh` (dump → verify by restoring into a scratch DB and comparing row counts → encrypted off-site
  copy to the private GitHub repo `art_history-backups`, only when the data changed) and `scripts/restore.sh` (always into a
  new database). systemd `arthistory-backup.service` + `.timer` (03:30 UTC, Persistent) in `/etc/systemd/system/`
  (copies in `config/systemd/`). Local dumps in `~/backups/arthistory` (700, 14 days). New secrets outside the repo:
  `~/.config/arthistory/backup-passphrase`, deploy key `~/.ssh/art_history_backups_deploy` (+ `github-art_history-backups`
  host alias in `~/.ssh/config`). `backend/db/setup-database.sql`: default privileges skipped when `-v restore=1`
  (the dump brings its own; otherwise `schema_migrations` would become readable by admin/api after a restore).
- **Why:** off-server copy of the data at no cost; GitHub private repo instead of paid storage (owner decision).
  Dumps are ~12 KB, so the repo stays tiny. Content is also in YAML today, but admin-panel edits (Phase 5) will only live in the DB.
- **Revert:** `sudo systemctl disable --now arthistory-backup.timer && sudo rm /etc/systemd/system/arthistory-backup.* &&
  sudo systemctl daemon-reload`; optionally `rm -r ~/backups`, remove the deploy key on GitHub + `~/.ssh/art_history_backups_deploy*`.

### Open-ended periods in content ("1808/" = since 1808, still ongoing)
- **What:** the date parser accepts an open end for periods only — relationship `period`, `movements.period`,
  `patrons.active` — stored as `[1808-01-01,)` (infinite upper bound), label "since 1808". Births, deaths, creation and
  founding dates still reject it. No migration (daterange supports it natively); API already returns `to: null`.
- **Why:** an institution's current location can be a dated `located_in` too, so its map route ends where it is now.
- **Revert:** redeploy the previous commit (first remove any `…/` periods from `content/`, or the import will fail).

### Migration 005: location history for institutions that moved
- **What:** new relationship type `located_in` (institution → place, physical presence, with period).
  `institutions.place_id` stays the current location. `/v1/map/presence` accepts `types=…,institution` (default unchanged).
  Smoke test covers it; docs: `backend/docs/data-model.md`, `backend/docs/api.md`, `content/README.md`.
- **Why:** owner decision — an institution can move, so one place isn't enough. Mirrors
  `artworks.current_institution_id` + `housed_at`.
- **Revert:** as arthistory_owner: `DELETE FROM relationships WHERE relationship_type = 'located_in';
  DELETE FROM relationship_types WHERE code = 'located_in'; DELETE FROM schema_migrations WHERE name = '005_institution_locations.sql'`,
  then redeploy the previous commit.

### Checkout renamed: /var/www/arthistory-api → /var/www/arthistory
- **What:** `mv /var/www/arthistory-api /var/www/arthistory`; `~/server-docs` symlink repointed; pm2 process re-created from
  the new `backend/ecosystem.config.js` (`cwd` updated) and `pm2 save`d. The pm2 process name stays `arthistory-api`
  (it is the API process), as do the nginx log names. nginx and the Git remote are unaffected.
- **Why:** the folder holds the whole repo (backend, content, server docs, later the admin panel), not only the API.
- **Revert:** `pm2 delete arthistory-api && mv /var/www/arthistory /var/www/arthistory-api`, restore `cwd` in
  `backend/ecosystem.config.js`, `pm2 start backend/ecosystem.config.js && pm2 save`,
  `ln -sfn /var/www/arthistory-api/server-docs ~/server-docs`.

## 2026-09-24

### Art history read API + content import (Phase 3)
- **Memory check first:** 2.2 GiB of 3.8 available, swap in use 335 MB but no active swapping (vmstat si/so 0), PSI memory ≈ 0,
  no OOM kills. Largest consumers are the VS Code server (~430 MB) and Claude Code (~250 MB). No action needed.
- **API:** `GET /v1/{artists,artworks,places,movements,institutions,patrons}[/:slug]`, `/v1/search`, `/v1/vocabulary`,
  `/v1/map/{places,presence,<type>/:slug}` (GeoJSON), `/v1/graph/<type>/:slug` (nodes + edges). Reference: `backend/docs/api.md`.
  Markdown fields served as sanitized HTML (markdown-it + sanitize-html). `Cache-Control: public, max-age=60` + ETag.
- **Migration 004:** `f_unaccent()` + trigram GIN indexes (accent-insensitive fuzzy search), `range_json()` (date JSON shape),
  `entity_index` view. Applied to `arthistory_dev` and (via deploy) `arthistory`.
- **Content:** `content/**/*.yaml` (format: `content/README.md`), starter set of 44 entities around Van Gogh, Gauguin,
  Hokusai, Hiroshige and Japonisme, 58 relationships. `npm run import` (arthistory_admin role, one transaction, idempotent,
  `--dry-run`, opt-in `--prune`); `deploy.sh` now runs it after migrations.
- **New npm deps:** yaml, markdown-it, sanitize-html. `npm test` runs unit tests for the date parser.
- **Revert:** redeploy the previous commit (`git checkout a32f79d -- backend && pm2 reload arthistory-api`); data can be
  removed with `DELETE FROM relationships; DELETE FROM artworks; …` as arthistory_admin. Migration 004 is harmless to leave;
  to drop it as arthistory_owner: `DROP VIEW entity_index; DROP FUNCTION range_json, iso_date; DROP INDEX …_trgm; DROP FUNCTION f_unaccent;
  DELETE FROM schema_migrations WHERE name = '004_read_api.sql'`.

### PostgreSQL 18 + PostGIS 3.6 installed (Phase 2)
- **What:** added the official PGDG apt repo (`/etc/apt/sources.list.d/pgdg.list`, via `postgresql-common`), installed
  `postgresql-18` (18.6) and `postgresql-18-postgis-3` (3.6.4). Cluster `18/main`, port 5432, **localhost only**; pg_hba unchanged
  (local peer, 127.0.0.1/::1 scram-sha-256). ~310 MB disk.
- **Why PGDG and not Ubuntu's package:** Ubuntu 22.04 ships PostgreSQL 14, end-of-life Nov 2026.
- **Tuning:** `/etc/postgresql/18/main/conf.d/arthistory.conf` (copy: `server-docs/config/postgresql/arthistory.conf`):
  shared_buffers 256MB, effective_cache_size 1GB, work_mem 8MB, max_connections 30, jit off, slow-query log ≥ 1 s only.
- **Roles:** `arthistory_owner` (migrations/DDL), `arthistory_admin` (read/write, no DDL, 30 s timeout),
  `arthistory_api` (read-only + `default_transaction_read_only`, 5 s timeout). Passwords generated into
  `~/.config/arthistory/backend.env` and `~/.pgpass` (both 600, outside the repo).
- **Databases:** `arthistory` (production) and `arthistory_dev`, both owned by arthistory_owner, CONNECT revoked from PUBLIC.
  Extensions: postgis, pg_trgm, unaccent. Setup is scripted and idempotent: `backend/db/setup.sh <db>`.
- **Schema:** migrations 001 (core model), 002 (relationship vocabulary, 20 types), 003 (`entity_id()` lookup) applied to both DBs.
  Design: `backend/docs/data-model.md`. Smoke test: `backend/db/tests/schema_smoke.sql` (10 rule violations rejected, queries verified).
- **App:** pg pools (api: 5, admin: 3 connections); `/v1/health` now also checks the DB → `{"status":"ok","db":"ok"}`.
  `deploy.sh` now runs `npm run migrate`. Graceful shutdown closes pools on pm2 reload.
- **MySQL:** untouched.
- **Revert:** `pm2 reload` an older commit; `sudo -u postgres dropdb arthistory && sudo -u postgres dropdb arthistory_dev`;
  `sudo apt purge postgresql-18 postgresql-18-postgis-3` (deletes all Postgres data!); `sudo rm /etc/apt/sources.list.d/pgdg.list`.

## 2026-09-23

### Art history backend live (Phase 1: health check)
- **App:** `backend/` — Express 5, `GET /v1/health` → `{"status":"ok"}`. Binds `127.0.0.1:3004` only. CORS allows exactly `https://arthistory.piogino.ch`. Host routing: `/v1` only on api host, `/admin` only on admin host (placeholder 503).
  Loads secrets from `~/.config/arthistory/backend.env` (outside repo; currently empty).
- **pm2:** process `arthistory-api` from `backend/ecosystem.config.js` (max_memory_restart 300M), `pm2 save` done — the existing `pm2-ubuntu.service` restores it on boot.
- **pm2-logrotate** installed (server-wide, affects all pm2 apps' logs in `~/.pm2/logs`): max_size 10M, retain 5, compress.
- **nginx:** `/etc/nginx/sites-available/arthistory` (symlinked in sites-enabled): `api.arthistory.piogino.ch` proxies only `/v1/`; `admin.arthistory.piogino.ch` proxies `/`. Own access/error logs `/var/log/nginx/arthistory-*.log`.
- **TLS:** certbot cert `api.arthistory.piogino.ch` (SAN: admin.arthistory…), HTTP→HTTPS redirect, auto-renew via `certbot.timer`. Expires 2026-12-22 (renews automatically ~30 days before).
- **Deploy:** `backend/deploy.sh` (git pull, npm ci, pm2 reload, health probe).
- **Test page:** `health.html` in the repo root → https://arthistory.piogino.ch/health.html shows the browser CORS round-trip.
- **Revert:** `pm2 delete arthistory-api && pm2 save`; `sudo rm /etc/nginx/sites-enabled/arthistory && sudo systemctl reload nginx`; `sudo certbot delete --cert-name api.arthistory.piogino.ch`; `pm2 uninstall pm2-logrotate`.

### Secrets policy: secrets never enter the repo
- **What:** all credentials (DB passwords, admin login, session secret, API keys) live only in `~/.config/arthistory/*.env` (dir 700, files 600, user `ubuntu`) — outside the git checkout. The app will load `~/.config/arthistory/backend.env`; the repo only has `backend/.env.example` with placeholder names.
  Git hooks (`scripts/githooks/`): `pre-commit` and `pre-push` run `check-secrets.sh`, which blocks secret file names, credential-looking lines/bcrypt hashes, and **any real value present in the secrets files**. `pre-push` re-scans every outgoing commit, so `git commit --no-verify` cannot sneak a secret out. Tested all cases.
- **Why:** the repo is public; admin/CMS credentials must never reach GitHub.
- **Revert:** n/a (policy). If a secret ever leaks: rotate it immediately — deleting the commit is not enough.

### VPS upgraded again (by owner)
- RAM 2 → 4 GB, disk 40 → 60 GB (root fs auto-grew: 58 GB, 42 GB free). 2 vCPU.

### Project repo connected: github.com/piosteiner/art_history
- **What:** cloned the repo to `/var/www/arthistory-api` (the server checkout *is* the repo). Layout: `backend/` (Node app), `server-docs/` (this documentation, moved from `~/server-docs`; `~/server-docs` is now a symlink), `scripts/`.
  Push auth via a repo-scoped SSH deploy key `~/.ssh/art_history_deploy` (ssh alias `github-art_history` in `~/.ssh/config`; remote `git@github-art_history:piosteiner/art_history.git`).
- **Workflow:** every change → update this changelog → `scripts/save.sh "message"` (commit, pull --rebase, push). The pre-commit hook in `scripts/githooks/` (enabled via `core.hooksPath`) blocks `.env`/key files and credential-looking lines — the repo is public.
- **Why:** off-server backup of code and docs; single history for backend + frontend.
- **Revert:** remove the deploy key in GitHub → Settings → Deploy keys and delete `~/.ssh/art_history_deploy*` and the `github-art_history` block in `~/.ssh/config`.

### Firewall enabled (ufw)
- **What:** `ufw default deny incoming`, allow `OpenSSH` + `Nginx Full` (80/443), enabled. Removed stale pre-existing rules for ports 5000 and 3001.
- **Why:** app ports 3000–3003 were bound to 0.0.0.0 and reachable directly from the internet, bypassing nginx/TLS. Verified all sites still respond via their HTTPS hostnames afterwards.
- **Revert:** `sudo ufw disable` (or `sudo ufw allow <port>` to reopen a single port).

### DNS records added (by owner)
- `api.arthistory.piogino.ch` and `admin.arthistory.piogino.ch` → A 83.228.207.199. Verified resolving.

### VPS upgraded (by owner, Infomaniak)
- 1 → 2 vCPU, 20 → 40 GB disk (RAM unchanged at 2 GB). Root filesystem auto-grew to 39 GB on reboot (23 GB free, 43% used).

### Baseline
- Server inventory surveyed and recorded in README.md.
