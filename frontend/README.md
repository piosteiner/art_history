# Frontend

Static site for https://arthistory.piogino.ch: Vite + TypeScript, no UI framework, MapLibre GL JS for the map.
It reads the public API at `https://api.arthistory.piogino.ch/v1` ([reference](../backend/docs/api.md)).

```sh
cd frontend
npm install
npm run dev      # http://localhost:5173, /v1 is proxied to the live API (it only sends CORS headers for the real site)
npm run build    # type-check + build into dist/
npm run prerender  # after build: per-entry pages, sitemap (reads the live API)
npm test         # browser tests (Playwright) against the dev server → live API; locally: PW_CHANNEL=msedge npm test
```

Against the backend's dev server instead of the live API (frontend and backend changes tested together, before
either is deployed): `API_TARGET=http://localhost:3011 npm run dev` (or `npm test`; also settable in `.env.local`).
The prerender reads `API_BASE` the same way (`API_BASE=http://localhost:3011/v1 npm run prerender`).

Optional: copy `.env.example` to `.env.local` and set `VITE_MAPTILER_KEY` for MapTiler tiles. Without a key the
map uses OpenFreeMap (free, no key).

## Layout
| File | |
|---|---|
| `src/api.ts` | the **only** module that calls `fetch`; one function per endpoint, responses cached in memory |
| `src/types.ts` | response shapes, taken from real responses; `tests/api-types.spec.ts` checks every endpoint against them (JSON Schema generated from this file), so a changed API fails the tests |
| `src/router.ts` | path routes with the History API: `/` explore (state in the query), `/artists`, `/artists/vincent-van-gogh`, `/graph/…`; own links are handled without reloads, Ctrl/middle click still opens tabs; old `#/…` links are converted; each history entry keeps its scroll position (back/forward and reload return there once the view has grown tall enough) |
| `scripts/prerender.mjs` | after the build: one page per entry (`/artists/vincent-van-gogh/index.html`) with its own title, description, preview image (Open Graph) and schema.org data, list pages, `sitemap.xml`, `robots.txt`, and `404.html` = the app shell for addresses without a page (network views, entries newer than the last build) |
| `src/html.ts` | `html\`\`` template that escapes values; `trusted()` only for the API's sanitized `*_html` fields; image figure with credit + licence |
| `src/zoom.ts` | the enlarged image (lightbox): wheel zooms smoothly towards the pointer (eased per frame), drag pans, two fingers pinch, double-click fit / 2.5×, + − 0 keys; never off its edges or below fit. A click beside the image (or Escape, ×) closes — a click on it no longer does |
| `src/map.ts` | the map views: one entity's presence stops + route + associations, all places, presence in a time window, chosen entries, crossed paths, sites, events (re-exports what pages need from the two below) |
| `src/map-core.ts` | MapLibre setup, light/dark restyle, shared helpers (sources, popups, route arrows) |
| `src/map-provenance.ts` | an artwork's provenance on a map: numbered stops, direct / undocumented / implied segments, unplaced steps, `provenanceInWindow` |
| `src/catalog.ts` | one search for pickers, list pages and the header: accent-insensitive, every word must match the name, the details or a hidden field (type, birthplace, nationality, made in …); matches are highlighted and a hidden field that matched is named ("Type: **wood**block print"). List pages and the header add the API's typo-tolerant name matches as "Similar names". Also the sort options with section headings per type (remembered per type) |
| `src/selection.ts`, `src/picker.ts` | explore page: per type all / none / chosen entries ("Show" dropdowns); stored in the URL (`#/?artists=a,b&movements=none&from=1888&to=1889`) and remembered in localStorage. The seven whole lists load only when a picker shows everything or "by chosen artists", or when one is opened (it says "Loading the list…" and reopens); otherwise the chosen entries' rows come from `/v1/rows` and the counts read "N of total" (`explore.ts` `loadLists`/`loadAll`, picker `partial`; 2026-12-30) |
| `src/timeline.ts` | SVG timeline of lifespans/periods: window by dragging across the bars, clicking a bar or typing from/to years; zoom (− / + / Fit, Ctrl+wheel, pinch, keys) and pan (◀ ▶, dragging the year axis, sideways wheel, arrow keys). Above 300 rows only those within a screen above and two below the view are drawn, again as the page scrolls (2026-12-30; tests read every row's name through the dev hooks `__labels` / `__rowY` on the SVG) |
| `src/views/graph.ts` | network graph (`#/graph/<type>/<slug>?depth=&categories=`) with d3-force: click = details, double-click = recenter, Ctrl+click = new tab |
| `src/theme.ts` | Auto / Light / Dark toggle (follows the system by default); maps swap to the matching base map in place (`THEME_EVENT`; `src/map-core.ts` carries its sources and layers into the new style), the page isn't re-rendered |
| `tests/` | Playwright smoke tests (desktop + phone); run in the Pages workflow before every deploy |
| `src/views/` | explore (map + timeline), list, detail (all types: `detail.ts` the page, `detail-facts.ts` the fact rows per type and their sources, `detail-sections.ts` provenance, relationships, backlinks, crossed paths), graph, `numbers.ts` the provenance-number lookup |
| `public/` | copied as is: `CNAME`, `health.html` (CORS round-trip check) |

## Privacy
`/dokumentation` (`src/views/page.ts`, API 114/116): the project documentation written in the CMS — German (de-CH); the overview (introduction, chapters with reading time) and `/dokumentation/<chapter>` (its contents beside it, previous/next; an old `#heading` link opens its chapter); prerendered once published; footer link "Projekt Dokumentation".

`/changelog` and `/roadmap` (`src/views/changelog.ts`, API 118): German (de-CH). The changelog — entries newest first with kind badges (Neu, Verbessert, Behoben, Inhalt, Technik), chips filter by kind (`?kind=`), more load as you scroll, anchors `#eintrag-<id>` (the RSS feed links them), RSS link; the roadmap — four columns with area tags, notes, done dates (`#punkt-<id>`). Footer links; both prerendered.

`/privacy` (the CMS page `privacy` since 2026-10-26, edited under Pages; shown by `textPage` in `src/views/page.ts`, prerendered with its text; Swiss FADP Art. 19 / FMG Art. 45c): the site sets **no cookies** (images load
with `crossorigin="anonymous"`, so Wikimedia neither gets nor sets cookies; MapLibre fetches MapTiler without them) and
only keeps preferences in localStorage (`arthistory:*`). When a third-party service, a stored value or the API's
log retention (14 days) changes, update that page (in the CMS) and its "Last updated" line. No consent banner is needed while this holds.

## Accessibility
After a navigation inside the site, focus moves to the new page's `<h1>` once it has rendered (not on the first load,
not if the reader has moved focus meanwhile); "Skip to content" is the first Tab stop. With the system's reduced
motion setting there is no smooth scrolling or CSS animation and the network is shown laid out (MapLibre's flights
follow the setting by themselves). `reducedMotion()` in `src/theme.ts`.

## Questions and confirmations
Never the browser's `confirm()`/`prompt()`/`alert()` — add-ons and browsers can block them, and they don't look like
the site (owner 2026-11-06). Use `ask(text, { title, ok, danger })` / `askText(text, { label, … })` from
`src/dialog.ts`: a modal `<dialog>` in the site's style; Escape or a click beside it cancels. Tests answer it with
`answerDialogs(page)` (`tests/sets.spec.ts`).

## Map rule
Presence (was physically there) and association (e.g. influenced by the culture of Japan) come from the API's
`properties.layer`: presence = filled dots joined by the `route` line, association = hollow rings in another colour,
never on the route. Don't hard-code relationship type lists.

## Deploy
Push to `main` (changes under `frontend/`) → `.github/workflows/pages.yml` runs the browser tests, builds and publishes
to GitHub Pages (also daily at 03:17 UTC, so new content gets its page and preview); failing tests stop the deploy (the report is attached to the run). The tests use the live, curated
content but check behaviour, not exact numbers (fixed points: Van Gogh, The Great Wave, woodblock prints).
The repository's Pages source must be **GitHub Actions**; the MapTiler key is the repository variable `MAPTILER_KEY`
(restrict it to `arthistory.piogino.ch` and `localhost` in the MapTiler dashboard; it is public in the bundle anyway).
The tests and the prerender (`scripts/prerender.mjs`, ~10,000 entry pages) both read the **live API**: while the server
is busy (a backend deploy runs its own e2e tests on it) they can fail without anything being wrong — 2026-11-13 a
prerender failed during load and ran through locally a little later. So don't start a backend deploy while a Pages run
is on; a failed run is repeated by the next push under `frontend/` or the nightly run.

## Countries and polities
`country` = today's country (from the entry's place), `polities` = dated, hand-entered links (nationality, made in,
historically in). Shown together as "Soviet Union 1922–1991 (today Ukraine)" (`polityWithToday` in `src/html.ts`); the
"today" part is dropped when the polity's name already contains it ("Kingdom of the Netherlands"). Without polities the
detail shows "Country of birth / of origin". Sorts by country and nationality appear once any entry has the data.

## Explore page
Nothing chosen individually → every place, sized by what the *selection* did there, plus a route per selected artist,
patron and artwork through its dated presence stops (one `/v1/map/presence` request over all time; one colour per route
from a 12-colour palette in a stable order, named in the legend (hover/click highlights), same colour on the timeline
and in popups;
hover = highlight + name, click = stops). Clicking a place lists what happened there (who, what, when, note). Entries chosen → their routes, one colour each (same colour on
the timeline; at most 24 drawn). Time window → presence in the window, limited to the selection, plus the routes through
the stops inside the window. The full-screen button on the map (every map) enlarges the map together with its legend and layer
switches (`createMap(container, fullscreen)`; on iPhone, without a Fullscreen API, it fills the window). In a time window the map fits its stops whenever the picks change (`fitWindow()`, 2026-11-04) and keeps the viewport while the window is dragged. A remembered view (time window, picks) says so above the map, with "Start fresh". A time window is also named in a chip above the map ("Time window 1888–1889 ✕"; on a phone the timeline that set it is far below); the picks are named by the pickers' own buttons.

**Curated views** (`GET /v1/featured` → `{data: [{slug, title, intro_html, query}]}`, published only, by position then
title; backend table `featured_views`, edited in the admin panel; built 2026-10-14): `/` shows the first view with a
switcher and its intro, the others at `/?featured=<slug>` (an unknown slug shows the first), everything at `/?all`.
A view is the start map's own URL query (current slugs, only the start map's keys); changing the picks or the window
makes it your own. Without published views (or without the API) `/` shows everything.

## People
Formerly patrons (API migration 024): `/people`, type `person`, with kind, occupations, life dates (else `active`)
and derived `roles` (patron, owner, depicted). Old `/patrons/…` addresses and `patrons=` in explore links are converted.
The graph has the category `depiction` (`depicts_person`).

## Glossary
`/glossary` (A–Z with letter headings, category buttons, also as `?category=`) and `/glossary/<slug>` (definition as lead, text,
images, related terms, "Used in"). Links in any `*_html` (`a.glossary-link`) get a popover from the detail's `glossary` map
(`src/glossary.ts`: hover/focus; on touch the first tap shows it, "Read more" navigates); `missing` terms become plain
dimmed text, never dead links. Links to other entries (`a.entry-link`, `[[type/slug]]` in the admin, migration 030) go to
the site's own addresses and are followed by the router; `missing` ones become dimmed text too. Every detail page lists
its backlinks (`mentioned_in`) as "Mentioned in", a term's as "Used in".

**Previews on links**, like Wikipedia's (name, type, subtitle, opening sentences, image on the right): `a.entry-link` from
the detail's `entries` map (`src/glossary.ts`); every other internal link (fields, relationships, map popups, the graph
panel) from `GET /v1/previews` (`src/previews.ts`: a MutationObserver on `#app` collects the links as views render and
fetches what isn't known in one request per 100). Mouse: after a 250 ms pause; keyboard: on focus; touch: on entry pages
the first tap shows it. Not on the header, breadcrumbs, previous/next, buttons, list cards and rows, the explore pickers or the
page's own link. A link to something else about an entry names the entry it previews with `data-preview="type/slug"` —
the network's search hits (2026-11-26), which point to `/graph/…`, show the entry's preview that way.

## Creators and provenance
- Several creators (migration 028): `creators` (main first). The artwork page shows them one per line with their part
  ("(landscape)") and uncertainty; an `attribution_label` ("Workshop of Rubens") stands instead of the main creator's
  name, linked to the creator. Artist pages tag co-created works; cards, pickers ("by chosen artists") and crossed paths
  count every creator (`creatorsOf()` in `src/html.ts`). `co_creator` relationships aren't repeated under Collaboration.
- Provenance (migration 031): "Provenance" on artwork pages — owners in order with method, place, notes and sources;
  a period whose end is only implied by the next acquisition (`end_basis: implied`) gets an "end implied" tag, a
  handover not documented as direct a dashed rail with "handover not documented". The derived `owned_by` / `kept_in`
  relationships aren't repeated below it; on owners' pages they carry the same tag. In the graph, implied edges are
  dashed and faded. The artwork's map route includes its `kept_in` stops without frontend changes.
- Holders' pages (collectors, dealers, museums): "Works held" — one line per artwork with every period it was held
  (the owner's own and the estate's), "commissioned" / "held, not owned" tags; then "Acquired from" / "Passed on to",
  one line per counterpart with how many works and when (`holdingsSections()` in `detail-sections.ts`). These
  `owned_by` / `held_by` / `commissioned` / `transferred_to` links aren't listed again under Provenance.
- Custody and status (API 073/074): agents and custodians (`in_chain: false`) are indented and muted on the rail —
  "held by Galerie Moos (agent)" beside the owner, never a new owner, never a "handover not documented"; `not_sold` →
  a "not sold" tag; an owner's `via` → "via Galerie Moos" in the how-line; method `settlement` with an explaining
  tooltip. The loan's lender is the last owner in the chain. `provenance_status` (Swiss Federal Office of Culture
  categories A–D for 1933–1945) stands under the Provenance heading as a lettered badge in the category's colour
  (`--prov-a`…`--prov-d`) with the label, the source's wording and its sources (not as a fact row); also without any
  steps. `conceived` makes the Date row "designed 1893–1894, printed 1921" ("cast" for bronzes, else "made").
  The artworks list filters by `provenance_category` (`?provenance=D`; shown once any work is assessed).
  `copy_after` ("copy after" / "copied in") and the graph's handovers past custodians need nothing here: labels and
  edges come from the API.
- The cases of API 076/077: `role: event` steps (no holder) are a • note on the rail in italics — their `label`, a party
  linked when the label doesn't name it — never a holder. `theft` on a custody step: "taken by …", "stolen", or
  "stolen — recovered <ended>"; no role tag. Roles `publisher` (of the chain), `foundry`, `trustee` (custody) get tags.
  `further_places`: "in Köln → Berlin (1933) → Geneva"; `numbers`: "Munich no. 4317", the number linked to
  `/provenance-numbers?number=4317&kind=munich` (`src/views/numbers.ts`, `GET /v1/provenance-numbers`; the header search
  and `/search` offer the lookup for any query with a digit); `event`: "at <event>". Prices in RM need nothing. On the map a step
  has a stop at each of its places (`part`, popup "moved here" + `part_label`), the segments between them
  (`move: true`) are drawn solid, their popup says "moved by the same holder"; segment ends are named by position.
- As it happened (API 083/084): `role: possessor` (held without good title — seized, looted, stolen, or received from
  those who took it) is indented like custody but tinted red with a red edge and dot, "taken by …" (confiscation,
  theft, forced sale) or "held by …", a red "without title" tag — never an owner; the owner's period runs on until the
  restitution (API). Holders' pages tag such works "held without title" (from the `held_by` note "possessor …").
  `exchanged_for` → "exchanged for <work>" (linked; replaces the method word "exchange"; left out when only text the
  label already says); the artwork's own outgoing `exchanged_for` relationship isn't repeated below. `alternatives` →
  a dashed box under the step: "Another reading (sources disagree): <holder> <role> <acquired – ended> <certainty>
  <sources>", method and label, notes. The graph's derived `exchanged_for` edge needs nothing here.
- What the dates imply (API 086): each of a step's `inferences` is a line under it, in italics after a dotted
  "derived" tag (tooltip: not stated by a source) — `narrowed` ("by 8 May 1903 at the latest"), `from_estate`,
  `travelled`. On the artwork's map the `travelled` distance labels the segment into that step ("≈ 14,393 km", matched
  by the stops' `position`; no label when the previous place isn't on the map, as for a creation in Atuona) and every
  inference stands in that stop's popup. The narrowed window doesn't change the coverage bar yet (backend wish).
- Records (API 104, `records()` in `src/views/detail-sections.ts`): under a step, its inventory entries, catalogues,
  exhibitions and sightings — "1700 · royal inventory · Madrid, summer office · no. 286", the source's doubts as tags
  (the number, or the whole entry), numbers linked to `/provenance-numbers`; more than three folded in a `<details>`.
  Their places reach the map through the API's provenance stops (nothing to do here).
- Coverage (API 078, `src/coverage.ts`): above the provenance a bar from the creation until today — documented solid,
  presumed hatched, gaps open with a red edge (1933–1945 ones filled pale red), 1933–1945 shaded behind; each stretch's
  tooltip names the holders before / after and the candidates; caption "45% documented, gaps 60 years, 11 of them in
  1933–1945" + key. Only with a recorded provenance. In the list a gap line ("Gap 1934–1946 — no holder known ·
  possibly …") goes after the step whose `position` = `before_position` (none or unknown: first), highlighted with a
  "1933–1945" tag when `in_1933_1945`; the next step then drops its "handover not documented" label. The stretches'
  `period.label` is null: `years()` builds "1934–1946" (type `Stretch`). Map: a "? 1934–1946" marker mid-segment for a
  segment's `gaps` (red in 1933–1945, popup with candidates and sides), `provenance.gaps` listed under the map.
  Artworks list: toggle "Works with open questions 1933–1945" (`?provenance_gap=1933-1945`, from the list's
  `provenance_coverage.gap_1933_1945`, combinable with the category; works without any provenance count too, as in the
  API). `documented_percent` is null on works without provenance.

## Start, end and fate on an artwork's map (API 103)
On an artwork's own map (`showProvenance` → `drawProvenance(…, { ends })`) the first and last placed stop are framed
and captioned: "start" (or "first known place" when the first steps have no place) and "today" (the last step is the
provenance's last and still runs) or "last known place". A destroyed or lost work (`fate`, API 103) always ends at its
"last known place"; its fate is said under the title ("· destroyed 1945") and in the "Fate" fact row with its sources.

## Series and other wholes (API migration 037)
A part's page: "No. 21 of 36 in <whole>" (the chain upwards) and previous/next links; a whole's page: a grid of its parts.
Artwork cards show "No. 21 · <series>"; sort "Series" (series title, then the number); `/artworks?part_of=<slug>` lists one
whole's parts. `published` appears as "Publication" (also a graph filter, "Publishers"). `src/series.ts`.

## Bibliography and footnotes
`/bibliography` (A–Z by short reference, reading statistics, filter by reading status `?status=`) and `/bibliography/<slug>`
(citation, notes, "Cited in"). In any `*_html`: footnote numbers `sup.fn-ref` and short references `a.source-link` get popovers
(the note's text; the citation from the detail's `bibliography` map), `src/glossary.ts`. Footnote jumps (`#…-n1`) only change
the hash: the router leaves them to the browser (no re-render); targets have `scroll-margin-top` for the sticky header.

## Names in several languages
The display name (`name`, artworks `title`) may be the original or a translation: elements showing a name get
`lang` (`*_lang`, each `names` entry's lang); detail pages add the original (`names` role `original`, with `ruby_html` furigana)
and its romanization below the title; cards show the original small. Search in pickers, list pages and the header
also matches all `names`, readings and the API's `search_text` (shown as "Other names: …"); name sorts use `sort_key`
(artists: `sort_name` first). Nothing is romanized in the frontend.

## Exact locations (API migration 034)
Stays at an institution or an immovable artwork carry `institution` / `artwork` and `place` = the city: routes and
time-window circles use the venue's own point (one circle per venue), popups name it. Crossed paths at the same venue =
"could have met there" (listed first, halo at the venue), same city only = "in the same city at the same time".
`/v1/map/sites` is the switchable "Museums and sites" layer on the start map; institution pages show the address and
their own point, immovable artworks where they stand; `houses` appears as "Buildings" (also a graph filter).

## Events (API migration 047)
`/events` (cards with date, kind, place; filter buttons by kind, `?kind=trial`) and `/events/<slug>`: date, kind, place,
"part of" and its parts in time order; "Participants" with their role ("Some Official (fire commissioner)"), "What it
concerns", "Works depicting it"; the map shows the area it covered or its spot (event colour), else only its city;
"Show on the map and timeline" opens the start page with the event's years as the window. Elsewhere a participation
reads "took part in … (defendant)", and a person's map popups name the event at a stop ("The Bührle trial, Lausanne").
Start page: an **Events** layer (switchable, on top of everything, a dot in the middle of an area so it shows on a
world map; events known only by their city sit a little off the city's dot) that follows the time window
("Events (1 in 1960–1980)"), and an "Events" group on the timeline while the layer is on. Graph: event nodes and the
`event` category (took part in, concerns). Prerendered pages and schema.org `Event` data for `/events/<slug>`.

## Translations (API migration 052)
Own translations in [square brackets] everywhere a name is shown (heading, cards, search, "Also known as");
official ones get an "official" tag. An artwork whose title is itself a common or own translation shows an official
translation in the same language instead (the stored title moves to "Also known as"); a title in its original
language stays the heading. Under the heading: "Official English title" / "Own English translation of the title" with
the source marker (`sources.title_status`, or `sources.names` for a preferred official translation). `displayName`,
`otherNames`, `titleStatusLine` in `src/html.ts`; the same rule in `scripts/prerender.mjs`.

## Open questions (API migration 248)
An entry with open cases in the CMS gets `open_cases` `[{note, opened, last_update}]` in its detail. The page shows
them under the title as **"Being checked"**: each case's public note (or "A question about this entry is being
checked."), since when, and the day of its last progress (`underReview()` in `src/views/detail.ts`, `.under-review`).
The case's working description never reaches the API. Test: `tests/site.spec.ts` "open cases (API 248)".

## Provenance numbers in the list
Each step in the provenance list shows its number from the map (API `step`, 2026-11-26) in the map's own bubble
(`prov-num`, styled like the map's `prov-stop` — its own class, so map code and tests never find list bubbles as map markers) on the rail — counted as `provenance_stops()` counts: the chain's order, events (• notes) not
numbered. Agents and custodians get a smaller bubble, computed lines (the artist's) a hollow one.

## Sources for facts (API migrations 049/050)
`src/cite.ts`: after a sourced value (fact rows, relationships, provenance steps) a small marker with one letter per kind
of source, the most reliable first — P primary · L literature · M museum/collection · D other database · W Wikidata ·
T a note in words. Hover, keyboard focus or a tap opens the citations: short form linked to the exact page (or the
Wikidata item), accessed date, the full reference from the detail's `bibliography`, the note. `outdated` citations get
no marker and are listed last, muted ("value changed since"). Which row shows which field: `FIELD_FACT` in
`views/detail-facts.ts`; a sourced field without a row gets one of its own.
Own assumptions (API 255, `kind: 'assumption'`): the word "assumed" (dashed, italic) instead of a letter — never read as
a source; the popover says "Not from a source", "Assumption by <public name> — no source says so; an educated guess"
and "Why: …" (the note).

## Crossed paths
`src/encounters.ts` finds pairs at the same place with overlapping dates in the dated presence links (left out: a
work with its own artist, two works). Shown under the explore map (`src/crossings.ts`; respects the pickers and the
time window), as a yellow halo on the map, in place popups ("At the same time here") and on artist / patron / artwork /
place pages. Overlaps based on year-only or "c." dates are marked "possibly".

## Public numbers and addresses (API 085)
Entry pages live at `/<plural>/<public_id>/<slug>` (`path` in every detail). The router takes `/<plural>/<number>[/<slug>]`
and the old `/<plural>/<slug>`; `detail()` loads by number or slug and then replaces the address with `path` (an old
slug address, a renamed slug — the number decides — or `?query` / `#hash` kept). A number of another type: the API
answers with that entry (301 followed by `fetch`) and the page navigates to its own type's address. Links: `api.ts`
remembers the `public_id` of every typed reference (`{type, slug, public_id}`: relationships, provenance owners and
co-owners, backlinks, search, previews) and every list row (typed by its list) as responses arrive; `href()` builds
the numbered address when the number is known and falls back to the slug address (which redirects) otherwise —
no caller passes numbers. `guard()` follows navigations (`routeGeneration()` in `router.ts`), not the address, so a
view may replace its own address; `replaceUrl()` keeps the router's idea of the page on screen in step, so a jump to
`#note` doesn't re-render. Static pages (`scripts/prerender.mjs`): the page at `path/` (canonical, sitemap — with the
slash GitHub Pages serves a folder's page at), small forwarding pages at the old `/<plural>/<slug>/` and at
`/<plural>/<number>/` (refresh + canonical; Pages can't answer 301), numbered links on the list pages and in JSON-LD.

## Search, network questions and versions (API 087–089)
- `/search` (`src/views/search.ts`) is full-text search (`GET /v1/search/text`): one row per entry — the name linked to
  `path`, a badge for `matched_in` (name · text · provenance), `headline_html` inserted as is (escaped by the API, only
  `<mark>`), type chips (`?type=artwork`; the older plural `?type=artworks` still works), 20 per page (`?page=2`). A
  hit links to its entry with the passage's marked words as `?hl=word+word` (not for name hits), a provenance hit also
  with `#provenance-<provenance_ids[0]>`: the entry page (`src/highlight.ts`) outlines that step (`.search-target`),
  marks the words in it — or, for a text hit, all over `.detail-main` — and keeps the step or first mark in view while
  images load. The header's completion stays the quick name search (`/v1/search` + the field search of `findAll`).
- Entry pages (`src/views/detail-network.ts`): "How are they connected?" — a "Connect to…" picker over every entry
  (`findAll`), then `GET /v1/network/path` drawn top to bottom ("A — owned by → B", period, note; "No connection
  within 6 steps"). Artworks: "Through the same hands" (`/v1/network/shared-hands?depth=2`) — depth 1 grouped by holder
  ("also held by Emil Georg Bührle:", one "at the same time" line and one "at other times" line, more than 8 folded),
  depth 2 in a closed "Further: …" with "via …"; a checkbox asks again with `current=1`. "Cite this version"
  (`/v1/history/…`): newest version by default, any other from a list; the citation "“Name.” Art History, no. 100476,
  version of 16 October 2026 at 17:29:26 (Zurich time). https://…/artworks/100476/<slug>?as_of=<as_of as given, with
  microseconds> (accessed …)", a Copy button, "Open this version →". Moments are shown in Zurich time but never parsed
  back: `as_of` goes out exactly as it came.
- `?as_of=` on an entry address (`src/views/asof.ts`): the answer is the stored record, not the normal detail — a
  banner "As recorded on … — N changes since · see the current version" (or "this entry no longer exists"), the name,
  texts as entered (Markdown as text), the stored fields (dates by their `*_label`, keys and bookkeeping hidden),
  provenance steps by position (alternative readings indented, possessors red) and relationships with the other
  entries as they are now. 404 → "Not recorded yet then" (with `first_recorded`), 400 → "No such version" + the API's
  message. `ApiError.body` keeps the whole error answer for this.
- `/provenance/1933-1945` (any window: `/provenance/<from>-<to>`, `src/views/hands.ts`): `GET /v1/network/hands` —
  holders, most works first, roles as tags, possessors and flagged holders in red (`hands-flagged`), their works (6, the
  rest folded); the handovers dated in the window. Linked from the artworks list (beside "Works with open questions")
  and from an artwork's 1933–1945 status line; prerendered and in the sitemap.

## Filter by relationship (API 264, 2026-12-07)
Every list page: "+ Filter by relationship" → *has* / *has not*, a relationship from the entries' side (from
`/v1/relations/<plural>/options`), the entry at the other end (typed, with how many each finds). Conditions are chips;
the included ones *all of them* or *any of them*, the excluded ones never; a place stands for everything within it.
The address keeps them (`?has=born_in:places/switzerland,nationality:polities/switzerland&match=any&not=worked_in:places/italy`);
the list keeps the slugs `/v1/relations/<plural>` lets through, the text search works within them
(`src/relation-filter.ts`, mounted by `views/list.ts`).

## Boards (268, 2026-12-11)
- `/boards` (logged in): the account's boards — new, copy, delete; `/boards/shared` the public ones; `/boards/<id>` the
  editor; `/boards/s/<code>` a board shared by link or public, read only ("Edit" for its owner, "Save a copy" for others).
- The canvas is the shared package `/var/www/piogino-shared/board` (React Flow); its build (`npm run build` there) goes
  to `src/vendor/piogino-board/` — copy all three files after every change and commit them here. `src/views/boards.ts`
  mounts it lazily (only /boards loads React), passes the theme and saves the board 1.2 s after a change (8 s when only
  the view moved; the last change by `sendBeacon` when the page is left); a save based on an older version is refused
  (409) and asks "Load the other version" / "Keep mine".
- `src/board-adapter.ts` = what the board knows of this site: search (`/v1/search/text`), an entry's relationships for
  "Add related…" (`getEntity` + previews), type names and colours. Boards don't change entries.
- The site's base button and input styles reach into the board — `board.css` sets every control's look itself.
- Step 2 (2026-12-11): the adapter's groups say how they are laid out — `chain` (an artwork's provenance in order, from
  under the work), `rows` (a family: `row` = generation), `grid` (an artist's or museum's works), else a ring — and carry
  their own `links` (owner → next owner, family ties). `links()` = the relationships among cards ("Connect the cards"),
  one per relationship type and direction; `dates()` = years for timelines (`datesOf()`: life, making, period, founding …,
  as fractional years from the API's dates).
- Editing together (269, 2026-12-12): the owner's Share panel makes an **invitation link** (`/boards/join/<code>`,
  16 characters; "End the link" stops new joins, joined editors stay) and lists the editors (Remove); an editor's bar
  shows "People" instead of Share (who edits it, "Leave the board"), `/boards` lists "Shared with you to edit". The
  board opens a WebSocket to the admin host (`boardLiveUrl()` in `api.ts`: `?board=<id>` for owner and editors,
  `?code=<share code>` for a shared board's viewers, who watch changes arrive): once it has been live the page saves
  nothing itself — the server keeps and saves the board (status "Live · saved as you go", "N others here"; offline, the
  changes go out when it reconnects); a page that never gets a connection saves over HTTP as before. Tests:
  `tests/boards.spec.ts` plays the board's server with `page.routeWebSocket`.
- Timelines show years, months or days (`data.scale`; moments are fractional years, day d of month m =
  y + (m − 1)/12 + (d − 1)/365.25 — `yearOf()` in the adapter follows that). The adapter's `addLabel` names the
  labelled search button.
- Reference images (2026-12-13, owner): a card for a work without a public picture shows the logged-in account's own
  reference image — the package's optional `adapter.ownImage(entry)` (`board-adapter.ts` → `ownImageUrl()` + `?w=500`,
  `GET /site/private-images/:id` with the site's CORS), loaded with the login's cookie, marked "private", never saved into
  the doc and left out of the PNG export (`filter` on `.pb-own`). `boards.ts` waits for `ownThumbsReady` before mounting.

## Exhibition planner (270, 2026-12-12)
- `/exhibitions` (logged in): the account's exhibition plans — new, copy, delete; `/exhibitions/shared` the public ones;
  `/exhibitions/<id>` the planner; `/exhibitions/s/<code>` a plan shared by link or public, read only ("Save a copy").
  Access like boards (owner only; private / link / public), saved 1.2 s after a change with a version (409 asks).
- `src/views/exhibitions/`: `plan.ts` = the plan format and geometry (metres; side 1 of a wall = to the right of a→b,
  the inside of a room drawn clockwise), `plan-editor.ts` = the floor plan (SVG: rooms, walls, free walls, doors,
  openings, windows, room names, plinths, vitrines; 10 cm grid, snapping to wall ends, Shift = 45°), `scene.ts` = the
  3D view (three.js, loaded only on this page: walls with their two colours, windows cut as holes with glass, daylight
  from the hour through the windows only, the room lights' warmth in kelvin, a spotlight per item; orbit "Look around"
  and "Walk" with WASD — walls stop you, doors let you through), `index.ts` = the page, side panel, undo/redo.
- Works come from the site's search; their size from `dimensions` (cm), sculptures go onto a plinth; "Add its label
  beside it" writes the label from the record. Works list as CSV.
- Tests: `tests/exhibitions.spec.ts` (two rooms, a window, a red wall, a work hung in Walk mode with its label, evening
  light, sharing). Screenshots with `XP_SHOTS=<dir>`.
- Round 2 (271): rooms 5 m high, per room their own (`roomHeight`); a work's frame (`frameOf`, paper with a mount by
  default) and light-sensitivity (`sensOf`); `luxOf()` = room light + spotlight in lux (`LUX_K`), `sunlit()`/`sunHours()`
  through windows and skylights; `checks()` = the list in the panel and the red outlines (`xp-warn`); `layoutVitrine()`
  at real size; route (`routePath()` through the doors, "Walk the route" = `scene.tour()`); `print.ts` = floor plan,
  wall elevations and checklist printed from a hidden iframe; benches, barriers, skylights, rails, visitors
  (`scatterVisitors()`); `scene.outside()` = sky by the hour + park/city/courtyard. Editing together: `live.ts`
  (snapshot diff → `{c, id, v}` changes, `openLive()` with reconnect), `/exhibitions/join/<code>`; tests 3 and 4 in
  `tests/exhibitions.spec.ts` (checks and print-out; the live link through `page.routeWebSocket`).
- Walls join (`addWalls()`, `connect()`: the stretch on an existing wall left out, crossings and T joints split, a
  door or window under a new wall closed), corners mitred (`wallEnds()` — each face meets the next wall turning its
  way); the eraser = tool `erase` in `plan-editor.ts` (`eraseAt()` by `elementFromPoint`, one undo step per drag) and
  `arm('erase')` in `scene.ts`. Works from a study set: panel section `setSection()`, `hangAll()` in `plan.ts`; a set's
  page links `/exhibitions/<id>?set=` (taken off the address once read).
- Boards, sets and exhibitions lead into each other (2026-12-12, `src/connect.ts` — copies, never linked): a board's
  "Use it…" → an exhibition (`?board=<id>`, its artwork cards wait in the planner's panel, which offers sets and boards)
  or a study set of its cards; a set's page "Put it on a board →" (cards in a grid); an exhibition's "Use it…" → a board
  (a frame per room, in the route's order) or a study set of its works. A private reference image (184) never goes
  into a board or a plan.
- Walls too close: `narrows()` samples each wall every 5 cm along its normal to the walls within 30° of it; clear width
  between the faces under `passage` (1.8 m) for longer than `narrow` (2 m) = a finding with its floor `area` (shaded `.xp-narrow`).
- Round 3 (272, 2026-12-12): touch — a stick and a Jump button in Walk (`.xp-touchpad` in `scene.ts`, shown on touch
  screens), a tap on the floor walks there (a double click with a mouse), looking by pointer deltas; the floor plan
  pinches and pans with two fingers. The orbit view lowers the walls between camera and target to 30 cm and lifts the
  roof (`cutStep()`, View… → off). A roof slab (`roof`, 0.4 m) over the footprint `roofParts()` — rows of 25 cm between
  the outermost walls, columns excluding open courtyards; ceilings and the floor follow it too. Measuring: tool M in the
  plan (`ruler`), "Measure" in 3D (two clicks, `measureAt()`). A floor plan image to trace (`underlay`, image from
  `GET /site/exhibitions/:id/underlay`; "Set the scale" = tool `calibrate`, two points + the real distance; "Move it" =
  tool `underlay`). Room texts drafted from the records (`roomTextDraft()`, `draft` until "Checked", red DRAFT on the
  panel, a finding). The light in a year (`exposure()`: lux × opening hours `open` × `days`, limits `LUX_HOURS` after
  CIE 157:2004; "Play the day" = `inSunAt()` hour by hour). `?view=w,x,z,yaw,pitch` / `o,…` opens the 3D view there
  ("Copy a link to this view" — the shared link when there is one); "Record a video of the route" = MediaRecorder on
  `scene.stream()` during the tour. Supersampling at 1.5× (back to 1× when frames get slow); shadows cast from both
  sides of walls (no light through corners); near plane 0.1.
- The panel in tabs (2026-12-12, owner): Rooms (heights, colours, light, opening hours) · Plan image · Works · Visitors
  & route (passage width, route, visitors) · Checks (n) — `tabBody()`; with something selected the tab it belongs to is
  marked and stays open after it. Works opens with "Add from the database" (`.xp-find`, built once so typing survives
  redraws; type chips; a hit = place it by a click in 3D, "Hang" = the next free place via `hangAll()`), then a study
  set or board. Anything not an artwork — a person, an institution, an event, a place … — becomes a panel about it
  (`kind: 'text'` with `entry`: picture from `/v1/previews`, name, subtitle and the start of its text — `toHang()`,
  `panelText()`, `PANEL_SIZE`; the 3D texture draws the picture once loaded); a set's or board's entries all hang, works
  first. "Use it…" passes the panels' entries on to boards and sets too. The stick and Jump only when the main pointer
  is a finger or after a touch (a mouse hides them).
- Reference images (2026-12-13, owner): a work without a public picture is drawn with the logged-in account's own
  reference image — 3D (`SceneOptions.ownImage`, loaded `use-credentials` from `GET /site/private-images/:id`, which
  sends the site's CORS), the item's panel ("only you see it") and the search/set rows (`ownThumb()`). Never saved into
  the plan: others see the work without a picture.
- Speed and handling (2026-12-13, owner: "any performance or UI improvements?"): spotlit items have no light of their
  own — `lightUp()` gives the work its spot's lux as its own glow (emissive = colour and picture, a third of
  `spotLux × LUX_K / π`) and a soft additive pool on the wall (on the floor around a plinth or vitrine): no light per
  work, so no shader recompile when one is added. `rebuild()` builds the world again only when the plan without its items
  changes (`baseKeyOf` — skylights count as the world); otherwise only the items whose JSON changed (`itemKeys`);
  selecting or a check's red outline swaps the outline alone (`markOutline()`); `rebuild(true)` forces everything (own
  images arrived, visitors stopped). The sun's shadow map is 2048² on touch screens and once frames got slow, else 4096².
  The planner's and boards' CSS load with their pages (`views/exhibitions/exhibitions.css`, `views/boards.css` — the
  planner uses the boards' bar and list classes), not in `style.css`. "?" (key or button) = every tool and key
  (`helpBody()`). A small plan in the 3D view's corner (`.xp-mini` SVG — walls, objects, works, where one stands and
  which way one looks; top right on touch screens). Snap guides: a work dragged on its wall snaps to the wall's middle,
  equal gaps between its neighbours, a neighbour's centre height or 1.55 m within 5 cm (`wallSnap()` in `plan.ts`; 3D:
  dashed lines across/up the wall, the plan: `.xp-guide` across the wall). Search hits in the Works tab drag onto a wall
  (sculpture: the floor) in 3D or the plan (`scene.hitAt()` / `ed.hitAt()`, `dropEntry()`). The lists show each plan's
  walls small (`outlineSvg()`, the list API's `outline` = the walls alone as `[ax, ay, bx, by]`).
- Panel handling (2026-12-13, owner): Esc or "← Back" at the panel's top leaves a selection and returns to the tab open before; text boxes grow only taller; the panel is widened by dragging its left edge (`localStorage` `xp-panel-width`, double click resets); a room text or label whose text does not fit is a finding (`textLayout()` in `plan.ts` lays the text out for both the check and the 3D canvas — a panel about an entry counts its picture at the most it can take); the ground outside is a floor to place plinths on in 3D; a set's or board's entries are chosen in a lightbox (`.xp-pick`, filter, drag onto a wall) instead of a list scrolling inside the panel.
- Lights and walking (2026-12-13, owner): ceiling lights (Ceiling light tool, key L; `kind: 'light'`, `h` = how far it hangs, `power` × a room's own lamp) — `lamps()` in `plan.ts` gives a room with its own lights those instead of its automatic lamp, so 3D, lux, bounce and checks agree; at most `MAX_LAMPS` (16). A work dragged in 3D over another wall moves onto it. `walkTo()` slides along walls and round door jambs (a 25 cm circle pushed out of each wall's solid stretches between passable openings). Visitors rest on benches now and then (`benchSeats()`, seated pose by `figurePose()`, 15–35 s; `data-sitting` for the tests). Spot pools centred on the work and capped below the wall's colour; window sills raised 3 mm against flicker.
- Roof over slanted walls (2026-12-13, owner): `roofParts()` strips end along the walls' lines (`l`/`r` = an end's x at the strip's top and bottom), strips along one straight wall merge, `partCorners()` gives the outline; the scene builds ceilings, slab (`ExtrudeGeometry`) and the indoor floor from it — no steps.
- Floors and stairs (2026-12-14, owner: "add floors connected with stairs … the stairs should be wide and there should be
  several options"): flat in the plan — walls, rooms and floor objects carry `floor` (a floor's id; none = the ground
  floor), openings and wall items follow their wall; `floors: [{id, name, h?}]` lists the floors above, lowest first.
  The planner works on one floor at a time: `levelPlan(full, id, into)` = that floor as a plan of its own (the same
  element objects), `mergeLevel()` merges it back after every change (`syncView()` in `index.ts`; the floors' list is
  only ever changed on the whole plan). Floor buttons and "+ Floor" (empty, or with the outer walls and windows of the
  floor below — `addLevel()`) above the view; the Rooms tab names, sizes and deletes a floor. The 3D scene gets the
  whole plan and stacks the floors (`levelZ()` = storeys + `roof` slabs); the orbit cutaway opens the floor worked on
  (`applyLevels()`: the floors above and its own ceiling hidden). Checks, works, panels and the print-out cover every
  floor (`checksAll()`, `worksAll()`, `panelsAll()`; one floor plan and elevations per floor).
  Stairs: item kind `stair` with `stair` = straight · quarter (L) · half (U) · imperial · curved · spiral (pure geometry in
  `stairs.ts`: treads, landings, the ways on and off, the hole in the floor above), `flight` = clear width (2.4 m by
  default, 1.2–6), `flip`; `fitStairs()` keeps `h` (the rise to the floor above) and `w`/`d` (the footprint) in step.
  Risers ≤ 17 cm, goings 31 cm, a landing after 16 steps. The floor above gets the hole cut exactly (`minusHoles()`) with
  a glass balustrade round it, the stair its own balustrades. Walking: onto a stair across its foot, up its steps
  (`treadAt()` — a spiral's turns overlap in plan, so only steps near the last count), off at the top onto the floor
  above (`onLevel` → the planner follows), back down from the hole's open side; `?view=w,…,<floor id>` walks on an upper
  floor. Findings: a stair with no floor above, its way on or off blocked, a wall in a stairwell.
  Changing floors builds nothing: the base key leaves the floor out; lamps are a fixed pool (`lampPool`, ≤ `MAX_LAMPS`)
  moved by `assignLamps()` — the floor one is on first, then its neighbours; lamps of floors hidden by the cutaway dark —
  and skylight lights live in the world, so the light count (and three.js's compiled shaders) never changes with the
  floor. `data-builds` on the 3D host counts whole builds (tests). Windows let one jump out on the ground floor only.

## A selection into a study set or onto the start map (265, 2026-12-09)
- A list narrowed by a search or a filter shows a bar above it: "These 41:" · **Show on the start map →** (the
  entries as the pickers' choices, `mapAddress()` — a short `/?v=` address above 300 characters) · **+ Add to a set**
  (logged in: the account's sets it may change at once — own, or full rights and not locked — or a new one; one request
  `POST /site/sets/:id/items/many` or `POST /site/sets` with `entries`). Shared code: `src/selection-actions.ts`.
- `/?set=<id>` (own or member's set) or `/?set=<share code>` (public set) = the set as a start view: its entries in the
  pickers and layers, its description as the intro, a line with what the map can't show (terms, sources …). A set's
  page links there ("Show on the start map →") and lists the account's saved views of it.
- On the start map, logged in: **Make a study set of it…** = a set of the entries the selection names (a picker on
  "all" names none). An own view shown unchanged is linked to the new set (`account_views.set_id`) and shows the set's
  entries as they are now from then on; its own query keeps the window and layers.

## Spatial history and prices (API 090–091)
- Travel: under an artwork's provenance map, `travel` as "Travelled ≈ 2,232 km over 12 of 15 steps" (tooltip: the
  moves between different places); nothing when `travel` is null.
- Crossed paths on entry pages (`crossedPaths` in `detail-sections.ts`) come from `GET /v1/map/encounters?entity=` and
  are turned into the same `Encounter` shape (`fromApi` in `src/encounters.ts`), so they read as before. A checkbox
  "nearby too (≤ 50 km)" asks again with `within_km=50` ("Paris and Saint-Denis (≈ 12 km apart) · nearby at the same
  time"); with nothing at the same place the nearby ones are offered at once, and the section stays hidden only when
  both are empty. The browser's own `findEncounters` still serves **place pages** (the API has no place filter —
  backend wish), the start map, and any page where the API fails.
- Start map zoomed out (`showClusters` in `map.ts`, `drawClusters` in `explore.ts`): below zoom 6 and without single
  picks, `GET /v1/map/clusters?zoom=<rounded>&from=&to=` replaces the place dots (and the window's presence dots) with
  numbered bubbles — the number is stays, the tooltip the top places; a click fits the group's `bbox`. Refetched on
  `zoomend` and after every map update (a new window). They count every stay, not the selection, so they stay away when
  entries are picked; the routes stay drawn underneath.
- Prices: `chf_today` (always null until rates are loaded) is not shown; AFRF reads "French francs (before 1960)".

## Quiz (API /v1/quiz, 2026-11-02)
`/quiz` = the games (menu link "Quiz"), `/quiz/<picture|artist|movement|glossary>?mode=…` one game (`src/views/quiz.ts`).
Rounds come with their answers; typed ones are compared in `src/quiz-match.ts` (folded like the searches, a leading
article off, the better of letters — typos — and words without small ones like "in the"; a hyphen both joins and parts;
≥ 0.85 right, ≥ 0.6 half; a year within 5 years of the work's dates 1, 15 ½, 30 ¼ — twice that before 1000). Artist names also by family name or last word (Hokusai). The best result per game stays in
localStorage (`arthistory.quiz.best`). Logged in, every game comes from the admin host (`/site/quiz/…`, `quiz()` in
`api.ts`) and includes works with only the account's private images (`own`: shown as they are, no thumbnail service);
`/quiz/picture?mine=only` = those images only. Wikimedia thumbnails only at its standard widths (500, 960).

Regions (API 191): chips above the games ("Works from: all regions · Europe 365 · East Asia 344", regions with ≥ 12
works), remembered in localStorage (`arthistory.quiz.region`), sent as `?region=` to every game but the glossary and
shown in the game's title; without one, the API keeps each round in its artist's or movement's region.

## Literary works (API 192/193, 2026-11-02)
`/literary-works` (menu group "Literature and reference", type `literature`, label "Literary work"): the list shows kind,
authors, the whole a chapter belongs to ("no. 5 in The Tale of Genji"), parts and how many works of art illustrate it.
The page (`case 'literature'` in `views/detail-facts.ts`): Written (with its era date), Kind, Author(s), Part of; then
"Works of art illustrating it" as cards (`parts-grid`, the chapter named under each), the chapters (`.lit-parts`), and
"Editions and translations" (bibliography entries with `edition_of`). Relationships of category `literature` (written
by, illustrates, inspired by, based on) form their own section and graph category. No map. Prerendered as
schema.org `CreativeWork` / `Chapter`.

## Timeline names and the owner's previews (2026-11-02)
A timeline name longer than its column is clipped and slides on hover (`timeline.ts`, `.row-label-long`). Logged in,
works without a public picture show the owner's first reference image wherever previews appear (`previewImg()` /
`ownThumb()` in `html.ts`, loaded by `account.ts`; admin host `/site/thumbs`).

## An artist's works (2026-11-02)
The artist's page lists the works with their whole picture at its own proportions beside title, date and type
(`worksGallery` in `views/detail-facts.ts`); a very wide picture (> 2.5 : 1, `WIDE`) takes a line of its own with
the text below and a sharper rendition (`views/work-pictures.ts`); on a phone every text is below its picture.

## Era dates (API 185)
The era names link to their glossary entries (API 187, `eras` of each part; `eraNames()`).
Entry pages of works, artists, people and events from Japan, Korea or China show their dates also in that calendar,
after the date: "c. 1831 · Bunsei 13 – Tenpō 3 文政13年–天保3年", "1446 · Sejong 28 세종 28년 · 丙寅" (`withEra()` in
`views/detail-facts.ts`, class `.era`, the native text with its `lang`; Korean in hangul with the hanja as title;
"≈" when the day is close to a lunar new year).

## Wishes for the backend
- **Maps and networks by number (085):** `/v1/map/<plural>/<number>` and `/v1/graph/<plural>/<number>` answer 404, so an
  entry opened by its number loads its map only after the entry (to learn the slug) — one round trip later.
- **Coverage from narrowed windows (086):** a `narrowed` inference ("by 8 May 1903 at the latest") could shorten its
  step's stretch on the coverage bar, but the bar's `segments` don't say which step they belong to — so it is best done
  in `provenance_coverage` itself.
- **Encounters at a place (091):** `/v1/map/encounters` filters by one entry, not by a place; place pages ("Crossed
  paths here") and the start map's list therefore still compute them in the browser. A `place=` filter (and one for a
  set of entries — the start map's selection) would let the browser's `findEncounters` go.
- **`end_basis` on map stops:** `/v1/map/…` features don't carry `end_basis` yet, so a `kept_in` stop whose end is
  only implied can't be drawn differently on the map (the detail page and the graph do mark it).
- **Bug:** `/v1/map/presence?from=-5000` answers `internal_error` (PostgreSQL dates start at 4713 BC); clamp or
  return `bad_request`. The frontend uses -3000.
- `GET /v1/map/presence?…&entities=artist/vincent-van-gogh,person/theo-van-gogh`: today the frontend filters single
  picks out of the full window response, which grows with the library.
- **Holdings with their counterparts:** a holder's `transferred_to` links don't say which artwork changed hands, so
  "Works held" can't say "from Fritz Nathan, 1948 (purchase) → to the Foundation, 1960" per work. Wish: `holdings` on
  person / institution details from `provenance_chain` — per step the artwork, role, method, price, period and the
  previous and next holder (`lag()` / `lead()` over the chain, partitioned by artwork).
- `GET /v1/map/routes?entities=…`: several entities' map data in one request (today one request per chosen entry).
- Search page `/search?q=…&type=artworks` (`src/views/search.ts`): Enter in the header search without a hit chosen by
  the arrow keys opens it (a chosen hit opens that entry; the dropdown ends with "All N results for …"). Every match of
  `findAll()` in `src/search.ts` (shared with the header: names first, then entries found by other fields — an
  artwork by its artist — then the API's similar names when nothing matched) as the list pages' cards (`card()` in
  `src/views/list.ts`, with a type label), type buttons with counts; the address follows the typing. Prerendered as
  `search/index.html` (noindex, robots `Disallow: /search`).
- Search fields (API 110): what a list search finds besides the name comes from the API (`search_fields` per list
  item, view `entry_search_fields` — the admin's lists search the same); `catalog.ts` `entries()` turns them into
  `fields` (label, text, match, tier, shown) — define new searchable facts in the view, not here.
- Large lists: pickers, list pages, the header search and `/search` load every entry of a type (`listAll` in `src/api.ts`: pages of
  500, the rest in parallel once `total` says there are more) and sort and search in the browser. When that gets slow
  they need a server-side `sort=` parameter (name, born, died, country, date, …) with paging, and search-as-you-type
  with the field matching of `src/catalog.ts` (type, birthplace, nationality …).

## Next
Missing API features go to the backend as a written request rather than client-side stitching.

## Feedback (API 141)
`src/feedback.ts`: an "F" fixed at the bottom right (widens to "Feedback" on hover/focus) opens a panel — kind, message,
optional email, and "Pick it on the page": the element under the pointer is outlined, a click adds it (the page's own
click is held back), Esc or Done ends. Each element is sent described (`label`, the `heading` it is under, its `text`)
with a CSS `selector` (`selectorOf`: from the closest ancestor with an id, `tag:nth-of-type` steps). `POST /v1/feedback`
through `sendFeedback` in `api.ts`. The CMS links a feedback's page with `#fb=<JSON list of selectors>`;
`highlightFeedback()` outlines those elements once the view has drawn them. The privacy page has a section on it.

## Cards or a compact list (2026-11-03)
Every list page has a "Cards | List" switch, kept per section in localStorage (`arthistory:view:<plural>`, `savedView()` in
`src/catalog.ts`). Places, movements, polities, literary works, glossary and bibliography start as the list, the other
sections as cards. A row (`row()` in `src/views/list.ts`, CSS `.rows`): name and original | date line | details (up to
three lines); small pictures only where at least a tenth of the section has one; an empty date column folds away
(`.rows-nodate`); on a phone the details go below the name.
