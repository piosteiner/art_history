// The Inbox (owner 2026-12-28): everything waiting for someone, in one list — Quality errors, source notes to
// proofread, open cases, new feedback; Quality warnings on request. One row each, worked through by keyboard
// (editor/rownav.js: J/K, Enter, R, O, C, S = skip for today), the active row's details in the pane beside it.
// The lists stay where they were (Quality, Open cases, Feedback …); this page only gathers them.
const express = require('express');
const { adminPool } = require('../../db');
const { BY_TYPE } = require('../../content');
const { html } = require('../html');
const { send } = require('../core');
const quality = require('../quality');
const navCounts = require('../nav-counts');

const router = express.Router();

const KINDS = {
  all: 'Everything',
  errors: 'Quality errors',
  notes: 'Source notes to proofread',
  cases: 'Open cases',
  feedback: 'Feedback',
  warnings: 'Quality warnings',
};
const plain = (md) => String(md || '').replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, '$2').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim();
const cut = (s, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const day = (d) => (d ? d.toISOString().slice(0, 10) : '');

async function qualityItems(db, severity, perCheck, back) {
  const rows = await quality.issues(db, { severity, perCheck });
  return rows.map((r) => {
    const href = quality.link(r);
    const title = quality.CHECKS[r.check_id] ? quality.CHECKS[r.check_id].title : r.check_id;
    return {
      kind: severity, label: severity, key: `q:${r.check_id}:${r.issue_key}`, name: r.name, href, type: r.type, what: title,
      note: cut(r.detail || '', 90),
      actions: html`${quality.ENRICH.includes(r.check_id) ? html`<a class="button secondary" href="${href}/enrich" data-nav-enrich>Enrich…</a>` : ''}${quality.ackForm(r, back, false)}`,
      detail: html`<h2>${r.name} <span class="tag">${r.type}</span></h2><p><span class="tag qa-${severity}">${severity}</span> <b>${title}</b></p>
        ${r.detail ? html`<p>${r.detail}</p>` : ''}${quality.CHECKS[r.check_id] ? html`<p class="muted small">${quality.CHECKS[r.check_id].fix}</p>` : ''}
        <p class="actions"><a class="button" href="${href}/edit">Edit</a><a class="button secondary" href="${href}">Open</a></p>`,
    };
  });
}

async function items(db, kind, back) {
  const out = [];
  if (kind === 'all' || kind === 'errors') out.push(...await qualityItems(db, 'error', kind === 'errors' ? 1000 : 200, back));
  if (kind === 'all' || kind === 'notes') {
    const { rows } = await db.query(`SELECT b.slug, b.name, n.generated_at FROM source_notes n JOIN bibliography b ON b.id = n.source_id
      WHERE n.released_at IS NULL ORDER BY n.generated_at NULLS LAST, b.name`);
    out.push(...rows.map((r) => ({
      kind: 'notes', label: 'notes', key: `n:${r.slug}`, name: r.name, href: `/bibliography/${r.slug}#reading-notes`, type: 'source',
      what: 'summary to proofread', note: r.generated_at ? `written ${day(r.generated_at)}` : '',
      actions: html`<a class="button secondary" href="/bibliography/${r.slug}/notes/edit">Proofread…</a>`,
      detail: html`<h2>${r.name}</h2><p>Reading notes written with AI — private until proofread. Check the contents and the summary against the
        source, then “Proofread — publish” on the source's page.</p><p class="actions"><a class="button" href="/bibliography/${r.slug}/notes/edit">Proofread…</a>
        <a class="button secondary" href="/bibliography/${r.slug}#reading-notes">Open the source</a></p>`,
    })));
  }
  if (kind === 'all' || kind === 'cases') {
    const { rows } = await db.query(`SELECT c.id, c.finding, c.description_md, c.look_url, c.updated_at, e.type::text AS type, e.slug, e.name
      FROM open_cases c LEFT JOIN entity_index e ON (e.type, e.id) = (c.entity_type, c.entity_id)
      WHERE c.closed_at IS NULL ORDER BY c.updated_at DESC`);
    out.push(...rows.map((r) => ({
      kind: 'cases', label: 'case', key: `c:${r.id}`, name: r.name || `Case ${r.id}`, type: r.type,
      href: r.slug ? `/${BY_TYPE[r.type].folder}/${r.slug}` : `/open-cases/${r.id}/edit`,
      what: cut(plain(r.description_md) || r.finding || 'open case', 90), note: `updated ${day(r.updated_at)}`,
      actions: html`<a class="button secondary" href="/open-cases/${r.id}/edit">Follow up…</a>`,
      detail: html`<h2>${r.name || `Case ${r.id}`}</h2>${r.finding ? html`<p class="muted small">${r.finding}</p>` : ''}<p>${cut(plain(r.description_md), 600)}</p>
        ${r.look_url ? html`<p class="small">Where to look: <a href="${r.look_url}" target="_blank" rel="noopener">${r.look_url}</a></p>` : ''}
        <p class="actions"><a class="button" href="/open-cases/${r.id}/edit">Follow up…</a>${r.slug ? html`<a class="button secondary" href="/${BY_TYPE[r.type].folder}/${r.slug}">Open the entry</a>` : ''}</p>`,
    })));
  }
  if (kind === 'all' || kind === 'feedback') {
    const { rows } = await db.query(`SELECT id, kind, message, page_title, page_url, created_at FROM feedback WHERE status = 'new' ORDER BY created_at DESC`);
    out.push(...rows.map((r) => ({
      kind: 'feedback', label: 'feedback', key: `f:${r.id}`, name: r.page_title || 'Feedback', href: `/feedback#feedback-${r.id}`,
      what: cut(plain(r.message), 90), note: day(r.created_at),
      actions: html`<a class="button secondary" href="/feedback#feedback-${r.id}">Answer…</a>`,
      detail: html`<h2>${r.page_title || 'Feedback'}</h2><p>${cut(plain(r.message), 1200)}</p>
        ${r.page_url ? html`<p class="small"><a href="${r.page_url}" target="_blank" rel="noopener">the page it was sent from ↗</a></p>` : ''}
        <p class="actions"><a class="button" href="/feedback#feedback-${r.id}">Answer…</a></p>`,
    })));
  }
  if (kind === 'warnings') out.push(...await qualityItems(db, 'warning', 40, back));
  return out;
}

const row = (it) => html`<div class="inbox-row" data-nav-row data-nav-skip="${it.key}">
  <span class="tag inbox-kind inbox-${it.kind}">${it.label}</span>
  <span class="inbox-main"><a href="${it.href}" data-nav-open>${it.name}</a>${it.type ? html` <span class="tag">${it.type}</span>` : ''} <span class="inbox-what">— ${it.what}</span>
    ${it.note ? html`<span class="muted small inbox-note">${it.note}</span>` : ''}</span>
  <span class="inbox-actions qa-actions">${it.actions}</span>
  <div class="inbox-detail" hidden>${it.detail}</div>
</div>`;

router.get('/inbox', async (req, res) => {
  const kind = KINDS[req.query.kind] ? req.query.kind : 'all';
  await quality.current(adminPool, { wait: 1500 });
  await navCounts.refresh();
  const c = navCounts.counts();
  const warnings = (await quality.counts(adminPool)).filter((x) => x.severity === 'warning').reduce((n, x) => n + x.n, 0);
  const n = { all: c.inbox, errors: c.errors, notes: c.notes, cases: c.cases, feedback: c.feedback, warnings };
  const list = await items(adminPool, kind, req.originalUrl);
  send(req, res, {
    title: 'Inbox',
    body: html`<div class="bar"><h1 class="grow">Inbox <span class="muted inbox-total">${String(c.inbox)} waiting</span></h1></div>
      <div class="inbox">
        <nav class="inbox-kinds" aria-label="Kinds">${Object.entries(KINDS).map(([k, label]) => html`<a href="/inbox${k === 'all' ? '' : `?kind=${k}`}"${k === kind ? html` aria-current="page"` : ''}>
          ${label}${n[k] ? html`<span class="nav-count${k === 'errors' ? ' nav-count-error' : ''}">${String(n[k])}</span>` : ''}</a>`)}
          <a href="/quality/provenance-gaps" class="inbox-elsewhere">Provenance research 1933–1945 →</a></nav>
        <section class="inbox-list" aria-label="${KINDS[kind]}">
          <p class="inbox-skipped small muted" hidden><span class="inbox-skipped-n"></span> · <button type="button" class="link">show them again</button></p>
          ${list.length ? list.map(row) : html`<p class="flash ok">Nothing waiting here.</p>`}
          ${list.length ? html`<p class="muted small qa-keys"><b>J</b> / <b>K</b> move · <b>Enter</b> open · <b>R</b> enrich · <b>O</b> OK… · <b>C</b> open a case · <b>S</b> skip for today</p>` : ''}
        </section>
        <aside class="inbox-pane" aria-live="polite"></aside>
      </div>`,
  });
});

module.exports = router;
module.exports.items = items;
