// ---------------------------------------------------------------------------------------------------------------
// Sources for facts (table citations, migration 049): which source supports which value of an entry — a field
// (created, dimensions, institution …, the list is the table citable_fields) or a whole relationship. A citation keeps
// the value it was made for (cited_value); when the field changes, the view citation_status shows it as outdated.
// Wikidata cites itself: values taken from Wikidata get a citation automatically — pending while they sit in a
// working copy or a new-entry form, settled when published (settle(), called by saveEntity).
// ---------------------------------------------------------------------------------------------------------------
const { html } = require('./html');

class CitationError extends Error {}

const BADGE = { other: 'O', database: 'W', institution: 'M', scholarly: 'L', primary: 'P', text: 'T', assumption: 'A' };
const BADGE_TITLE = { other: 'other source (family tree, forum, blog — below the databases)', database: 'aggregated database (Wikidata)',
  institution: 'institution (museum, collection database)',
  scholarly: 'scholarly (catalogue raisonné, literature)', primary: 'primary source (archive, letter)', text: 'a note in words — not yet a source of the bibliography',
  assumption: 'an assumption of ours, not from a source — shown on the site as "Assumption by …" with the reasoning (255)' };
const kindOf = (c) => (c.assumed_by ? 'assumption' : c.reliability || 'text');

let fieldsCache = null;
async function citableFields(db) {
  if (!fieldsCache) {
    const { rows } = await db.query('SELECT entity_type::text AS type, field, wikidata_property FROM citable_fields ORDER BY entity_type, position');
    fieldsCache = {};
    for (const r of rows) (fieldsCache[r.type] ||= {})[r.field] = r.wikidata_property;
  }
  return fieldsCache;
}

// A bibliography source's short form, as cited on the site (KHIST): "Busch 1993, S. 45" — siglum and locator.
async function shortForms(db, rows) {
  if (!rows.some((r) => r.source_slug)) return rows;
  const bib = require('../bibliography');
  const cat = await bib.loadCatalogue(db);
  return rows.map((r) => {
    const s = r.source_slug && cat.get(r.source_slug);
    return s ? { ...r, source_text: [s.siglum, bib.locator(r.locator, s.kind)].filter(Boolean).join(', ') } : r;
  });
}

// An entry's citations, by field; and those of its relationships, by relationship id.
async function forEntity(db, type, id) {
  const { rows } = await db.query(`SELECT c.id, c.field, c.reliability, c.source_text, c.source_slug, c.locator, c.note, c.accessed,
      c.wikidata_item, c.url, c.assumed_by, c.assumed_by_name, c.outdated, c.pending IS NOT NULL AS pending FROM citation_status c
    WHERE c.entity_type = $1 AND c.entity_id = $2 AND c.field IS NOT NULL ORDER BY c.reliability DESC NULLS LAST, c.id`, [type, id]);
  const byField = {};
  for (const r of await shortForms(db, rows)) (byField[r.field] ||= []).push(r);
  return byField;
}
async function forRelationships(db, ids) {
  if (!ids.length) return {};
  const { rows } = await db.query(`SELECT c.id, c.relationship_id, c.reliability, c.source_text, c.source_slug, c.locator, c.note,
      c.accessed, c.wikidata_item, c.url, c.assumed_by, c.assumed_by_name, false AS outdated, false AS pending FROM citation_status c
    WHERE c.relationship_id = ANY ($1::bigint[]) ORDER BY c.reliability DESC NULLS LAST, c.id`, [ids]);
  const byRel = {};
  for (const r of await shortForms(db, rows)) (byRel[r.relationship_id] ||= []).push(r);
  return byRel;
}
async function forProvenance(db, ids) {
  if (!ids.length) return {};
  const { rows } = await db.query(`SELECT c.id, c.provenance_id, c.reliability, c.source_text, c.source_slug, c.locator, c.note,
      c.accessed, c.wikidata_item, c.url, c.assumed_by, c.assumed_by_name, false AS outdated, false AS pending FROM citation_status c
    WHERE c.provenance_id = ANY ($1::bigint[]) ORDER BY c.reliability DESC NULLS LAST, c.id`, [ids]);
  const byStep = {};
  for (const r of await shortForms(db, rows)) (byStep[r.provenance_id] ||= []).push(r);
  return byStep;
}

async function forNames(db, ids) {  // other names (152): rows of entry_names
  if (!ids.length) return {};
  const { rows } = await db.query(`SELECT c.id, c.name_id, c.reliability, c.source_text, c.source_slug, c.locator, c.note,
      c.accessed, c.wikidata_item, c.url, c.assumed_by, c.assumed_by_name, false AS outdated, false AS pending FROM citation_status c
    WHERE c.name_id = ANY ($1::bigint[]) ORDER BY c.reliability DESC NULLS LAST, c.id`, [ids]);
  const byName = {};
  for (const r of await shortForms(db, rows)) (byName[r.name_id] ||= []).push(r);
  return byName;
}

// sources of names not published yet (190), by the name's text
async function forWaitingNames(db, type, id) {
  const { rows } = await db.query(`SELECT c.id, c.pending->>'__name' AS name_text, c.reliability, c.source_text, c.source_slug, c.locator, c.note,
      c.accessed, c.wikidata_item, c.url, c.assumed_by, c.assumed_by_name, false AS outdated, true AS pending FROM citation_status c
    WHERE c.entity_type = $1 AND c.entity_id = $2 AND c.field IS NULL ORDER BY c.reliability DESC NULLS LAST, c.id`, [type, id]);
  const byText = {};
  for (const r of await shortForms(db, rows)) (byText[r.name_text] ||= []).push(r);
  return byText;
}

async function forNumbers(db, ids) {  // further numbers of an artwork (081)
  if (!ids.length) return {};
  const { rows } = await db.query(`SELECT c.id, c.number_id, c.reliability, c.source_text, c.source_slug, c.locator, c.note,
      c.accessed, c.wikidata_item, c.url, c.assumed_by, c.assumed_by_name, false AS outdated, false AS pending FROM citation_status c
    WHERE c.number_id = ANY ($1::bigint[]) ORDER BY c.reliability DESC NULLS LAST, c.id`, [ids]);
  const byNumber = {};
  for (const r of await shortForms(db, rows)) (byNumber[r.number_id] ||= []).push(r);
  return byNumber;
}

async function forAttributions(db, ids) {  // attributions of an artwork (278)
  if (!ids.length) return {};
  const { rows } = await db.query(`SELECT c.id, c.attribution_id, c.reliability, c.source_text, c.source_slug, c.locator, c.note,
      c.accessed, c.wikidata_item, c.url, c.assumed_by, c.assumed_by_name, false AS outdated, false AS pending FROM citation_status c
    WHERE c.attribution_id = ANY ($1::bigint[]) ORDER BY c.reliability DESC NULLS LAST, c.id`, [ids]);
  const byAttribution = {};
  for (const r of await shortForms(db, rows)) (byAttribution[r.attribution_id] ||= []).push(r);
  return byAttribution;
}

// The "Sources" box of the relationship and provenance forms: one free-text citation per line (050). Lines that stay
// keep their citation, removed ones go, new ones are added.
async function syncText(db, target, lines) {
  const col = target.relationship ? 'relationship_id' : 'provenance_id';
  const id = target.relationship || target.provenance;
  const want = [...new Set((lines || []).map((l) => String(l).trim()).filter(Boolean))];
  await db.query(`DELETE FROM citations WHERE ${col} = $1 AND text IS NOT NULL AND text <> ALL ($2::text[])`, [id, want]);
  for (const line of want) {
    await db.query(`INSERT INTO citations (${col}, text) SELECT $1, $2
      WHERE NOT EXISTS (SELECT 1 FROM citations WHERE ${col} = $1 AND text = $2)`, [id, line]);
  }
}

// Add a citation from the form on an entry's page: target (type + id + field, or relationship id), a source of the
// bibliography (slug), page/locator, note. The value is recorded as it is now — unless `pending` (the edit page: the
// field's form values in the working copy differ from the published ones): then it waits for them to be published.
async function add(db, body, userId, { pending = null, pendingByField = null } = {}) {
  const text = (k) => String(body[k] ?? '').trim() || null;
  // the source: a quick-select chip (button name=source) or the field — both arrive as "source"; the chosen one wins
  let sourceSlug = [].concat(body.source ?? []).map((x) => String(x).trim()).filter(Boolean).pop() || null;
  const free = text('text');
  let url = text('url');
  // a quick-select chip: a recent citation — the same source and the same page (a page typed now wins)
  if (/^\d+$/.test(String(body.pick || ''))) {
    const { rows } = await db.query(`SELECT b.slug, c.url FROM citations c JOIN bibliography b ON b.id = c.source_id WHERE c.id = $1`, [body.pick]);
    if (!rows.length) throw new CitationError('That source is not in the list any more — pick it again in the field.');
    sourceSlug = rows[0].slug;
    if (!url) url = rows[0].url;
  }
  if (url && !/^https?:\/\/[^\s/]+\.[^\s]+$/.test(url)) throw new CitationError('Link: a web address (https://…).');
  // an assumption (255): no source says it — this account concludes it; the reasoning goes in `note`
  const assumption = text('assumption');
  if (assumption) {
    if (sourceSlug || free || url) throw new CitationError('An assumption stands on its own — add the source separately, or leave the link and source fields empty.');
    return addAssumption(db, body, assumption, userId);
  }
  if (!sourceSlug && !free && !url) throw new CitationError('Paste the link of the page, pick a source of the bibliography — or describe the source in words.');
  let sourceId = null;
  if (sourceSlug) {
    sourceId = (await db.query('SELECT entity_id($1, $2) AS id', ['source', sourceSlug])).rows[0].id;
    if (sourceId === null) throw new CitationError(`Source “${sourceSlug}” does not exist — pick one from the suggestions.`);
  } else if (url && !free) {
    sourceId = await websiteSource(db, url, text('site'));
  }
  let accessed = text('accessed');
  if (accessed && !/^\d{4}-\d{2}-\d{2}$/.test(accessed)) throw new CitationError('Accessed: a date like 2026-10-08.');
  if (url && !accessed) accessed = new Date().toISOString().slice(0, 10);  // a web page: consulted today
  const common = [sourceId, sourceId ? null : free, text('locator'), text('note'), accessed, url, userId];
  // a source cites a piece of information once (143, index citations_one_per_source): two passages go into one note
  const already = async (where, params) => sourceId !== null
    && (await db.query(`SELECT 1 FROM citations WHERE source_id = $1 AND ${where}`, [sourceId, ...params])).rows.length > 0;
  const twice = async () => {
    const { rows: [b] } = await db.query('SELECT coalesce(siglum, name) AS name FROM bibliography WHERE id = $1', [sourceId]);
    return new CitationError(`${b ? b.name : 'This source'} is already a source here — a source is cited once. To add a page or a quote, remove that citation and add it again with both.`);
  };
  for (const [key, col] of [['relationship', 'relationship_id'], ['provenance', 'provenance_id'], ['number', 'number_id'], ['name', 'name_id'], ['attribution', 'attribution_id']]) {
    if (!text(key)) continue;
    if (await already(`${col} = $2`, [text(key)])) throw await twice();
    await db.query(`INSERT INTO citations (${col}, source_id, text, locator, note, accessed, url, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [text(key), ...common]);
    return;
  }
  // a name not published yet (190): waits for its row of entry_names — or takes the row when there is one already
  if (text('name_text')) {
    const nameText = text('name_text');
    const { rows: [row] } = await db.query('SELECT id FROM entry_names WHERE entity_type = $1::entity_type AND entity_id = $2 AND text = $3 ORDER BY position LIMIT 1',
      [text('type'), text('id'), nameText]);
    if (row) return add(db, { ...body, name: String(row.id), name_text: '' }, userId);
    if (await already('entity_type = $2::entity_type AND entity_id = $3 AND name_text = $4', [text('type'), text('id'), nameText])) throw await twice();
    await db.query(`INSERT INTO citations (entity_type, entity_id, name_text, pending, source_id, text, locator, note, accessed, url, created_by)
      VALUES ($1, $2, $3, jsonb_build_object('__name', $3::text), $4, $5, $6, $7, $8, $9, $10)`, [text('type'), text('id'), nameText, ...common]);
    return;
  }
  // the field — and the others ticked under "also for" (one museum page backs the date, the size, the medium …)
  let fields = [...new Set([text('field'), ...[].concat(body.also ?? []).map(String)].filter(Boolean))];
  const citedHere = async (field) => already('entity_type = $2::entity_type AND entity_id = $3 AND field = $4', [text('type'), text('id'), field]);
  if (text('field') && await citedHere(text('field'))) throw await twice();
  // "also for" fields that cite it already: left as they are
  const open = [];
  for (const f of fields) if (f === text('field') || !(await citedHere(f))) open.push(f);
  fields = open;
  for (const field of fields) {
    const waiting = pendingByField ? pendingByField[field] || null : field === text('field') ? pending : null;
    const { rowCount } = await db.query(`
      INSERT INTO citations (entity_type, entity_id, field, source_id, text, locator, note, accessed, url, created_by, cited_value, pending)
      SELECT f.entity_type, er.id, f.field, $4, $5, $6, $7, $8, $9, $10, CASE WHEN $11::jsonb IS NULL THEN field_value(er.r, f.cols) END, $11::jsonb
      FROM citable_fields f JOIN entity_rows er ON er.type = f.entity_type AND er.id = $2
      WHERE f.entity_type = $1::entity_type AND f.field = $3`,
    [text('type'), text('id'), field, ...common, waiting ? JSON.stringify(waiting) : null]);
    if (!rowCount) throw new CitationError(`“${field}” takes no source.`);
  }
  return fields;
}

// One assumption per account and target (index citations_one_assumption): a second one replaces the reasoning.
async function addAssumption(db, body, reasoning, userId) {
  const text = (k) => String(body[k] ?? '').trim() || null;
  if (!userId) throw new CitationError('An assumption needs an account to say whose it is.');
  for (const [key, col] of [['relationship', 'relationship_id'], ['provenance', 'provenance_id'], ['number', 'number_id'], ['name', 'name_id'], ['attribution', 'attribution_id']]) {
    if (!text(key)) continue;
    const { rowCount } = await db.query(`UPDATE citations SET note = $2, updated_at = now() WHERE ${col} = $1 AND assumed_by = $3`, [text(key), reasoning, userId]);
    if (!rowCount) await db.query(`INSERT INTO citations (${col}, assumed_by, note, created_by) VALUES ($1, $3, $2, $3)`, [text(key), reasoning, userId]);
    return;
  }
  if (text('name_text')) throw new CitationError('Publish the name first — then add the assumption to it.');
  const field = text('field');
  const { rowCount } = await db.query(`UPDATE citations c SET note = $4, updated_at = now(), cited_value = field_value(er.r, f.cols)
      FROM citable_fields f, entity_rows er WHERE f.entity_type = c.entity_type AND f.field = c.field AND er.type = c.entity_type AND er.id = c.entity_id
       AND c.entity_type = $1::entity_type AND c.entity_id = $2 AND c.field = $3 AND c.assumed_by = $5`, [text('type'), text('id'), field, reasoning, userId]);
  if (rowCount) return [field];
  const { rowCount: added } = await db.query(`
    INSERT INTO citations (entity_type, entity_id, field, assumed_by, note, created_by, cited_value)
    SELECT f.entity_type, er.id, f.field, $5, $4, $5, field_value(er.r, f.cols)
    FROM citable_fields f JOIN entity_rows er ON er.type = f.entity_type AND er.id = $2
    WHERE f.entity_type = $1::entity_type AND f.field = $3`, [text('type'), text('id'), field, reasoning, userId]);
  if (!added) throw new CitationError(`“${field}” takes no source.`);
  return [field];
}

async function byId(db, id) {
  if (!/^\d+$/.test(String(id))) return null;
  return (await db.query('SELECT * FROM citations WHERE id = $1', [id])).rows[0] || null;
}
async function remove(db, id) { await db.query('DELETE FROM citations WHERE id = $1', [id]); }
// "Yes, it still does": the source was checked against the changed value — the value now is the cited one (the same
// field_value() as settle(); citation_status compares with it), and a dated source (a web page, Wikidata) was
// accessed today.
async function confirm(db, id) {
  await db.query(`UPDATE citations c SET cited_value = field_value(er.r, f.cols),
      accessed = CASE WHEN c.accessed IS NOT NULL THEN current_date ELSE c.accessed END, updated_at = now()
    FROM citable_fields f, entity_rows er WHERE c.id = $1 AND c.pending IS NULL
      AND (f.entity_type, f.field) = (c.entity_type, c.field) AND (er.type, er.id) = (c.entity_type, c.entity_id)`, [id]);
}

// A pasted link → the bibliography source of its website: ours for that host if we have one (kind web, its url on
// the same host), else a new one — named as given, else after the host — reliability "institution" (a museum's or
// collection's site; change it on the source if not: "other" for a family tree, a forum …), except the Wikimedia
// projects: "database", as Wikidata and the Wikipedia articles of the bibliography (197).
async function websiteSource(db, url, site) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const { rows } = await db.query(`SELECT id FROM bibliography WHERE kind = 'web' AND url IS NOT NULL
    AND regexp_replace(substring(url FROM '^https?://([^/:]+)'), '^www\.', '') = $1 ORDER BY id LIMIT 1`, [host]);
  if (rows.length) return rows[0].id;
  const name = (site || host).slice(0, 200);
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'website';
  let slug = base;
  for (let i = 2; (await db.query('SELECT 1 FROM bibliography WHERE slug = $1', [slug])).rows.length; i += 1) slug = `${base}-${i}`;
  const level = /(^|\.)(wikipedia|wikimedia|wikidata|wikisource)\.org$/i.test(host) ? 'database' : 'institution';
  const ins = await db.query(`INSERT INTO bibliography (slug, kind, name, siglum, url, reliability) VALUES ($1, 'web', $2, $2, $3, $4) RETURNING id`,
    [slug, name, `${new URL(url).protocol}//${new URL(url).host}/`, level]);
  return ins.rows[0].id;
}

// ── Wikidata ──────────────────────────────────────────────────────────────────────────────────────────────────
// The fields a Wikidata application took (wikidata.apply → cites: [{field, form}]), as citations to be settled:
// for an existing entry rows with `pending` (the form values expected on publish); for a new one the same list
// travels in the form (wd.cite) and is settled after Create.
// Names are cited one by one (239): a source for "the names" goes to each name of the entry — its rows in entry_names
// (all, or those whose text is in `texts`); a name not published yet (its text in a working copy) gets a waiting source
// on its text (190, moved to the row by a trigger). cite: {source_id | wikidata_item | text, url, locator, note}.
// Not twice: a name its source cites already keeps that citation (143).
async function citeNames(db, type, id, cite, { texts = null, waiting = false, userId = null } = {}) {
  const same = `((c.source_id IS NOT NULL AND o.source_id = c.source_id) OR (c.wikidata_item IS NOT NULL AND o.wikidata_item = c.wikidata_item)
    OR (c.text IS NOT NULL AND o.text = c.text))`;
  const vals = [cite.source_id ?? null, cite.wikidata_item ?? null, cite.text ?? null, cite.url ?? null, cite.locator ?? null, cite.note ?? null, userId];
  if (waiting) {
    for (const t of [...new Set((texts || []).map((x) => String(x).trim()).filter(Boolean))]) {
      await db.query(`INSERT INTO citations (entity_type, entity_id, name_text, source_id, wikidata_item, text, url, locator, note, accessed, pending, created_by)
        SELECT $8::entity_type, $9, $10, c.source_id, c.wikidata_item, c.text, $4, $5, $6, current_date, jsonb_build_object('__name', $10::text), $7
          FROM (SELECT $1::bigint AS source_id, $2::text AS wikidata_item, $3::text AS text) c
         WHERE NOT EXISTS (SELECT 1 FROM citations o WHERE o.entity_type = $8::entity_type AND o.entity_id = $9 AND o.name_text = $10 AND ${same})
           AND NOT EXISTS (SELECT 1 FROM citations o JOIN entry_names n ON n.id = o.name_id
                            WHERE n.entity_type = $8::entity_type AND n.entity_id = $9 AND n.text = $10 AND ${same})`, [...vals, type, id, t]);
    }
    return;
  }
  await db.query(`INSERT INTO citations (name_id, source_id, wikidata_item, text, url, locator, note, accessed, created_by)
    SELECT n.id, c.source_id, c.wikidata_item, c.text, $4, $5, $6, current_date, $7
      FROM entry_names n, (SELECT $1::bigint AS source_id, $2::text AS wikidata_item, $3::text AS text) c
     WHERE n.entity_type = $8::entity_type AND n.entity_id = $9 AND ($10::text[] IS NULL OR n.text = ANY ($10::text[]))
       AND NOT EXISTS (SELECT 1 FROM citations o WHERE o.name_id = n.id AND ${same})`, [...vals, type, id, texts]);
}
// the names in a form's "f.names" (lines "text | lang | role | …")
const formNames = (form) => String((form || {})['f.names'] || '').split('\n').map((l) => l.split('|')[0].trim()).filter(Boolean);

async function pendingFromWikidata(db, type, id, qid, cites, userId) {
  // the names Wikidata gave (Apply on the edit page): waiting on their texts until published
  for (const c of cites.filter((x) => x.field === 'names')) await citeNames(db, type, id, { wikidata_item: qid }, { texts: formNames(c.form), waiting: true, userId });
  const fields = (await citableFields(db))[type] || {};
  for (const c of cites.filter((x) => x.field in fields)) {
    await db.query(`DELETE FROM citations WHERE entity_type = $1 AND entity_id = $2 AND field = $3 AND pending IS NOT NULL`, [type, id, c.field]);
    await db.query(`INSERT INTO citations (entity_type, entity_id, field, wikidata_item, wikidata_property, accessed, pending, created_by)
      VALUES ($1, $2, $3, $4, $5, current_date, $6, $7)`, [type, id, c.field, qid, fields[c.field], JSON.stringify(c.form), userId]);
  }
}

// The same for a bibliography source with the record's page (the GND comparison, 053): pending until published.
async function pendingFromSource(db, type, id, sourceSlug, url, cites, userId) {
  const fields = (await citableFields(db))[type] || {};
  const src = (await db.query("SELECT entity_id('source', $1) AS id", [sourceSlug])).rows[0].id;
  if (!src) return;
  for (const c of cites.filter((x) => x.field === 'names')) await citeNames(db, type, id, { source_id: src, url }, { texts: formNames(c.form), waiting: true, userId });
  for (const c of cites.filter((x) => x.field in fields)) {
    await db.query('DELETE FROM citations WHERE entity_type = $1 AND entity_id = $2 AND field = $3 AND pending IS NOT NULL AND source_id = $4', [type, id, c.field, src]);
    // cited by that source already (a published citation): it stays the one (143) — if the value changes, it shows as outdated
    await db.query(`INSERT INTO citations (entity_type, entity_id, field, source_id, url, accessed, pending, created_by)
      SELECT $1, $2, $3, $4, $5, current_date, $6, $7
      WHERE NOT EXISTS (SELECT 1 FROM citations WHERE entity_type = $1 AND entity_id = $2 AND field = $3 AND source_id = $4)`,
    [type, id, c.field, src, url, JSON.stringify(c.form), userId]);
  }
}
// Fields where that source agrees with our value: cited as they are (unless it is cited there already).
async function citeAgreeingSource(db, type, id, sourceSlug, url, fieldNames, userId) {
  if (fieldNames.includes('names')) {   // the names agree: each name (239)
    const src = (await db.query("SELECT entity_id('source', $1) AS id", [sourceSlug])).rows[0].id;
    if (src) await citeNames(db, type, id, { source_id: src, url }, { userId });
  }
  await db.query(`INSERT INTO citations (entity_type, entity_id, field, source_id, url, accessed, cited_value, created_by)
    SELECT f.entity_type, er.id, f.field, b.id, $4, current_date, field_value(er.r, f.cols), $5
    FROM citable_fields f JOIN entity_rows er ON er.type = f.entity_type AND er.id = $2 JOIN bibliography b ON b.slug = $3
    WHERE f.entity_type = $1::entity_type AND f.field = ANY ($6::text[]) AND field_value(er.r, f.cols) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM citations c WHERE (c.entity_type, c.entity_id, c.field) = (f.entity_type, er.id, f.field) AND c.source_id = b.id)`,
  [type, id, sourceSlug, url, userId, fieldNames]);
}
async function citeRelationshipFromSource(db, relId, sourceSlug, url) {
  // (not twice: the Enrich page may offer the same relationship from two sources)
  await db.query(`INSERT INTO citations (relationship_id, source_id, url, accessed) SELECT $1, b.id, $3, current_date FROM bibliography b
    WHERE b.slug = $2 AND NOT EXISTS (SELECT 1 FROM citations c WHERE c.relationship_id = $1 AND c.source_id = b.id)`, [relId, sourceSlug, url]);
}

const sameForm = (expected, body) => Object.entries(expected).every(([k, v]) => String(body[k] ?? '').trim() === String(v ?? '').trim());

// After a save (saveEntity): pending citations of this entry whose expected values were published are settled (the
// value recorded now), the others dropped (the value was changed before publishing — not Wikidata's any more).
// A new entry: the citations of wd.cite whose values were kept.
async function settle(db, type, id, body, userId) {
  const { rows } = await db.query('SELECT id, pending, name_text FROM citations WHERE entity_type = $1 AND entity_id = $2 AND pending IS NOT NULL', [type, id]);
  for (const c of rows) {
    // a name's waiting source (190): its row was made on this save (the trigger moved it) — else the name is gone
    if (c.name_text !== null) await db.query('DELETE FROM citations WHERE id = $1', [c.id]);
    else if (sameForm(c.pending, body)) {
      await db.query(`UPDATE citations c SET pending = NULL, cited_value = field_value(er.r, f.cols)
        FROM citable_fields f, entity_rows er WHERE c.id = $1 AND (f.entity_type, f.field) = (c.entity_type, c.field)
          AND (er.type, er.id) = (c.entity_type, c.entity_id)`, [c.id]);
    } else await db.query('DELETE FROM citations WHERE id = $1', [c.id]);
  }
  let wd = null;
  try { wd = body['wd.cite'] ? JSON.parse(String(body['wd.cite'])) : null; } catch { wd = null; }
  if (!wd || !/^Q\d+$/.test(wd.qid || '') || !Array.isArray(wd.cites)) return;
  const fields = (await citableFields(db))[type] || {};
  // the names taken from Wikidata (as they were kept): each name (239)
  for (const c of wd.cites.filter((x) => x && x.field === 'names' && x.form && sameForm(x.form, body))) {
    await citeNames(db, type, id, { wikidata_item: wd.qid }, { texts: formNames(c.form), userId });
  }
  for (const c of wd.cites.filter((x) => x && x.field in fields && x.form && sameForm(x.form, body))) {
    await db.query(`INSERT INTO citations (entity_type, entity_id, field, wikidata_item, wikidata_property, accessed, cited_value, created_by)
      SELECT f.entity_type, er.id, f.field, $3, f.wikidata_property, current_date, field_value(er.r, f.cols), $4
      FROM citable_fields f JOIN entity_rows er ON er.type = f.entity_type AND er.id = $2
      WHERE f.entity_type = $1::entity_type AND f.field = $5 AND field_value(er.r, f.cols) IS NOT NULL`, [type, id, wd.qid, userId, c.field]);
  }
}

// A new entry's own source (the "Source" section of the new-entry form, cite.*): one source for every field the
// entry was created with — a museum page backs the title, the date, the medium, the size. Wikidata's citations of the
// same fields stay beside it. A source that can't be used throws CitationError, and the entry is not created.
async function citeNew(db, type, id, body, userId) {
  const v = (k) => [].concat(body[`cite.${k}`] ?? []).map((x) => String(x).trim()).filter(Boolean).pop() || '';
  if (!['url', 'source', 'text'].some((k) => v(k))) return [];
  const { rows } = await db.query(`
    SELECT f.field FROM citable_fields f JOIN entity_rows er ON er.type = f.entity_type AND er.id = $2
    WHERE f.entity_type = $1::entity_type AND field_value(er.r, f.cols) IS NOT NULL ORDER BY f.position`, [type, id]);
  const hasNames = (await db.query('SELECT 1 FROM entry_names WHERE entity_type = $1 AND entity_id = $2 LIMIT 1', [type, id])).rows.length > 0;
  if (!rows.length && !hasNames) return [];
  const out = rows.length ? await add(db, { type, id, field: rows[0].field, also: rows.slice(1).map((r) => r.field),
    url: v('url'), source: v('source'), locator: v('locator'), note: v('note'), text: v('text') }, userId) : [];
  // its names too, each with that source (239) — as the citation just made for the first field has it
  if (hasNames && rows.length) {
    const { rows: [c] } = await db.query(`SELECT source_id, wikidata_item, text, url, locator, note FROM citations
      WHERE entity_type = $1 AND entity_id = $2 AND field = $3 ORDER BY id DESC LIMIT 1`, [type, id, rows[0].field]);
    if (c) await citeNames(db, type, id, c, { userId });
  }
  return out;
}

// The "Source" section of the new-entry form: a page's link, a source of the bibliography (typed, or one used
// recently — the source only, the page differs per entry), page or number, a note. values: the posted cite.* (after an error).
function newEntrySection(recent = [], values = {}) {
  const val = (k) => values[`cite.${k}`] ?? '';
  const sources = [...new Map(recent.map((r) => [r.slug, r])).values()];
  return html`<section class="form-section" id="sec-source"><h2 class="form-section-title">Source</h2>
    <p class="hint">Optional: where the details above come from. It is added as the source of every field you fill in —
      later you can change it per field with the markers on the entry's page.</p>
    <div class="field"><label for="cite-url">Link of the page</label>
      <input id="cite-url" name="cite.url" type="url" value="${val('url')}" placeholder="https://collection.kunsthaus.ch/de/collection/item/…">
      <div class="hint">The website becomes a source of the bibliography (or the one we have for that site is used) — with this page and today's date.</div></div>
    <div class="field"><label for="cite-source">… or a source of the bibliography</label>
      <input id="cite-source" name="cite.source" data-lookup="source" autocomplete="off" value="${val('source')}" placeholder="start typing: Busch 1993, Kunsthaus …">
      ${sources.length ? html`<div class="cite-recent"><span class="small muted">Used recently:</span>
        ${sources.map((r) => html`<label class="choice cite-chip cite-chip-${r.reliability}"><input type="radio" name="cite.source" value="${r.slug}"${val('source') === r.slug ? ' checked' : ''}> ${r.label}</label>`)}</div>` : ''}</div>
    <div class="field-pair"><div class="field"><label for="cite-locator">Page, catalogue no.</label><input id="cite-locator" name="cite.locator" value="${val('locator')}" placeholder="45 · Kat.-Nr. 12"></div>
      <div class="field"><label for="cite-note">Note</label><input id="cite-note" name="cite.note" value="${val('note')}" placeholder="optional"></div></div>
    <div class="field"><label for="cite-text">Or in words — a note, not a bibliography entry</label><input id="cite-text" name="cite.text" value="${val('text')}" placeholder="e.g. letter to Theo, 1888"></div>
  </section>`;
}

// An entry created from Wikidata in one go (a missing target, a city): every field it has comes from that item.
async function citeAllFromWikidata(db, type, id, qid, userId = null) {
  if (!/^Q\d+$/.test(qid || '')) return;
  await citeNames(db, type, id, { wikidata_item: qid }, { userId });   // its names (239)
  await db.query(`INSERT INTO citations (entity_type, entity_id, field, wikidata_item, wikidata_property, accessed, cited_value, created_by)
    SELECT f.entity_type, er.id, f.field, $3, f.wikidata_property, current_date, field_value(er.r, f.cols), $4
    FROM citable_fields f JOIN entity_rows er ON er.type = f.entity_type AND er.id = $2
    WHERE f.entity_type = $1::entity_type AND field_value(er.r, f.cols) IS NOT NULL`, [type, id, qid, userId]);
}

// Fields where Wikidata has the same value as we do: cited as they are (unless Wikidata is cited there already).
async function citeAgreeing(db, type, id, qid, fields, userId = null) {
  if (!/^Q\d+$/.test(qid || '')) return;
  if (fields.includes('names')) await citeNames(db, type, id, { wikidata_item: qid }, { userId });   // the names agree: each (239)
  await db.query(`INSERT INTO citations (entity_type, entity_id, field, wikidata_item, wikidata_property, accessed, cited_value, created_by)
    SELECT f.entity_type, er.id, f.field, $3, f.wikidata_property, current_date, field_value(er.r, f.cols), $4
    FROM citable_fields f JOIN entity_rows er ON er.type = f.entity_type AND er.id = $2
    WHERE f.entity_type = $1::entity_type AND f.field = ANY ($5::text[]) AND field_value(er.r, f.cols) IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM citations c WHERE (c.entity_type, c.entity_id, c.field) = (f.entity_type, er.id, f.field)
                                                 AND c.wikidata_item = $3)`, [type, id, qid, userId, fields]);
}

async function citeRelationshipFromWikidata(db, relId, qid, property) {
  // (not twice: "cite Wikidata for it" on a relationship it already cites)
  await db.query(`INSERT INTO citations (relationship_id, wikidata_item, wikidata_property, accessed) SELECT $1, $2, $3, current_date
    WHERE NOT EXISTS (SELECT 1 FROM citations WHERE relationship_id = $1 AND wikidata_item = $2)`,
  [relId, qid, /^P\d+$/.test(property || '') ? property : null]);
}

// ── display ─────────────────────────────────────────────────────────────────────────────────────────────────────
// The sources used recently — by this user anywhere, and on this entry by anyone — for the quick select in every
// dialog: one click adds one. → [{slug, label, reliability}]
async function recentSources(db, userId, type = null, id = null) {
  // One chip per source *and page*: a website source (a museum's online collection) is cited with the object's page
  // (url) — the chip brings that page back, not just the website. DISTINCT ON keeps the latest citation of each
  // (source, page); `pick` is its id — the chip sends it, the server copies source and page from it.
  const { rows } = await db.query(`
    SELECT x.pick, x.url, b.slug, coalesce(b.siglum, b.name) AS label, source_reliability(b)::text AS reliability
    FROM (SELECT DISTINCT ON (c.source_id, coalesce(c.url, '')) c.id AS pick, c.source_id, c.url, c.created_at,
                 (c.entity_type = $2::entity_type AND c.entity_id = $3) AS here
            FROM citations c WHERE c.source_id IS NOT NULL AND (c.created_by = $1 OR (c.entity_type = $2::entity_type AND c.entity_id = $3))
           ORDER BY c.source_id, coalesce(c.url, ''), c.created_at DESC) x
    JOIN bibliography b ON b.id = x.source_id
    ORDER BY x.here DESC NULLS LAST, x.created_at DESC LIMIT 12`, [userId, type, id]);
  if (!rows.length) return rows;
  const sigla = await catalogueOf(db);  // the generated short references ("Busch 1993") where no own one is set
  // a source without authors and year has the siglum "Anon. o. J.c" — useless on a chip: its title instead
  const anon = require('../bibliography').T.anon;
  return rows.map((r) => {
    const s = (sigla.get(r.slug) || {}).siglum;
    return { ...r, label: s && !s.startsWith(anon) ? s : r.label };
  });
}
// "collection.kunsthaus.ch/…/item/752012" — the end of a page's address, enough to tell the pages of one site apart
const pageOf = (url) => {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts.length ? `…/${parts.slice(-2).join('/')}` : u.host;
  } catch { return url; }
};
async function catalogueOf(db) { return require('../bibliography').loadCatalogue(db); }  // lazy: bibliography.js is only needed here

// cited: the slugs of the sources this marker cites already — their chips are disabled (a source cites once, 143)
function recentChips(recent = [], cited = []) {
  return html`<div class="cite-recent">${recent.length ? html`<span class="small muted">Used recently — one click adds it (with the page no. above):</span>
    ${recent.map((r) => (cited.includes(r.slug)
      ? html`<button type="button" class="cite-chip cite-chip-${r.reliability} cite-chip-used" data-slug="${r.slug}" disabled title="already a source here">${r.label} ✓</button>`
      : html`<button class="cite-chip cite-chip-${r.reliability}" data-slug="${r.slug}" name="pick" value="${r.pick}" title="${r.url ? `${r.url} — ` : ''}${BADGE_TITLE[r.reliability] || ''}">${r.label}${r.url ? html` <span class="cite-chip-page">${pageOf(r.url)}</span>` : ''}</button>`))}` : ''}</div>`;
}

// Next to a value: one badge per kind of source (W M L P), "+" when there is none; a click opens the dialog with the
// list and a form to add one. target: { type, id, field } or { relationship } or { provenance } or { number } or { name },
// with its label.
// key / label (data-cite-*): which marker it is, so the page can replace just this one after an add or a remove
// (editor/sortable.js — no reload). edit: on the edit page (rendered after the entry's form; a button with the same
// badges goes next to the field's label, and `expect` gets the field's form values on submit).
const keyOf = (target) => (target.relationship ? `rel:${target.relationship}` : target.provenance ? `prov:${target.provenance}`
  : target.number ? `num:${target.number}` : target.name ? `name:${target.name}` : target.attribution ? `attr:${target.attribution}`
  : target.nameText ? `pname:${encodeURIComponent(target.nameText)}` : `field:${target.field}`);
function badges(cites = []) {
  // every logged source shows its kind — also one still in the working copy (dotted: becomes a citation on Publish),
  // so a value with sources never looks like one without ("+" only when there is none at all)
  const kinds = [...new Set(cites.map(kindOf))];
  const onlyPending = (k) => cites.filter((c) => kindOf(c) === k).every((c) => c.pending);
  const outdated = cites.some((c) => c.outdated);
  return html`${kinds.length ? kinds.map((k) => (onlyPending(k)
    ? html`<span class="cite-badge cite-${k} cite-pending" title="${BADGE_TITLE[k]} — not published yet: becomes a citation when the value is published">${BADGE[k]}</span>`
    : html`<span class="cite-badge cite-${k}" title="${BADGE_TITLE[k]} — click to see or add sources">${BADGE[k]}</span>`))
    : html`<span class="cite-badge cite-none" title="no source yet — click to add one">+</span>`}${outdated ? html`<span class="cite-badge cite-outdated" title="changed since cited">!</span>` : ''}`;
}
// A button with a marker's badges where the marker itself can't stand (inside the entry's form on the edit page — its
// dialog holds a form of its own and sits after the entry's form): a click opens that dialog (editor/cites.js).
const trigger = (cites = [], target) => html`<button type="button" class="cite-trigger" data-for-key="${keyOf(target)}" aria-label="sources of ${target.label || 'this'}">${badges(cites)}</button>`;

function marker(cites = [], target, back, { edit = false, recent = [] } = {}) {
  const what = target.label || 'this';
  const cited = [...new Set(cites.filter((c) => c.source_slug).map((c) => c.source_slug))];   // offered no more (143)
  return html`<details class="cite${edit ? ' cite-edit' : ''}" data-cite-key="${keyOf(target)}" data-cite-label="${what}"${edit ? html` data-cite-field="${target.field}" data-cite-edit="1"` : ''}><summary aria-label="sources of ${what}">${badges(cites)}</summary>
    <div class="cite-panel" role="dialog" aria-label="Sources of ${what}">
      <div class="cite-head"><b>Sources of ${what}</b><button type="button" class="link cite-close" aria-label="close">close ✕</button></div>
      <div class="cite-status small" aria-live="polite"></div>
      ${cites.length ? html`<ul>${cites.map((c) => html`<li><span class="cite-badge cite-${kindOf(c)}" title="${BADGE_TITLE[kindOf(c)]}">${BADGE[kindOf(c)]}</span>
        ${c.wikidata_item ? html`<a href="https://www.wikidata.org/wiki/${c.wikidata_item}" target="_blank" rel="noopener">${c.source_text}</a>`
          : c.source_slug ? html`<a href="/bibliography/${c.source_slug}">${c.source_text}</a>`
          : c.assumed_by ? html`<b>${c.source_text}</b> <span class="muted small">— no source says so</span>` : html`<span>${c.source_text}</span>`}
        ${c.url ? html` <a class="small" href="${c.url}" target="_blank" rel="noopener">page ↗</a>` : ''}
        ${c.accessed ? html`<span class="muted small">· accessed ${c.accessed.toISOString().slice(0, 10)}</span>` : ''}
        ${c.note ? html`<div class="small">${c.assumed_by ? 'Why: ' : ''}${c.note}</div>` : ''}
        ${c.outdated ? html`<div class="small cite-warn">The value changed since — does the source still support it?
          <form method="post" action="/citations/${c.id}/confirm" class="inline cite-confirm"><input type="hidden" name="back" value="${back}"><button class="link small" title="I checked: the source supports the value as it is now${c.accessed ? ' (accessed today)' : ''}">Yes, it still does</button></form>
          <span class="muted">· if not: remove it</span></div>` : ''}
        ${c.pending ? html`<div class="small muted">In the working copy — becomes a citation when published.</div>` : ''}
        <form method="post" action="/citations/${c.id}/delete" class="inline cite-remove"><input type="hidden" name="back" value="${back}"><button class="link small">remove</button></form></li>`)}</ul>`
      : html`<p class="small muted">No source yet.</p>`}
      <form method="post" action="/citations" class="form cite-add">
        ${target.relationship ? html`<input type="hidden" name="relationship" value="${target.relationship}">`
          : target.provenance ? html`<input type="hidden" name="provenance" value="${target.provenance}">`
          : target.number ? html`<input type="hidden" name="number" value="${target.number}">`
          : target.name ? html`<input type="hidden" name="name" value="${target.name}">`
          : target.attribution ? html`<input type="hidden" name="attribution" value="${target.attribution}">`
          : target.nameText ? html`<input type="hidden" name="type" value="${target.type}"><input type="hidden" name="id" value="${target.id}"><input type="hidden" name="name_text" value="${target.nameText}">`
          : html`<input type="hidden" name="type" value="${target.type}"><input type="hidden" name="id" value="${target.id}"><input type="hidden" name="field" value="${target.field}">`}
        <input type="hidden" name="back" value="${back}">
        ${edit ? html`<input type="hidden" name="expect" value="">` : ''}
        <div class="field"><label>Add a source — paste the link of the page</label>
          <input name="url" type="url" placeholder="https://www.vangoghmuseum.nl/en/collection/…" aria-label="link of the page">
          <div class="hint">The website becomes a source of the bibliography (or the one we have for that site is used) — with this page and today's date.</div></div>
        <div class="field"><label>… or a source of the bibliography</label>
          <input name="source" data-lookup="source" data-cited="${cited.join(',')}" autocomplete="off" placeholder="start typing: Busch 1993, Kunsthaus …" aria-label="source of the bibliography">
          <div class="hint">Books, catalogues raisonnés, articles: <a href="/bibliography/new" target="_blank" rel="noopener">create it in the bibliography</a> first.</div></div>
        <div class="field-pair"><div class="field"><label>Page, catalogue no.</label><input name="locator" placeholder="45 · Kat.-Nr. 12" aria-label="page or number"></div>
          <div class="field"><label>Note</label><input name="note" placeholder="optional" aria-label="note"></div></div>
        ${recentChips(recent, cited)}
        ${target.field ? html`<div class="cite-also" hidden></div>` : ''}
        <details class="cite-more"><summary class="small muted">more: website name, accessed date, a source in words</summary>
          <div class="field-pair"><div class="field"><label>Name of the website (new ones)</label><input name="site" placeholder="e.g. Van Gogh Museum, Collection" aria-label="name of the website"></div>
            <div class="field"><label>Accessed</label><input name="accessed" type="date" aria-label="accessed"></div></div>
          <div class="field"><label>Or in words — a note, not a bibliography entry</label><input name="text" placeholder="e.g. letter to Theo, 1888" aria-label="source in words"></div></details>
        <details class="cite-assume"><summary class="small muted">no source: my own assumption …</summary>
          <div class="field"><label>My assumption — why I think so</label>
            <textarea name="assumption" rows="2" placeholder="e.g. style and technique match the workshops of the capital at that time" aria-label="my assumption, with the reasoning"></textarea>
            <div class="hint">For an educated guess no source states. The site shows it as “Assumption by <i>your public name</i>” with this reasoning — never as a source. Leave the fields above empty.</div></div></details>
        <div class="cite-actions"><button class="cite-submit">Add source</button></div>
      </form></div></details>`;
}

module.exports = { citeNames, CitationError, citeNew, newEntrySection, citableFields, forEntity, forRelationships, forProvenance, forNumbers, forAttributions, forNames, forWaitingNames, syncText, add, byId, remove, confirm, pendingFromWikidata, settle,
  pendingFromSource, citeAgreeingSource, citeRelationshipFromSource,
  citeAllFromWikidata, citeAgreeing, citeRelationshipFromWikidata, marker, trigger, recentSources, recentChips, keyOf };
