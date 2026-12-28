// Entity forms, driven by the field kinds in src/content.js. A submitted form becomes a doc (the same shape as a
// YAML file), which then goes through the same toRow() validation as the import.
const { html } = require('./html');
const names = require('../names');
const { thumbUrl } = require('./images');
const dimensions = require('../dimensions');
const duplicates = require('./duplicates');
const citations = require('./citations');
const relevance = require('./relevance');

// Language tags offered in the pickers (any BCP 47 tag can be typed).
const LANGS = [['en', 'English'], ['de', 'German'], ['fr', 'French'], ['it', 'Italian'], ['nl', 'Dutch'], ['es', 'Spanish'],
  ['ja', 'Japanese'], ['ja-Latn', 'Japanese, romanized (Hepburn)'], ['zh', 'Chinese'], ['zh-Hant', 'Chinese, traditional'],
  ['zh-Latn-pinyin', 'Chinese, pinyin'], ['ko', 'Korean'], ['ko-Latn', 'Korean, romanized'], ['ru', 'Russian'], ['ru-Latn', 'Russian, romanized'],
  ['ar', 'Arabic'], ['fa', 'Persian'], ['el', 'Greek'], ['la', 'Latin']];

// every form the date parser takes (src/fuzzy-date.js) — behind the ⓘ, so complete; each example parses (checked 2026-11-04)
const DATE_HINT = html`<b>Exact:</b> <code>1853</code> · <code>1888-02</code> · <code>1853-03-30</code> — or written out: <code>30 March 1853</code> · <code>March 1853</code> · <code>5. Juli 1996</code> · <code>13.VI.1913</code><br>
  <b>Roughly:</b> <code>c. 1755</code> (±5 years) · <code>c. 1755–1760</code> · <code>1880s</code> · <code>13th century</code> · <code>late 13th century</code> (early / mid / late = thirds) · <code>first half of the 13th century</code> · <code>13th–14th century</code><br>
  <b>From … to</b> (both ends included): <code>1886-03/1888-02-20</code> · <code>1900–1905</code> · <code>1900 to 1905</code> · <code>between 1917 and 1930</code> · <code>c. 1900–c. 1905</code><br>
  <b>Known from one side only:</b> <code>1952-03-26 or later</code> · <code>not before 1952</code> · <code>1904 or earlier</code> · <code>by 1904</code> · <code>after 1952</code> · <code>before 1928</code> (these two without the year named)<br>
  <b>Before Christ:</b> <code>-500</code> or <code>500 BCE</code> · <code>c. 500 BCE</code> · <code>5th century BCE</code> (years only; there is no year 0)<br>
  <b>Label</b> (optional): how the date is shown when it should read differently — “c. 1480”, “21 May 1471 (Julian calendar)”. Empty = made from the date.`;
const HINTS = {
  family_name: html`With its particle: “van Gogh”, “de la Tour” — sorted under G, T (a lowercase particle is skipped); filled from the name for new entries.`,
  given_name: html`With a suffix: “Jan, the Elder”. Japanese names: the given name here, the family name beside it.`,
  provenance_flag: html`Only for a name that needs a closer look in provenance research — e.g. a dealer known to have handled looted art. Say why and where it is documented: every provenance step with this holder becomes a warning on the quality page (“Flagged holders”). Not in the API or on the public site — but, like every field, in the YAML export (content/, a public repo).`,
  sort_name: html`Only when the family name doesn't do: an art name (“Hokusai”), a single name, “Goya y Lucientes, Francisco de”.`,
  md: html`Markdown: <code>*italic*</code>, <code>**bold**</code>, <code>[link](https://…)</code>, blank line = new paragraph.
    Links: type <code>[[</code> and a name to pick any entry — <code>[[artist/katsushika-hokusai]]</code>, a glossary term <code>[[contrapposto]]</code>; own words after <code>|</code>: <code>[[contrapposto|the pose]]</code>.
    Cite: <code>[[source/busch-1993|55]]</code> → footnote "Busch 1993, S. 55."; own footnote: <code>^[Vgl. [[source/busch-1993|bes. S. 55]].]</code>
    Further reading: under a heading <code>## Weiterführende Literatur</code>, <code>- [[source/busch-1993]]</code> is listed in full, not as a footnote.`,
  'text[]': 'One per line.',
  names: html`Each other name of the entry in its own row — <b>+ Add a name</b> for another. After the name:<br>
    <b>language</b> as a code: <code>ja</code>, <code>ja-Latn</code> (romanized), <code>en</code>, <code>de</code>, <code>zh-Hant</code><br>
    <b>role:</b> <i>original</i> (in its own language and script) · <i>translation</i> · <i>romanization</i> (Kanagawa-oki nami ura) · <i>alternative</i> (the default) · <i>former</i> (no longer used — say since when)<br>
    a translation is <b>official</b> (the holding institution’s or a publisher’s — cite it), <b>common</b> (in use; the default) or <b>own</b> (yours, shown [in brackets])<br>
    <b>kind of name:</b> birth name · married name · pseudonym · art name (gō) · religious name · nickname · abbreviation<br>
    <b>in use when</b> — a date as everywhere (<code>until 1945</code>, <code>1912–1940</code>) — and a short <b>context</b> (“renamed … in 1945”).
    Furigana: select kanji and press “Add reading”.`,
  name: html`Furigana: <code>{神奈川|かながわ}</code> — or select kanji and press “Add reading”. Language: e.g. <code>ja</code>, <code>en</code>, <code>zh-Hant</code>.`,
  country_codes: 'Modern countries on its territory, ISO codes, one per line (e.g. CN for the Han dynasty; UA, RU, BY … for the USSR). Shown as "today …" only for entries without a place.',
  inventory_number: 'Only together with the institution above — the number belongs to its collection.',
  json: 'JSON object, e.g. {"sources": ["…"]}. Leave empty for none.',
  area: 'GeoJSON Polygon or MultiPolygon, [longitude, latitude] pairs (optional outline for regions).',
  line: 'GeoJSON LineString, [longitude, latitude] pairs — a road or river (the Tōkaidō through its stations); drawn on the maps of the works that depict it.',
  date: DATE_HINT,
  period: html`${DATE_HINT}<br><b>Still going on / open start:</b> <code>1808/</code> · <code>since 1808</code> · <code>from 1900</code> · <code>until 1905</code>`,
  label: 'Optional display text, e.g. "c. 1480". Empty = generated from the date.',
  point: 'Decimal degrees. Tip: right-click a spot in OpenStreetMap → "Show address" shows its coordinates.',
  slug: 'Lowercase, digits and hyphens: used in URLs (typed text is converted). New entries: made from the title. To make it anew later, empty the field — it then follows the title, and the old address redirects to the new one.',
};

// Field names and explanations per entry type, where one word means different things ("kind" of an artwork vs. of a
// place) or two fields are easily confused (an artwork's object type, medium and materials).
const LABELS = {
  'source.url': 'URL',
  // given and family names (066): the list sorts by family name; "Filed as" overrides (art names, single names)
  'artist.given_name': 'Given name(s)', 'artist.family_name': 'Family name', 'artist.sort_name': 'Filed as',
  'person.given_name': 'Given name(s)', 'person.family_name': 'Family name', 'person.sort_name': 'Filed as',
  // places of birth and death (2026-11-03): the relationships born_in / died_in, entered next to the dates
  'artist.birth_place': 'Place of birth', 'artist.death_place': 'Place of death',
  'person.birth_place': 'Place of birth', 'person.death_place': 'Place of death',
  provenance_flag: 'Provenance flag (why it needs checking)',
  'place.boundary_code': 'Boundary (outline)', 'artwork.kind': 'Object type',
  'institution.location': 'Exact location', 'institution.place': 'Place (city)',
  'artwork.title_status': 'Title: original or translation',
  'artwork.region': 'World region', 'artist.region': 'World region', 'movement.region': 'World region',
  'literature.name': 'Title', 'literature.written': 'Written', 'literature.parent': 'Part of', 'literature.part_number': 'Chapter / part no.',
  'literature.description_md': 'Summary', 'source.edition_of': 'Edition of',
  'artwork.provenance_status': 'Provenance status 1933–1945', 'artwork.provenance_status_note': 'Status as the source words it',
  'artwork.conceived': 'Designed (block, model)',
  'artwork.created_span': 'The span means',
  'artwork.fate': 'Fate', 'artwork.fate_date': 'Fate: when', 'artwork.fate_note': 'Fate: how',
  'artwork.completion': 'Finished?', 'artwork.completion_date': 'Stopped / finished when', 'artwork.completion_note': 'Why, by whom',
  'artwork.authenticity': 'Authenticity', 'artwork.authenticity_date': 'Doubted / exposed when', 'artwork.authenticity_note': 'What, by whom',
  'artwork.web_url': 'Web page', 'artwork.other_web_url': 'Other web page', 'artwork.other_web_name': 'Its site', 'artwork.other_web_note': 'What it shows', 'artwork.institution': 'Institution (where it is now)', 'artwork.on_loan': 'On loan there',
  'artwork.on_loan_since': 'On loan since', 'artwork.parent': 'Part of', 'artwork.part_number': 'Number in it', 'artwork.parts_count': 'Number of parts',
  'artwork.location': 'Where it stands', 'artwork.area': 'Outline (gardens, parks, precincts)', 'artwork.other_dimensions': 'Further measurements', 'term.name': 'Term',
  'term.definition': 'Short definition', 'term.parent': 'Broader term', 'artist.active': 'Active (when the dates of life are unknown)', 'artist.group_kind': 'A group of artists?',
  'source.name': 'Title', 'source.kind': 'Kind of source', 'source.names': 'Other titles (translations …)',
  'source.container': 'Appeared in', 'source.container_editors': 'Editors of that volume', 'source.volume': 'Volume (Jahrgang / Bd.)',
  'source.issue': 'Issue (Nr.)', 'source.issue_date': 'Issue date', 'source.volumes_total': 'Number of volumes',
  'source.original_year': 'Year of the first edition', 'source.thesis': 'Thesis note', 'source.place': 'Place of publication',
  'source.year': 'Year', 'source.pages': 'Pages', 'source.pages_are_columns': 'Columns instead of pages',
  'source.catalogue_number': 'Catalogue number', 'source.exhibition': 'Exhibition', 'source.accessed': 'Last accessed',
  'source.uploader': 'Uploaded by', 'source.uploaded': 'Upload date', 'source.date_text': 'Date', 'source.archive': 'Archive / collection',
  'source.shelfmark': 'Shelfmark (Signatur)', 'source.siglum': 'Short reference (override)', 'source.primary_source': 'Primary source (Quelle)', 'source.reliability': 'Reliability as a source',
  'source.reading_status': 'Reading status', 'source.read_on': 'Finished reading', 'source.description_md': 'Notes', 'place.kind': 'Kind of place', 'institution.kind': 'Kind of institution', 'institution.dissolved': 'Closed / dissolved',
  'event.kind': 'Kind of event', 'event.parent': 'Part of', 'event.period': 'When', 'event.place': 'Place (city or region)',
  'event.location': 'Exact spot', 'event.area': 'Area it covered',
  'polity.kind': 'Kind of polity', 'person.kind': 'Kind (person or group)', 'movement.kind': 'Kind',
};
const TYPE_HINTS = {
  'artwork.medium': html`For people to read: one line, worded like a museum label and shown exactly as written — <i>Oil on canvas</i> · <i>Woodblock print; ink and colour on paper</i> · <i>Bronze, lost-wax cast</i>.`,
  'artwork.materials': 'For filtering: the individual materials, one per line, lowercase and singular — ink · paper · bronze · silk. Substances and supports only, no techniques ("woodblock print" belongs in object type / medium). Type them in English or German (Leinwand → canvas: each is a glossary term with its translations), or click a suggestion below.',
  'place.boundary_code': html`ISO code of a country (<code>JP</code>) or region (<code>JP-13</code> Tokyo, <code>FR-IDF</code>) — the outline and
    the marker then come from Natural Earth, no point or drawing needed. Countries get it from their country code automatically.`,
  'institution.place': 'The city it is in (Zürich, not the building): for grouping, the country and the map when there is no exact location. With an exact location you can leave it empty or give just the country — the city is found (and created inside the country if needed) when you save.',
  'institution.address': 'Street address, as written locally, e.g. Heimplatz 1, 8001 Zürich.',
  'artwork.provenance_status': html`As the holding institution or a provenance report assesses it (the categories of the Swiss Federal Office of Culture) — cite the source with the marker. The step notes say why.`,
  'artwork.provenance_status_note': 'In the source’s own words, e.g. “NS-verfolgungsbedingt entzogenes Kulturgut”.',
  'artwork.fate': 'Only when the work no longer exists or nobody knows where it is: destroyed (in a fire, a war, on purpose), partly destroyed, or lost — also a stolen work that never resurfaced. Cite the source with the marker. The provenance stays as it is; its last holder is then the last known one.',
  'artwork.created_span': 'Only for a span (1916–1918): “worked on throughout” when the artist worked on it over the whole time — the provenance then has them hold it from the start; “made at some point in it” when only the date is uncertain. Circa, decades and centuries are set to the second by themselves.',
  'artwork.fate_note': 'How and why, briefly — e.g. “burnt in the Friedrichshain flak tower, May 1945”.',
  'artwork.completion': html`Only when the work was never finished by its artist: <b>unfinished</b> — left so (the artist’s death, abandoned; a debated <i>non finito</i> too, with a note) · <b>finished by another hand</b> — add who as a co-creator relationship. Not for damage or losses later: that is the fate below. Cite the source with the marker.`,
  'artwork.completion_note': 'Why, briefly — e.g. “unfinished at the artist’s death” or “completed by Palma il Giovane”.',
  'artwork.authenticity': html`Only when there are doubts: <b>attribution disputed</b> — scholars disagree who made it (Salvator Mundi) · <b>forgery</b> — made to deceive (Beltracchi’s “Campendonks”); put the forger as creator where known and add the relationship “passed off as a work by” to the artist it was sold as. An honest copy is no forgery: use “copy after”. Cite the source with the marker.`,
  'artwork.authenticity_note': 'What and by whom, briefly — e.g. “exposed by pigment analysis (titanium white, not available before c. 1920)”.',
  'artwork.conceived': html`Only when it differs from “Created”: a print pulled or a bronze cast later — often after the artist's death — from a block, plate or model made earlier (Gauguin's woodblock 1893–94, printed by his son in 1921).`,
  'artwork.title_status': html`Empty when the title is in its original language. A translation (an English title for a Japanese print): <b>official</b> — the holding institution’s or a publisher’s (add the source with the marker on the page) · <b>common</b> — in use in the literature or on Wikidata · <b>own</b> — yours (shown in [square brackets]). The same for translations among the other names: the second menu next to “translation”.`,
  'artwork.inventory_number': 'Only together with the institution above — the number belongs to its collection, as it publishes it (Kunsthaus: BU 0099). The owner’s number, former numbers and catalogue raisonné numbers: “Further numbers” just below.',
  'artwork.on_loan': 'Yes: lent to (deposited at) the institution above — the owner stays someone else; record the owner (the lender) in the provenance. A permanent loan (Dauerleihgabe) is a loan too.',
  'artwork.on_loan_since': 'Since when it is there on loan, e.g. 2021.',
  'artwork.attribution_label': 'Only when the work is not simply by its creator: “Workshop of …” · “Attributed to …” · “Circle of …” · “After …” — shown instead of the plain name.',
  'artwork.dimensions_note': 'What the dimensions measure, when it isn’t the work itself: sheet · image · with frame · diameter.',
  'artwork.web_url': 'The work’s page at the museum or collection that holds it — where it is and where its best information is (its own online collection counts, e.g. the Tokyo National Museum’s emuseum). The site links it as “View at …”. Where the holder has no page of its own: the state heritage register’s record (Japan’s Agency for Cultural Affairs, the Korea Heritage Service, Italy’s Catalogo generale, France’s POP); only if nothing else can be found, a portal’s record (Deutsche Digitale Bibliothek, Art Platform Japan …). The site then says which kind of link it is (sites listed in the table web_link_sites, migration 263). Other pages go under “Other web page”.',
  'artwork.other_web_url': 'A good page about the work that is not its holder’s — the Web Gallery of Art, a catalogue raisonné, another impression in another museum. Shown below the text: “No online page of the holding museum or collection could be found — this work at …”.',
  'artwork.other_web_name': 'The site as it is shown: “Web Gallery of Art”. Empty = its address.',
  'artwork.other_web_note': 'Only when the page shows something else than this object: “Another impression”, “The preparatory drawing”. Empty = this work.',
  'artwork.parent': 'The series, album, triptych or altarpiece it belongs to — an artwork of its own (object type series, album …). Empty = none.',
  'artwork.part_number': 'Its place in the whole: 21 · left panel · plate 3 · leaf 12. A number in it sorts the parts.',
  'artwork.parts_count': 'Only for a whole (series, album …): how many parts it has, e.g. 46 — pages then show “No. 21 of 46”.',
  'artwork.location': 'Only for works that don’t move — buildings, gardens, bridges, temple halls, monuments, murals. Paintings, prints and sculptures in collections: leave empty (they are where their institution is). Its city is found when you save and linked as “created in” (unless it has a place of creation).',
  'artwork.kind': html`What sort of object it is, in a word or two — painting, woodblock print, hanging scroll, sculpture, vase, or building,
    garden, bridge, temple hall … The same word for the same sort, so works group together: types are glossary terms with their
    translations, so a German word is fine too (Holzschnitt → woodblock print) and is stored under the term’s name. A new word becomes
    a new term, to translate on its glossary page. A building that houses an institution: link them with <i>houses</i>.`,
  'place.kind': html`<b>settlement</b> (city, town, village) · <b>district</b> (a quarter, a ward) · <b>street</b> (also a road — its course as a line) · <b>building</b> · <b>site</b> (a garden, a landscape spot) · <b>archaeological</b> site · <b>natural</b> feature (mountain, lake, island, river) · <b>region</b> (province, canton, prefecture) · <b>country</b> · <b>continent</b>. The form shows the fields the kind needs.`,
  'place.designation': 'What it is as a unit, in a few words — “canton of Switzerland”, “prefecture of Japan”, “street in Paris”. Shown under the name instead of the kind, and in lists; it tells places of one name apart.',
  'place.existed': 'Only for a unit that no longer exists as such — a dissolved province, a city merged into another: when it existed (e.g. 1871/1945).',
  'place.parent': 'The place it lies in — a district in its city, a city in its region or country. Chains build the hierarchy shown on the site.',
  'place.country_code': html`The modern country it lies in, as an ISO code: <code>JP</code>, <code>FR</code>, <code>CH</code>. Usually found from the parent or the point.`,
  'movement.kind': 'period (Edo period) · movement (Impressionism) · school (Ukiyo-e, Rinpa, Kanō) · style (Baroque)',
  'movement.parent': 'The broader movement or period it belongs to (Rinpa → Edo period). Empty = none.',
  'polity.parent': 'The larger state it belonged to — a domain in the shogunate, a kingdom in an empire. Empty = none.',
  'literature.parent': 'The whole this is a part of — a chapter of a tale, an act of a play, a poem of an anthology. Empty = none (the whole itself).',
  'literature.part_number': 'Its place in the whole: 5 · Act II · “Wakamurasaki”. A number in it sorts the parts.',
  'institution.dissolved': 'When it closed, was dissolved or merged into another — empty while it exists. With “Founded” it says when it existed: the start map shows it in a time window only then.',
  'institution.kind': 'One or two words, the same for the same kind (institutions are grouped and filtered by it). A kind with a building of its own (museum, temple, church …) asks for its location; a collection, foundation or dealer only for its city.',
  'institution.website_url': 'Its own website (the front page) — not a page about one work; that is the work’s “Web page”.',
  'institution.collection_url': 'Where its collection can be searched or browsed online (Wikidata P8768 “online catalog URL”) — the site shows it as “Search the collection”. Not the front page, not one work’s page.',
  'person.kind': 'person (the default) — or a group: family · dynasty · couple · religious order · guild · workshop · company · group. A group has a time it was active instead of dates of life.',
  'polity.kind': 'empire · kingdom · dynasty · republic · shogunate …',
  'event.kind': 'One or two words, in English, the same for the same kind (events are grouped and filtered by it): a fire is “fire”, not “Brand” or “great fire”.',
  'event.parent': 'A larger event it belongs to (a battle in a war, a session of a trial). Empty = none.',
  'event.period': html`As exact as known: <code>1657-03-02/1657-03-04</code> (2–4 March 1657) · <code>1970</code> · <code>c. 1600</code>. The label shows it as written.`,
  'event.place': 'Where it happened: the city (Edo, Lausanne) — or a region or country for something larger.',
  'event.location': 'Only if there is one spot: the building of a trial, an exhibition or an auction.',
  'event.area': 'Optional: the area it covered — the burned districts, a battlefield.',
  'event.description_md': html`What happened and why it matters here. Link people, works and places with <code>[[type/slug]]</code>; who took part (and as what), what it depicts or concerns: relationships below.`,
  'term.category': 'What the glossary is browsed by: technique · material · object type · format · mounting (frames, mounts) · art style · iconography · architecture · performing arts · group of works (series, versions, cycle) · heritage designation · calendar (era names) · literary genre (kinds of literary works: epic poem › heroic epic …) · religion · philosophy · aesthetics · politics · society · language · arts and customs · mythology and legend (gods, heroes, saints, creatures and stories of myth, legend and folklore; art subjects also under iconography) · other. The main category does the work (an artwork\'s type is looked up among object types, a literary kind among genres …); further ones go under “Also in”.',
  'term.also_in': 'Further categories it is shown and found under when browsing the glossary — mappō: religion, also politics; chanoyu: arts and customs, also aesthetics. Only for browsing: every rule uses the main category.',
  'artist.group_kind': 'A duo, collective, workshop or family working under one name (Fischli/Weiss, the Limbourg brothers): the works are credited to the group only — never to the group and a member side by side. Link the members to it with "member of" and their period; their pages then show the group\'s works. A group has a time it was active instead of dates of life.',
  'artist.active': html`Only when birth and death are unknown: when the artist is known to have worked — <code>first half of the 1st century BCE</code> · <code>-0100/-0050</code> · <code>1480/1510</code>. Leave birth and death empty rather than guessing them.`,
  'term.parent': 'The wider term this one belongs under (Yoroboshi → Noh → performing arts as a term …): one, or none. Not a category — the site shows the chain and, on the broader term, everything under it.',
  'term.definition': 'One or two sentences (max. 500 characters): shown as a tooltip wherever a text links the term, and in the A–Z list. Plain text.',
  'term.description_md': html`The full explanation (Markdown). Link other terms with <code>[[slug]]</code> or <code>[[slug|own words]]</code>, other entries with <code>[[type/slug]]</code>.`,
  'source.kind': 'Decides how the citation is put together (KHIST guide) and which fields the form asks for: book · exhibition catalogue · chapter in a volume · journal article · lexicon entry · catalogue entry (a number in a catalogue) · web page · video · archival source (a letter, a document) · other.',
  'source.authors': html`One per line, <b>Surname, Given names</b>: <code>Busch, Werner</code>. More than three are cited as “… u. a.”.`,
  'source.editors': 'hrsg. von — one per line, Surname, Given names.',
  'source.compilers': 'Bearb. (catalogues, editions) — one per line, Surname, Given names.',
  'source.subtitle': 'Shown after the title with a full stop: "Titel. Untertitel".',
  'source.container': 'The volume, journal, lexicon, exhibition catalogue or website it appeared in.',
  'source.issue_date': 'e.g. Mai 1972 — shown in the parenthesis instead of the year: Artforum 10 (Mai 1972).',
  'source.volumes_total': 'e.g. 4 → "4 Bde."',
  'source.thesis': 'e.g. Diss. masch. — written before the place: "Diss. masch. Hamburg 1924".',
  'source.place': 'e.g. München, or Stuttgart und Teufen.',
  'source.year': 'The year of this edition — also a span for a work in several volumes: 1955–1989. With authors it makes the short reference (Busch 1993); without a year: “o. J.”.',
  'source.publisher': 'Optional in the citation (KHIST): “Paris: Gallimard 1990”. Leave it out rather than guess.',
  'source.edition': 'Only from the second edition on, as the book says: 2. Aufl. · überarb. Ausgabe · 3rd ed.',
  'source.original_year': 'The year of the first edition when you use a later one: shown in brackets after the title — “[1985]”.',
  'source.series': 'The series the book appeared in, with its number: Bibliothek klassischer Texte · Studien zur Kunstgeschichte 112.',
  'source.volume': 'The volume of the journal (Jahrgang) or of the lexicon (Bd.): Artforum 10 · Lexikon des Mittelalters, Bd. 7.',
  'source.issue': 'The issue (Nr.) — only when the pages start anew in every issue.',
  'source.catalogue_number': 'The number of the entry in the catalogue: 32 → “Kat.-Nr. 32”.',
  'source.url': 'The address of the page itself (not the site’s front page). Typed in: “last accessed” becomes today.',
  'source.accessed': html`The day you read the page — today when you enter the link. A date as everywhere: <code>2026-11-04</code>.`,
  'source.uploader': 'For a clip on a platform (YouTube, Vimeo): the account that uploaded it.',
  'source.archive': 'The archive or collection that keeps it, with its abbreviation once: Staatsarchiv Basel (StABS), Archiv des Basler Kunstvereins.',
  'source.shelfmark': 'Its signature in the archive: PA888 H 2.1 (1).',
  'source.isbn': 'Only for reference; “Fill in” at the top fills the whole form from an ISBN.',
  'source.doi': 'Only for reference; “Fill in” at the top fills the whole form from a DOI.',
  'source.reading_status': 'Your reading list: to read · reading · read (then the day you finished it) — shown in the bibliography’s list here and on the site.',
  'source.pages': 'The page range of the part: 190–221.',
  'source.pages_are_columns': 'Lexicons often count columns: "Sp. 1209–1210".',
  'source.exhibition': 'Place: institution — e.g. Paris: Bibliothèque Nationale.',
  'source.date_text': 'Letters, events, conference talks: e.g. 30.09.1913.',
  'source.siglum': 'Leave empty: generated from surnames and year (Busch 1993, Kimpel und Suckale 1995, Kat. Paris 2007, Jacobsen 1992a).',
  'source.primary_source': 'Letters, documents, historical texts — listed apart as “Quellen”.',
  'source.reliability': 'How far a fact cited from it can be trusted, from most to least: primary (the document itself) · scholarly · institution (a museum’s own page) · database (aggregators: RKD, Getty ULAN, Wikipedia) · other (a family tree, a forum, a blog). Empty = from the kind: web page → institution, literature → scholarly, archival / primary source → primary.',
  'source.description_md': 'Your own notes: what it says, what it is good for. Not part of the citation.',
  'artwork.region': 'Leave it worked out: from where the work was made (“created in”), else its artist, else its movements. Set it only when that is wrong or missing — e.g. a work without an artist. Used by the quizzes: rounds stay in one region.',
  'artist.region': 'Leave it worked out: from where they worked or lived, else where they were born, their nationality or movements. Set it only when that is wrong or missing.',
  'movement.region': 'Leave it worked out: from where its artists worked. Narrower movements take a region set here.',
  'literature.text_original': 'The text itself, line by line — a poem, a verse, a short passage (not a whole novel: only texts free to use). Furigana as in names: {漢字|かんじ}.',
  'literature.text_lang': 'Its language: ja, zh, de …',
  'literature.text_romanization': 'A romanization, line by line (Hepburn for Japanese).',
  'literature.text_translation': 'A translation, line by line — one that is free to use (published before 1926, or with its translator\'s consent), or your own.',
  'literature.text_translator': 'Whose translation: "Clay MacCauley, 1917" — or "own".',
  'literature.kind': 'A literary genre of the glossary — its name in any language (Heldenepos, Epos …) links it and is stored as the term\'s name; the work is then found by every name of the genre and of the broader ones. Not a term yet: stays as typed (tale, novel, play, chapter …).',
  'literature.written': html`When it was written — a date as everywhere: <code>c. 1000–1020</code> · <code>early 11th century</code> · <code>1603</code>. The author is a relationship “written by”.`,
  'literature.description_md': html`What it tells — a summary. The works of art that illustrate it are linked from them (“illustrates”); link people and places with <code>[[type/slug]]</code>.`,
  'source.edition_of': 'This source is an edition or translation of a literary work (Tyler’s translation → The Tale of Genji): listed on the work’s page.',
  'person.occupations': 'One per line, lowercase: poet · monk · emperor · art dealer · collector',
};
// The empty choice of a menu whose column may be empty, and readable names of some values.
const EMPTY_CHOICE = { 'artwork.title_status': 'original — not a translation', 'artwork.provenance_status': 'not assessed',
  'artwork.fate': 'extant — as far as known',
  'artwork.region': 'worked out', 'artist.region': 'worked out', 'artist.group_kind': 'no — one person', 'movement.region': 'worked out', 'artwork.created_span': 'not stated', 'artwork.completion': 'finished — as far as known', 'artwork.authenticity': 'no doubts known' };
const ENUM_LABELS = { 'artist.group_kind.duo': 'artist duo', 'artist.group_kind.collective': 'collective / group',
  'artist.group_kind.workshop': 'workshop', 'artist.group_kind.family': 'family (brothers, father and sons …)',
  'artwork.title_status.official': 'official translation', 'artwork.title_status.common': 'common translation',
  'artwork.title_status.own': 'own translation',
  // the categories of the Swiss Federal Office of Culture (BAK) for the provenance 1933–1945 (074)
  'artwork.provenance_status.a_clear': 'A — clarified: no looted art',
  'artwork.provenance_status.b_no_indications': 'B — not fully clarified, no indications of looted art',
  'artwork.provenance_status.c_indications': 'C — not fully clarified, indications of looted art or suspicious circumstances',
  'artwork.provenance_status.d_seized': 'D — looted art / seized as a result of Nazi persecution',
  // what became of it (103)
  'artwork.fate.destroyed': 'destroyed', 'artwork.fate.partly_destroyed': 'partly destroyed / fragmentary — parts survive',
  'artwork.fate.lost': 'lost — whereabouts unknown',
  // whether it was finished (172)
  'artwork.completion.unfinished': 'unfinished — left so', 'artwork.completion.completed_by_another': 'finished by another hand',
  // doubts (175)
  'artwork.authenticity.disputed': 'attribution disputed', 'artwork.authenticity.forgery': 'forgery — made to deceive',
  // what a span of years under "Created" means (135)
  'artwork.created_span.duration': 'worked on throughout — made over this time',
  'artwork.created_span.uncertain': 'made at some point in it — the date is uncertain' };
// the world regions (191), the same labels for each type that has them
for (const t of ['artwork', 'artist', 'movement']) {
  Object.assign(ENUM_LABELS, Object.fromEntries(Object.entries({ europe: 'Europe', middle_east: 'Middle East (with North Africa)', africa: 'Africa',
    central_asia: 'Central Asia', south_asia: 'South Asia', east_asia: 'East Asia', southeast_asia: 'Southeast Asia', oceania: 'Oceania (with Australia)',
    north_america: 'North America (with Central America, Caribbean)', south_america: 'South America' }).map(([k, v]) => [`${t}.region.${k}`, v])));
}
const BASIS = { worked: 'where they worked', born: 'birthplace', nationality: 'nationality', movement: 'its movements', artists: 'its artists',
  made: 'where it was made', artist: 'its artist' };
/** The empty choice of a menu; a worked-out region named in it ("worked out: East Asia — from its artist") */
function emptyChoice(ctx, key) {
  const label = EMPTY_CHOICE[`${ctx.type}.${key}`] || '—';
  const w = ctx.workedOut && ctx.workedOut[key];
  return w ? `${label}: ${(ENUM_LABELS[`${ctx.type}.${key}.${w.region}`] || w.region).replace(/ \(.*\)$/, '')} — from ${BASIS[w.basis] || w.basis}` : label;
}
const humanize = (key) => key.replace(/_md$/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
// labels the same for every type, where humanize() gets the capitals wrong ("Isbn", "Website url")
const COMMON_LABELS = { wikidata_id: 'Wikidata ID', website_url: 'Website', collection_url: 'Online collection', isbn: 'ISBN', doi: 'DOI', web_url: 'Web page' };
const fieldLabel = (type, key) => LABELS[`${type}.${key}`] || COMMON_LABELS[key] || humanize(key);

// doc → the string values the inputs show.
function docToForm(doc, fields) {
  const f = {};
  for (const [key, kind] of Object.entries(fields)) {
    const v = doc[key];
    if (kind === 'text[]') f[key] = (v || []).join('\n');
    else if (kind === 'categories') f[key] = (v || []).join('\n');   // one per line: the live working copy keeps fields as text
    else if (kind === 'name') { f[key] = v ?? ''; f[`${key}_lang`] = doc[`${key}_lang`] ?? ''; }
    else if (kind === 'dimsets') f[key] = dimensions.setsToLines(v);
    else if (kind === 'bool') f[key] = v ? 'yes' : '';
    else if (kind === 'names') f[key] = names.namesToLines((v || []).map((n) => (typeof n === 'string' ? { text: n, role: 'alternative' } : n)));
    else if (kind === 'json' || kind === 'area' || kind === 'line') f[key] = v ? JSON.stringify(v, null, 2) : '';
    else if (kind === 'point') { f[`${key}_lon`] = v ? String(v[0]) : ''; f[`${key}_lat`] = v ? String(v[1]) : ''; }
    else if (kind === 'dimensions') ['h', 'w', 'd'].forEach((x, i) => { f[`${key}_${x}`] = v && v[i] !== undefined ? String(v[i]) : ''; });
    else if (kind === 'date' || kind === 'period') { f[key] = v ?? ''; f[`${key}_label`] = doc[`${key}_label`] ?? ''; }
    else f[key] = v ?? '';
  }
  return f;
}

// Submitted body → { doc, errors }. Empty inputs are left out of the doc (= NULL / default).
function formToDoc(body, fields) {
  const doc = {};
  const errors = [];
  const get = (k) => String(body[`f.${k}`] ?? '').replace(/\r\n/g, '\n');
  for (const [key, kind] of Object.entries(fields)) {
    const v = get(key).trim();
    if (kind === 'name') {
      if (v) doc[key] = v;
      const lang = get(`${key}_lang`).trim();
      if (lang) doc[`${key}_lang`] = lang;
    } else if (kind === 'bool') {
      if (v === 'yes') doc[key] = true;
    } else if (kind === 'dimsets') {
      try { const list = dimensions.linesToSets(get(key)); if (list.length) doc[key] = list; } catch (err) { errors.push(`${key}: ${err.message}`); }
    } else if (kind === 'names') {
      try { const list = names.linesToNames(get(key)); if (list.length) doc[key] = list; } catch (err) { errors.push(`${key}: ${err.message}`); }
    } else if (kind === 'md') {
      if (v) doc[key] = get(key).replace(/\s+$/, '');
    } else if (kind === 'text[]') {
      const items = v.split('\n').map((s) => s.trim()).filter(Boolean);
      if (items.length) doc[key] = items;
    } else if (kind === 'categories') {
      // tick boxes: one value, several (an array) or none
      // (the live working copy sends them as one text, one per line)
      const raw = body[`f.${key}`];
      const items = (Array.isArray(raw) ? raw : String(raw ?? '').split('\n')).map((s) => String(s).trim()).filter(Boolean);
      if (items.length) doc[key] = items;
    } else if (kind === 'json' || kind === 'area' || kind === 'line') {
      if (!v) continue;
      try { doc[key] = JSON.parse(v); } catch (err) { errors.push(`${key}: not valid JSON (${err.message})`); }
    } else if (kind === 'dimensions') {
      // decimal comma accepted (73,7); height and width together, depth optional
      const [h, w, d] = ['h', 'w', 'd'].map((x) => get(`${key}_${x}`).trim().replace(',', '.'));
      if (!h && !w && !d) continue;
      const num = /^\d+(\.\d+)?$/;
      if (!num.test(h) || (w && !num.test(w)) || (d && !num.test(d)) || (d && !w)) {
        errors.push(`${key}: numbers in cm — height alone, height × width, or height × width × depth`); continue;
      }
      doc[key] = [h, w, d].filter(Boolean).map(Number);
    } else if (kind === 'point') {
      const lon = get(`${key}_lon`).trim();
      const lat = get(`${key}_lat`).trim();
      if (!lon && !lat) continue;
      if (!/^-?\d+(\.\d+)?$/.test(lon) || !/^-?\d+(\.\d+)?$/.test(lat)) { errors.push(`${key}: longitude and latitude must be numbers`); continue; }
      doc[key] = [Number(lon), Number(lat)];
    } else if (kind === 'date' || kind === 'period') {
      if (v) doc[key] = v;
      const label = get(`${key}_label`).trim();
      if (label) doc[`${key}_label`] = label;
    } else if (v) {
      doc[key] = v;
    }
  }
  return { doc, errors };
}

// ctx: { enums: {key: [values]}, suggestions: {key: [values]}, refs: {key: [{slug, name}]}, coCreators: [{name, label}], errorKeys: Set }
function fieldInput(key, kind, f, ctx) {
  const label = fieldLabel(ctx.type, key);
  const typeHint = TYPE_HINTS[`${ctx.type}.${key}`];
  const used = (ctx.used || {})[key];  // terms already in use (materials, occupations): reuse the same word
  const name = `f.${key}`;
  const id = `f-${key}`;
  const err = ctx.errorKeys.has(key) ? ' has-error' : '';
  // help text: behind an ⓘ beside the label, opened on a click (editor/hints.js, owner 2026-11-04) — so a hint may
  // be as long as it needs; live notices (dimensions, picker feedback, the relevance notes) stay in view
  const hint = (h) => (h ? html`<div class="hint help">${h}</div>` : '');

  if (kind === 'name') {
    // the browser adds the "Add reading" button and the furigana preview (editor/names.js)
    return html`<div class="field name-field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <input id="${id}" name="${name}" value="${f[key]}" data-ruby lang="${f[`${key}_lang`] || ''}">
      <div class="name-meta"><input name="${name}_lang" value="${f[`${key}_lang`]}" placeholder="language" aria-label="${label} language" class="lang-input" list="lang-list" autocomplete="off"></div>
      <div class="ruby-preview" hidden></div>${hint(HINTS.name)}
      <datalist id="lang-list">${LANGS.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</datalist></div>`;
  }
  if (kind === 'bool') {
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <select id="${id}" name="${name}" class="short"><option value=""${f[key] ? '' : ' selected'}>no</option><option value="yes"${f[key] ? ' selected' : ''}>yes</option></select>
      ${hint(typeHint)}</div>`;
  }
  if (kind === 'dimsets') {
    // a plain textarea (one "part | h × w × d" per line); the browser shows it as rows (editor/dims.js)
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">Further measurements (cm)</label>
      <textarea id="${id}" name="${name}" rows="2" data-dimsets>${f[key]}</textarea>
      <datalist id="part-list">${dimensions.PARTS.map((p) => html`<option value="${p}">`)}</datalist>
      ${hint(html`Optional — other parts measured separately: mount, frame, sheet, overall, with base … One per line: <code>mount | 180 × 95.5</code>. The dimensions above are the work itself.`)}</div>`;
  }
  if (kind === 'names') {
    // a plain textarea (works without script); the browser turns it into rows (editor/names.js)
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">Other names, translations, romanizations</label>
      <textarea id="${id}" name="${name}" rows="3" data-names>${f[key]}</textarea>${hint(HINTS.names)}</div>`;
  }
  if (kind === 'md') {
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <textarea class="md" id="${id}" name="${name}">${f[key]}</textarea>${hint(typeHint || HINTS.md)}</div>`;
  }
  if (kind === 'area' || kind === 'line') {
    // Drawn on the map (see the point field); the raw GeoJSON stays editable for pasting or fine-tuning.
    return html`<div class="field${err}" data-key="${key}"><label>${label}</label>
      <details${err ? ' open' : ''}><summary class="muted">${kind === 'line' ? 'Draw it on the map above with the line tool' : 'Draw it on the map above'} — or edit the GeoJSON (advanced)</summary>
      <textarea id="${id}" name="${name}" rows="3">${f[key]}</textarea>${hint(HINTS[kind])}</details></div>`;
  }
  if (kind === 'categories') {
    // tick boxes, one per category of the main menu's list (235); the main category itself is left out on save
    const chosen = new Set(Array.isArray(f[key]) ? f[key] : String(f[key] || '').split('\n').filter(Boolean));
    return html`<div class="field${err}" data-key="${key}"><span class="label">${label}</span>
      <div class="also-in">${(ctx.enums.category || []).map((v) => html`<label class="check"><input type="checkbox" name="${name}" value="${v}"${chosen.has(v) ? ' checked' : ''}> <span>${v}</span></label>`)}</div>${hint(typeHint || HINTS[`${ctx.type}.${key}`])}</div>`;
  }
  if (kind === 'text[]' || kind === 'json') {
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <textarea id="${id}" name="${name}" rows="3"${key === 'materials' ? html` data-suggest-from="f-medium" data-used="${JSON.stringify(used || [])}" data-terms="${JSON.stringify((ctx.terms || {}).materials || {})}"` : ''}>${f[key]}</textarea>${hint(typeHint || HINTS[key] || HINTS[kind])}
      ${used && used.length ? html`<div class="hint used-terms">Used so far (the most used first): ${used.slice(0, 30).join(' · ')}${used.length > 30 ? ` · … ${used.length} in all` : ''}</div>` : ''}</div>`;
  }
  if (kind === 'dimensions') {
    const box = (x, label) => html`<input name="${name}_${x}" value="${f[`${key}_${x}`]}" placeholder="${label}" inputmode="decimal" aria-label="${label} in cm">`;
    return html`<div class="field${err}" data-key="${key}"><label>${label} (cm) — the work itself</label>
      <div class="row dims">${box('h', 'height')}<span class="x">×</span>${box('w', 'width')}<span class="x">×</span>${box('d', 'depth (3D only)')}</div>
      ${hint('Height × width, plus depth for objects. Height alone is fine (e.g. a sculpture). Decimals allowed. Paste a whole line ("139.4 × 85.1 cm", "54 7/8 × 33 1/2 in.") to fill all boxes — inches and mm are converted.')}
      <div class="hint dims-height-only">Height only — shown as “50 cm (height)”.</div></div>`;
  }
  if (kind === 'point') {
    return html`<div class="field${err}" data-key="${key}"><label>${label}</label>
      <div class="row"><input name="${name}_lon" value="${f[`${key}_lon`]}" placeholder="longitude (east +)" inputmode="decimal" aria-label="longitude">
      <input name="${name}_lat" value="${f[`${key}_lat`]}" placeholder="latitude (north +)" inputmode="decimal" aria-label="latitude"></div>
      <div class="map-picker" data-point="${name}"${ctx.areaKey ? html` data-area="f.${ctx.areaKey}"` : ''}${ctx.routeKey ? html` data-route="f.${ctx.routeKey}"` : ''}></div>
      ${hint(typeHint)}<noscript>${hint(HINTS.point)}</noscript></div>`;
  }
  if (kind === 'date' || kind === 'period') {
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <div class="row"><input id="${id}" name="${name}" value="${f[key]}" placeholder="date">
      <input name="${name}_label" value="${f[`${key}_label`]}" placeholder="label (optional)" aria-label="${label} label"></div>
      ${hint(HINTS[kind])}</div>`;
  }
  if (kind.startsWith('life:')) {
    // place of birth / death: written as the relationship born_in / died_in when saved (routes/entries.js)
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <input id="${id}" name="${name}" value="${f[key]}" placeholder="start typing a place" autocomplete="off" data-lookup="place">
      ${hint(`Saved as the relationship “${kind === 'life:born_in' ? 'born in' : 'died in'}” — no need to add it under Relationships. Another place replaces it; removed only there.`)}</div>`;
  }
  if (kind === 'parent' || kind.startsWith('ref:')) {
    const options = ctx.refs[key] || [];
    const target = kind === 'parent' ? ctx.type : kind.slice(4);
    const canCreate = ['artist', 'institution'].includes(target) && kind !== 'parent';  // src/admin/autocreate.js
    const placeParent = kind === 'parent' && target === 'place';
    const confirm = (ctx.confirmNew || {})[key];
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <input id="${id}" name="${name}" value="${f[key]}" list="${id}-list" placeholder="start typing a name (typos are fine)" autocomplete="off"
        data-lookup="${kind === 'parent' ? ctx.type : kind.slice(4)}"${kind === 'parent' && target === 'artwork' ? html` data-quick-new="artwork" data-quick-label="series"` : ''}>
      <datalist id="${id}-list">${options.map((o) => html`<option value="${o.slug}">${o.name}</option>`)}</datalist>
      ${confirm ? html`<label class="choice"><input type="checkbox" name="new.${key}" value="1"> create a new ${target} “${confirm}” anyway</label>` : ''}
      ${hint(typeHint || (canCreate ? `Pick from the list — or type the name of a new ${target}: it is created with the save and marked “to complete”. Empty = none.`
        : placeParent ? 'Pick from the list — or type a country or region name (Japan, Provence-Alpes-Côte d’Azur): it is created with its outline. Empty = none.'
          : kind === 'parent' && target === 'artwork' ? 'Pick the series, album or cycle from the list — or type the title of a new one and choose “+ New series …”: it is created with the save, with this work\'s artist, and marked “to complete”. Empty = none.'
            : `Slug of the ${kind === 'parent' ? 'parent' : kind.slice(4)}. Empty = none.`))}
      ${key === 'creator' ? hint(ctx.coCreators && ctx.coCreators.length
        ? html`The main creator. Co-creators: ${ctx.coCreators.map((c, i) => html`${i ? ', ' : ''}<b>${c.name}</b>${c.label ? ` (${c.label})` : ''}`)} — changed on the artwork's page.`
        : 'The main creator. Further creators: “+ Add co-creator” on the artwork\'s page.') : ''}</div>`;
  }
  if (ctx.enums[key]) {
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <select id="${id}" name="${name}">${ctx.enumsNullable && ctx.enumsNullable.has(key) ? html`<option value=""${!f[key] ? ' selected' : ''}>${emptyChoice(ctx, key)}</option>` : ''}${ctx.enums[key].map((v) => html`<option value="${v}"${v === f[key] ? ' selected' : ''}>${ENUM_LABELS[`${ctx.type}.${key}.${v}`] || v}</option>`)}</select>${hint(typeHint)}</div>`;
  }
  if (kind === 'lines') {
    // several lines kept as typed (237: a poem's text, its romanization, a translation)
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <textarea id="${id}" name="${name}" rows="5" class="lines"${key === 'text_original' ? ' lang="ja"' : ''}>${f[key]}</textarea>${hint(typeHint || HINTS[`${ctx.type}.${key}`])}</div>`;
  }
  if (key === 'definition') {
    return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
      <textarea id="${id}" name="${name}" rows="2" maxlength="500">${f[key]}</textarea>${hint(typeHint)}</div>`;
  }
  const list = ctx.suggestions[key];
  return html`<div class="field${err}" data-key="${key}"><label for="${id}">${label}</label>
    <input id="${id}" name="${name}" value="${f[key]}"${list ? html` list="${id}-list" autocomplete="off"` : ''}>
    ${list ? html`<datalist id="${id}-list">${list.map((v) => (typeof v === 'object'
      ? html`<option value="${v.value}"${v.label ? html` label="${v.value} → ${v.label}"` : ''}>` : html`<option value="${v}">`))}</datalist>` : ''}${
    (ctx.common || {})[key] && ctx.common[key].length ? html`<div class="fill-chips" data-fill="${id}"><span class="muted small">Common:</span>${
      ctx.common[key].map((v) => html`<button type="button" class="chip" data-value="${v}">${v}</button>`)}<span class="muted small">— or type any other</span></div>` : ''}${hint(typeHint || HINTS[key])}</div>`;
}

// The form in sections with slim titles: rows of one field or a pair (side by side on wide screens), and groups that
// most entries don't need behind a button (<details>: no script needed; open from the start when one of their fields
// has a value or an error). A field's help text sits behind an ⓘ beside its label (owner 2026-11-04, editor/hints.js).
// Every field of a type appears once; one not placed here lands in "More" (so a new field is never lost).
const g = (summary, keys, hint = '', openForKinds = []) => ({ group: { summary, keys, hint, openForKinds } });
// object types that open a group as soon as they are typed (editor.js): works that don't move, and wholes
const { IMMOVABLE, WHOLES } = relevance;
const METADATA = g('Metadata (JSON)…', ['metadata'], 'Free-form extras — sources noted by the Wikidata comparison end up here.');
const IDS = (...more) => ({ title: 'Identifiers', id: 'ids', rows: [...more, ['wikidata_id'], METADATA] });
// provenance flag (068): the owner's research list — a group, closed unless it has a value
const FLAG = g('Provenance flag…', ['provenance_flag'], 'Your research list: holders whose provenance steps need a closer look.');
const SECTIONS = {
  artwork: [
    { title: 'Title and names', id: 'names', rows: [['title'], ['title_status'], ['names']] },
    { title: 'Who and when', id: 'who', rows: [['creator', 'attribution_label'], ['created', 'created_span'],
      g('Designed earlier (prints, casts)…', ['conceived'], 'A print or cast made later than its design — often after the artist’s death.'),
      g('Unfinished, or finished by another hand…', ['completion', 'completion_date', 'completion_note'], 'A work its artist never finished (Klimt’s last portraits) — not one damaged later.'),
      g('Disputed or forged…', ['authenticity', 'authenticity_date', 'authenticity_note'], 'Only when its authenticity is doubted or it is a forgery.'),
      g('Part of a series…', ['parent', 'part_number', 'parts_count'],
        'For a print from a series, a panel of a triptych, a leaf of an album — or for the whole itself (its number of parts).', WHOLES)] },
    { title: 'Object', id: 'object', rows: [['kind', 'medium'], ['materials'], ['dimensions'], ['dimensions_note'], ['other_dimensions']] },
    { title: 'Where it is', id: 'where', rows: [['institution', 'inventory_number'], ['on_loan', 'on_loan_since'], ['web_url'], ['other_web_url'], ['other_web_name', 'other_web_note'], ['region'],
      g('Where it stands (buildings, gardens, monuments)…', ['location', 'area'], 'Only for works that don’t move.', IMMOVABLE)] },
    { title: 'Description', id: 'text', rows: [['description_md']] },
    { title: 'Provenance status', id: 'prov', rows: [['provenance_status', 'provenance_status_note']] },
    { title: 'Fate', id: 'fate', rows: [['fate', 'fate_date'], ['fate_note']] },
    IDS(),
  ],
  artist: [
    { title: 'Name', id: 'names', rows: [['name'], ['group_kind'], ['given_name', 'family_name', 'sort_name'], ['names']] },
    { title: 'Life', id: 'life', rows: [['birth', 'birth_place'], ['death', 'death_place'], ['active'], ['region']] },
    { title: 'Biography', id: 'text', rows: [['biography_md'], FLAG] },
    IDS(),
  ],
  person: [
    { title: 'Name', id: 'names', rows: [['name'], ['given_name', 'family_name', 'sort_name'], ['names']] },
    { title: 'Who', id: 'who', rows: [['kind', 'occupations']] },
    { title: 'Dates', id: 'life', rows: [['birth', 'birth_place'], ['death', 'death_place'], ['active']] },
    { title: 'Description', id: 'text', rows: [['description_md'], FLAG] },
    IDS(),
  ],
  institution: [
    { title: 'Name', id: 'names', rows: [['name'], ['names']] },
    { title: 'About', id: 'about', rows: [['kind'], ['founded', 'dissolved'], ['website_url', 'collection_url']] },
    { title: 'Where it is', id: 'where', rows: [['place', 'address'], g('Exact location on the map…', ['location'], 'The building itself — puts the institution on the map.')] },
    { title: 'Description', id: 'text', rows: [['description_md'], FLAG] },
    IDS(),
  ],
  place: [
    { title: 'Name', id: 'names', rows: [['name'], ['names']] },
    { title: 'Kind and position', id: 'kind', rows: [['kind', 'parent'], ['designation', 'existed'], ['country_code', 'boundary_code']] },
    { title: 'On the map', id: 'map', rows: [['location'], ['area'], ['route']] },
    { title: 'Description', id: 'text', rows: [['description_md']] },
    IDS(),
  ],
  movement: [
    { title: 'Name', id: 'names', rows: [['name'], ['names']] },
    { title: 'Kind and period', id: 'kind', rows: [['kind', 'parent'], ['period'], ['region']] },
    { title: 'Description', id: 'text', rows: [['description_md']] },
    IDS(),
  ],
  polity: [
    { title: 'Name', id: 'names', rows: [['name'], ['names']] },
    { title: 'Kind and period', id: 'kind', rows: [['kind', 'parent'], ['period'], ['country_codes']] },
    { title: 'Description', id: 'text', rows: [['description_md']] },
    IDS(),
  ],
  literature: [
    { title: 'Title and names', id: 'names', rows: [['name'], ['names']] },
    { title: 'What and when', id: 'when', rows: [['kind', 'written'],
      g('A chapter or part of a larger work…', ['parent', 'part_number'], 'A chapter of a tale, an act of a play, a poem of an anthology: the whole and its number.')] },
    { title: 'The text', id: 'poem', rows: [['text_original', 'text_lang'], ['text_romanization'], ['text_translation', 'text_translator']] },
    { title: 'Summary', id: 'text', rows: [['description_md']] },
    IDS(),
  ],
  event: [
    { title: 'Name', id: 'names', rows: [['name'], ['names']] },
    { title: 'What and when', id: 'when', rows: [['kind', 'parent'], ['period']] },
    { title: 'Where', id: 'where', rows: [['place'], g('Exact spot or area on the map…', ['location', 'area'], 'For the map: where exactly, or the area it covered.')] },
    { title: 'Description', id: 'text', rows: [['description_md']] },
    IDS(),
  ],
  term: [
    { title: 'Term', id: 'names', rows: [['name'], ['names']] },
    { title: 'Definition', id: 'definition', rows: [['category', 'parent'], ['also_in'], ['definition']] },
    { title: 'Description', id: 'text', rows: [['description_md']] },
    IDS(),
  ],
  // the bibliography: which fields show, and in which order the sections come, depends on the kind of source
  // (relevance.js SOURCE_KINDS: a web page asks for its address right after the kind, a book for its authors first);
  // a section whose fields are all hidden hides with them
  source: [
    { title: 'Kind', id: 'kind', rows: [['kind']] },
    { title: 'Online', id: 'online', rows: [['url', 'accessed']] },
    { title: 'Title', id: 'title', rows: [['name'], ['subtitle'], ['names']] },
    { title: 'People', id: 'people', rows: [['authors', 'editors'], ['compilers']] },
    { title: 'Appeared in', id: 'container', rows: [['container', 'container_editors'], ['volume', 'issue'], ['issue_date'],
      ['catalogue_number', 'exhibition'], ['pages', 'pages_are_columns']] },
    { title: 'Publication', id: 'publication', rows: [['place', 'publisher'], ['year', 'original_year'], ['edition', 'volumes_total'], ['series', 'thesis'], ['isbn', 'doi'], ['edition_of']] },
    { title: 'Video, archive', id: 'more', rows: [['date_text'], ['uploader', 'uploaded'], ['archive', 'shelfmark']] },
    { title: 'Cited and read', id: 'reading', rows: [['siglum', 'primary_source'], ['reliability'], ['reading_status', 'read_on']] },
    { title: 'Notes', id: 'text', rows: [['description_md']] },
    IDS(),
  ],
};

// Does the form hold something for this key? (point → key_lon/key_lat, date → key_label …; '{}' is an empty mapping)
const hasValue = (f, key) => Object.keys(f).some((k) => (k === key || k.startsWith(`${key}_`)) && !['', '{}'].includes(String(f[k] ?? '').trim()));
function fieldGroup(grp, t, f, ctx, render) {
  const open = grp.keys.some((k) => hasValue(f, k) || ctx.errorKeys.has(k));
  return html`<details class="field-group" id="group-${grp.keys[0]}"${open ? ' open' : ''}${grp.openForKinds && grp.openForKinds.length ? html` data-open-for-kind="${grp.openForKinds.join('|')}"` : ''}><summary class="button secondary">${grp.summary}</summary>
    ${grp.hint ? html`<div class="hint">${grp.hint}</div>` : ''}
    ${grp.keys.filter((k) => t.fields[k]).map(render)}</details>`;
}

// The sections of a type with every field placed exactly once (unplaced fields → "More", before Identifiers).
function sectionsOf(t) {
  const list = (SECTIONS[t.type] || [IDS()]).map((sec) => ({ ...sec, rows: sec.rows
    .map((r) => (r.group ? { group: { ...r.group, keys: r.group.keys.filter((k) => t.fields[k]) } } : r.filter((k) => k === 'slug' || t.fields[k])))
    .filter((r) => (r.group ? r.group.keys.length : r.length)) })).filter((sec) => sec.rows.length);
  // the slug right before the title / name — it is made from it (editor/slug.js) and shown as you type it
  const at = list.find((sec) => sec.rows.some((r) => !r.group && r.includes(t.name))) || list[0];
  if (at) {
    const row = at.rows.findIndex((r) => !r.group && r.includes(t.name));
    at.rows = [...at.rows.slice(0, Math.max(row, 0)), ['slug'], ...at.rows.slice(Math.max(row, 0))];
  }
  const placed = new Set(list.flatMap((sec) => sec.rows.flatMap((r) => (r.group ? r.group.keys : r))));
  const rest = Object.keys(t.fields).filter((k) => !placed.has(k));
  if (rest.length) list.splice(list.length - 1, 0, { title: 'More', id: 'more', rows: rest.map((k) => [k]) });
  return list;
}

// version: the row's updated_at when the form was opened (optimistic locking on save).
// collab: an existing entry's shared working copy (live step 2) — the browser binds the form to it; Save = Publish.
// collab: { key: 'artist:12:<epoch>', state: base64 } for a working copy.
// pendingImages: JSON of images picked in the Wikidata review of a new entry — kept in a hidden field (and so in the
// draft) and saved with the entry on Create.
// A new entry asks where its details come from (citations.newEntrySection) — not a bibliography entry: it is the
// source itself, its link is its own URL field (owner 2026-11-04).
// queue: the Quality queue the page was opened from (?queue=…) — the form posts with it, so saving returns to the queue
// inplace: { orders: {section id: n}, published } — the entry's own page (2026-12-28): every section hidden in its slot
// beside the section's read view (order n*2+1 in the page's .ip column), opened by its Edit (editor/inplace.js); the
// shared working copy is fetched from …/working-copy when the first one opens, so looking at an entry starts nothing
function entityForm({ t, slug, f, ctx, action, errors, isNew, version, collab = null, inplace = null, pendingImages = null, pendingCites = null, pendingIds = null, queue = null }) {
  let pending = [];
  try { pending = pendingImages ? JSON.parse(pendingImages) : []; } catch { pending = []; }
  ctx = { ...ctx, type: t.type, areaKey: Object.keys(t.fields).find((k) => t.fields[k] === 'area'),      // map draws into areaKey
    routeKey: Object.keys(t.fields).find((k) => t.fields[k] === 'line') };                                   // … and the line into routeKey
  const slugField = html`<div class="field${ctx.errorKeys.has('slug') ? ' has-error' : ''}"><label for="f-slug">Slug</label>
      <input id="f-slug" name="slug" value="${slug}" required pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="${isNew ? `filled in from the ${t.name} — e.g. pine-trees-in-the-snow` : ''}"
        autocapitalize="none" spellcheck="false" data-slug-from="f-${t.name}"${isNew ? '' : html` data-slug-existing="1"`}>
      <div class="hint help">${HINTS.slug}</div></div>`;
  return html`
  ${errors.length ? html`<ul class="errors">${errors.map((e) => html`<li>${e}</li>`)}</ul>` : ''}
  ${ctx.errorKeys && ctx.errorKeys.size ? html`<p class="small error-fields">Marked in red: ${[...ctx.errorKeys].filter((k) => k === 'slug' || t.fields[k]).map((k, i) => html`${i ? ' · ' : ''}<a href="#f-${k}" data-error-field="${k}">${k === 'slug' ? 'Slug' : fieldLabel(t.type, k)}</a>`)}</p>` : ''}
  <form method="post" action="${action}${queue ? `?queue=${encodeURIComponent(queue)}` : ''}" class="form${inplace ? ' inplace' : ''}"${ctx.groupKinds && ctx.groupKinds.length ? html` data-group-kinds="${ctx.groupKinds.join('|')}"` : ''}${(() => { const r = relevance.rulesFor(t.type, ctx); return r ? html` data-relevance="${JSON.stringify(r)}"` : ''; })()}${collab ? html` data-collab="${collab.key}" data-state="${collab.state}"` : inplace ? html` data-collab-url="${action}/working-copy"` : html` data-draft="1"`}${(collab && collab.published) || (inplace && inplace.published) ? html` data-published="${Buffer.from(JSON.stringify((collab || inplace).published)).toString('base64')}" data-published-url="${action}/published.json"` : ''}>
    ${version ? html`<input type="hidden" name="version" value="${version}">` : ''}
    ${isNew && ctx.duplicates ? duplicates.confirmBox(t, ctx.duplicates) : ''}
    ${isNew && ctx.typeCheck ? html`<div class="type-check">${ctx.typeCheck}</div>` : ''}
    ${isNew ? html`<div class="dup-live" data-dup-url="${action}/new/duplicates" aria-live="polite"></div>` : ''}
    ${isNew && pendingCites ? html`<input type="hidden" name="wd.cite" value="${pendingCites}">` : ''}
    ${isNew && pendingIds ? html`<input type="hidden" name="wd.ids" value="${pendingIds}">
      <div class="field"><label>Reference records from Wikidata</label><div class="hint">${(() => { try { return JSON.parse(pendingIds).map((x) => `${x.authority.toUpperCase()} ${x.value}`).join(' · '); } catch { return ''; } })()} — added with the entry when you press Create.</div></div>` : ''}
    ${pending.length ? html`<input type="hidden" name="wd.images" value="${pendingImages}">
      <div class="field pending-images"><label>Images from Wikidata</label>
        <div class="image-list">${pending.map((img) => html`<figure class="image-item"><img referrerpolicy="strict-origin-when-cross-origin" src="${thumbUrl(img.url, 250)}" alt="" loading="lazy">
          <figcaption class="muted small">${[img.credit, img.license].filter(Boolean).join(' · ')}</figcaption></figure>`)}</div>
        <div class="hint">Added with the entry when you press Create.</div></div>` : ''}

    ${(() => {
      // an existing entry's slug (its address) is rarely changed: under "Advanced" at the end (2026-12-28) — a new
      // entry's stays first, made from its name as it is typed; a slug the server refused stays where it is seen
      const slugLater = !isNew && !ctx.errorKeys.has('slug');
      const one = (key) => (key === 'slug' ? (slugLater ? '' : slugField) : fieldInput(key, t.fields[key], f, ctx));
      const sections = sectionsOf(t);
      // the sections' list beside the form on wide screens (staying in view, marked filled / needed by
      // editor/relevance.js, the one in view by editor/formnav.js), a line of links above it on narrow ones
      return html`<div class="form-layout${sections.length > 2 ? ' has-nav' : ''}">${sections.length > 2 ? html`<nav class="form-nav small" aria-label="Sections">${sections.map((sec) => html`<a href="#sec-${sec.id}">${sec.title}</a>`)}${slugLater ? html`<a href="#sec-advanced" class="form-nav-advanced">Advanced</a>` : ''}</nav>` : ''}
        <div class="form-body">${sections.map((sec) => html`<section class="form-section" id="sec-${sec.id}"${inplace ? html` data-sec="${sec.id}" style="order: ${String(((inplace.orders || {})[sec.id] ?? 50) * 2 + 1)}"` : ''}>${inplace
          ? html`<div class="ip-sec-head"><h2 class="form-section-title">${sec.title} <span class="ip-editing">— editing</span></h2><span class="muted small">Esc closes</span><button type="button" class="small ip-done" data-sec="${sec.id}">Done</button></div>`
          : html`<h2 class="form-section-title">${sec.title}</h2>`}
          ${sec.rows.map((r) => html`${r.group ? fieldGroup(r.group, t, f, ctx, one) : r.length > 1 ? html`<div class="field-pair">${r.map(one)}</div>` : one(r[0])}${
            (Array.isArray(r) ? r : []).map((k) => (ctx.afterField || {})[k] || '')}`)}</section>`)}
        ${slugLater ? html`<details class="form-advanced" id="sec-advanced"><summary>Advanced — the slug (the entry's address)</summary>${slugField}</details>` : ''}
        ${isNew && ctx.recentSources && t.type !== 'source' ? citations.newEntrySection(ctx.recentSources, ctx.citeValues || {}) : ''}</div></div>`;
    })()}
    <div class="actions form-submit"><button>${isNew ? 'Create' : collab || inplace ? 'Publish' : 'Save'}</button>
      ${inplace ? '' : html`<a class="button secondary" href="${isNew ? `/${t.folder}` : `/${t.folder}/${slug}`}">${collab ? 'Close' : 'Cancel'}</a>`}
      ${collab || inplace ? html`<a class="button secondary" href="${action}/discard-changes">Discard<span class="wide-only"> unpublished changes</span>…</a>
        <span class="muted small form-pending" aria-live="polite">Changes are shared live with everyone editing this entry; Publish makes them public.</span>` : ''}
      <span class="muted small form-keys">Ctrl S ${isNew ? 'creates' : collab || inplace ? 'publishes' : 'saves'}</span></div>
  </form>`;
}

module.exports = { docToForm, formToDoc, entityForm, sectionsOf, humanize, fieldLabel, HINTS, LANGS, SECTIONS };
