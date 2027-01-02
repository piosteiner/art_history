// ---------------------------------------------------------------------------------------------------------------
// Linked Art export (ontology step 3, owner 2027-01-02): every entry as a Linked Art 1.0 document — JSON-LD after
// CIDOC CRM, the profile museums publish their collections with (Getty, Yale, the Rijksmuseum …). Built from the same
// detail the site shows (routes/entities.js detailOf), so the export can never say more than the site.
//
//   artwork → HumanMadeObject (/object/…) · a group of works (series, edition …) → Set (/set/…)
//   artist, person → Person (/person/…) · an artists' group, institution, polity → Group (/group/…)
//   place → Place · term, movement → Type / Material (/concept/…) · event → Activity (/event/…)
//   literary work, source → LinguisticObject (/text/…)
//
// Identity: an entry's URI is <base>/<endpoint>/<public number>. `equivalent` names the same thing elsewhere — its
// Wikidata item and every authority number with an exact match that has a linked-data URI (GND, ULAN, VIAF, LC, BnF,
// AAT, TGN, Iconclass …); numbers without one are Identifiers. A vocabulary concept that is only broader than ours
// (280: match = broader) becomes the term's `broader`; close, narrower and related matches have no Linked Art
// property and are left out (they are in /v1/ontology's terms, not in the entry). Terms with an exact AAT number are
// referred to by the AAT URI itself (what other collections match on), all others by ours.
//
// What is ours and has no Linked Art form is left out rather than forced: certainty grades, implied provenance
// steps, custody beside the chain, inferences, open cases. The fixed AAT concepts below were each checked against
// Getty's records (2027-01-02) — a number from memory was wrong nine times out of sixty.
// ---------------------------------------------------------------------------------------------------------------
const { apiPool } = require('./db');

const CONTEXT = 'https://linked.art/ns/v1/linked-art.json';
const BASE = (process.env.LINKED_ART_BASE || 'https://api.arthistory.piogino.ch/v1/linked-art').replace(/\/$/, '');
const SITE = (process.env.SITE_BASE || 'https://arthistory.piogino.ch').replace(/\/$/, '');

const aat = (id, label) => ({ id: `http://vocab.getty.edu/aat/${id}`, type: 'Type', _label: label });
const AAT = {
  primary: aat('300404670', 'preferred terms'), alternate: aat('300264273', 'nonpreferred terms'),
  translated: aat('300417194', 'translated titles'), accession: aat('300312355', 'accession numbers'),
  description: aat('300435416', 'descriptive note'), biography: aat('300435422', 'display biography'),
  brief: aat('300418049', 'brief texts'), materialStatement: aat('300435429', 'materials/technique description'),
  dimensionStatement: aat('300435430', 'dimensions description'), typeOfWork: aat('300435443', 'object/work type'),
  height: aat('300055644', 'height'), width: aat('300055647', 'width'), depth: aat('300072633', 'depth (size/dimension)'),
  webPage: aat('300264578', 'Web pages (documents)'), digitalImage: aat('300215302', 'digital images'),
  style: aat('300015646', 'Styles and Periods (hierarchy name)'), provenance: aat('300055863', 'provenance (history of ownership)'),
  museum: aat('300312281', 'museums (institutions)'), artistGroup: aat('300435209', 'artist groups'),
  credit: aat('300435418', 'credit line'), license: aat('300435434', 'copyright/licensing statement'),
  exhibition: aat('300054766', 'exhibitions (events)'), givenName: aat('300404651', 'first names'), familyName: aat('300404652', 'last names'),
};
const CM = { id: 'http://vocab.getty.edu/aat/300379098', type: 'MeasurementUnit', _label: 'centimeters' };
const LANGUAGES = { en: '300388277', de: '300388344', fr: '300388306', it: '300388474', es: '300389311', nl: '300388256',
  ja: '300388486', ko: '300388633', zh: '300388113', la: '300388693', pt: '300389115' };
const LANGUAGE_NAMES = { en: 'English', de: 'German', fr: 'French', it: 'Italian', es: 'Spanish', nl: 'Dutch', ja: 'Japanese',
  ko: 'Korean', zh: 'Chinese', la: 'Latin', pt: 'Portuguese' };
// methods of acquisition AAT has (the rest: the Acquisition without a class)
const METHODS = { purchase: aat('300417642', 'purchase (method of acquisition)'), gift: aat('300417637', 'gift (method of acquisition)'),
  bequest: aat('300417641', 'bequest (method of acquisition)'), commission: aat('300417639', 'commission (method of acquisition)'),
  inheritance: aat('300444188', 'inheritance'), transfer: aat('300417644', 'transfer (method of acquisition)'),
  auction: aat('300417643', 'auction (method of acquisition)') };
// attribution qualifiers (278) — "by" is plain authorship; the others are a part of the production with the qualifier,
// carried out by the artist (attributed to, workshop) or only influenced by them (circle, follower, school, manner, after)
const QUALIFIERS = { attributed_to: ['300404269', 'attributed to (attribution qualifier)', 'carried_out_by'],
  and_workshop: ['300404274', 'workshop of (attribution qualifier)', 'carried_out_by'],
  workshop_of: ['300404274', 'workshop of (attribution qualifier)', 'carried_out_by'],
  circle_of: ['300404283', 'circle of (attribution qualifier)', 'influenced_by'], follower_of: ['300404282', 'follower of (attribution qualifier)', 'influenced_by'],
  school_of: ['300404284', 'school of (attribution qualifier)', 'influenced_by'], manner_of: ['300404288', 'manner of (attribution qualifier)', 'influenced_by'],
  after: ['300404286', 'after (attribution qualifier)', 'influenced_by'] };
// authority numbers with a linked-data URI (the rest are Identifiers)
const LOD = { gnd: (v) => `https://d-nb.info/gnd/${v}`, ulan: (v) => `http://vocab.getty.edu/ulan/${v}`, viaf: (v) => `http://viaf.org/viaf/${v}`,
  lc: (v) => `http://id.loc.gov/authorities/names/${v}`, bnf: (v) => `http://data.bnf.fr/ark:/12148/cb${v}`, idref: (v) => `http://www.idref.fr/${v}/id`,
  rkd: (v) => `https://data.rkd.nl/artists/${v}`, kulturnav: (v) => `http://kulturnav.org/${v}`,
  aat: (v) => `http://vocab.getty.edu/aat/${v}`, tgn: (v) => `http://vocab.getty.edu/tgn/${v}`,
  iconclass: (v) => `http://iconclass.org/${encodeURIComponent(v)}` };

// ---- endpoints -------------------------------------------------------------------------------------------------
const ENDPOINT = { artwork: 'object', artist: 'person', person: 'person', institution: 'group', polity: 'group', place: 'place',
  term: 'concept', movement: 'concept', event: 'event', literature: 'text', source: 'text' };
const CLASS = { object: 'HumanMadeObject', set: 'Set', person: 'Person', group: 'Group', place: 'Place', concept: 'Type', event: 'Activity', text: 'LinguisticObject' };
// the endpoint of an entry: an artists' group is a Group, a group of works a Set, a material a Material
const endpointOf = (type, { groupKind, isGroup } = {}) => (type === 'artist' && groupKind ? 'group' : type === 'artwork' && isGroup ? 'set' : ENDPOINT[type]);
const classOf = (endpoint, { category } = {}) => (endpoint === 'concept' && category === 'material' ? 'Material' : CLASS[endpoint]);

// ---- small builders --------------------------------------------------------------------------------------------
const language = (code) => (LANGUAGES[code] ? [{ id: `http://vocab.getty.edu/aat/${LANGUAGES[code]}`, type: 'Language', _label: LANGUAGE_NAMES[code] }] : undefined);
const name = (content, lang, classified) => clean({ type: 'Name', content, classified_as: classified ? [classified] : undefined, language: language(lang) });
const statement = (content, classified, lang) => clean({ type: 'LinguisticObject', content, classified_as: [classified], language: language(lang) });
// a text's HTML as plain text: footnote marks and the notes/literature sections under it left out (the sources are the
// site's), paragraphs kept apart by a blank line
const plain = (htmlText) => (htmlText ? String(htmlText)
  .replace(/<section class="(?:footnotes|bibliography)[^"]*"[\s\S]*?<\/section>/g, '')
  .replace(/\s*<sup class="fn-ref"[\s\S]*?<\/sup>/g, '')
  .replace(/<\/(?:p|h\d|li|blockquote)>|<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n') || null : null);
// a date of ours (Postgres, "-0004-12-31" before year 1) as an xsd:dateTime
const at = (d, end) => (d ? `${d}T${end ? '23:59:59' : '00:00:00'}Z` : undefined);
function timespan(r) {
  if (!r || (!r.from && !r.to && !r.label)) return undefined;
  return clean({ type: 'TimeSpan', begin_of_the_begin: at(r.from), end_of_the_end: at(r.to, true),
    identified_by: r.label ? [{ type: 'Name', content: r.label }] : undefined });
}
const webPage = (url, label) => ({ type: 'LinguisticObject', _label: label,
  digitally_carried_by: [{ type: 'DigitalObject', classified_as: [AAT.webPage], format: 'text/html', access_point: [{ id: url, type: 'DigitalObject' }] }] });
// drop undefined, null and empty arrays — Linked Art's schemas refuse empty lists
function clean(o) {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || (Array.isArray(o[k]) && !o[k].length)) delete o[k];
  return o;
}

// ---- references to other entries ---------------------------------------------------------------------------------
// R() hands out a reference at once and fills in its URI and class after one query for all of them (resolve()):
// the detail names linked entries by slug; their numbers, an artist's group kind, a term's category and exact AAT
// number are looked up together. An entry that can't be found (deleted meanwhile) is dropped by prune().
function refs() {
  const pending = [];
  const R = (type, slug, label) => {
    if (!type || !slug) return undefined;
    const r = { id: null, type: null, _label: label || undefined };
    pending.push({ r, type, slug });
    return r;
  };
  R.resolve = async () => {
    if (!pending.length) return;
    const keys = [...new Set(pending.map((p) => `${p.type}/${p.slug}`))];
    const { rows } = await apiPool.query(`
      SELECT e.type::text AS type, e.slug, e.public_id, a.group_kind::text AS group_kind, coalesce(artwork_is_group(w.kind_term_id), false) AS is_group,
        g.category::text AS category,
        (SELECT value FROM entry_identifiers i WHERE i.entity_type = e.type AND i.entity_id = e.id AND i.authority = 'aat' AND i.match = 'exact') AS aat
      FROM unnest($1::text[]) k
      JOIN entity_index e ON e.type::text = split_part(k, '/', 1) AND e.slug = substr(k, strpos(k, '/') + 1)
      LEFT JOIN artists a ON e.type = 'artist' AND a.id = e.id
      LEFT JOIN artworks w ON e.type = 'artwork' AND w.id = e.id
      LEFT JOIN glossary g ON e.type = 'term' AND g.id = e.id`, [keys]);
    const by = new Map(rows.map((x) => [`${x.type}/${x.slug}`, x]));
    for (const { r, type, slug } of pending) {
      const x = by.get(`${type}/${slug}`);
      if (!x) continue;
      const endpoint = endpointOf(type, { groupKind: x.group_kind, isGroup: x.is_group });
      r.type = classOf(endpoint, { category: x.category });
      r.id = type === 'term' && x.aat ? `http://vocab.getty.edu/aat/${x.aat}` : `${BASE}/${endpoint}/${x.public_id}`;
      if (!r._label) delete r._label;
    }
  };
  return R;
}
// references whose entry was not found are removed, and lists left empty with them
function prune(o) {
  if (Array.isArray(o)) return o.map(prune).filter((x) => x != null && !(typeof x === 'object' && !Array.isArray(x) && 'id' in x && x.id === null));
  if (o && typeof o === 'object') {
    for (const k of Object.keys(o)) {
      const v = prune(o[k]);
      if (v && typeof v === 'object' && !Array.isArray(v) && 'id' in v && v.id === null) delete o[k];
      else if (Array.isArray(v) && !v.length) delete o[k];
      else o[k] = v;
    }
  }
  return o;
}

// ---- what every entry has ----------------------------------------------------------------------------------------
function identity(d, endpoint, cls, nameField = 'name') {
  const main = d[nameField];
  const mainLang = d[`${nameField}_lang`];
  const titles = endpoint === 'object' || endpoint === 'set' || endpoint === 'text';
  const others = (d.names || []).filter((n) => n && n.text && n.text !== main).map((n) => name(n.text, n.lang,
    titles && n.role === 'translation' ? AAT.translated : AAT.alternate));
  const equivalent = [
    ...(d.wikidata_id ? [{ id: `http://www.wikidata.org/entity/${d.wikidata_id}`, type: cls, _label: main }] : []),
    ...(d.identifiers || []).filter((i) => (i.match || 'exact') === 'exact' && LOD[i.authority])
      .map((i) => ({ id: LOD[i.authority](i.value), type: cls, _label: main })),
  ];
  const numbers = (d.identifiers || []).filter((i) => !LOD[i.authority])
    .map((i) => ({ type: 'Identifier', content: i.value, _label: i.name }));
  return clean({
    '@context': CONTEXT, id: `${BASE}/${endpoint}/${d.public_id}`, type: cls, _label: main,
    identified_by: [name(main, mainLang, AAT.primary), ...others, ...numbers],
    equivalent,
    subject_of: d.path ? [webPage(`${SITE}${d.path}`, `${main} — Art History (arthistory.piogino.ch)`)] : undefined,
  });
}
const describedBy = (d, classified = AAT.description) => {
  const text = plain(d.description_html || d.biography_html);
  return text ? [statement(text, classified)] : [];
};
const related = (d, type) => (d.relationships || []).filter((r) => r.type === type && r.entity);

// depicted people, places, events, works (represents); subjects from the glossary (about)
function shown(d, R) {
  const depicts = (d.relationships || []).filter((r) => r.entity && r.direction === 'outgoing' && /^depicts/.test(r.type));
  return {
    represents: depicts.filter((r) => r.entity.type !== 'term').map((r) => R(r.entity.type, r.entity.slug, r.entity.name)),
    about: depicts.filter((r) => r.entity.type === 'term').map((r) => R('term', r.entity.slug, r.entity.name)),
  };
}

/** What an artwork shows, as the VisualItem its object document points to (null when nothing is recorded). */
function visual(d, R) {
  const { represents, about } = shown(d, R);
  if (d.is_group || !(represents.length || about.length)) return null;
  return { '@context': CONTEXT, id: `${BASE}/visual/${d.public_id}`, type: 'VisualItem', _label: `Visual content of ${d.title}`, represents, about,
    subject_of: d.path ? [webPage(`${SITE}${d.path}`, `${d.title} — Art History (arthistory.piogino.ch)`)] : undefined };
}

// ---- by type -----------------------------------------------------------------------------------------------------
function artwork(d, R) {
  const isSet = !!d.is_group;
  const doc = identity(d, isSet ? 'set' : 'object', isSet ? 'Set' : 'HumanMadeObject', 'title');
  const kind = d.kind_term ? Object.assign(R('term', d.kind_term.slug, d.kind_term.name), { classified_as: [AAT.typeOfWork] }) : undefined;
  doc.classified_as = kind ? [kind] : [];
  if (d.inventory_number && !isSet) {
    doc.identified_by.push(clean({ type: 'Identifier', content: d.inventory_number, classified_as: [AAT.accession],
      assigned_by: d.institution ? [{ type: 'AttributeAssignment', carried_out_by: [R('institution', d.institution.slug, d.institution.name)] }] : undefined }));
  }
  const texts = [...describedBy(d)];
  if (d.medium) texts.push(statement(d.medium, AAT.materialStatement));
  if (d.dimensions && d.dimensions.label) texts.push(statement(d.dimensions.label, AAT.dimensionStatement));
  doc.referred_to_by = texts;

  // who made it: the current attribution — "by" plainly, a qualified one as a part with its qualifier; co-creators
  // as further parts with their role
  const current = (d.attributions || []).filter((a) => a.status === 'current');
  const by = []; const parts = [];
  for (const a of current) {
    const who = a.artist ? R('artist', a.artist.slug, a.artist.name) : undefined;
    const q = QUALIFIERS[a.qualifier];
    if (!q) { if (who) by.push(who); continue; }
    parts.push(clean({ type: 'Production', classified_as: [aat(q[0], q[1])], [q[2]]: who ? [who] : undefined,
      referred_to_by: a.label ? [statement(a.label, AAT.brief)] : undefined }));
  }
  if (!current.length && d.creator) by.push(R('artist', d.creator.slug, d.creator.name));
  for (const c of (d.creators || []).filter((x) => !x.main)) {
    parts.push(clean({ type: 'Production', carried_out_by: [R(c.type || 'artist', c.slug, c.name)],
      referred_to_by: c.role ? [statement(c.role, AAT.brief)] : undefined }));
  }
  const madeAt = related(d, 'created_in').map((r) => R(r.entity.type, r.entity.slug, r.entity.name));
  if (isSet) {
    // a Set is created, not produced, and its Creation has no parts: the makers together, a qualified attribution
    // as its wording
    const makers = [...by, ...parts.flatMap((x) => x.carried_out_by || [])];
    const wording = current.filter((a) => QUALIFIERS[a.qualifier] && a.label).map((a) => statement(a.label, AAT.brief));
    doc.created_by = clean({ type: 'Creation', timespan: timespan(d.created), carried_out_by: makers, took_place_at: madeAt, referred_to_by: wording });
    if (Object.keys(doc.created_by).length === 1) delete doc.created_by;
  } else {
    doc.produced_by = clean({ type: 'Production', timespan: timespan(d.created), carried_out_by: by, took_place_at: madeAt, part: parts });
    if (Object.keys(doc.produced_by).length === 1) delete doc.produced_by;
  }

  if (!isSet) {
    doc.made_of = (d.material_terms || []).map((m) => Object.assign(R('term', m.slug, m.name), {}));
    const dims = d.dimensions || {};
    doc.dimension = [['height_cm', AAT.height], ['width_cm', AAT.width], ['depth_cm', AAT.depth]]
      .filter(([k]) => typeof dims[k] === 'number').map(([k, c]) => ({ type: 'Dimension', value: dims[k], unit: CM, classified_as: [c] }));
    if (d.institution) doc[d.on_loan ? 'current_custodian' : 'current_owner'] = [R('institution', d.institution.slug, d.institution.name)];
  }
  // a part of a group of works is a member of its Set
  doc.member_of = (d.part_of || []).map((w) => R('artwork', w.slug, w.title || w.name));

  // what it shows: its own VisualItem record (/visual/<number>, visual() below) — a Set is "about" them directly
  const { represents, about } = shown(d, R);
  if (isSet) doc.about = [...represents, ...about];
  else if (represents.length || about.length) doc.shows = [{ id: `${BASE}/visual/${d.public_id}`, type: 'VisualItem', _label: `Visual content of ${d.title}` }];

  // pictures (only those the site shows — public, with their licence) and the holder's own page
  doc.representation = (d.images || []).filter((i) => i.url).map((i) => clean({ type: 'VisualItem',
    digitally_shown_by: [{ type: 'DigitalObject', classified_as: [AAT.digitalImage], access_point: [{ id: i.url, type: 'DigitalObject' }] }],
    referred_to_by: [i.credit ? statement(i.credit, AAT.credit) : null, i.license ? statement(i.license, AAT.license) : null].filter(Boolean) }));
  if (d.web_url) doc.subject_of.push(webPage(d.web_url, `${d.title} — the holder's page`));

  // provenance: the recorded changes of title, each an Acquisition from the owner before to the owner after —
  // implied steps (ours), custody and possession beside the chain are left out
  if (!isSet) {
    const self = { id: doc.id, type: 'HumanMadeObject', _label: d.title };
    const steps = (d.provenance || []).filter((p) => !p.implied && p.in_chain && p.kind === 'step' && p.owner);
    let before = null;
    doc.changed_ownership_through = steps.map((p) => {
      const to = R(p.owner.type, p.owner.slug, p.owner.name);
      const acq = clean({ type: 'Acquisition', _label: p.label || undefined, classified_as: METHODS[p.method] ? [METHODS[p.method]] : undefined,
        transferred_title_of: [self], transferred_title_from: before ? [before] : undefined, transferred_title_to: [to],
        timespan: timespan(p.acquired),
        took_place_at: p.place ? [R('place', p.place.slug, p.place.name)] : undefined });
      before = R(p.owner.type, p.owner.slug, p.owner.name);
      return acq;
    });
  }
  return doc;
}

function personOrGroup(d, R) {
  const isGroup = d.type === 'artist' && d.group_kind;
  const doc = identity(d, isGroup ? 'group' : 'person', isGroup ? 'Group' : 'Person');
  doc.referred_to_by = describedBy(d, AAT.biography);
  const placeOf = (type) => related(d, type).map((r) => R(r.entity.type, r.entity.slug, r.entity.name));
  if (isGroup) {
    doc.classified_as = [AAT.artistGroup];
    doc.formed_by = d.birth ? clean({ type: 'Formation', timespan: timespan(d.birth) }) : undefined;
    doc.dissolved_by = d.death ? clean({ type: 'Dissolution', timespan: timespan(d.death) }) : undefined;
  } else {
    const born = clean({ type: 'Birth', timespan: timespan(d.birth), took_place_at: placeOf('born_in') });
    const died = clean({ type: 'Death', timespan: timespan(d.death), took_place_at: placeOf('died_in') });
    if (Object.keys(born).length > 1) doc.born = born;
    if (Object.keys(died).length > 1) doc.died = died;
    if (d.given_name || d.family_name) {
      doc.identified_by[0].part = [d.given_name ? { type: 'Name', content: d.given_name, classified_as: [AAT.givenName] } : null,
        d.family_name ? { type: 'Name', content: d.family_name, classified_as: [AAT.familyName] } : null].filter(Boolean);
    }
  }
  doc.member_of = (d.groups || []).map((g) => R('artist', g.slug, g.name));
  return clean(doc);
}

function institution(d, R) {
  const doc = identity(d, 'group', 'Group');
  doc.classified_as = d.kind === 'museum' ? [AAT.museum] : [];
  doc.referred_to_by = describedBy(d);
  doc.formed_by = d.founded ? clean({ type: 'Formation', timespan: timespan(d.founded) }) : undefined;
  doc.dissolved_by = d.dissolved ? clean({ type: 'Dissolution', timespan: timespan(d.dissolved) }) : undefined;
  doc.residence = d.place ? [R('place', d.place.slug, d.place.name)] : [];
  if (d.website_url) doc.subject_of.push(webPage(d.website_url, `${d.name} — website`));
  return clean(doc);
}

function polity(d) {
  const doc = identity(d, 'group', 'Group');
  doc.referred_to_by = describedBy(d);
  if (d.period && d.period.from) doc.formed_by = clean({ type: 'Formation', timespan: timespan({ from: d.period.from, to: d.period.from }) });
  if (d.period && d.period.to) doc.dissolved_by = clean({ type: 'Dissolution', timespan: timespan({ from: d.period.to, to: d.period.to }) });
  return clean(doc);
}

function place(d, R) {
  const doc = identity(d, 'place', 'Place');
  doc.referred_to_by = [...describedBy(d), ...(d.designation ? [statement(d.designation, AAT.brief, 'en')] : [])];
  const c = d.location && d.location.coordinates;
  if (c) doc.defined_by = `POINT(${c[0]} ${c[1]})`;
  const parent = (d.ancestors || [])[0];
  doc.part_of = parent ? [R('place', parent.slug, parent.name)] : [];
  return clean(doc);
}

function concept(d, R) {
  const doc = identity(d, 'concept', d.type === 'term' && d.category === 'material' ? 'Material' : 'Type');
  if (d.type === 'movement') doc.classified_as = [AAT.style];
  doc.referred_to_by = [...(d.definition ? [statement(d.definition, AAT.brief, 'en')] : []), ...describedBy(d)];
  const broader = d.type === 'term' ? (d.broader || []).map((b) => R('term', b.slug, b.name))
    : (d.ancestors || []).slice(0, 1).map((b) => R('movement', b.slug, b.name));
  // a vocabulary concept broader than ours (280) is a broader concept of it
  for (const i of d.identifiers || []) if (i.match === 'broader' && LOD[i.authority]) broader.push({ id: LOD[i.authority](i.value), type: 'Type' });
  doc.broader = broader;
  return clean(doc);
}

function event(d, R) {
  const doc = identity(d, 'event', 'Activity');
  doc.referred_to_by = describedBy(d);
  doc.timespan = timespan(d.period);
  doc.took_place_at = d.place ? [R('place', d.place.slug, d.place.name)] : [];
  doc.part_of = d.part_of ? [R('event', d.part_of.slug, d.part_of.name)] : [];
  return clean(doc);
}

function text(d, R) {
  const doc = identity(d, 'text', 'LinguisticObject');
  doc.referred_to_by = describedBy(d);
  if (d.type === 'source' && d.citation) doc.referred_to_by.push(statement(plain(d.citation), AAT.brief));
  if (d.kind_term) doc.classified_as = [R('term', d.kind_term.slug, d.kind_term.name)];
  const authors = (d.authors || []).filter((a) => a && a.slug).map((a) => R(a.type || 'person', a.slug, a.name));
  const created = clean({ type: 'Creation', carried_out_by: authors, timespan: timespan(d.written) });
  if (Object.keys(created).length > 1) doc.created_by = created;
  if (d.part_of) doc.part_of = [R('literature', d.part_of.slug, d.part_of.name)];
  if (d.type === 'source' && d.url) doc.subject_of.push(webPage(d.url, d.name));
  return clean(doc);
}

const BUILD = { artwork, artist: personOrGroup, person: personOrGroup, institution, polity, place, term: concept, movement: concept,
  event, literature: text, source: text };

/** The Linked Art document of an entry's detail (as the API's detail gives it). */
async function documentOf(d, { visual: asVisual = false } = {}) {
  const R = refs();
  const doc = asVisual ? (d.type === 'artwork' ? visual(d, R) : null) : BUILD[d.type](d, R);
  if (!doc) return null;
  await R.resolve();
  return prune(clean(doc));
}

module.exports = { documentOf, endpointOf, ENDPOINT, CLASS, BASE, CONTEXT, AAT };
