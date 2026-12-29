// ---------------------------------------------------------------------------------------------------------------
// Attributions of an artwork (table artwork_attributions, migration 278): who made it, as someone said, when — the
// current attribution (mirrored in the artwork's Creator and Attribution fields), other readings held today
// (alternative), former and rejected ones, each with a qualifier (workshop of, attributed to …), certainty, who made
// it, when it was held and its sources. Listed on the artwork's page, saved at once like further numbers; edited on a
// page of their own. "Make current" records a reattribution: the current one becomes former.
// The current row and the artwork's fields are kept in step by triggers (278): changing the current row here changes
// the Creator / Attribution fields — so an open working copy is told (collab.changedElsewhere, by the routes).
// ---------------------------------------------------------------------------------------------------------------
const { html } = require('./html');
const { dateToDoc } = require('../content');
const { parseFuzzyDate } = require('../fuzzy-date');
const citations = require('./citations');

class AttributionError extends Error {}

const STATUSES = [['current', 'current'], ['alternative', 'another reading held today'], ['former', 'former'], ['rejected', 'rejected']];
const STATUS_LABEL = { current: 'current', alternative: 'also attributed', former: 'formerly', rejected: 'rejected' };
const CERTAINTY = ['attested', 'probable', 'possible', 'disputed'];

async function qualifiers(db) {
  return (await db.query('SELECT code, label, template, description FROM attribution_qualifiers ORDER BY position, code')).rows;
}

async function list(db, artworkId) {
  const { rows } = await db.query(`
    SELECT x.*, a.slug AS artist_slug, a.name AS artist_name, q.label AS qualifier_label,
           coalesce(x.label, CASE WHEN a.id IS NULL THEN x.maker_text ELSE attribution_text(x.qualifier, a.name) END) AS wording
    FROM artwork_attributions x JOIN attribution_qualifiers q ON q.code = x.qualifier LEFT JOIN artists a ON a.id = x.artist_id
    WHERE x.artwork_id = $1
    ORDER BY array_position(ARRAY['current', 'alternative', 'former', 'rejected'], x.status::text), x.position, x.id`, [artworkId]);
  return rows;
}

async function byId(db, id) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await db.query(`SELECT x.*, a.slug AS artist_slug, a.name AS artist_name, w.slug AS artwork_slug, w.title AS artwork_title
    FROM artwork_attributions x JOIN artworks w ON w.id = x.artwork_id LEFT JOIN artists a ON a.id = x.artist_id WHERE x.id = $1`, [id]);
  return rows[0] || null;
}

// Form → row values. The maker: an artist (picker, slug) or as written. Throws AttributionError.
async function fromForm(db, body) {
  const text = (k) => String(body[k] ?? '').replace(/\r\n/g, '\n').trim() || null;
  const v = {
    artist_id: null, maker_text: null,
    qualifier: text('qualifier') || 'by',
    status: STATUSES.some(([k]) => k === body.status) ? body.status : 'former',
    certainty: CERTAINTY.includes(body.certainty) ? body.certainty : 'attested',
    label: text('label'), attributed_by: text('attributed_by'), period: null, period_label: null, note_md: text('note_md'),
  };
  if (!(await db.query('SELECT 1 FROM attribution_qualifiers WHERE code = $1', [v.qualifier])).rows.length) throw new AttributionError('Qualifier: pick one from the list.');
  const artist = text('artist');
  const maker = text('maker');
  if (artist && maker) throw new AttributionError('Either an artist entry or the maker as written — not both.');
  if (artist) {
    const { rows } = await db.query("SELECT entity_id('artist', $1) AS id", [artist]);
    if (rows[0].id === null) throw new AttributionError(`Artist “${artist}” does not exist — pick one from the suggestions, or write the name under “or as written”.`);
    v.artist_id = rows[0].id;
  } else if (maker) v.maker_text = maker;
  else throw new AttributionError('Who: an artist entry, or the maker as written (“Anonymous, Florentine”, “Reichenau scriptorium”).');
  let d = null;
  try { d = parseFuzzyDate(text('period')); } catch (err) { throw new AttributionError(`When: ${err.message}`); }
  if (d) { v.period = d.range; v.period_label = text('period_label') || d.label; } else v.period_label = text('period_label');
  return v;
}

const COLS = ['artist_id', 'maker_text', 'qualifier', 'status', 'certainty', 'label', 'attributed_by', 'period', 'period_label', 'note_md'];
const CASTS = { status: '::attribution_status', certainty: '::certainty', period: '::daterange' };

// a new current attribution replaces the current one: that one becomes former (a reattribution)
async function demoteCurrent(db, artworkId, exceptId = null) {
  await db.query(`UPDATE artwork_attributions SET status = 'former', position = (SELECT coalesce(max(position) + 1, 0) FROM artwork_attributions WHERE artwork_id = $1)
    WHERE artwork_id = $1 AND status = 'current' AND id IS DISTINCT FROM $2`, [artworkId, exceptId]);
}

async function add(db, artworkId, v) {
  if (v.status === 'current') await demoteCurrent(db, artworkId);
  const { rows } = await db.query(`INSERT INTO artwork_attributions (artwork_id, position, ${COLS.join(', ')})
    VALUES ($1, (SELECT coalesce(max(position) + 1, 0) FROM artwork_attributions WHERE artwork_id = $1), ${COLS.map((c, i) => `$${i + 2}${CASTS[c] || ''}`).join(', ')})
    RETURNING id`, [artworkId, ...COLS.map((c) => v[c])]);
  return rows[0].id;
}

async function update(db, row, v) {
  if (v.status === 'current' && row.status !== 'current') await demoteCurrent(db, row.artwork_id, row.id);
  await db.query(`UPDATE artwork_attributions SET ${COLS.map((c, i) => `${c} = $${i + 2}${CASTS[c] || ''}`).join(', ')} WHERE id = $1`,
    [row.id, ...COLS.map((c) => v[c])]);
}

async function makeCurrent(db, row) {
  if (row.status === 'current') return;
  await demoteCurrent(db, row.artwork_id, row.id);
  await db.query("UPDATE artwork_attributions SET status = 'current' WHERE id = $1", [row.id]);
}

async function remove(db, id) {
  await db.query('DELETE FROM artwork_attributions WHERE id = $1', [id]);
}

function errorText(err) {
  if (err instanceof AttributionError) return err.message;
  if (err.constraint === 'artwork_attributions_one_current') return 'This work has a current attribution already — make this one current with “Make current”, or choose another status.';
  if (err.code === '23503' && /artist/.test(err.message)) return 'That artist is credited here — remove or change the attribution first.';
  return null;
}

const maker = (x) => (x.artist_slug ? html`<a href="/artists/${x.artist_slug}">${x.artist_name}</a>` : html`<span>${x.maker_text}</span>`);
const doubt = (c) => (c && c !== 'attested' ? html` <span class="tag" title="certainty">${c}</span>` : '');
const target = (x) => ({ attribution: x.id, label: `the attribution to ${x.artist_name || x.maker_text}` });

// The form (add on the artwork's page, edit on its own page). qs: the qualifiers.
function fields({ values = {}, qs, idPrefix = 'at' }) {
  const v = (k) => values[k] ?? '';
  const id = (k) => `${idPrefix}-${k}`;
  return html`<div class="field-pair"><div class="field"><label for="${id('artist')}">Artist</label>
        <input id="${id('artist')}" name="artist" value="${v('artist')}" data-lookup="artist" autocomplete="off" placeholder="an artist entry"></div>
      <div class="field"><label for="${id('maker')}">or as written</label>
        <input id="${id('maker')}" name="maker" value="${v('maker')}" placeholder="Anonymous, Florentine · Reichenau scriptorium"></div></div>
    <div class="row">
      <div class="field"><label for="${id('qualifier')}">Qualifier</label><select id="${id('qualifier')}" name="qualifier">
        ${qs.map((q) => html`<option value="${q.code}"${(v('qualifier') || 'by') === q.code ? ' selected' : ''} title="${q.description}">${q.code === 'by' ? 'by (own hand)' : q.label}</option>`)}</select></div>
      <div class="field"><label for="${id('status')}">Status</label><select id="${id('status')}" name="status">
        ${STATUSES.map(([k, l]) => html`<option value="${k}"${(v('status') || 'former') === k ? ' selected' : ''}>${l}</option>`)}</select></div>
      <div class="field"><label for="${id('certainty')}">Certainty</label><select id="${id('certainty')}" name="certainty">
        ${CERTAINTY.map((c) => html`<option${(v('certainty') || 'attested') === c ? ' selected' : ''}>${c}</option>`)}</select></div></div>
    <div class="field-pair"><div class="field"><label for="${id('by')}">Attributed by</label>
        <input id="${id('by')}" name="attributed_by" value="${v('attributed_by')}" placeholder="Rembrandt Research Project · the museum's catalogue 1912">
        <div class="hint">Who made the attribution, as written. Its source goes in the sources marker.</div></div>
      <div class="field"><label for="${id('period')}">When held</label>
        <input id="${id('period')}" name="period" value="${v('period')}" placeholder="1912/1968 · until 1968 · since 1982"></div></div>
    <div class="field"><label for="${id('label')}">As written</label>
      <input id="${id('label')}" name="label" value="${v('label')}" placeholder="(from the qualifier and the name)">
      <div class="hint">Only when the wording should differ from “${'qualifier + name'}” — “Titian and workshop (the landscape)”.</div></div>
    <div class="field"><label for="${id('note')}">Note</label><textarea id="${id('note')}" name="note_md" rows="2" class="md">${v('note_md')}</textarea></div>`;
}

// The artwork's page (entries.js)
function listSection({ e, list, qs, cites = {}, recent = [] }) {
  const back = `/artworks/${e.slug}#attributions`;
  return html`<section id="attributions"><h2>Attributions</h2>
    <p class="muted small">Who made it, as someone said, when. The current attribution is the work's Creator and Attribution
      fields; other readings held today, former and rejected attributions stand beside it — each with its source.</p>
    ${list.length ? html`<div class="table-wrap"><table><thead><tr><th>Status</th><th>Attribution</th><th>By whom, when</th><th></th></tr></thead><tbody>
      ${list.map((x) => html`<tr class="${x.status === 'current' ? 'current' : 'other'}">
        <td><span class="tag${x.status === 'current' ? ' ok' : ''}">${STATUS_LABEL[x.status]}</span></td>
        <td>${x.qualifier !== 'by' ? html`<span class="muted">${x.qualifier_label}</span> ` : ''}${maker(x)}${doubt(x.certainty)}
          ${x.label ? html`<div class="muted small">as written: ${x.label}</div>` : ''}
          ${x.note_md ? html`<div class="small">${x.note_md}</div>` : ''}</td>
        <td class="small">${[x.attributed_by, x.period_label].filter(Boolean).join(' · ') || html`<span class="muted">—</span>`}
          ${citations.marker(cites[x.id], target(x), back, { recent })}</td>
        <td class="small"><a href="/attributions/${x.id}/edit">edit</a>
          ${x.status !== 'current' ? html` · <form method="post" action="/attributions/${x.id}/current" class="inline" data-confirm="Make this the current attribution? The current one becomes former."><button class="link small">make current</button></form>` : ''}</td></tr>`)}
      </tbody></table></div>` : html`<p class="muted small">None — the work has no creator or attribution yet.</p>`}
    <details class="add-inline"><summary class="button secondary">+ Add an attribution</summary>
      <form method="post" action="/artworks/${e.slug}/attributions" class="form">${fields({ qs })}
        <div class="actions"><button>Add</button> <span class="muted small">Saved at once. “current” replaces the current attribution (it becomes former).</span></div></form></details></section>`;
}

const values = (x) => ({ ...x, artist: x.artist_slug || '', maker: x.maker_text || '',
  period: x.period ? dateToDoc(x.period, x.period_label, false).value ?? '' : '' });

function editPage({ x, qs, vals = values(x) }) {
  return html`<h1>Edit attribution</h1><p><a href="/artworks/${x.artwork_slug}#attributions">← ${x.artwork_title}</a></p>
    <form method="post" action="/attributions/${x.id}" class="form">${fields({ values: vals, qs, idPrefix: 'ate' })}
      <div class="actions"><button>Save</button> <a href="/artworks/${x.artwork_slug}#attributions">Cancel</a></div></form>
    <form method="post" action="/attributions/${x.id}/delete" class="actions" style="margin-top:1.5rem" data-confirm="Remove this attribution?${x.status === 'current' ? ' The work then has no creator.' : ''}">
      <button class="danger">Remove this attribution</button></form>`;
}

module.exports = { AttributionError, STATUSES, qualifiers, list, byId, fromForm, add, update, makeCurrent, remove, errorText, listSection, editPage, values };
