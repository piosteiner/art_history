// Admin panel — the Quality queue: the next entry of a filter, and batch pages for checks many entries share
// (find their Wikidata items; cite the values the GND or SIKART agrees with). src/admin/quality.js has the queue itself.
// Mounted by src/admin/index.js in a fixed order (before the entry pages: /quality/next is not /:plural/:slug).
const express = require('express');
const { adminPool } = require('../../db');
const { BY_TYPE } = require('../../content');
const { html } = require('../html');
const quality = require('../quality');
const wikidata = require('../wikidata');
const citations = require('../citations');
const authority = require('../authority');
const imagesearch = require('../imagesearch');
const { thumbUrl } = require('../images');
const { fieldLabel } = require('../forms');
const { send, withTx, findEntity } = require('../core');
const autocreate = require('../autocreate');
const identifiers = require('../identifiers');

const router = express.Router();
const PER_PAGE = 10;
const keyOf = (r) => `${r.type}/${r.slug}`;
const fromKey = (k) => { const [type, slug] = String(k).split('/'); return BY_TYPE[type] && slug ? { t: BY_TYPE[type], slug } : null; };
const pageOf = (req) => Math.max(0, Number.parseInt(req.query.p ?? (req.body || {}).p, 10) || 0);
// a few at a time — Wikidata and the GND are asked for every entry of the page
async function inBatches(list, n, fn) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(...await Promise.all(list.slice(i, i + n).map(fn)));
  return out;
}
const pager = (base, p, total) => html`<p class="actions">${p > 0 ? html`<a class="button secondary" href="${base}p=${p - 1}">← previous ${PER_PAGE}</a>` : ''}
  <span class="muted">${Math.min(total, p * PER_PAGE + 1)}–${Math.min(total, (p + 1) * PER_PAGE)} of ${total}</span>
  ${(p + 1) * PER_PAGE < total ? html`<a class="button secondary" href="${base}p=${p + 1}">next ${PER_PAGE} →</a>` : ''}</p>`;

// "Next issue →" from an entry page
router.get('/quality/next', async (req, res) => {
  const filter = quality.filterOf(req.query);
  await quality.current(adminPool);  // the entry just fixed has left the list
  const n = await quality.next(adminPool, filter, String(req.query.after || ''), Number.parseInt(req.query.pos, 10) || 0);
  if (!n) return res.redirect(303, `/quality?${quality.filterQuery(filter, { done: 'queue-done' })}`);
  res.redirect(303, quality.queueLink(n, filter, n.pos));
});

// ---------------------------------------------------------------------------------------------------------------
// Entries without a Wikidata id: the best hits of a Wikidata search by name, side by side — pick, link them all.
// Beside each entry what we know (its dates, why it was created, what it held); beside each hit its years from
// Wikidata (born–died, founded–dissolved). An exact name is pre-selected unless the years contradict ours (a
// namesake); nothing else. ?only=auto: just the entries created automatically ("to complete"). Linked entries are
// then ready for Enrich.
// ---------------------------------------------------------------------------------------------------------------
async function withoutWikidata(type, onlyAuto) {
  const rows = await quality.issues(adminPool, { check: 'no_wikidata_id', type: BY_TYPE[type] ? type : undefined });
  if (!onlyAuto) return rows;
  const auto = new Set((await adminPool.query(`SELECT e.type::text || '/' || e.slug AS k FROM auto_created a
    JOIN entity_index e ON (e.type, e.id) = (a.entity_type, a.entity_id)`)).rows.map((r) => r.k));
  return rows.filter((r) => auto.has(keyOf(r)));
}
// what we know of the entries on a page: years (entity_index.period: lifespan, founding …), why it was created,
// the works it held (provenance) — one query for the page
async function contextOf(rows) {
  if (!rows.length) return new Map();
  const { rows: ctx } = await adminPool.query(`
    SELECT e.type::text || '/' || e.slug AS k,
           CASE WHEN lower_inf(e.period) THEN NULL ELSE extract(year FROM lower(e.period))::int END AS from_year,
           CASE WHEN upper_inf(e.period) THEN NULL ELSE extract(year FROM upper(e.period) - 1)::int END AS to_year,
           e.period_label, f.name AS created_from,
           (SELECT string_agg(DISTINCT w.title, ' · ') FROM provenance_periods p JOIN artworks w ON w.id = p.artwork_id
             WHERE (p.owner_type, p.owner_id) = (e.type, e.id)) AS held
    FROM entity_index e
    LEFT JOIN auto_created a ON (a.entity_type, a.entity_id) = (e.type, e.id)
    LEFT JOIN entity_index f ON (f.type, f.id) = (a.created_from_type, a.created_from_id)
    WHERE (e.type::text, e.slug) IN (SELECT * FROM unnest($1::text[], $2::text[]))`, [rows.map((r) => r.type), rows.map((r) => r.slug)]);
  return new Map(ctx.map((c) => [c.k, c]));
}
// a hit's years from its statements: born/died (P569/P570), else founded/dissolved (P571/P576)
const yearOf = (e, prop) => {
  const s = ((e && e.claims && e.claims[prop]) || []).find((x) => x.rank !== 'deprecated' && x.mainsnak && x.mainsnak.datavalue);
  const m = s && /^([+-])0*(\d+)-/.exec(String(s.mainsnak.datavalue.value.time || ''));
  return m ? (m[1] === '-' ? -Number(m[2]) : Number(m[2])) : null;
};
const yearsOf = (e) => {
  const from = yearOf(e, 'P569') ?? yearOf(e, 'P571');
  const to = yearOf(e, 'P570') ?? yearOf(e, 'P576');
  return from === null && to === null ? null : { from, to };
};
// ours vs theirs: 'agree' (a year known on both sides, all within 2 years), 'differ', or null (nothing to compare)
function datesVerdict(c, y) {
  if (!c || !y) return null;
  const pairs = [[c.from_year, y.from], [c.to_year, y.to]].filter(([a, b]) => a != null && b != null);
  if (!pairs.length) return null;
  return pairs.every(([a, b]) => Math.abs(a - b) <= 2) ? 'agree' : 'differ';
}
const yearsText = (y) => (y ? `${y.from ?? '?'}–${y.to ?? ''}` : '');

router.get('/quality/batch/wikidata', async (req, res) => {
  await quality.current(adminPool);
  const type = BY_TYPE[req.query.type] ? req.query.type : '';
  const onlyAuto = req.query.only === 'auto';
  const all = await withoutWikidata(type, onlyAuto);
  const p = pageOf(req);
  const rows = all.slice(p * PER_PAGE, (p + 1) * PER_PAGE);
  const [hits, ctx] = await Promise.all([
    inBatches(rows, 4, (r) => wikidata.search(r.name).then((list) => list.slice(0, 4), () => null)),
    contextOf(rows)]);
  // the hits' statements, for their years: one request for the page; without them the page still works
  let entities = {};
  try { entities = await wikidata.getEntitiesBatch(hits.flat().filter(Boolean).map((h) => h.id)); } catch { entities = {}; }
  const base = `/quality/batch/wikidata?${type ? `type=${type}&` : ''}${onlyAuto ? 'only=auto&' : ''}`;
  const filterLink = (auto) => `/quality/batch/wikidata?${type ? `type=${type}&` : ''}${auto ? 'only=auto' : ''}`;
  send(req, res, { title: 'Find Wikidata items', body: html`<p class="muted"><a href="/quality?check=no_wikidata_id">← Quality</a></p>
    <h1>Find Wikidata items</h1>
    <p class="muted">For each entry the best hits of a Wikidata search by its name, with their years. Pick the right one — or none.
      An exact name is pre-selected when the years don't contradict ours; check its description. Linking only sets the
      Wikidata id: <b>Enrich…</b> then compares the values.</p>
    <p class="small">${onlyAuto ? html`Only entries created automatically (“to complete”) · <a href="${filterLink(false)}">all entries</a>`
      : html`All entries without an item · <a href="${filterLink(true)}">only those created automatically (“to complete”)</a>`}</p>
    ${!all.length ? html`<p class="flash ok">${onlyAuto ? 'Every entry to complete has its Wikidata id.' : 'Every entry has its Wikidata id.'}</p>` : html`
    <form method="post" action="/quality/batch/wikidata" class="wd-form batch-form"><input type="hidden" name="type" value="${type}"><input type="hidden" name="p" value="${p}">
      <input type="hidden" name="only" value="${onlyAuto ? 'auto' : ''}">
      <div class="table-wrap"><table class="diff wd-table"><thead><tr><th>Entry</th><th>Wikidata</th></tr></thead><tbody>
      ${rows.map((r, i) => {
        const c = ctx.get(keyOf(r));
        const list = (hits[i] || []).map((h) => ({ ...h, years: yearsOf(entities[h.id]), verdict: datesVerdict(c, yearsOf(entities[h.id])) }));
        const exact = list.find((h) => String(h.label).toLowerCase() === String(r.name).toLowerCase() && h.verdict !== 'differ');
        return html`<tr data-entry="${keyOf(r)}"><td><a href="/${BY_TYPE[r.type].folder}/${r.slug}" target="_blank">${r.name}</a> <span class="tag">${r.type}</span>
          ${c && c.period_label ? html`<div class="small">${c.period_label}</div>` : ''}
          ${c && c.held ? html`<div class="small muted">held: ${c.held}</div>` : ''}
          ${c && c.created_from ? html`<div class="small muted">created while adding ${c.created_from}</div>` : ''}</td><td>
          ${hits[i] === null ? html`<span class="flash error inline">search failed</span>` : !list.length ? html`<span class="muted">nothing found</span>` : ''}
          ${list.map((h) => html`<div><label class="choice"><input type="radio" name="q.${keyOf(r)}" value="${h.id}"${h === exact ? ' checked' : ''}>
            <b>${h.label}</b>${h.years ? html` <span class="small">${yearsText(h.years)}</span>` : ''}
            ${h.verdict === 'agree' ? html` <span class="tag ok">dates agree</span>` : h.verdict === 'differ' ? html` <span class="tag flagged">dates differ</span>` : ''}
            <span class="muted small">${h.description || ''}</span></label> <a class="tag" href="https://www.wikidata.org/wiki/${h.id}" target="_blank" rel="noopener">${h.id} ↗</a></div>`)}
          <div><label class="choice"><input type="radio" name="q.${keyOf(r)}" value=""${exact ? '' : ' checked'}> none of these</label>
            <a class="small" href="/${BY_TYPE[r.type].folder}/${r.slug}/wikidata" target="_blank">search myself…</a></div></td></tr>`;
      })}</tbody></table></div>
      <div class="actions sticky-actions"><button>Link the picked items</button></div>
    </form>${pager(base, p, all.length)}`}` });
});
router.post('/quality/batch/wikidata', async (req, res) => {
  const done = [];
  const failed = [];
  await withTx(req.user, async (db) => {
    for (const [k, v] of Object.entries(req.body)) {
      if (!k.startsWith('q.') || !/^Q[1-9][0-9]*$/.test(String(v))) continue;
      const ref = fromKey(k.slice(2));
      if (!ref) continue;
      // one at a time: an item already linked to another entry is refused (unique) — the others still go in
      await db.query('SAVEPOINT link');
      try {
        const { rows } = await db.query(`UPDATE ${ref.t.table} SET wikidata_id = $1 WHERE slug = $2 AND wikidata_id IS NULL RETURNING name`, [v, ref.slug]);
        await db.query('RELEASE SAVEPOINT link');
        if (rows.length) done.push({ t: ref.t, slug: ref.slug, name: rows[0].name, qid: v });
      } catch (err) {
        await db.query('ROLLBACK TO SAVEPOINT link');
        failed.push({ t: ref.t, slug: ref.slug, qid: v, why: /unique|duplicate/i.test(err.message) ? 'already the item of another entry' : err.message });
      }
    }
  }, { source: 'wikidata' });
  const type = BY_TYPE[req.body.type] ? req.body.type : '';
  send(req, res, { title: 'Find Wikidata items', body: html`<p class="muted"><a href="/quality?check=no_wikidata_id">← Quality</a></p>
    <h1>Linked ${done.length} ${done.length === 1 ? 'entry' : 'entries'}</h1>
    ${done.length ? html`<div class="table-wrap"><table><tbody>${done.map((d) => html`<tr><td><a href="/${d.t.folder}/${d.slug}">${d.name}</a></td>
      <td><span class="tag">${d.qid}</span></td><td><a class="button secondary" href="/${d.t.folder}/${d.slug}/enrich">Enrich…</a></td></tr>`)}</tbody></table></div>` : ''}
    ${failed.length ? html`<div class="flash error">Not linked:<ul>${failed.map((f) => html`<li><a href="/${f.t.folder}/${f.slug}">${f.slug}</a> → ${f.qid}: ${f.why}</li>`)}</ul></div>` : ''}
    <p class="actions"><a class="button" href="/quality/batch/wikidata?${type ? `type=${type}&` : ''}${req.body.only === 'auto' ? 'only=auto&' : ''}p=${pageOf(req)}">Next entries</a>
      <a class="button secondary" href="/quality?check=no_wikidata_id">Back to the list</a></p>` });
});

// ---------------------------------------------------------------------------------------------------------------
// Weakly sourced entries with a GND or SIKART number: the values the record agrees with, cited in one go.
// ---------------------------------------------------------------------------------------------------------------
async function weakWithNumbers(type) {
  // fields without a good source (weakly_sourced) and those only on Wikidata/Wikipedia (wiki_sourced, 274) — an entry once
  const both = await Promise.all(['weakly_sourced', 'wiki_sourced'].map((check) => quality.issues(adminPool, { check, type: BY_TYPE[type] ? type : undefined })));
  const seen = new Set();
  const rows = both.flat().filter((r) => !seen.has(keyOf(r)) && seen.add(keyOf(r)));
  if (!rows.length) return [];
  const { rows: ids } = await adminPool.query(`SELECT e.type::text AS type, e.slug, array_agg(i.authority ORDER BY i.authority) AS codes
    FROM entry_identifiers i JOIN entity_index e ON (e.type, e.id) = (i.entity_type, i.entity_id)
    WHERE i.authority IN ('gnd', 'sikart') GROUP BY 1, 2`);
  const codes = new Map(ids.map((x) => [`${x.type}/${x.slug}`, x.codes]));
  return rows.filter((r) => codes.has(keyOf(r))).map((r) => ({ ...r, codes: codes.get(keyOf(r)) }));
}
// an entry's agreeing values per source → [{ code, plan, keys }] (or an error)
async function agreements(r) {
  const t = BY_TYPE[r.type];
  const e = await findEntity(t, r.slug);
  if (!e) return { e: null, list: [] };
  const list = [];
  for (const code of r.codes) {
    const { plan, error } = await authority.plan(t, e, code);
    if (error) list.push({ code, error });
    else if (plan) list.push({ code, plan, keys: plan.rows.filter((x) => x.status === 'same').map((x) => x.key) });
  }
  return { e, list };
}
router.get('/quality/batch/cite', async (req, res) => {
  await quality.current(adminPool);
  const type = BY_TYPE[req.query.type] ? req.query.type : '';
  const all = await weakWithNumbers(type);
  const p = pageOf(req);
  const rows = all.slice(p * PER_PAGE, (p + 1) * PER_PAGE);
  const found = await inBatches(rows, 3, agreements);
  const base = `/quality/batch/cite?${type ? `type=${type}&` : ''}`;
  send(req, res, { title: 'Cite agreeing values', body: html`<p class="muted"><a href="/quality?check=weakly_sourced">← Quality</a></p>
    <h1>Cite where the GND or SIKART agrees</h1>
    <p class="muted">Weakly sourced entries that have a GND or SIKART number: the values the record gives exactly as you have them.
      Ticked values are cited with that record (the GND counts as an institution’s source, SIKART as scholarly). Everything else —
      differing or new values — is for <b>Enrich…</b>.</p>
    ${!all.length ? html`<p class="flash ok">No weakly sourced entry with a GND or SIKART number.</p>` : html`
    <form method="post" action="/quality/batch/cite" class="wd-form batch-form"><input type="hidden" name="type" value="${type}"><input type="hidden" name="p" value="${p}">
      <div class="table-wrap"><table class="diff wd-table"><thead><tr><th>Entry</th><th>Weak</th><th>The record agrees</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => html`<tr data-entry="${keyOf(r)}"><td><a href="/${BY_TYPE[r.type].folder}/${r.slug}" target="_blank">${r.name}</a> <span class="tag">${r.type}</span></td>
        <td class="small">${r.detail}</td><td>
        ${found[i].list.map((x) => (x.error ? html`<div class="flash error inline">${x.error}</div>`
          : html`<div><b>${authority.SOURCES[x.code].short}:</b> ${x.keys.length ? x.keys.map((k) => html`<label class="choice"><input type="checkbox" name="c.${keyOf(r)}.${x.code}" value="${k}" checked> ${fieldLabel(r.type, k)}</label> `)
            : html`<span class="muted">nothing the same</span>`}</div>`))}</td>
        <td><a class="button secondary" href="/${BY_TYPE[r.type].folder}/${r.slug}/enrich" target="_blank">Enrich…</a></td></tr>`)}
      </tbody></table></div>
      <div class="actions sticky-actions"><button>Cite the ticked values</button></div>
    </form>${pager(base, p, all.length)}`}` });
});
router.post('/quality/batch/cite', async (req, res) => {
  // c.<type>/<slug>.<code> = [field, …]
  const wanted = new Map();
  for (const [k, v] of Object.entries(req.body)) {
    const m = /^c\.([a-z]+\/[a-z0-9-]+)\.(gnd|sikart)$/.exec(k);
    if (m) wanted.set(`${m[1]}|${m[2]}`, [].concat(v).map(String));
  }
  let n = 0;
  await withTx(req.user, async (db) => {
    for (const [key, fields] of wanted) {
      const [entry, code] = key.split('|');
      const ref = fromKey(entry);
      const e = ref && await findEntity(ref.t, ref.slug);
      if (!e) continue;
      // checked again: only values the record (still) agrees with
      const { plan } = await authority.plan(ref.t, e, code);
      if (!plan) continue;
      const keys = plan.rows.filter((x) => x.status === 'same' && fields.includes(x.key)).map((x) => x.key);
      if (!keys.length) continue;
      await authority.SOURCES[code].opts.ensure(db);
      await citations.citeAgreeingSource(db, ref.t.type, e.id, authority.SOURCES[code].source, plan.url, keys, req.user.id);
      n += keys.length;
    }
  }, { source: 'enrich' });
  const type = BY_TYPE[req.body.type] ? req.body.type : '';
  res.redirect(303, `/quality/batch/cite?${type ? `type=${type}&` : ''}p=${pageOf(req)}&done=cited&n=${n}`);
});

// ---------------------------------------------------------------------------------------------------------------
// Artworks without an image: every image source (imagesearch.js — those without a key of our own) searched for each,
// side by side, a few hits per source; one click adds an image with its licence, credit and source. Four artworks a
// page: each costs a request per source.
// ---------------------------------------------------------------------------------------------------------------
const IMAGES_PER_PAGE = 4;
const { fold } = require('../../fold');   // accents off: Édouard = Edouard — the one rule (src/fold.js)
const HITS_PER_SOURCE = 3;
router.get('/quality/batch/images', async (req, res) => {
  const { rows: all } = await adminPool.query(`
    SELECT w.slug, w.title AS name, a.name AS creator, w.created_label
    FROM artworks w LEFT JOIN artists a ON a.id = w.creator_id
    WHERE NOT EXISTS (SELECT 1 FROM images i WHERE i.artwork_id = w.id)
    ORDER BY entry_sort_key('artwork', w.title, w.title_ruby, w.names, w.title_lang) COLLATE sort_natural`);
  const p = pageOf(req);
  const rows = all.slice(p * IMAGES_PER_PAGE, (p + 1) * IMAGES_PER_PAGE);
  const sources = Object.entries(imagesearch.SOURCES);
  const found = await Promise.all(rows.map(async (r) => {
    const q = [r.name, r.creator].filter(Boolean).join(' ');
    const per = await Promise.all(sources.map(async ([code, s]) => ({ code, name: s.name, ...(await imagesearch.find(code, q)) })));
    // only hits sharing a word with the title or the artist: some sources answer any query (Japan Search)
    const words = new Set(fold(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));
    const relevant = (h) => fold(`${h.title || ''} ${h.by || ''} ${h.credit || ''}`).split(/[^\p{L}\p{N}]+/u).some((w) => words.has(w));
    return { q, per: per.map((x) => ({ ...x, results: x.results.filter(relevant).slice(0, HITS_PER_SOURCE) })) };
  }));
  const self = `/quality/batch/images?p=${p}`;
  const pages = Math.ceil(all.length / IMAGES_PER_PAGE);
  send(req, res, { title: 'Images for artworks', body: html`<p class="muted"><a href="/quality">← Quality</a></p>
    <h1>Images for artworks without one</h1>
    <p class="muted">${all.length} artwork${all.length === 1 ? '' : 's'} without an image. For each, the first hits of every image source by
      title and artist — only freely usable images (public domain / CC0, or a free licence on Commons). <b>Add</b> takes the
      image with its licence, credit and source; check that it shows this very work.</p>
    ${!all.length ? html`<p class="flash ok">Every artwork has an image.</p>` : ''}
    ${rows.map((r, i) => html`<section class="batch-images" id="artwork-${r.slug}">
      <h2><a href="/artworks/${r.slug}" target="_blank">${r.name}</a>${r.creator || r.created_label ? html` <span class="muted small">${[r.creator, r.created_label].filter(Boolean).join(', ')}</span>` : ''}</h2>
      ${found[i].per.every((x) => !x.results.length) ? html`<p class="muted">Nothing found anywhere.</p>` : ''}
      <div class="find-results">${found[i].per.flatMap((x) => x.results.map((h) => html`<figure class="image-item find-item">
        <a href="${h.source_url || h.url}" target="_blank" rel="noopener"><img referrerpolicy="strict-origin-when-cross-origin" src="${thumbUrl(h.thumb, 330)}" alt="" loading="lazy" decoding="async"></a>
        <figcaption><span class="tag">${x.name}</span> <b>${h.title || ''}</b>${h.by ? html`<div class="small">${h.by}</div>` : ''}
          <div class="muted small">${[h.credit, h.license].filter(Boolean).join(' · ')}</div>
          <form method="post" action="/artworks/${r.slug}/images">
            <input type="hidden" name="url" value="${h.url}"><input type="hidden" name="source_url" value="${h.source_url || ''}">
            <input type="hidden" name="license" value="${h.license || ''}"><input type="hidden" name="credit" value="${h.credit || ''}">
            <input type="hidden" name="back" value="${self}"><button class="small">Add</button></form></figcaption></figure>`))}</div>
      ${found[i].per.some((x) => x.error) ? html`<p class="muted small">Not reachable: ${found[i].per.filter((x) => x.error).map((x) => x.name).join(', ')}</p>` : ''}
      <p class="small"><a href="/artworks/${r.slug}/images/find?${new URLSearchParams({ q: found[i].q })}" target="_blank">search with other words…</a></p>
    </section>`)}
    ${pages > 1 ? html`<p class="actions">${p > 0 ? html`<a class="button secondary" href="/quality/batch/images?p=${p - 1}">← previous</a>` : ''}
      <span class="muted">page ${p + 1} of ${pages}</span>
      ${p + 1 < pages ? html`<a class="button secondary" href="/quality/batch/images?p=${p + 1}">next →</a>` : ''}</p>` : ''}` });
});

// ---------------------------------------------------------------------------------------------------------------
// Types and materials that are no glossary term yet (migration 071: check unlinked_term). Each value once, with the
// artworks using it: replace it by terms (several, any language — "oil paint on canvas" → oil paint, canvas), move a
// museum's phrase to the medium, or make it a term as it stands. Saved like an edit of each artwork (history, revert).
// ---------------------------------------------------------------------------------------------------------------
const termLikeName = (v) => /^[^,;/()]{1,40}$/.test(v) && v.trim().split(/\s+/).length <= 4;
router.get('/quality/batch/terms', async (req, res) => {
  const { rows } = await adminPool.query(`
    SELECT what, value, count(*)::int AS n, array_agg(slug ORDER BY title) AS slugs, array_agg(title ORDER BY title) AS titles FROM (
      SELECT 'type' AS what, w.kind AS value, w.slug, w.title FROM artworks w WHERE w.kind IS NOT NULL AND w.kind_term_id IS NULL
      UNION ALL
      SELECT 'material', m, w.slug, w.title FROM artworks w, unnest(w.materials) m
      WHERE NOT EXISTS (SELECT 1 FROM artwork_materials am JOIN glossary g ON g.id = am.term_id WHERE am.artwork_id = w.id AND g.name = m)
    ) x GROUP BY what, value ORDER BY what DESC, n DESC, value`);
  const { rows: names } = await adminPool.query(`
    SELECT g.category::text AS category, unnest(term_names(g)) AS name, g.name AS main FROM glossary g
    WHERE g.category IN ('object type', 'technique', 'format', 'material') ORDER BY 2`);
  const list = (cat) => names.filter((r) => (cat === 'material' ? r.category === 'material' : r.category !== 'material'));
  send(req, res, { title: 'Types and materials to sort out', body: html`<p class="muted"><a href="/quality">← Quality</a></p>
    <h1>Types and materials to sort out</h1>
    <p class="muted">An artwork's type and materials are glossary terms with names in several languages — so a search for
      “Holzschnitt” finds the woodblock prints. These values are no term yet. For each: name the term(s) it means
      (any language; several separated by commas), move a museum's phrase to the medium, or make it a term as it stands.</p>
    ${req.query.done ? html`<p class="flash ok">Saved — ${Number.parseInt(req.query.done, 10) || 0} artwork${req.query.done === '1' ? '' : 's'} changed.</p>` : ''}
    ${!rows.length ? html`<p class="flash ok">Every type and material is a glossary term.</p>` : ''}
    <datalist id="term-kinds">${list('type').map((r) => html`<option value="${r.name}"${r.name !== r.main ? html` label="${r.name} → ${r.main}"` : ''}>`)}</datalist>
    <datalist id="term-materials">${list('material').map((r) => html`<option value="${r.name}"${r.name !== r.main ? html` label="${r.name} → ${r.main}"` : ''}>`)}</datalist>
    ${rows.map((r) => html`<form method="post" action="/quality/batch/terms" class="form term-fix">
      <input type="hidden" name="what" value="${r.what}"><input type="hidden" name="value" value="${r.value}">
      <h2 class="form-section-title">${r.what} “${r.value}” <span class="muted">— ${r.n} artwork${r.n === 1 ? '' : 's'}:
        ${r.slugs.map((s, i) => html`${i ? ', ' : ''}<a href="/artworks/${s}" target="_blank">${r.titles[i]}</a>`)}</span></h2>
      <div class="row">
        <div class="field"><label>Replace by</label>
          <input name="into" list="${r.what === 'type' ? 'term-kinds' : 'term-materials'}" autocomplete="off"
            placeholder="${r.what === 'type' ? 'a type, e.g. pastel' : 'one or more materials, e.g. oil paint, canvas'}"></div>
      </div>
      <div class="actions">
        <button name="act" value="replace">Replace</button>
        <button name="act" value="medium" class="secondary">Move to the medium</button>
        ${termLikeName(r.value) ? html`<button name="act" value="term" class="secondary">Make “${r.value}” a ${r.what === 'type' ? 'type' : 'material'} term</button>` : ''}
      </div>
      <div class="hint">New names become new terms (marked “to complete” — add translations on their glossary page). Moving to the
        medium keeps the text where it is empty and drops it here.</div>
    </form>`)}` });
});

router.post('/quality/batch/terms', async (req, res) => {
  const what = req.body.what === 'type' ? 'type' : 'material';
  const value = String(req.body.value || '');
  const act = String(req.body.act || '');
  const into = String(req.body.into || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  if (!value || (act === 'replace' && !into.length) || !['replace', 'medium', 'term'].includes(act)) return res.redirect(303, '/quality/batch/terms');
  const category = what === 'type' ? 'object type' : 'material';
  const cats = what === 'type' ? 'kind_categories()' : "ARRAY['material']::term_category[]";
  let changed = 0;
  await withTx(req.user, async (db) => {
    // names that are no term yet become terms (flagged "to complete": translations to add)
    const creates = [];
    for (const name of act === 'term' ? [value] : act === 'replace' ? into : []) {
      if ((await db.query(`SELECT term_by_name($1, ${cats}) AS id`, [name])).rows[0].id) continue;
      if (!creates.some((c) => c.name.toLowerCase() === name.toLowerCase())) creates.push({ key: name, type: 'term', name, extra: { category } });
    }
    await autocreate.create(db, creates);
    for (const c of creates) await autocreate.flag(db, 'term', c.id, null, req.user.id);
    let r;
    if (what === 'type') {
      r = act === 'medium'
        ? await db.query(`UPDATE artworks SET medium = coalesce(medium, kind), kind = NULL WHERE kind = $1 AND kind_term_id IS NULL RETURNING id`, [value])
        : await db.query(`UPDATE artworks SET kind = $2 WHERE kind = $1 AND kind_term_id IS NULL RETURNING id`, [value, act === 'term' ? value : into[0]]);
    } else {
      const by = act === 'medium' ? [] : act === 'term' ? [value] : into;
      r = await db.query(`
        UPDATE artworks SET materials = ARRAY(SELECT x FROM unnest(materials) WITH ORDINALITY u(m, i),
                                              LATERAL unnest(CASE WHEN m = $1 THEN $2::text[] ELSE ARRAY[m] END) WITH ORDINALITY v(x, j) ORDER BY i, j),
                            medium = CASE WHEN $3 THEN coalesce(medium, $1) ELSE medium END
        WHERE $1 = ANY (materials) RETURNING id`, [value, by, act === 'medium']);
    }
    changed = r.rowCount;
  });
  res.redirect(303, `/quality/batch/terms?done=${changed}`);
});

// ---------------------------------------------------------------------------------------------------------------
// Provenance research 1933–1945 (078; 251: the research list instead of Quality warnings, owner 2026-11-13). Works
// whose provenance leaves part of 1933–1945 without a known holder (longest silence first), and works with a change
// of owner that is undated or not documented as direct and may have happened then (view provenance_gaps, 084).
// By default only works without a 1933–1945 status: setting the status (A–D) records that someone has looked — the
// work leaves the list, its gap stays visible on the site. ?all=1 lists every work.
// ---------------------------------------------------------------------------------------------------------------
const STATUS_SHORT = { a_clear: 'A', b_no_indications: 'B', c_indications: 'C', d_seized: 'D' };
router.get('/quality/provenance-gaps', async (req, res) => {
  const all = req.query.all === '1';
  const { rows } = await adminPool.query(`
    WITH undated AS (   -- changes of owner that may fall into 1933–1945 (the former Quality check, 084)
      SELECT artwork_id, string_agg(DISTINCT owner_name || coalesce(' (' || acquired_label || ')', ' (undated)'), ', ') AS names
      FROM provenance_gaps
      WHERE NOT direct AND CASE WHEN gap_from IS NULL OR gap_to IS NULL OR gap_from < gap_to   -- CASE: the guard first
        THEN daterange(gap_from, gap_to) && daterange('1933-01-30', '1945-05-09') ELSE false END
      GROUP BY artwork_id)
    SELECT w.slug, w.title, a.name AS creator, w.created_label, w.provenance_status::text AS status,
           c.documented_percent, coalesce(c.gap_1933_1945_days, 0) AS gap_1933_1945_days, c.gap_days,
           pg.gaps, u.names AS undated   -- gaps stored with the completeness (204: provenance_gaps_stored)
    FROM artworks w LEFT JOIN artists a ON a.id = w.creator_id
    LEFT JOIN provenance_completeness_stored c ON c.artwork_id = w.id AND c.has_provenance   -- stored (129)
    LEFT JOIN provenance_gaps_stored pg ON pg.artwork_id = w.id
    LEFT JOIN undated u ON u.artwork_id = w.id
    WHERE (c.gap_1933_1945_days > 0 OR u.artwork_id IS NOT NULL) AND ($1 OR w.provenance_status IS NULL)
    ORDER BY coalesce(c.gap_1933_1945_days, 0) DESC, c.gap_days DESC NULLS LAST, w.title COLLATE sort_natural`, [all]);
  const { rows: [n] } = await adminPool.query(`SELECT
      (SELECT count(*)::int FROM provenance_completeness_stored c JOIN artworks w ON w.id = c.artwork_id
        WHERE NOT c.has_provenance AND (w.created IS NULL OR lower(w.created) < '1945-05-09')) AS none`);
  const yrs = (d) => Math.round(d / 365.25 * 10) / 10;
  send(req, res, { title: 'Provenance research 1933–1945', body: html`<p class="muted"><a href="/quality">← Quality</a></p>
    <h1>Provenance research 1933–1945</h1>
    <p class="muted">Works whose provenance leaves part of 30 January 1933 – 8 May 1945 without a known holder — the longest
      silence first — or has a change of owner that is undated or not documented as direct and may have happened then.
      A gap is a research question, not an error: once the museum's own provenance has been checked and entered, set the
      work's <b>1933–1945 status</b> (A–D) on its edit page — it then leaves this list, and the gap stays visible on the site
      (“Works with open questions 1933–1945”). ${n.none} further work${n.none === 1 ? '' : 's'} made before 1945
      ${n.none === 1 ? 'has' : 'have'} no provenance at all.</p>
    <p class="bar">${all ? html`<a href="/quality/provenance-gaps">only works without a status</a> · <b>all works</b>`
      : html`<b>works without a 1933–1945 status</b> · <a href="/quality/provenance-gaps?all=1">all works</a>`}
      <span class="muted">${rows.length} work${rows.length === 1 ? '' : 's'}</span></p>
    ${rows.length ? html`<div class="table-wrap"><table class="provenance-research"><thead><tr><th>Artwork</th><th>Silent in 1933–45</th><th>Documented</th><th>Gaps then</th>${all ? html`<th>Status</th>` : ''}</tr></thead><tbody>
      ${rows.map((r) => html`<tr><td><a href="/artworks/${r.slug}#provenance">${r.title}</a><div class="muted small">${[r.creator, r.created_label].filter(Boolean).join(', ')}</div></td>
        <td>${r.gap_1933_1945_days ? html`<b>${yrs(r.gap_1933_1945_days)} years</b>` : '—'}</td><td>${r.documented_percent ?? '—'}%</td>
        <td class="small">${(r.gaps || []).map((g) => html`<div>${g.from === g.to ? g.from : `${g.from}–${g.to}`}${g.before ? html`: after ${g.before}` : ''}${g.after ? html`, before ${g.after}` : ''}${g.candidates.length ? html` <span class="muted">— possibly ${g.candidates.join(', ')}</span>` : ''}</div>`)}
          ${r.undated ? html`<div>change of owner not dated or not documented as direct: ${r.undated}</div>` : ''}</td>
        ${all ? html`<td>${r.status ? STATUS_SHORT[r.status] : html`<span class="muted">—</span>`}</td>` : ''}</tr>`)}
      </tbody></table></div>` : html`<p class="flash ok">${all ? 'No work has a gap in 1933–1945.' : 'Every work with a gap in 1933–1945 has a status.'}</p>`}` });
});

// ---------------------------------------------------------------------------------------------------------------
// Vocabulary numbers to review (280/281, ontology step 2): what scripts/vocab-numbers.js could not take as certain —
// Wikidata's AAT/Iconclass number whose name isn't ours, several numbers, Getty's name-search hits none or several of
// which fit. For each entry: pick a candidate with how closely it matches (exact = the same concept; close; broader =
// their concept is broader than ours; narrower; related), or "None fits". The number is saved like one added on the
// entry's page (audited); the decision stays, so the script doesn't offer it again.
// ---------------------------------------------------------------------------------------------------------------
const VOCAB_NAMES = { aat: 'AAT', tgn: 'TGN', iconclass: 'Iconclass' };
const VOCAB_PER_PAGE = 20;
router.get('/quality/batch/vocabulary', async (req, res) => {
  const { rows: counts } = await adminPool.query(`SELECT authority, count(*)::int AS n FROM vocabulary_candidates c
    JOIN entity_index e ON (e.type, e.id) = (c.entity_type, c.entity_id) WHERE decided_at IS NULL GROUP BY 1`);
  const n = Object.fromEntries(counts.map((r) => [r.authority, r.n]));
  const code = VOCAB_NAMES[req.query.authority] ? req.query.authority : Object.keys(VOCAB_NAMES).find((c) => n[c]) || 'aat';
  const p = pageOf(req);
  const { rows } = await adminPool.query(`
    SELECT c.id, c.why, c.found_by, c.candidates, e.type::text AS type, e.slug, e.name, e.kind,
      coalesce((SELECT wikidata_id FROM glossary WHERE c.entity_type = 'term' AND id = c.entity_id),
               (SELECT wikidata_id FROM movements WHERE c.entity_type = 'movement' AND id = c.entity_id),
               (SELECT wikidata_id FROM places WHERE c.entity_type = 'place' AND id = c.entity_id),
               (SELECT wikidata_id FROM polities WHERE c.entity_type = 'polity' AND id = c.entity_id)) AS wikidata_id
    FROM vocabulary_candidates c JOIN entity_index e ON (e.type, e.id) = (c.entity_type, c.entity_id)
    WHERE c.authority = $1 AND c.decided_at IS NULL
    ORDER BY e.type, e.kind NULLS LAST, e.name COLLATE sort_natural LIMIT $2 OFFSET $3`, [code, VOCAB_PER_PAGE, p * VOCAB_PER_PAGE]);
  const a = (await identifiers.authorities(adminPool)).find((x) => x.code === code);
  const total = n[code] || 0;
  const base = `/quality/batch/vocabulary?authority=${code}&`;
  const buttons = (i) => Object.keys(identifiers.MATCHES).map((m) => html`<button name="pick" value="${i}:${m}" class="${m === 'exact' ? '' : 'secondary'} small"
    title="${identifiers.MATCHES[m]}">${m}</button>`);
  send(req, res, { title: 'Vocabulary numbers to review', body: html`<p class="muted"><a href="/quality">← Quality</a></p>
    <h1>Vocabulary numbers to review</h1>
    <p class="muted">Numbers in the Getty AAT, the Getty TGN and Iconclass that could not be taken as certain. For each
      entry, pick the record that is meant and say how closely it matches: <b>exact</b> — the same concept;
      <b>close</b>; <b>broader</b> — their concept is broader than ours; <b>narrower</b>; <b>related</b>. Or say that
      none fits. Open the record (↗) when in doubt.</p>
    <nav class="entry-tabs" aria-label="Vocabulary">${Object.entries(VOCAB_NAMES).map(([c, name]) => html`<a href="/quality/batch/vocabulary?authority=${c}"${c === code ? html` aria-current="page"` : ''}>${name} <span class="muted">(${n[c] || 0})</span></a>`)}</nav>
    ${req.query.done ? html`<p class="flash ok">Saved.</p>` : ''}
    ${req.query.error ? html`<p class="flash error">${String(req.query.error).slice(0, 300)}</p>` : ''}
    ${!rows.length ? html`<p class="flash ok">Nothing to review for ${VOCAB_NAMES[code]}.</p>` : ''}
    ${rows.map((r) => html`<form method="post" action="/quality/batch/vocabulary" class="form vocab-review" data-vocab="${r.type}/${r.slug}">
      <input type="hidden" name="id" value="${r.id}"><input type="hidden" name="authority" value="${code}"><input type="hidden" name="p" value="${p}">
      <h2 class="form-section-title"><a href="/${BY_TYPE[r.type].folder}/${r.slug}" target="_blank">${r.name}</a>
        <span class="muted small">${r.type === 'term' ? 'term' : r.type}${r.kind ? ` · ${r.kind}` : ''}${r.wikidata_id ? html` · <a href="https://www.wikidata.org/wiki/${r.wikidata_id}" target="_blank" rel="noopener">${r.wikidata_id} ↗</a>` : ''}</span></h2>
      <p class="muted small">${r.why}</p>
      <ul class="vocab-candidates">${r.candidates.map((c, i) => html`<li>
        <a href="${identifiers.urlOf(a, c.value)}" target="_blank" rel="noopener">${c.value} ↗</a> <b>${c.label || ''}</b>
        ${c.parent ? html`<span class="muted small"> — under ${c.parent}</span>` : ''}${c.kinds ? html`<span class="muted small"> · ${c.kinds.join(', ')}</span>` : ''}${c.km !== undefined ? html`<span class="muted small"> · ${c.km} km from ours</span>` : ''}
        <span class="vocab-buttons">${buttons(i)}</span></li>`)}</ul>
      <div class="actions"><button name="pick" value="none" class="secondary">None fits</button></div>
    </form>`)}
    ${total > VOCAB_PER_PAGE ? html`<p class="actions">${p > 0 ? html`<a class="button secondary" href="${base}p=${p - 1}">← previous</a>` : ''}
      <span class="muted">${p * VOCAB_PER_PAGE + 1}–${Math.min(total, (p + 1) * VOCAB_PER_PAGE)} of ${total}</span>
      ${(p + 1) * VOCAB_PER_PAGE < total ? html`<a class="button secondary" href="${base}p=${p + 1}">next →</a>` : ''}</p>` : ''}` });
});

router.post('/quality/batch/vocabulary', async (req, res) => {
  const code = VOCAB_NAMES[req.body.authority] ? req.body.authority : 'aat';
  const back = (q) => res.redirect(303, `/quality/batch/vocabulary?authority=${code}&p=${pageOf(req)}&${q}#`);
  const { rows: [c] } = await adminPool.query('SELECT * FROM vocabulary_candidates WHERE id = $1 AND decided_at IS NULL', [Number.parseInt(req.body.id, 10) || 0]);
  if (!c) return back('done=1');
  const pick = String(req.body.pick || '');
  const [idx, match] = pick.split(':');
  const cand = pick === 'none' ? null : c.candidates[Number.parseInt(idx, 10)];
  if (pick !== 'none' && (!cand || !identifiers.MATCHES[match])) return back('error=Pick a candidate and a match.');
  try {
    await withTx(req.user, async (db) => {
      if (cand) await identifiers.add(db, c.entity_type, c.entity_id, { authority: c.authority, value: cand.value, match });
      await db.query('UPDATE vocabulary_candidates SET decided_at = now(), decided_by = $2, decision = $3 WHERE id = $1',
        [c.id, req.user.id, cand ? `${match}:${cand.value}` : 'none']);
    });
  } catch (err) {
    if (err instanceof identifiers.IdentifierError) return back(`error=${encodeURIComponent(err.message)}`);
    throw err;
  }
  back('done=1');
});

module.exports = router;
