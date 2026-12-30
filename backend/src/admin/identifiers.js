// ---------------------------------------------------------------------------------------------------------------
// Authority files (migration 053): an entry's numbers in Getty ULAN, the GND, VIAF, SIKART, RKD, the Library of
// Congress — with a link to each record. Added on the entry's page (a number or the record's address: the number is
// taken from the link), or by the Wikidata comparison. One number names one entry (UNIQUE): a clash is a duplicate.
// ---------------------------------------------------------------------------------------------------------------
const { html } = require('./html');

class IdentifierError extends Error {}

let cache = null;
async function authorities(db) {
  if (!cache) cache = (await db.query('SELECT code, name, url_template, pattern, wikidata_property, entity_types::text[] AS types FROM authorities ORDER BY position')).rows;
  return cache;
}
const forType = (list, type) => list.filter((a) => a.types.includes(type));
// Vocabularies (280): a term of ours often only comes close to their concept — the number says how closely
const VOCABULARIES = ['aat', 'tgn', 'iconclass'];
const MATCHES = { exact: 'the same', close: 'close match', broader: 'their concept is broader', narrower: 'their concept is narrower', related: 'related' };
const matchNote = (x) => (x.match && x.match !== 'exact' ? html` <span class="tag small" title="How closely the record matches this entry">${MATCHES[x.match]}</span>` : '');
const matchSelect = (available, form) => (available.some((a) => VOCABULARIES.includes(a.code))
  ? html`<select name="match" aria-label="how closely it matches" title="AAT, TGN, Iconclass: how closely their concept matches this entry"${form ? html` form="${form}"` : ''}>${Object.entries(MATCHES).map(([k, v]) => html`<option value="${k}">${k === 'exact' ? 'exact — the same' : v}</option>`)}</select>` : '');
// a number's slashes stay (ColBase's "tnm/H-4445" is a path, 254); everything else encoded like the API's links
const urlOf = (a, value) => a.url_template.replace('{id}', encodeURIComponent(value).replace(/%2F/gi, '/'));

// The number from what was pasted: the number itself, or a record's web address of that authority
// (d-nb.info/gnd/118559737, portal.dnb.de/…query=nid%3D118559737, getty.edu/vow/…subjectid=500021093, viaf.org/viaf/…).
function numberFrom(code, text) {
  const t = String(text || '').trim();
  let u;
  try { u = new URL(t); } catch { return t; }
  const q = (k) => u.searchParams.get(k);
  const last = u.pathname.split('/').filter(Boolean).pop() || '';
  if (code === 'gnd') return (/(?:^|[=:])nid=?([0-9X-]+)/i.exec(decodeURIComponent(q('query') || '')) || [])[1] || (u.hostname.endsWith('d-nb.info') || u.hostname.endsWith('lobid.org') ? last.replace(/\.json$/, '') : t);
  if (code === 'ulan') return q('subjectid') || (/(500\d{6})/.exec(t) || [])[1] || t;
  if (code === 'wpi') return (/\/artworks\/(\d+)/.exec(u.pathname) || [])[1] || t;  // digitalprojects.wpi.art/artworks/71610[/…]
  // the national museums of Japan (254): colbase.nich.go.jp/collection_items/tnm/H-4445, emuseum…?content_base_id=100198,
  // tnm.jp/…?controller=dtl&colid=H4445
  if (code === 'colbase') return (/\/collection_items\/([a-z]+\/[^/?#]+)/.exec(u.pathname) || [])[1] ? decodeURIComponent(/\/collection_items\/([a-z]+\/[^/?#]+)/.exec(u.pathname)[1]) : t;
  if (code === 'emuseum') return q('content_base_id') || t;
  if (code === 'tnm') return q('colid') || t;
  if (code === 'iconclass') { try { return decodeURIComponent(last); } catch { return last; } }  // iconclass.org/en/95A%28ACHILLES%2921
  if (code === 'sikart') return (/person-(\d+)/.exec(t) || [])[1] || q('id') || (/(\d{6,10})/.exec(t) || [])[1] || t;  // recherche.sik-isea.ch/sik:person-4000055/…
  return last || t;
}

async function list(db, type, id) {
  const all = await authorities(db);
  const { rows } = await db.query('SELECT id, authority, value, match::text FROM entry_identifiers WHERE entity_type = $1 AND entity_id = $2', [type, id]);
  return all.filter((a) => rows.some((r) => r.authority === a.code))
    .map((a) => { const r = rows.find((x) => x.authority === a.code); return { id: r.id, code: a.code, name: a.name, value: r.value, match: r.match, url: urlOf(a, r.value) }; });
}

async function add(db, type, id, body) {
  const code = String(body.authority || '');
  const a = (await authorities(db)).find((x) => x.code === code);
  if (!a) throw new IdentifierError('Pick the reference record (authority) first.');
  const value = numberFrom(code, body.value);
  if (!value) throw new IdentifierError(`${a.name}: the number or the link of the record.`);
  const match = VOCABULARIES.includes(code) && MATCHES[body.match] ? body.match : 'exact';
  // a savepoint: after a failed statement the transaction is aborted — the message needs one more query
  await db.query('SAVEPOINT idf_add');
  try {
    await db.query(`INSERT INTO entry_identifiers (entity_type, entity_id, authority, value, match) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (entity_type, entity_id, authority) DO UPDATE SET value = EXCLUDED.value, match = EXCLUDED.match`, [type, id, code, value, match]);
    await db.query('RELEASE SAVEPOINT idf_add');
  } catch (err) {
    await db.query('ROLLBACK TO SAVEPOINT idf_add');
    throw new IdentifierError(await errorText(db, err, code, value) || err.message);
  }
}

// a Postgres error of this table → a sentence (null: not ours)
async function errorText(db, err, code, value) {
  if (err.constraint === 'entry_identifiers_unique') {
    const { rows } = await db.query(`SELECT e.type::text AS type, e.slug, e.name FROM entry_identifiers i
      JOIN entity_index e ON (e.type, e.id) = (i.entity_type, i.entity_id) WHERE i.authority = $1 AND i.value = $2 AND i.match = 'exact'`, [code, value]);
    return rows.length ? `${value} is already the number of “${rows[0].name}” (${rows[0].type}/${rows[0].slug}) — the same entry twice? (Merge… on its page)` : `${value} is in use already.`;
  }
  if (['entry_identifiers_pattern', 'entry_identifiers_type'].includes(err.constraint)) return err.message;
  return null;
}

async function remove(db, rowId) { await db.query('DELETE FROM entry_identifiers WHERE id = $1', [rowId]); }
async function byId(db, rowId) {
  if (!/^\d+$/.test(String(rowId))) return null;
  return (await db.query('SELECT * FROM entry_identifiers WHERE id = $1', [rowId])).rows[0] || null;
}

const COMPARE = ({ t, e, ids }) => {
  const gnd = ids.find((x) => x.code === 'gnd');
  return html`${gnd ? html`<p><a class="button secondary" href="/${t.folder}/${e.slug}/gnd">Compare with the GND…</a>
      <span class="muted small">dates, places, occupations and relationships from the Deutsche Nationalbibliothek's record — cited as the source</span></p>` : ''}
    ${['artist', 'person'].includes(t.type) ? html`<p><a class="button secondary" href="/${t.folder}/${e.slug}/sikart">${ids.some((x) => x.code === 'sikart') ? 'Compare with SIKART…' : 'Find in SIKART…'}</a>
      <span class="muted small">the lexicon of the Swiss Institute for Art Research (SIK-ISEA): life data, places, Heimatort, GND and VIAF — cited as the source</span></p>` : ''}`;
};

// The entry's page: the records with their links and the comparisons — added and removed right here (2026-12-28;
// they are on the edit page too, marked as saved at once).
function section({ t, e, ids, available = [] }) {
  return html`<section id="reference-records"><h2>Reference records</h2>
    <p class="muted small">The numbers of this ${t.type} in authority files — they say exactly who or what is meant, and lead to curated records.</p>
    ${ids.length ? html`<ul class="identifiers">${ids.map((x) => html`<li><b>${x.name}</b>: <a href="${x.url}" target="_blank" rel="noopener">${x.value} ↗</a>${matchNote(x)}
      <form method="post" action="/identifiers/${x.id}/delete" class="inline"><button class="link small">remove</button></form></li>`)}</ul>`
      : html`<p class="muted small">None yet.</p>`}
    ${COMPARE({ t, e, ids })}
    ${available && available.length ? html`<details class="add-inline"><summary class="button secondary">+ Add a reference record</summary>
      <form method="post" action="/${t.folder}/${e.slug}/identifiers" class="form bar">
        <select name="authority" aria-label="authority">${available.map((a) => html`<option value="${a.code}">${a.name}</option>`)}</select>
        <input name="value" class="grow" placeholder="the number — or paste the link of the record" aria-label="number or link" required>
        ${matchSelect(available)}<button>Add</button></form>
      <div class="hint">Wikidata knows most of them: “Wikidata…” takes them over. Saved at once.</div></details>` : ''}
  </section>`;
}

// The edit page, under the Wikidata id: inside the entry's form, every control names a form of its own (formsAfter) —
// saved at once, never part of the shared working copy (like numbers.js).
function editSection({ e, t, ids, available }) {
  return html`<div id="reference-records" class="identifiers-edit saved-at-once"><h3>Reference records <span class="saved-badge">saved at once — not part of Publish</span></h3>
    <p class="muted small">Numbers in authority files (GND, ULAN, SIKART …; AAT, TGN, Iconclass for terms and places).</p>
    ${ids.length ? html`<ul class="identifiers">${ids.map((x) => html`<li><b>${x.name}</b>: <a href="${x.url}" target="_blank" rel="noopener">${x.value} ↗</a>${matchNote(x)}
      <button class="link small" form="identifiers-delete" formaction="/identifiers/${x.id}/delete?back=edit">remove</button></li>`)}</ul>` : ''}
    ${available.length ? html`<details><summary class="button secondary">+ Add a reference record</summary>
      <div class="form bar">
        <select name="authority" aria-label="authority" form="identifiers-add">${available.map((a) => html`<option value="${a.code}">${a.name}</option>`)}</select>
        <input name="value" class="grow" placeholder="the number — or paste the link of the record" aria-label="number or link" required form="identifiers-add">
        ${matchSelect(available, 'identifiers-add')}<button form="identifiers-add">Add</button></div>
      <div class="hint">Wikidata knows most of them: “Wikidata…” on the entry's page takes them over.</div></details>` : ''}
  </div>`;
}

const formsAfter = (t, e) => html`<form id="identifiers-add" method="post" action="/${t.folder}/${e.slug}/identifiers?back=edit" hidden></form>
  <form id="identifiers-delete" method="post" hidden></form>`;

module.exports = { IdentifierError, VOCABULARIES, MATCHES, authorities, forType, urlOf, numberFrom, list, add, remove, byId, section, editSection, formsAfter, errorText };
