// Compare an entry with Wikidata and take over reviewed values (never automatically, own values first).
//
//   search(q)                      "Find on Wikidata": candidates { id, label, description }
//   compare(db, t, qid, ours, ids) the review: field rows, image, relationship suggestions, remembered decisions
//   apply(db, t, entity, plan, choices, user)  what was ticked: fields → working copy / draft, new entries,
//                                  relationships, and the decisions remembered in wikidata_reviews (migration 012)
//
// Priority rules (owner's decision): a field that already has a value keeps it unless the editor deliberately picks
// Wikidata's; empty fields are pre-ticked; a declined value is remembered and folded away until Wikidata changes it.
// Wikidata API: https://www.wikidata.org/w/api.php (wbgetentities, wbsearchentities); images: Wikimedia Commons API.
// Base URLs are configurable (WIKIDATA_BASE, COMMONS_BASE) so the end-to-end tests can serve fixtures.
const citations = require('./citations');
const identifiers = require('./identifiers');
const { BY_TYPE, TYPES, SLUG, toRow } = require('../content');
const nameUtil = require('../names');
const autocreate = require('./autocreate');
const { pickedTarget } = require('./targets');
const provenance = require('./provenance');
const { fromStatement, periodOf } = require('../wikidata-time');
const { parseFuzzyDate } = require('../fuzzy-date');
const { fold } = require('../fold');

const { memo } = require('./remember');

const WIKIDATA = process.env.WIKIDATA_BASE || 'https://www.wikidata.org';
const COMMONS = process.env.COMMONS_BASE || 'https://commons.wikimedia.org';
const LANGS = ['en', 'nl', 'fr', 'de', 'it', 'es', 'ja', 'zh', 'ko', 'ru'];  // alternative names are offered from these
const Q = /^Q[1-9][0-9]*$/;

// --- HTTP, remembered for 15 minutes (src/admin/remember.js) -----------------------------------------------------
const remember = memo();
function getJson(url) {
  return remember(url, () => http.getJson(url, { timeout: 20000 }));
}

// light: only English labels/descriptions (cheap for many ids). Otherwise with all statements — big entities
// (a city, a country) carry thousands, so those are fetched one by one, a few in parallel, and only when needed.
async function getEntities(ids, { light = false } = {}) {
  const out = {};
  const list = [...new Set(ids)].filter((id) => Q.test(id));
  const params = (batch) => new URLSearchParams({ action: 'wbgetentities', ids: batch.join('|'), format: 'json',
    ...(light ? { props: 'labels|descriptions', languages: 'en' } : { props: 'labels|aliases|descriptions|claims' }) });
  if (light) {
    for (let i = 0; i < list.length; i += 50) Object.assign(out, (await getJson(`${WIKIDATA}/w/api.php?${params(list.slice(i, i + 50))}`)).entities || {});
    return out;
  }
  const queue = [...list];
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const id = queue.shift();
      Object.assign(out, (await getJson(`${WIKIDATA}/w/api.php?${params([id])}`)).entities || {});
    }
  }));
  return out;
}

// Statements of many items in one request (wbgetentities takes 50 ids) — for people and institutions, whose items
// are small; getEntities() fetches one by one because a city's or a country's item is huge.
async function getEntitiesBatch(ids) {
  const out = {};
  const list = [...new Set(ids)].filter((id) => Q.test(id));
  for (let i = 0; i < list.length; i += 50) {
    const params = new URLSearchParams({ action: 'wbgetentities', ids: list.slice(i, i + 50).join('|'), format: 'json', props: 'claims' });
    Object.assign(out, (await getJson(`${WIKIDATA}/w/api.php?${params}`)).entities || {});
  }
  return out;
}

async function search(q) {
  const url = `${WIKIDATA}/w/api.php?${new URLSearchParams({ action: 'wbsearchentities', search: q, language: 'en', uselang: 'en',
    type: 'item', limit: '8', format: 'json' })}`;
  return ((await getJson(url)).search || []).map((r) => ({ id: r.id, label: r.label, description: r.description || '' }));
}

const MAX_IMAGES = 12;  // P18 statements offered per item (each costs one Commons request)
const { metaText: stripTags } = require('./images');
const http = require('./http');
const { commonsCredit } = require('./commons-credit');
async function commonsImage(file) {
  const url = `${COMMONS}/w/api.php?${new URLSearchParams({ action: 'query', titles: `File:${file}`, prop: 'imageinfo',
    iiprop: 'extmetadata|url', iiurlwidth: '1280', format: 'json' })}`;
  const page = Object.values(((await getJson(url)).query || {}).pages || {})[0];
  const info = page && page.imageinfo && page.imageinfo[0];
  if (!info) return null;
  const meta = info.extmetadata || {};
  const clean = (u) => (u ? u.split('?')[0] : u);  // Commons appends tracking parameters (utm_…) — not for our data
  return {
    file,
    url: clean(info.thumburl || info.url),
    source_url: info.descriptionurl,
    license: stripTags(meta.LicenseShortName && meta.LicenseShortName.value) || null,
    credit: stripTags(meta.Artist && meta.Artist.value) || await commonsCredit(info.descriptionurl),  // no machine-readable author
  };
}

// A Commons licence that only says the file is free because the work is ("Public domain", PD-…, CC0 on a reproduction,
// "No restrictions") — nothing a photographer could grant for a protected painting. A CC BY photo of a sculpture is
// the photographer's own licence and passes.
const pdLike = (license) => /public domain|^pd\b|^pd-|cc0|no (known )?(copyright )?restrictions|copyrighted free use/i.test(String(license || ''));
// Is the work itself in the public domain? Swiss and EU rule: every creator dead for more than 70 years; a work
// without a known creator 70 years after it was made (anonymous works, 100 years to be safe). Unknown → not free.
function workRights({ deaths = [], unknownDeaths = 0, created = null, year = new Date().getFullYear() }) {
  const free = year - 71;
  if (deaths.length && !unknownDeaths) {
    const last = Math.max(...deaths);
    return last <= free ? { pd: true } : { pd: false, reason: `the artist died ${last} — the work is protected until ${last + 71}` };
  }
  if (!deaths.length && !unknownDeaths) return created && created <= year - 100 ? { pd: true } : { pd: false, reason: created ? `made ${created}, creator unknown — rights unclear` : 'no creator, no date — rights unclear' };
  return { pd: false, reason: 'the artist\'s date of death is not known — rights unclear' };
}
async function artworkRights(db, artworkId) {
  const { rows: [r] } = await db.query(`
    SELECT array_remove(array_agg(extract(year FROM upper(x.death))::int), NULL) AS deaths,
           count(x.aid) FILTER (WHERE x.death IS NULL) AS unknown_deaths, min(extract(year FROM upper(a.created)))::int AS created
    FROM artworks a LEFT JOIN LATERAL (
      SELECT ar.id AS aid, ar.death FROM artists ar WHERE ar.id = a.creator_id
      UNION SELECT ar.id, ar.death FROM jsonb_array_elements(artwork_creators(a.id)) c JOIN artists ar ON ar.slug = c->>'slug') x ON true
    WHERE a.id = $1`, [artworkId]);
  return workRights({ deaths: r.deaths || [], unknownDeaths: Number(r.unknown_deaths), created: r.created });
}

// --- reading an entity ------------------------------------------------------------------------------------------
const labelOf = (e) => (e && e.labels && ((e.labels.en || e.labels.mul || Object.values(e.labels)[0] || {}).value)) || null;
// Statements of a property, best rank first (preferred → normal; deprecated never). The lower ranks stay: the review
// shows them as "outranked" (Jan van Eyck born in Maaseik, preferred, beside Liège — relsFor()).
function statements(e, prop) {
  const all = ((e && e.claims && e.claims[prop]) || []).filter((s) => s.rank !== 'deprecated' && s.mainsnak && s.mainsnak.datavalue);
  return [...all.filter((s) => s.rank === 'preferred'), ...all.filter((s) => s.rank !== 'preferred')];
}
// The creator (P170) as Wikidata itself reads it ("truthy"): the best rank only, and a preferred "unknown value" is the
// answer — no creator rather than a lower-ranked guess. Statements whose "sourcing circumstances" (P1480) make them an
// attribution (attribution, possibly, presumably, probably, hypothetically) are no creators either. (2026-11-13: the
// Città ideale had "unknown" preferred and Piero and Laurana as normal-rank attributions — they had become creator and
// co-creator.)
const ATTRIBUTED = new Set(['Q230768', 'Q30230067', 'Q18122778', 'Q56644435', 'Q18603603']);
const attributed = (s) => ((s.qualifiers && s.qualifiers.P1480) || []).some((q) => q.datavalue && ATTRIBUTED.has(q.datavalue.value.id));
function truthy(e, prop) {
  const all = ((e && e.claims && e.claims[prop]) || []).filter((s) => s.rank !== 'deprecated' && s.mainsnak);
  const best = all.some((s) => s.rank === 'preferred') ? all.filter((s) => s.rank === 'preferred') : all;
  return best.filter((s) => s.mainsnak.datavalue);
}
// "anonymous" (Q4233718) as a creator item says the same as "unknown value" — no creator, never an artist entry
// (2026-12-09: five Geneva antiquities had made an artist "anonymous").
const ANONYMOUS = new Set(['Q4233718']);
// When the best-ranked creator statements are all attributions (278, 2026-12-29): the first one as the creator with
// its wording in the attribution field — "attributed to" (Q230768), "probably" (Q56644435), "presumably" (Q18122778),
// "possibly" (Q30230067), "hypothetically" (Q18603603); the database reads the qualifier and certainty from it.
const ATTRIBUTION_WORDS = { Q230768: 'attributed to', Q56644435: 'probably', Q18122778: 'presumably', Q30230067: 'possibly', Q18603603: 'hypothetically' };
function attributedCreator(e) {
  const best = truthy(e, 'P170');
  if (!best.length || best.some((s) => !attributed(s))) return null;
  const s = best.find((x) => x.mainsnak.datavalue.value.id && !ANONYMOUS.has(x.mainsnak.datavalue.value.id));
  if (!s) return null;
  const q = (s.qualifiers.P1480 || []).map((x) => x.datavalue && x.datavalue.value.id).find((id) => ATTRIBUTION_WORDS[id]);
  return { qid: s.mainsnak.datavalue.value.id, label: ATTRIBUTION_WORDS[q] };
}
const creatorIds = (e) => [...new Set(truthy(e, 'P170').filter((s) => !attributed(s)).map((s) => s.mainsnak.datavalue.value.id).filter((id) => id && !ANONYMOUS.has(id)))];
const itemIds = (e, prop) => [...new Set(statements(e, prop).map((s) => s.mainsnak.datavalue.value.id).filter(Boolean))];
const firstString = (e, prop) => { const s = statements(e, prop)[0]; return s ? String(s.mainsnak.datavalue.value) : null; };
// monolingual text (street address P6375, title P1476): { text, language } → the text
const firstText = (e, prop) => { const s = statements(e, prop)[0]; const v = s && s.mainsnak.datavalue.value; return v ? (typeof v === 'object' ? v.text : String(v)) || null : null; };
const firstTime = (e, ...props) => { for (const p of props) { const s = statements(e, p)[0]; const v = s && fromStatement(s); if (v) return v; } return null; };
function coords(e) {
  const s = statements(e, 'P625')[0];
  if (!s) return null;
  const { latitude, longitude, globe } = s.mainsnak.datavalue.value;
  if (globe && !globe.endsWith('/Q2')) return null;  // on the Moon, Mars … — not a place on our map
  return [Math.round(longitude * 1e5) / 1e5, Math.round(latitude * 1e5) / 1e5];
}
// Alternative names: English aliases and the native name first (pre-ticked for an empty list), then other languages.
// Other names, as form lines "text | lang | role, kind | period" (src/names.js):
//   primary  English aliases (alternative) · native name P1559 and title P1476 (original, with their language) ·
//            Revised Hepburn P2125 (ja-Latn, romanization) · names of a kind (153), with the time from their
//            qualifiers (start P580 / end P582): birth name P1477 (former when the family name changed), pseudonym
//            P742, nickname P1449, art name
//            (gō) P1787
//   other    labels in further languages (translation; "original" in the language of the title / native name)
function altNames(e, main) {
  const seen = new Set([String(main || '').toLowerCase()]);
  const line = (text, lang, role) => [text, lang || (role !== 'alternative' ? '' : null), role !== 'alternative' ? role : null]
    .filter((p) => p !== null).join(' | ');
  const take = (list, text, lang, role) => {
    if (!text || seen.has(text.toLowerCase())) return;
    seen.add(text.toLowerCase());
    list.push(line(text, lang, role));
  };
  const primary = [];
  for (const [prop, kind] of NAME_KINDS) {
    for (const st of statements(e, prop)) {
      const v = st.mainsnak.datavalue.value;
      const text = typeof v === 'object' ? v.text : String(v);
      const lang = typeof v === 'object' ? nameUtil.normLang(v.language) : null;
      if (!text || seen.has(text.toLowerCase()) || !nameOfKindUseful(kind, text, lang, main)) continue;
      seen.add(text.toLowerCase());
      const when = periodOf(st);
      primary.push(nameUtil.namesToLines([{ text, lang, role: birthRole(kind, text, main), kind,
        period_label: when ? when.label || when.value : null }]));
    }
  }
  const originals = [...statements(e, 'P1476'), ...statements(e, 'P1559')].map((s) => s.mainsnak.datavalue.value);
  for (const o of originals) take(primary, o.text, nameUtil.normLang(o.language), 'original');
  for (const s of statements(e, 'P2125')) take(primary, String(s.mainsnak.datavalue.value), 'ja-Latn', 'romanization');
  for (const a of (e.aliases && e.aliases.en) || []) take(primary, a.value, null, 'alternative');
  const originalLangs = new Set(originals.map((o) => nameUtil.normLang(o.language)));
  const other = [];
  for (const lang of LANGS) {
    const l = e.labels && e.labels[lang];
    if (l) take(other, l.value, lang, originalLangs.has(lang) ? 'original' : 'translation');
  }
  return { primary, other };
}

// Names of a kind (153): Wikidata property → our kind and role; NAME_PROPS: kind → property (the citations of taken names)
const NAME_KINDS = [['P1477', 'birth'], ['P742', 'pseudonym'], ['P1449', 'nickname'], ['P1787', 'art_name']];
const NAME_PROPS = Object.fromEntries(NAME_KINDS.map(([prop, kind]) => [kind, prop]));
// Wikidata's names of a kind are uneven (seen 2026-10-29 on 544 artists and people): "pseudonyms" that are index forms
// of the name itself ("Breton, André", "Calder, Sandy"), a single given name as the birth name ("Anthonio"), parts of
// the name ("Laszlo"), the name in another script as a pseudonym ("Кристо"), nicknames translated into many languages.
const LATIN = /[A-Za-zÀ-ɏ]/;
const words = (x) => fold(String(x || '')).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function nameOfKindUseful(kind, text, lang, main) {
  if (/,/.test(text)) return false;                                         // "Surname, Given names": an index form
  if (kind === 'birth') return words(text).length > 1;                      // a whole name, not "Anthonio"
  if (kind === 'nickname' && lang && !LANGS.includes(lang.split('-')[0])) return false;  // the languages we offer
  if (kind === 'pseudonym' || kind === 'art_name') {
    if (LATIN.test(main || '') && !LATIN.test(text) && kind === 'pseudonym') return false;  // the name in another script
    const own = new Set(words(main));
    if (words(text).length === 1 && own.has(words(text)[0])) return false;  // a part of the name itself ("Laszlo")
  }
  return true;
}
// A birth name is "former" when the family name changed (Paula Becker → Modersohn-Becker); the full name someone was
// baptised with ("Oscar-Claude Monet") is an alternative — and in another script we can't tell, so alternative too.
function birthRole(kind, text, main) {
  if (kind !== 'birth') return 'alternative';
  if (!LATIN.test(text) || !LATIN.test(main || '')) return 'alternative';
  const last = (x) => words(x).pop();
  return words(main).includes(last(text)) ? 'alternative' : 'former';
}

// Quantities (height P2048, width P2049, depth P2610 / P5524) → centimetres
const UNIT_CM = { Q174728: 1, Q174789: 0.1, Q11573: 100, Q218593: 2.54, Q3710: 30.48 };  // cm, mm, m, inch, foot
function lengthCm(e, ...props) {
  for (const p of props) {
    const s = statements(e, p)[0];
    const v = s && s.mainsnak.datavalue.value;
    const factor = v && UNIT_CM[String(v.unit || '').replace(/^.*\//, '')];
    if (factor) return Math.round(Number(v.amount) * factor * 100) / 100;
  }
  return null;
}

// P31 "instance of" heuristics
const HUMAN = 'Q5';
// Groups of artists (276), by Wikidata class: artistic duo, male duo, sibling duo; artist collective, art group, group;
// group of siblings, father and son; workshop. Any other non-human item with two or more members (P527) — not a
// family, dynasty or business (GROUP_CLASSES: those are people's groups) — is a collective.
const ARTIST_GROUP_CLASSES = { Q85942930: 'duo', Q109288825: 'duo', Q14073567: 'duo', Q1400264: 'collective',
  Q4502119: 'collective', Q16887380: 'collective', Q16979650: 'family', Q106925878: 'family', Q656720: 'workshop' };
function groupKindOf(e) {
  const classes = itemIds(e, 'P31');
  if (classes.includes(HUMAN)) return null;
  for (const c of classes) if (ARTIST_GROUP_CLASSES[c]) return ARTIST_GROUP_CLASSES[c];
  return itemIds(e, 'P527').length >= 2 && !classes.some((c) => GROUP_CLASSES.includes(c)) && !isInstitutionLike(e) ? 'collective' : null;
}
function placeKind(e) {
  const ids = itemIds(e, 'P31');
  if (ids.some((id) => ['Q6256', 'Q3624078', 'Q7275'].includes(id))) return 'country';
  // (+ classes some big cities have instead of "city": human settlement, metropolis, municipality of Austria / Spain /
  // Switzerland / Germany, city of Switzerland, city / census-designated place in the US — Vienna, Madrid, Lucerne went up to the country)
  if (ids.some((id) => ['Q515', 'Q1549591', 'Q484170', 'Q3957', 'Q532', 'Q5119', 'Q2039348', 'Q15284', 'Q747074', 'Q1637706',
    'Q486972', 'Q200250', 'Q667509', 'Q2074737', 'Q70208', 'Q54935504', 'Q262166', 'Q1093829', 'Q498162'].includes(id))) return 'settlement';
  // finer kinds (157): continent; a part of a city; a street or square; a mountain, lake, river, island; an excavation
  if (ids.includes('Q5107')) return 'continent';
  if (ids.some((id) => ['Q123705', 'Q4286337', 'Q702842', 'Q2983893'].includes(id))) return 'district';
  if (ids.some((id) => ['Q79007', 'Q174782', 'Q34442', 'Q83620'].includes(id))) return 'street';
  if (ids.includes('Q839954')) return 'archaeological';
  if (ids.some((id) => ['Q8502', 'Q23397', 'Q4022', 'Q23442', 'Q54050', 'Q39594', 'Q46831', 'Q34763', 'Q35145263'].includes(id))) return 'natural';
  // administrative units: provinces, départements, cantons, Länder, prefectures, counties, regions, arrondissements …
  if (ids.some((id) => ['Q82794', 'Q36784', 'Q6465', 'Q107390', 'Q10864048', 'Q34876', 'Q13220204', 'Q1620908', 'Q15089',
    'Q194203', 'Q23058', 'Q1221156', 'Q50337', 'Q162620', 'Q10742', 'Q16110', 'Q15063611', 'Q28575', 'Q35657', 'Q211690',
    'Q180673', 'Q56061'].includes(id))) return 'region';
  if (ids.some((id) => ['Q41176', 'Q33506', 'Q16970', 'Q3947', 'Q16560', 'Q23413'].includes(id))) return 'building';
  return 'site';
}
// An institution's kind from P31 "instance of" (150 classes seen among ours, 2026-10-28), in our words. Ordered:
// the first kind any of its classes has wins — a chapel or a town hall that is also a museum stays what it is, an
// academy with a picture gallery is an academy, a palazzo with a museum a museum, a gallery that also auctions a
// gallery. Classes not listed ("organization", "memory institution", "building" …) offer nothing.
const INSTITUTION_KINDS = [
  ['department', ['Q11681271']],
  ['chapel', ['Q108325']],
  ['cathedral', ['Q56242215', 'Q2977']],
  ['basilica', ['Q120560', 'Q163687']],
  ['abbey', ['Q160742']],
  ['monastery', ['Q44613', 'Q132296770']],
  ['church', ['Q16970', 'Q317557', 'Q55876909', 'Q1088552', 'Q96371632', 'Q1649443', 'Q334383']],
  ['temple', ['Q5393308', 'Q10901138', 'Q11452272', 'Q1207757', 'Q44539']],
  ['town hall', ['Q25550691', 'Q543654']],
  ['art academy', ['Q383092', 'Q2822241', 'Q1792623', 'Q130327897']],
  ['university', ['Q3918', 'Q875538', 'Q38723', 'Q1371037', 'Q845392', 'Q1083980', 'Q123602198', 'Q1143413', 'Q265662', 'Q3354859',
    'Q62078547', 'Q3551775', 'Q1767829']],
  ['museum', ['Q207694', 'Q33506', 'Q17431399', 'Q97662266', 'Q124830411', 'Q3196771', 'Q16735822', 'Q92755865', 'Q3867560',
    'Q121076356', 'Q124830213', 'Q614316', 'Q115154402', 'Q3329412', 'Q2087181', 'Q740437', 'Q28737012', 'Q112132522',
    'Q112132573', 'Q62098611', 'Q12104174', 'Q3844310', 'Q4409567', 'Q24699794', 'Q1759852']],
  ['museum network', ['Q88667167']],
  ['gallery', ['Q1007870', 'Q56856618']],
  ['auction house', ['Q9209474', 'Q124535592']],
  ['academy', ['Q162633', 'Q1966910']],
  ['school', ['Q847027', 'Q10496911', 'Q3914']],
  ['foundation', ['Q157031', 'Q18330146', 'Q708676']],
  ['collection', ['Q7328910', 'Q2668072', 'Q2982955', 'Q27699276']],
  ['palace', ['Q16560', 'Q53536964', 'Q2651004', 'Q15848826', 'Q751876']],
  ['library', ['Q7075', 'Q22806']],
  ['archive', ['Q166118']],
  ['guild', ['Q1110992']],
  ['confraternity', ['Q992253']],
  ['art society', ['Q4502119', 'Q1400264', 'Q5183590']],
  ['publisher', ['Q2085381', 'Q1792356', 'Q1486290', 'Q96888669']],
  ['foundry', ['Q13883136']],
  ['studio', ['Q746628']],
  ['arts centre', ['Q2190251']],
  ['research institute', ['Q31855']],
  ['embassy', ['Q3917681']],
  ['hospital', ['Q16917', 'Q180370']],
  ['ministry', ['Q2269756', 'Q1523279', 'Q192350']],
  ['government agency', ['Q327333', 'Q20857065', 'Q1188075']],
  ['military alliance', ['Q1127126', 'Q100906234']],
  ['association', ['Q15911314', 'Q48204', 'Q1156831']],
  ['company', ['Q4830453', 'Q11396960', 'Q783794']],
];
function institutionKind(e) {
  const ids = new Set(itemIds(e, 'P31'));
  const hit = INSTITUTION_KINDS.find(([, qids]) => qids.some((q) => ids.has(q)));
  return hit ? hit[0] : null;
}
const isInstitutionLike = (e) => itemIds(e, 'P31').some((id) => ['Q33506', 'Q207694', 'Q3918', 'Q2385804', 'Q1664720', 'Q43229', 'Q16970',
  'Q1030034', 'Q7075', 'Q4830453', 'Q163740', 'Q1497649', 'Q18810687', 'Q2668072'].includes(id));
// An event (migration 047): a point in time (P585), or an instance of a common kind of event — occurrence, event,
// disaster, fire, earthquake, war, battle, trial, legal case, exhibition, auction, festival, ceremony.
const EVENT_CLASSES = ['Q1190554', 'Q1656682', 'Q3839081', 'Q168983', 'Q7944', 'Q198', 'Q178561', 'Q8016240', 'Q2334719',
  'Q464980', 'Q2761147', 'Q132241', 'Q2627975', 'Q645883', 'Q1150070', 'Q107637', 'Q3241045'];
const isEventLike = (e) => statements(e, 'P585').length > 0 || itemIds(e, 'P31').some((id) => EVENT_CLASSES.includes(id));
const isMovementLike = (e) => itemIds(e, 'P31').some((id) => ['Q968159', 'Q1792644', 'Q4692', 'Q2198855', 'Q17537576'].includes(id));

// The settlement among "located in" (P131) items, walking upwards: Kreis 1 → Zürich. Several values at one level
// (Kunsthaus: Kreis 1 and Zürich) → the settlement among them; none → their P131 in turn (up to 4 levels).
// A country counts when no settlement comes first; nothing found → the first item as it was.
async function settlementOf(qids) {
  let level = qids;
  for (let depth = 0; depth < 4 && level.length; depth += 1) {
    const items = await getEntities(level);
    const hit = level.find((q) => items[q] && placeKind(items[q]) === 'settlement')
      || level.find((q) => items[q] && placeKind(items[q]) === 'country');
    if (hit) return hit;
    level = [...new Set(level.flatMap((q) => itemIds(items[q], 'P131')))];
  }
  return qids[0];
}

// --- what we take from Wikidata, per type ------------------------------------------------------------------------
// Fields: key → { kind: 'text'|'list'|'date'|'point'|'ref', value, label?, ref?: {type, qid} }
function fieldsFor(t, e) {
  const name = labelOf(e);
  const f = {};
  const nameKey = t.name;
  // An artwork's title in its original language (P1476, with its language) is preferred over the English label;
  // the label is then offered as a translation among the other names.
  // Only in Latin script (English, French, German …): a Japanese title stays among the other names as "original",
  // the English label is the title (the owner's convention).
  const original = (t.type === 'artwork' || t.type === 'literature') && statements(e, 'P1476').map((s) => s.mainsnak.datavalue.value)
    .find((v) => v && v.text && /[A-Za-zÀ-ɏ]/.test(v.text));
  const main = original ? original.text : name;
  if (main) f[nameKey] = { kind: 'text', value: main };
  if (original && nameUtil.langOk(nameUtil.normLang(original.language))) f[`${nameKey}_lang`] = { kind: 'text', value: nameUtil.normLang(original.language) };
  // the English label as the title of a work whose title is in another script (a Japanese print): a translation, in
  // common use (Wikidata) — official only once an institution's use is cited (052)
  const foreignTitle = t.type === 'artwork' && !original && statements(e, 'P1476').some((s) => s.mainsnak.datavalue && s.mainsnak.datavalue.value.text);
  if (foreignTitle && 'title_status' in t.fields) f.title_status = { kind: 'text', value: 'common' };
  if (t.fields.names === 'names') f.names = { kind: 'list', ...altNames(e, main) };
  const date = (key, ...props) => { const v = firstTime(e, ...props); if (v && key in t.fields) f[key] = { kind: 'date', value: v.value, label: v.label }; };
  const ref = (key, type, prop) => { const id = itemIds(e, prop)[0]; if (id && key in t.fields) f[key] = { kind: 'ref', ref: { type, qid: id } }; };
  const text = (key, value) => { if (value && key in t.fields) f[key] = { kind: 'text', value }; };
  if (t.type === 'artist') {
    date('birth', 'P569'); date('death', 'P570');
    // a group of artists (276): Fischli/Weiss is an "artistic duo" with members (P527) — no dates of life
    const group = groupKindOf(e);
    if (group) text('group_kind', group);
    // no dates of life: when active (147) — floruit (P1317), else the work period (P2031/P2032); a group's
    // inception (P571) and end (P576) too
    if (!statements(e, 'P569').length && !statements(e, 'P570').length) {
      const fl = firstTime(e, 'P1317');
      const start = fl || firstTime(e, 'P2031') || (group && firstTime(e, 'P571'));
      const end = fl || firstTime(e, 'P2032') || (group && firstTime(e, 'P576'));
      if (start) f.active = { kind: 'date', start: start.value, value: `${start.value.split('/')[0]}/${end ? end.value.split('/').pop() : ''}`, label: fl ? fl.label || null : null };
    }
  }
  if (t.type === 'person') {
    if (itemIds(e, 'P31').includes(HUMAN)) {
      date('birth', 'P569'); date('death', 'P570');
      text('kind', 'person');
    } else {  // a family, an order, a guild: when it was active
      const start = firstTime(e, 'P571', 'P2031'); const end = firstTime(e, 'P576', 'P2032');
      if (start) f.active = { kind: 'date', start: start.value, value: `${start.value.split('/')[0]}/${end ? end.value.split('/').pop() : ''}`, label: null };
    }
    // occupations (P106): the items' names, offered one by one like materials
    const occ = itemIds(e, 'P106');
    if (occ.length) f.occupations = { kind: 'materials', qids: occ };
  }
  if (t.type === 'place') {
    const c = coords(e); if (c) f.location = { kind: 'point', value: c };
    f.kind = { kind: 'text', value: placeKind(e) };
    // a building or site lies in a settlement, not in a city district: P131 is resolved upwards (settlementOf)
    if (!['settlement', 'region', 'country', 'continent'].includes(placeKind(e)) && itemIds(e, 'P131').length) {
      f.parent = { kind: 'ref', ref: { type: 'place', qid: itemIds(e, 'P131')[0] }, p131: itemIds(e, 'P131') };
    } else ref('parent', 'place', 'P131');
    f.country_code = { kind: 'country', qid: itemIds(e, 'P17')[0] || null };
  }
  if (t.type === 'polity') {
    // existed: inception/dissolution (P571/P576) or start/end time (P580/P582); ISO code (P297) only for modern states
    const start = firstTime(e, 'P571', 'P580'); const end = firstTime(e, 'P576', 'P582');
    if (start) f.period = { kind: 'date', start: start.value, value: `${start.value.split('/')[0]}/${end ? end.value.split('/').pop() : ''}`, label: null };  // no end = still exists
    text('country_codes', firstString(e, 'P297'));
  }
  if (t.type === 'term') text('definition', e.descriptions && e.descriptions.en && e.descriptions.en.value);
  if (t.type === 'institution') {
    text('kind', institutionKind(e));
    date('founded', 'P571');
    date('dissolved', 'P576');  // closed / dissolved (106)
    // Its place is the city: the settlement P131 leads to — P131 is often a city district (Kunsthaus Zürich: "Kreis 1"
    // and Zürich). The exact spot is the institution's own: coordinates (P625) and street address (P6375), migration 034.
    // A firm or society often has only its headquarters (P159: Christie's → London, the Dorotheum → Vienna).
    const p131 = itemIds(e, 'P131').length ? itemIds(e, 'P131') : itemIds(e, 'P159');
    if (p131.length) f.place = { kind: 'ref', ref: { type: 'place', qid: p131[0] }, p131 };
    const c = coords(e);
    if (c) f.location = { kind: 'point', value: c };
    const address = firstText(e, 'P6375');
    if (address) f.address = { kind: 'text', value: address };
    text('website_url', firstString(e, 'P856'));
    text('collection_url', firstString(e, 'P8768'));   // its online collection (238)
  }
  if (t.type === 'movement') {
    const start = firstTime(e, 'P580', 'P571'); const end = firstTime(e, 'P582', 'P576');
    if (start) f.period = { kind: 'date', start: start.value, value: end ? `${start.value.split('/')[0]}/${end.value.split('/').pop()}` : start.value, label: null };
    ref('parent', 'movement', 'P361');
  }
  if (t.type === 'event') {
    // when: a point in time (P585), else start/end (P580/P582); where: location (P276), else "located in" (P131) —
    // resolved upwards to the settlement like an institution's place; the spot itself (P625); part of (P361)
    const at = firstTime(e, 'P585');
    const start = at || firstTime(e, 'P580', 'P571'); const end = at ? null : firstTime(e, 'P582', 'P576');
    if (start) f.period = { kind: 'date', start: start.value, value: end ? `${start.value.split('/')[0]}/${end.value.split('/').pop()}` : start.value, label: null };
    const where = itemIds(e, 'P276').length ? itemIds(e, 'P276') : itemIds(e, 'P131');
    if (where.length) f.place = { kind: 'ref', ref: { type: 'place', qid: where[0] }, p131: where };
    const c = coords(e);
    if (c) f.location = { kind: 'point', value: c };
    ref('parent', 'event', 'P361');
  }
  // a literary work (192): when it was written — inception only; a publication date (P577) is not the writing
  if (t.type === 'literature') date('written', 'P571');
  if (t.type === 'artwork') {
    date('created', 'P571');
    { const id = creatorIds(e)[0]; if (id && 'creator' in t.fields) f.creator = { kind: 'ref', ref: { type: 'artist', qid: id } };
      const att = id ? null : attributedCreator(e);
      if (att && 'creator' in t.fields) { f.creator = { kind: 'ref', ref: { type: 'artist', qid: att.qid } }; text('attribution_label', att.label); } }
    // the collection now: one without an end (P582) — Wikidata keeps former collections under P195 too (2026-12-09)
    { const now = statements(e, 'P195').find((st) => !((st.qualifiers || {}).P582 || []).length && st.mainsnak.datavalue.value.id);
      const id = now ? now.mainsnak.datavalue.value.id : itemIds(e, 'P195')[0];
      if (id && 'institution' in t.fields) f.institution = { kind: 'ref', ref: { type: 'institution', qid: id } }; }
    text('web_url', firstString(e, 'P973'));  // "described at URL" — usually the museum's page of the work (038)
    // An inventory number belongs to a collection (qualifier P195): prefer the one of the collection suggested above.
    const collection = (f.institution && f.institution.ref.qid) || itemIds(e, 'P195')[0];
    const invs = statements(e, 'P217');
    const inv = invs.find((s) => ((s.qualifiers || {}).P195 || []).some((q) => q.datavalue && q.datavalue.value.id === collection)) || invs[0];
    if (inv && 'inventory_number' in t.fields) {
      const q = ((inv.qualifiers || {}).P195 || [])[0];
      f.inventory_number = { kind: 'text', value: String(inv.mainsnak.datavalue.value), collectionQid: (q && q.datavalue && q.datavalue.value.id) || collection || null };
    }
    const [h, w, d] = [lengthCm(e, 'P2048'), lengthCm(e, 'P2049'), lengthCm(e, 'P2610', 'P5524')];
    if (h) f.dimensions = { kind: 'dimensions', value: [h, w, w && d].filter(Boolean) };  // height alone is fine
    // part of a series (P179), with its number there (qualifier P1545 "series ordinal") — migration 037
    const series = statements(e, 'P179')[0];
    if (series && series.mainsnak.datavalue.value.id) {
      f.parent = { kind: 'ref', ref: { type: 'artwork', qid: series.mainsnak.datavalue.value.id } };
      const no = ((series.qualifiers || {}).P1545 || [])[0];
      if (no && no.datavalue) f.part_number = { kind: 'text', value: String(no.datavalue.value) };
    }
    // buildings, bridges, gardens … have coordinates: where the work stands (migration 034)
    const c = coords(e);
    if (c) f.location = { kind: 'point', value: c };
    const materialQids = itemIds(e, 'P186');
    if (materialQids.length) f.materials = { kind: 'materials', qids: materialQids };
  }
  f.wikidata_id = { kind: 'text', value: e.id };
  return f;
}

// Relationship suggestions: { type (our code, "~code" = the other side is the subject), prop, qid, period?, period_label? }
const REL_PROPS = {
  artist: [['P19', 'born_in'], ['P20', 'died_in'], ['P551', 'lived_in'], ['P937', 'worked_in'], ['P1066', 'student_of'],
    ['P802', '~student_of'], ['P135', 'associated_with'], ['P463', 'member_of'], ['P69', 'studied_at'], ['P737', 'influenced_by'],
    ['P27', 'nationality'],  // country of citizenship, often dated (Russian Empire until 1917 …)
    ['P527', '~member_of']],  // a group's members (276): "has part" Peter Fischli = Peter Fischli member of Fischli/Weiss
  person: [['P19', 'born_in'], ['P20', 'died_in'], ['P551', 'lived_in'], ['P27', 'nationality'], ['P737', 'influenced_by']],
  // P180 "depicts" → a place (depicts) or a human (depicts_person); targetType() keeps each to its kind of target
  artwork: [['P1071', 'created_in'], ['P180', 'depicts'], ['P180', 'depicts_person'], ['P135', 'associated_with'], ['P88', '~commissioned'],  // P127 owned by: ownership is the provenance (031)
    ['P495', 'created_in_polity']],  // country of origin
  movement: [['P495', 'active_in'], ['P112', '~founded']],  // P112 founded by (054)
  // participants (P710) took part in it; "main subject" (P921) is what it concerns
  event: [['P710', '~participated_in'], ['P921', 'concerns']],
  literature: [['P50', 'written_by']],  // author (2026-12-09); illustrations are artworks (illustrates), not suggested here
  polity: [],
  term: [],
  institution: [['P112', '~founded'], ['P361', 'part_of']],  // founded by (054): the founders, people or institutions; part of (097): its authority
  place: [],
};
function relsFor(t, e) {
  const out = [];
  for (const [prop, type] of REL_PROPS[t.type] || []) {
    const all = statements(e, prop);
    // a preferred statement is Wikidata's answer; the normal-ranked ones beside it are shown as outranked by it
    // (Jan van Eyck born in Maaseik — preferred — besides Liège and the Prince-Bishopric of Liège)
    const preferred = all.find((x) => x.rank === 'preferred');
    for (const s of all) {
      const qid = s.mainsnak.datavalue.value.id;
      if (!qid) continue;
      const p = periodOf(s);
      const outrankedBy = preferred && s.rank !== 'preferred' ? preferred.mainsnak.datavalue.value.id : null;
      if (!out.some((r) => r.type === type && r.qid === qid)) {
        out.push({ type, prop, qid, period: p ? p.value : null, period_label: p ? p.label : null, rank: s.rank, outrankedBy });
      }
    }
  }
  // several creators (P170): the first becomes the creator field, the others co-creators (migration 028)
  if (t.type === 'artwork') {
    for (const qid of creatorIds(e).slice(1)) {
      if (!out.some((r) => r.type === 'co_creator' && r.qid === qid)) out.push({ type: 'co_creator', prop: 'P170', qid, period: null, period_label: null });
    }
  }
  return out;
}

// --- comparing ---------------------------------------------------------------------------------------------------
// Entries that don't have the Wikidata id yet but carry the same name (accent- and case-insensitive; also an
// alternative name) — so a suggestion links to our "Paris" instead of creating a second one.
async function localByName(db, labels) {
  const pairs = Object.entries(labels).filter(([, l]) => l);
  if (!pairs.length) return {};
  const parts = TYPES.map((t) => {
    return `SELECT '${t.type}' AS type, x.slug, x.${t.name} AS name, x.wikidata_id, q.qid FROM ${t.table} x
      JOIN unnest($1::text[], $2::text[]) AS q(qid, label) ON x.wikidata_id IS NULL
       AND (lower(f_unaccent(x.${t.name})) = lower(f_unaccent(q.label))
         OR lower(f_unaccent(q.label)) = ANY (SELECT lower(f_unaccent(ruby_plain(n->>'text'))) FROM jsonb_array_elements(x.names) n))`;
  });
  const { rows } = await db.query(parts.join(' UNION ALL '), [pairs.map(([q]) => q), pairs.map(([, l]) => l)]);
  const out = {};
  for (const r of rows) (out[r.qid] ||= []).push({ ...r, matchedBy: 'name' });
  return out;
}

// No exact match: the most similar entry of an allowed type (pg_trgm, like the search) — offered, never pre-selected.
async function similarEntry(db, label, types) {
  if (!label || !types.length) return null;
  const { rows } = await db.query(`
    SELECT type::text, slug, name, round(strict_word_similarity(f_unaccent($1), f_unaccent(name))::numeric, 2) AS score FROM entity_index
    WHERE type = ANY ($2::entity_type[]) AND strict_word_similarity(f_unaccent($1), f_unaccent(name)) >= 0.6 AND similar_name($1, name)
    -- whole words only (strict_word_similarity): word_similarity matched part of a word — "Oran" in "Orangerie" 0.8,
    -- "Seville" in "Trouville-sur-Mer" 0.63; strict 0.36 and 0.29, while Sevilla/Seville 0.6, Kinkakuji/Kinkaku-ji 0.64.
    -- And all words of one name in the other (similar_name, 182): "Eastern" alone made "Eastern Bloc" 0.62 like the
    -- Department of Near Eastern Antiquities.
    -- A name containing the label whole scores 1 ("Renaissance" in "Early Renaissance"): the same name first, then the
    -- closer whole name (similarity), then A–Z
    ORDER BY score DESC, lower(f_unaccent(name)) = lower(f_unaccent($1)) DESC, similarity(f_unaccent($1), f_unaccent(name)) DESC, name LIMIT 1`, [label, types]);
  if (!rows[0]) return null;
  // its own Wikidata item, if any: shown beside it, so the two items can be compared (a narrower "Spanish Renaissance"
  // against our "Renaissance")
  const t = BY_TYPE[rows[0].type];
  rows[0].wikidata_id = (await db.query(`SELECT wikidata_id FROM ${t.table} WHERE slug = $1`, [rows[0].slug])).rows[0]?.wikidata_id || null;
  return rows[0];
}

async function localByQid(db, qids) {
  if (!qids.length) return {};
  const parts = TYPES.map((t) => `SELECT '${t.type}' AS type, slug, ${t.name} AS name, wikidata_id FROM ${t.table} WHERE wikidata_id = ANY ($1)`);
  const { rows } = await db.query(parts.join(' UNION ALL '), [qids]);
  return Object.fromEntries(rows.map((r) => [r.wikidata_id, r]));
}

// Which of our types a missing target would become.
// Humans only become artists or people, and nothing else becomes one of those. A human is an artist when an
// occupation says so (painter, printmaker …) — the rule: whoever made art is an artist, everyone else a person.
const ARTIST_OCCUPATIONS = ['Q1028181', 'Q483501', 'Q1281618', 'Q11569986', 'Q33231', 'Q329439', 'Q1925963', 'Q3391743', 'Q15296811', 'Q10862983'];
// Wikipedia's list articles ("list of cultural properties in Riehen" — P361 "part of" on Swiss museums) are no entry
// of any kind (2026-12-09: 20 such "institutions" were made by a links pass)
const WIKIMEDIA_LIST = 'Q13406463';
function targetType(allowed, e) {
  if (itemIds(e, 'P31').includes(WIKIMEDIA_LIST)) return null;
  const human = itemIds(e, 'P31').includes(HUMAN);
  if (human) {
    const artist = itemIds(e, 'P106').some((o) => ARTIST_OCCUPATIONS.includes(o));
    if (allowed.includes('artist') && (artist || !allowed.includes('person'))) return 'artist';
    return allowed.includes('person') ? 'person' : null;
  }
  allowed = allowed.filter((a) => a !== 'artist' && a !== 'person');
  if (allowed.length === 1) return allowed[0];
  if (isInstitutionLike(e) && allowed.includes('institution')) return 'institution';
  if (isMovementLike(e) && allowed.includes('movement')) return 'movement';
  if (isEventLike(e) && allowed.includes('event')) return 'event';
  if (coords(e) && allowed.includes('place')) return 'place';
  return null;
}

// Could this Wikidata item be an entry of our type? Decided from the item's own statements, for name matches:
// a work has a creator, a collection, a date or an author; a place has coordinates; a human is a human. Items of
// types that have no such mark (polity, glossary …) match by name as before.
function couldBe(type, e) {
  if (!e || !e.claims) return true;  // nothing known about it: the name has to do
  const human = itemIds(e, 'P31').includes(HUMAN);
  if (type === 'artist' || type === 'person') return human;
  if (human) return false;
  if (type === 'artwork' || type === 'literature') return ['P170', 'P195', 'P571', 'P50', 'P577'].some((p) => statements(e, p).length > 0);
  if (type === 'place') return !!coords(e);
  if (type === 'institution') return isInstitutionLike(e) || !!coords(e);
  if (type === 'movement') return isMovementLike(e);
  if (type === 'event') return isEventLike(e);
  return true;
}

const lowerOf = (v) => { try { return parseFuzzyDate(v, { openEnd: true }).range.match(/[[(]([^,]*),/)[1]; } catch { return null; } };
function deathAfterBirth(b, d) { const x = lowerOf(b); const y = lowerOf(d); return !x || !y || y >= x || /BC/.test(x + y); }

// Minimal doc for creating a missing target from Wikidata (shown in the review, created only if ticked).
function newEntryDoc(type, e) {
  const t = BY_TYPE[type];
  const doc = { [t.name]: labelOf(e), wikidata_id: e.id };
  if (type === 'place') { const c = coords(e); if (!c) return null; doc.location = c; doc.kind = placeKind(e); }
  if (type === 'artist') {
    const b = firstTime(e, 'P569'); const d = firstTime(e, 'P570'); if (b) doc.birth = b.value; if (d) doc.death = d.value;
    // a death known only to the century that begins before the birth ("1528" – "16th century") can't be stored
    // (artists_check): left out, not guessed — 2026-12-09, Catarina van Hemessen
    if (b && d && !deathAfterBirth(b.value, d.value)) delete doc.death;
  }
  if (type === 'movement') { const s = firstTime(e, 'P580', 'P571'); if (s) doc.period = s.value; doc.kind = 'movement'; }
  if (type === 'institution') { const f = firstTime(e, 'P571'); if (f) doc.founded = f.value; const k = institutionKind(e); if (k) doc.kind = k; }
  if (type === 'event') {
    const at = firstTime(e, 'P585', 'P580'); if (at) doc.period = at.value;
    const c = coords(e); if (c) doc.location = c;
  }
  if (type === 'polity') {
    const s = firstTime(e, 'P571', 'P580'); const x = firstTime(e, 'P576', 'P582');
    if (s) doc.period = `${s.value.split('/')[0]}/${x ? x.value.split('/').pop() : ''}`;
    const iso = firstString(e, 'P297'); if (iso && /^[A-Z]{2}$/.test(iso)) doc.country_codes = [iso];
  }
  if (type === 'person') {
    if (itemIds(e, 'P31').includes(HUMAN)) {
      doc.kind = 'person';
      const b = firstTime(e, 'P569'); const d = firstTime(e, 'P570'); if (b) doc.birth = b.value; if (d) doc.death = d.value;
    }
  }
  return doc[t.name] ? doc : null;
}
const describeDoc = (type, doc) => [type, doc.birth && `born ${doc.birth}`, doc.death && `died ${doc.death}`,
  doc.location && `at ${doc.location[1]}, ${doc.location[0]}`, doc.kind && doc.kind !== type ? doc.kind : null].filter(Boolean).join(' · ');

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ours: flat form values of the entry (working copy) — {} for a new entry. entity: { type, id } or null.
// A group and its members all named as creators (The Way Things Go: Fischli/Weiss, Peter Fischli, David Weiss —
// owner 2026-12-28): the work is the group's; the members are members of the group (its own item says so), not
// co-creators. Members known by the group's P527 or their own P463.
async function groupOverMembers(e, fields, rels) {
  const ids = creatorIds(e);
  if (ids.length < 2) return;
  const items = await getEntities(ids, { light: false });
  const members = new Set();
  for (const id of ids) {
    const it = items[id] || {};
    for (const m of itemIds(it, 'P527')) if (ids.includes(m) && m !== id) members.add(m);
    for (const g of itemIds(it, 'P463')) if (ids.includes(g) && g !== id && groupKindOf(items[g] || {})) members.add(id);
  }
  if (!members.size) return;
  const keep = ids.filter((id) => !members.has(id));
  if (fields.creator && members.has(fields.creator.ref.qid) && keep.length) fields.creator.ref.qid = keep[0];
  for (let i = rels.length - 1; i >= 0; i--) if (rels[i].type === 'co_creator' && members.has(rels[i].qid)) rels.splice(i, 1);
  if (fields.creator && keep.length > 1) {   // the group became the creator: the others (not members) stay co-creators
    for (const qid of keep.filter((q) => q !== fields.creator.ref.qid)) {
      if (!rels.some((r) => r.type === 'co_creator' && r.qid === qid)) rels.push({ type: 'co_creator', prop: 'P170', qid, period: null, period_label: null });
    }
    for (let i = rels.length - 1; i >= 0; i--) if (rels[i].type === 'co_creator' && rels[i].qid === fields.creator.ref.qid) rels.splice(i, 1);
  }
}

async function compare(db, t, qid, ours, entity) {
  const entities = await getEntities([qid]);
  const e = entities[qid];
  if (!e || e.missing !== undefined) throw new Error(`${qid} was not found on Wikidata`);
  const fields = fieldsFor(t, e);
  for (const w of Object.values(fields)) if (w.p131 && w.p131.length) w.ref.qid = await settlementOf(w.p131);
  if (fields.place && !fields.place.ref.qid) delete fields.place;  // P131 led to no settlement
  const rels = relsFor(t, e);
  if (t.type === 'artwork') await groupOverMembers(e, fields, rels);
  // Everything referenced: our entries with these Q-ids, and Wikidata data for the rest (labels, coordinates …)
  const refQids = [...Object.values(fields).filter((f) => f.ref).map((f) => f.ref.qid), ...rels.map((r) => r.qid),
    ...(fields.country_code && fields.country_code.qid ? [fields.country_code.qid] : []),
    ...Object.values(fields).filter((f) => f.collectionQid).map((f) => f.collectionQid)];
  const byQid = await localByQid(db, refQids);
  const light = await getEntities(refQids, { light: true });
  // Not linked by Q-id yet? Maybe we have it under the same name (it gets the Q-id when linked).
  const byName = await localByName(db, Object.fromEntries(refQids.filter((id) => !byQid[id]).map((id) => [id, labelOf(light[id])])));
  // A name match counts only when the item could be an entry of that type (couldBe): Wikidata's "woman" (Q467) is
  // not our painting "Woman", "vase" not the vase by Ono Hakuko — depicted things are mostly concepts.
  const localFor = (qid, allowed) => byQid[qid]
    || (byName[qid] || []).find((r) => (!allowed || allowed.includes(r.type)) && couldBe(r.type, others[qid])) || null;
  // Full data for everything not linked by Q-id (needed to offer it as a new entry — a name match may be of another
  // type: Wikidata's "France" as a polity vs. our place "France"), and the country (ISO code).
  const missing = refQids.filter((id) => !byQid[id]);
  const others = { ...light, ...(await getEntities([...missing, ...(fields.country_code && fields.country_code.qid ? [fields.country_code.qid] : [])])) };
  const reviews = entity ? Object.fromEntries((await db.query(
    'SELECT item, value, decision, decided_at FROM wikidata_reviews WHERE entity_type = $1 AND entity_id = $2', [entity.type, entity.id])).rows
    .map((r) => [r.item, r])) : {};
  const declined = (item, value) => reviews[item] && reviews[item].decision === 'declined' && same(reviews[item].value, value) ? reviews[item] : null;

  const rows = [];
  for (const [key, w] of Object.entries(fields)) {
    // the main name is compared without its furigana markup ({神奈川|かながわ}… = 神奈川…)
    const oursVal = key === t.name ? nameUtil.plain(ours[`f.${key}`] ?? '') : ours[`f.${key}`] ?? '';
    if (w.kind === 'list') {
      const have = oursVal.split('\n').map((s) => s.trim()).filter(Boolean);
      // compare by the name itself (the part before " | "), furigana stripped
      const textOf = (line) => nameUtil.plain(nameUtil.splitLine(line)[0]).toLowerCase();
      const lower = new Set(have.map(textOf));
      const offer = (list, primary) => list.filter((n) => !lower.has(textOf(n))).map((n) => ({ value: n, primary }));
      const items = [...offer(w.primary, true), ...offer(w.other, false)].map((it) => ({ ...it, declined: !!declined(`${key}:${it.value}`, it.value) }));
      if (items.length) rows.push({ key, kind: 'list', ours: have, items, preselect: !have.length });
      continue;
    }
    if (w.kind === 'materials') {  // names of items (materials, occupations — light request), offered like alternative names
      const names = Object.values(await getEntities(w.qids, { light: true })).map(labelOf).filter(Boolean);
      const have = oursVal.split('\n').map((s) => s.trim()).filter(Boolean);
      const lower = new Set(have.map((s) => s.toLowerCase()));
      const items = names.filter((n) => !lower.has(n.toLowerCase())).map((n) => ({ value: n, primary: false, declined: !!declined(`${key}:${n}`, n) }));
      if (items.length) rows.push({ key, kind: 'list', ours: have, items, preselect: false });
      continue;
    }
    if (w.kind === 'dimensions') {
      const mine = ['h', 'w', 'd'].map((x) => ours[`f.dimensions_${x}`]).filter((x) => x !== undefined && x !== '').map(Number);
      const fmt = (a) => `${a.join(' × ')} cm${a.length === 1 ? ' (height)' : ''}`;
      rows.push({ key, kind: 'dimensions', ours: mine.length ? fmt(mine) : '', display: fmt(w.value), value: w.value,
        status: !mine.length ? 'empty' : same(mine, w.value) ? 'same' : 'differs', declined: declined(key, w.value) });
      continue;
    }
    if (w.kind === 'country') {
      const c = w.qid && others[w.qid];
      const iso = c && firstString(c, 'P297');
      if (iso) rows.push(scalarRow(key, oursVal, iso, iso, declined(key, iso)));
      continue;
    }
    if (w.kind === 'ref') {
      const target = localFor(w.ref.qid, [w.ref.type]);
      const we = others[w.ref.qid];
      // Wikidata may name a monastery or a firm as an artwork's creator (Cîteaux Abbey for its scriptorium's
      // manuscript, 2026-11-10): not offered as a new artist — the makers are an artist entry ("… scriptorium",
      // "Master of …"), the place an institution. Groups of people (Limbourg brothers) have neither mark.
      const notMaker = w.ref.type === 'artist' && !!we && !itemIds(we, 'P31').includes(HUMAN) && (isInstitutionLike(we) || !!coords(we));
      const doc = !target && we && !notMaker ? newEntryDoc(w.ref.type, we) : null;
      const candidate = !target ? await similarEntry(db, labelOf(we), [w.ref.type]) : null;
      rows.push({ key, kind: 'ref', ours: oursVal, qid: w.ref.qid, target, candidate, create: doc ? { type: w.ref.type, doc, describe: describeDoc(w.ref.type, doc) } : null,
        wikiLabel: labelOf(we) || w.ref.qid, value: target ? target.slug : null, declined: declined(key, w.ref.qid), notMaker,
        status: target && target.slug === oursVal ? 'same' : !oursVal ? 'empty' : 'differs' });
      continue;
    }
    const value = w.kind === 'point' ? `${w.value[0]}, ${w.value[1]}` : w.value;
    if (w.kind === 'point') {
      const [lon, lat] = [ours['f.location_lon'], ours['f.location_lat']];
      const oursPoint = lon && lat ? `${lon}, ${lat}` : '';
      const km = oursPoint ? distanceKm([Number(lon), Number(lat)], w.value) : null;
      rows.push({ ...scalarRow(key, oursPoint, value, w.value, declined(key, w.value)), kind: 'point', km,
        status: !oursPoint ? 'empty' : km < 0.5 ? 'same' : 'differs' });
      continue;
    }
    const display = w.kind === 'date' ? `${w.label || parseFuzzyDate(w.value, { openEnd: true }).label} (${w.value})`
      : w.collectionQid ? `${value} — in the collection of ${labelOf(others[w.collectionQid]) || w.collectionQid}` : value;
    const row = { ...scalarRow(key, oursVal, display, w.kind === 'date' ? { value: w.value, label: w.label } : w.value, declined(key, w.value)), kind: w.kind };
    // a span from Wikidata's start and end: ours inside its start only (a founding day for the period) lacks the end —
    // not more precise
    if (w.start && w.value !== w.start && row.status === 'more-precise' && dateRelation(oursVal, w.start)) row.status = 'start-only';
    rows.push(row);
  }

  // Images: every P18 "image" statement (an artwork's views, an artist's portrait, an institution's building), each
  // offered on its own. Ours are matched by the Commons file page (our copy may be stored at another width).
  const images = [];
  if (t.imageFk) {
    const files = [...new Set(statements(e, 'P18').map((s) => String(s.mainsnak.datavalue.value)))].slice(0, MAX_IMAGES);
    const have = entity ? (await db.query(`SELECT url, source_url FROM images WHERE ${t.imageFk} = $1`, [entity.id])).rows : [];
    // a "public domain" file of a work still protected is not ours to show (the documentation's Commons rule)
    const rights = entity && entity.type === 'artwork' ? await artworkRights(db, entity.id) : { pd: true };
    for (const file of files) {
      const img = await commonsImage(file).catch(() => null);
      if (!img) continue;
      const same = have.some((h) => h.url === img.url || (h.source_url && h.source_url === img.source_url));
      const blocked = !rights.pd && pdLike(img.license) ? rights.reason : null;
      images.push({ ...img, item: `image:${file}`, status: same ? 'same' : 'new', declined: declined(`image:${file}`, img.url), blocked });
    }
    // the first new one is pre-selected when the entry has no image yet
    if (!have.length) { const first = images.find((x) => !x.declined && !x.blocked); if (first) first.suggested = true; }
  }

  // Relationship suggestions
  const vocab = Object.fromEntries((await db.query('SELECT code, label, inverse_label, subject_types::text[] AS s, object_types::text[] AS o FROM relationship_types')).rows.map((r) => [r.code, r]));
  // (edges: the stored relationships and the derived ones — a commission is in the provenance since 063)
  const existing = entity ? (await db.query(`
    SELECT relationship_type, subject_type::text || '/' || s.slug AS subj, object_type::text || '/' || o.slug AS obj
    FROM edges r JOIN entity_index s ON s.type = r.subject_type AND s.id = r.subject_id
    JOIN entity_index o ON o.type = r.object_type AND o.id = r.object_id
    WHERE (r.subject_type, r.subject_id) = ($1::entity_type, $2) OR (r.object_type, r.object_id) = ($1::entity_type, $2)`, [entity.type, entity.id])).rows : [];
  const suggestions = [];
  for (const r of rels) {
    const reverse = r.type.startsWith('~');
    const v = vocab[r.type.replace('~', '')];
    if (!v) continue;
    const allowed = reverse ? v.s : v.o;
    const target = localFor(r.qid, allowed);
    const we = others[r.qid];
    const type = target ? target.type : we ? targetType(allowed, we) : null;
    if (!type || !allowed.includes(type)) continue;
    const doc = !target && we ? newEntryDoc(type, we) : null;
    const candidate = !target ? await similarEntry(db, labelOf(we), allowed) : null;
    if (!target && !doc && !candidate) continue;  // nothing we could link or create (e.g. "night", "sky" as depicted)
    const ref = target ? `${target.type}/${target.slug}` : null;
    const already = ref && existing.some((x) => x.relationship_type === v.code && (reverse ? x.subj === ref : x.obj === ref));
    const item = `rel:${r.type}:${r.qid}`;
    suggestions.push({ item, type: r.type, prop: r.prop, label: reverse ? v.inverse_label : v.label, qid: r.qid, targetType: type, allowed,
      target, candidate, name: target ? target.name : labelOf(we) || r.qid, create: doc ? { type, doc, describe: describeDoc(type, doc) } : null,
      period: r.period, period_label: r.period_label, already, declined: declined(item, r.qid),
      rank: r.rank, outrankedBy: r.outrankedBy ? { qid: r.outrankedBy, name: labelOf(others[r.outrankedBy]) || (byQid[r.outrankedBy] || {}).name || r.outrankedBy } : null,
      period_display: r.period_label || (r.period ? parseFuzzyDate(r.period, { openEnd: true }).label : '') });
  }
  // the entry's numbers in authority files (053), as Wikidata records them: ULAN P245, GND P227, VIAF P214 …
  const ids = [];
  const have = entity ? await identifiers.list(db, t.type, entity.id) : [];
  for (const a of identifiers.forType(await identifiers.authorities(db), t.type)) {
    const value = a.wikidata_property && firstString(e, a.wikidata_property);
    if (!value || !new RegExp(a.pattern).test(value)) continue;
    const ours = (have.find((x) => x.code === a.code) || {}).value || null;
    ids.push({ code: a.code, name: a.name, value, url: identifiers.urlOf(a, value), ours, status: ours === value ? 'same' : ours ? 'differs' : 'new' });
  }
  return { qid, label: labelOf(e), description: (e.descriptions && e.descriptions.en && e.descriptions.en.value) || '', rows, images, suggestions, identifiers: ids };
}

function scalarRow(key, ours, display, value, declined) {
  const theirs = value && value.value !== undefined ? value.value : value;
  let status = !ours ? 'empty' : String(ours) === String(theirs) ? 'same' : 'differs';
  if (status === 'differs' && value && value.value !== undefined) status = dateRelation(ours, theirs) || status;
  return { key, ours, display, value, status, declined };
}

// Two dates written differently: the same span ("31 December 1869" and "1869-12-31", "1880s" and "1880/1889") is the
// same date; ours inside Wikidata's (e.g. "1889-06" in "1889") is just more precise, not in conflict. → 'same' |
// 'more-precise' | null
function dateRelation(ours, theirs) {
  try {
    const bounds = (text) => parseFuzzyDate(text, { openEnd: true }).range.slice(1, -1).split(',');
    const [a1, a2] = bounds(ours);
    const [b1, b2] = bounds(theirs);
    if (a1 === b1 && a2 === b2) return 'same';
    return a1 >= b1 && (b2 === '' || (a2 !== '' && a2 <= b2)) ? 'more-precise' : null;
  } catch { return null; }
}

function distanceKm([lon1, lat1], [lon2, lat2]) {
  const r = (d) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

// --- applying ------------------------------------------------------------------------------------------------------
const { slugify, freeSlug } = autocreate;  // one definition (autocreate.js)

const sourceNote = (qid) => `Wikidata ${qid} (retrieved ${new Date().toISOString().slice(0, 10)})`;

// An entry recognised by its name gets the Q-id, so the next comparison links it exactly.
async function linkQid(db, target, qid) {
  const t = BY_TYPE[target.type];
  await db.query(`UPDATE ${t.table} SET wikidata_id = $1 WHERE slug = $2 AND wikidata_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM ${t.table} WHERE wikidata_id = $1)`, [qid, target.slug]);
}

// Create a missing target from Wikidata (inside the caller's transaction) → its slug.
// sourceQid: the item the data comes from when it isn't the entry's own (a building place from an institution's item).
// flag = false: complete enough not to be marked "to complete" (a city found from a location, src/admin/index.js).
async function createEntry(db, type, doc, from = null, userId = null, sourceQid = null, flag = true) {
  const t = BY_TYPE[type];
  if (doc.wikidata_id) {
    const existing = (await db.query(`SELECT slug FROM ${t.table} WHERE wikidata_id = $1`, [doc.wikidata_id])).rows[0];
    if (existing) return existing.slug;  // created a moment ago for another suggestion
  }
  const row = toRow({ ...doc, metadata: { sources: [sourceNote(doc.wikidata_id || sourceQid)] } }, t.fields);
  if (row.errors.length) throw new Error(`${type} "${doc[t.name]}": ${row.errors.join('; ')}`);
  const slug = await freeSlug(db, t, doc[t.name]);
  const names = Object.keys(row.cols);
  const values = [slug];
  const exprs = names.map((c) => { values.push(row.cols[c][1]); return row.cols[c][0].replace('$', () => `$${values.length}`); });
  const { rows } = await db.query(`INSERT INTO ${t.table} (slug, ${names.join(', ')}) VALUES ($1, ${exprs.join(', ')}) RETURNING id`, values);
  if (row.parent) await db.query(`UPDATE ${t.table} SET parent_id = (SELECT id FROM ${t.table} WHERE slug = $2) WHERE id = $1`, [rows[0].id, row.parent]);
  await citations.citeAllFromWikidata(db, type, rows[0].id, doc.wikidata_id || sourceQid, userId);  // where its values came from (049)
  if (flag) await autocreate.flag(db, type, rows[0].id, from, userId);  // a minimal entry: "to complete" until edited
  return slug;
}

// → { form: flat form values to put into the working copy / draft, created: [labels], relationships: n }
// choices: take.<key>=take|keep|later (text, date, point), alt.<key>=<name> (repeated) + altrest.<key>=later|decline,
//          ref.<key>=later|keep|link|candidate|create, img.<i>=add|skip|later, rel.<i>=later|skip|link|candidate|create
// Only explicit decisions are remembered: keep/skip/decline → 'declined', taking → 'accepted'; "later" records nothing.
async function apply(db, t, entity, plan, choices, userId) {
  const form = {};
  const created = [];
  const cites = [];  // fields taken from Wikidata: [{field, form}] — the form values that came from it (citations, 049)
  const took = (field, keys) => cites.push({ field, form: Object.fromEntries(keys.map((k) => [k, form[k]])) });
  const decide = async (item, value, taken) => {
    if (!entity || taken === null) return;  // null = decide later
    if (value && typeof value === 'object' && !Array.isArray(value) && 'value' in value) value = value.value;  // dates: the bare value
    await db.query(`INSERT INTO wikidata_reviews (entity_type, entity_id, item, value, decision, decided_by) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (entity_type, entity_id, item) DO UPDATE SET value = EXCLUDED.value, decision = EXCLUDED.decision,
        decided_by = EXCLUDED.decided_by, decided_at = now()`, [entity.type, entity.id, item, JSON.stringify(value), taken ? 'accepted' : 'declined', userId]);
  };
  // values Wikidata agrees with (049): cited right away — the published value is Wikidata's too
  if (entity) {
    const agreed = plan.rows.filter((row) => row.status === 'same').map((row) => row.key);
    if (agreed.length) await citations.citeAgreeing(db, entity.type, entity.id, plan.qid, agreed, userId);
  }
  for (const row of plan.rows) {
    if (row.status === 'same') continue;
    if (row.kind === 'list') {
      const picked = [].concat(choices[`alt.${row.key}`] || []);
      const declineRest = choices[`altrest.${row.key}`] === 'decline';
      for (const it of row.items) await decide(`${row.key}:${it.value}`, it.value, picked.includes(it.value) ? true : declineRest ? false : null);
      if (picked.length) { form[`f.${row.key}`] = [...row.ours, ...row.items.filter((it) => picked.includes(it.value)).map((it) => it.value)].join('\n'); took(row.key, [`f.${row.key}`]); }
      continue;
    }
    if (row.kind === 'ref') {
      let slug = null;
      const pick = choices[`ref.${row.key}`] || 'later';
      if (pick === 'later') continue;
      if (pick === 'link' && row.target) {
        slug = row.target.slug;
        if (row.target.matchedBy === 'name') await linkQid(db, row.target, row.qid);
      }
      if (pick === 'candidate' && row.candidate) { slug = row.candidate.slug; await linkQid(db, row.candidate, row.qid); }
      if (pick === 'create' && row.create) {
        const doc = { ...row.create.doc };
        // a building place: its settlement first (new, or ours recognised by name → gets the Q-id)
        if (row.create.parentCreate) {
          doc.parent = await createEntry(db, 'place', row.create.parentCreate.doc, entity, userId);
          created.push(`place ${row.create.parentCreate.doc.name}`);
        }
        if (row.create.parentLink) await linkQid(db, row.create.parentLink.target, row.create.parentLink.qid);
        slug = await createEntry(db, row.create.type, doc, entity, userId, row.create.sourceQid);
        created.push(`${row.create.type} ${doc[BY_TYPE[row.create.type].name]}`);
      }
      await decide(row.key, row.qid, !!slug);
      if (slug) { form[`f.${row.key}`] = slug; took(row.key, [`f.${row.key}`]); }
      continue;
    }
    const pick = choices[`take.${row.key}`] || 'later';
    if (pick === 'later') continue;
    const taken = pick === 'take';
    await decide(row.key, row.value, taken);
    if (!taken) continue;
    if (row.kind === 'point') {
      form['f.location_lon'] = String(row.value[0]); form['f.location_lat'] = String(row.value[1]);
      took(row.key, ['f.location_lon', 'f.location_lat']);
    } else if (row.kind === 'dimensions') {
      ['h', 'w', 'd'].forEach((x, i) => { form[`f.dimensions_${x}`] = row.value[i] !== undefined ? String(row.value[i]) : ''; });
      took(row.key, ['f.dimensions_h', 'f.dimensions_w', 'f.dimensions_d']);
    } else if (row.kind === 'date') {
      form[`f.${row.key}`] = row.value.value;
      form[`f.${row.key}_label`] = row.value.label || '';
      took(row.key, [`f.${row.key}`]);
    } else { form[`f.${row.key}`] = String(row.value); took(row.key, [`f.${row.key}`]); }
  }
  let relationships = 0;
  let images = 0;
  // A new entry doesn't exist yet: the picked images travel with its form and are added when it is created
  // (wd.images, saveEntity in index.js).
  const pendingImages = [];
  if (!entity) {
    for (const [i, img] of plan.images.entries()) {
      if (choices[`img.${i}`] === 'add') pendingImages.push({ url: img.url, source_url: img.source_url, license: img.license, credit: img.credit });
    }
  }
  if (entity) {
    // Images are rows of their own (migration 017): added right away, after the ones we have, in Wikidata's order.
    for (const [i, img] of plan.images.entries()) {
      if (img.status === 'same') continue;
      const pick = choices[`img.${i}`] || 'later';
      if (pick === 'later') continue;
      await decide(img.item, img.url, pick === 'add');
      if (pick !== 'add') continue;
      const fk = BY_TYPE[entity.type].imageFk;
      await db.query(`INSERT INTO images (${fk}, position, url, source_url, license, credit)
        VALUES ($1, (SELECT coalesce(max(position) + 1, 0) FROM images WHERE ${fk} = $1), $2, $3, $4, $5)`,
      [entity.id, img.url, img.source_url, img.license, img.credit]);
      images += 1;
    }
    for (const [i, s] of plan.suggestions.entries()) {
      const reverse = s.type.startsWith('~');
      if (s.already) {
        // ours already: cited with Wikidata when ticked
        if (choices[`citerel.${i}`] !== 'cite' || !s.target) continue;
        const other = (await db.query('SELECT entity_id($1, $2) AS id', [s.target.type, s.target.slug])).rows[0].id;
        const [st, si, ot, oi] = reverse ? [s.target.type, other, entity.type, entity.id] : [entity.type, entity.id, s.target.type, other];
        const rel = (await db.query(`SELECT id FROM relationships WHERE relationship_type = $5 AND (
            (subject_type, subject_id, object_type, object_id) = ($1, $2, $3, $4) OR (subject_type, subject_id, object_type, object_id) = ($3, $4, $1, $2))
          ORDER BY period IS NULL LIMIT 1`, [st, si, ot, oi, s.type.replace('~', '')])).rows[0];
        if (rel) await citations.citeRelationshipFromWikidata(db, rel.id, plan.qid, s.prop);
        continue;
      }
      const pick = choices[`rel.${i}`] || 'later';
      if (pick === 'later') continue;
      let ref = null;
      if (pick === 'other') {
        // one of ours picked by hand — perhaps a stand-in (the region for a village), so it does NOT get the item's Q-id
        const p = await pickedTarget(db, choices[`relto.${i}`], s.allowed || [s.targetType]);
        if (p) ref = { type: p.type, slug: p.slug };
      } else if (pick === 'link' && s.target) {
        ref = { type: s.target.type, slug: s.target.slug };
        if (s.target.matchedBy === 'name') await linkQid(db, s.target, s.qid);
      } else if (pick === 'candidate' && s.candidate) {
        ref = { type: s.candidate.type, slug: s.candidate.slug };
        await linkQid(db, s.candidate, s.qid);
      } else if (pick === 'create' && s.create) {
        ref = { type: s.create.type, slug: await createEntry(db, s.create.type, s.create.doc, entity, userId) };
        created.push(`${s.create.type} ${s.name}`);
      }
      await decide(s.item, s.qid, !!ref);
      if (!ref) continue;
      // "commissioned by" (P88): the first step of the provenance (063), cited with the item — not a relationship
      if (s.type === '~commissioned' && entity.type === 'artwork') {
        const owner = (await db.query('SELECT entity_id($1, $2) AS id', [ref.type, ref.slug])).rows[0].id;
        const stepId = await provenance.addCommission(db, entity.id, ref.type, owner);
        if (stepId) {
          await db.query(`INSERT INTO citations (provenance_id, wikidata_item, wikidata_property, accessed) VALUES ($1, $2, 'P88', current_date)`, [stepId, plan.qid]);
          relationships += 1;
        }
        continue;
      }
      const other = (await db.query('SELECT entity_id($1, $2) AS id', [ref.type, ref.slug])).rows[0].id;
      const [st, si, ot, oi] = reverse ? [ref.type, other, entity.type, entity.id] : [entity.type, entity.id, ref.type, other];
      const period = s.period ? parseFuzzyDate(s.period, { openEnd: true }) : null;
      const ins = await db.query(`INSERT INTO relationships (subject_type, subject_id, relationship_type, object_type, object_id, period, period_label, metadata)
        VALUES ($1, $2, $3, $4, $5, $6::daterange, $7, $8::jsonb) ON CONFLICT DO NOTHING RETURNING id`,
      [st, si, s.type.replace('~', ''), ot, oi, period && period.range, s.period_label || (period && period.label), '{}']);
      if (ins.rows.length) await citations.citeRelationshipFromWikidata(db, ins.rows[0].id, plan.qid, s.prop);
      relationships += 1;
    }
  }
  // reference records (053): ticked numbers — added now to an existing entry, after Create to a new one (wd.ids)
  const pendingIds = [];
  let ids = 0;
  for (const x of plan.identifiers || []) {
    if (x.status === 'same' || choices[`idf.${x.code}`] !== 'take') continue;
    if (!entity) { pendingIds.push({ authority: x.code, value: x.value }); continue; }
    try {
      await db.query('SAVEPOINT idf');
      await identifiers.add(db, entity.type, entity.id, { authority: x.code, value: x.value });
      await db.query('RELEASE SAVEPOINT idf');
      ids += 1;
    } catch (err) {
      await db.query('ROLLBACK TO SAVEPOINT idf');
      created.push(`(not added: ${err.message})`);
    }
  }
  return { form, created, relationships, images, pendingImages, cites, pendingIds, ids };
}

// The form values taken from Wikidata, plus where they came from: the item goes into the sources (metadata) and, if
// empty, the Wikidata id field. ours: the entry's form values (working copy).
function withProvenance(taken, ours, qid) {
  const form = { ...taken };
  if (!Object.keys(form).length) return form;
  let meta = {};
  try { meta = JSON.parse(ours['f.metadata'] || '{}') || {}; } catch { meta = {}; }
  const sources = Array.isArray(meta.sources) ? meta.sources : [];
  if (!sources.some((s) => String(s).startsWith(`Wikidata ${qid}`))) meta.sources = [...sources, sourceNote(qid)];
  form['f.metadata'] = JSON.stringify(meta, null, 2);
  if (!ours['f.wikidata_id']) form['f.wikidata_id'] = qid;
  return form;
}

// Which of our types a Wikidata item can be (055): a human is an artist or a person, a museum an institution …;
// null when its class says nothing we know. Used to warn when an entry is created as something else.
const ARTWORK_CLASSES = ['Q3305213', 'Q11060274', 'Q860861', 'Q93184', 'Q125191', 'Q18761202', 'Q15123870', 'Q15709879', 'Q179700', 'Q2668072'];
const POLITY_CLASSES = ['Q6256', 'Q3024240', 'Q7275', 'Q48349', 'Q417175', 'Q3624078', 'Q1250464', 'Q164950', 'Q1371288'];
const GROUP_CLASSES = ['Q8436', 'Q13417114', 'Q164950', 'Q2088357', 'Q4830453'];
async function typesOf(qid) {
  const e = (await getEntities([qid]))[qid];
  if (!e || e.missing !== undefined) return null;
  const p31 = itemIds(e, 'P31');
  if (p31.includes(HUMAN)) return ['artist', 'person'];
  if (groupKindOf(e)) return ['artist', 'person'];   // a group of artists (276) — or of people
  if (isInstitutionLike(e)) return ['institution', 'place', 'artwork'];  // a museum building is also a place / a work
  if (isEventLike(e)) return ['event'];
  if (isMovementLike(e)) return ['movement'];
  if (p31.some((id) => ARTWORK_CLASSES.includes(id)) || statements(e, 'P170').length) return ['artwork'];
  if (p31.some((id) => POLITY_CLASSES.includes(id))) return ['polity', 'place'];
  if (p31.some((id) => GROUP_CLASSES.includes(id))) return ['person', 'institution'];
  return null;
}

// A place's coordinates from its Wikidata item (P625), [lon, lat] or null — for the place finder.
async function coordsOf(qid) {
  const e = (await getEntities([qid]))[qid];
  return e && e.missing === undefined ? coords(e) : null;
}

module.exports = { couldBe,
  getEntitiesBatch,
  withProvenance, search, compare, apply, slugify, sourceNote, SLUG, coordsOf, createEntry, typesOf, institutionKind, NAME_PROPS,
  pdLike, workRights, artworkRights, fieldsFor, relsFor };
